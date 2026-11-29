
"""Optimized Qwen2.5 legal contract summarizer.

Features:
- Legal fact-preserving prompts
- Local inference using Ollama
- Automatic retry for repetition errors
- JSON output validation
- Clause classification and summarization
- Overall contract summary
- Per-call execution time measurement
- Compatible with existing app.py and formatter.py
"""

import json
import os
import re
import time
from collections import defaultdict

import ollama


# ============================================================
# CONFIGURATION
# ============================================================

MODEL = os.getenv(
    "SUMMARIZER_MODEL",
    "qwen2.5:1.5b-instruct"
)

CATEGORIES = (
    "Privacy & Data Sharing",
    "Payment",
    "Liability",
    "Confidentiality",
    "Intellectual Property",
    "Termination",
    "Warranty",
    "Dispute Resolution",
    "User Obligations",
    "General",
)

CLAUSE_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "category": {
            "type": "string",
            "enum": list(CATEGORIES),
        },
        "summary": {"type": "string"},
    },
    "required": ["category", "summary"],
    "additionalProperties": False,
}

OVERALL_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
    },
    "required": ["summary"],
    "additionalProperties": False,
}


class SummarizerInputTooLargeError(ValueError):
    """Raised when a request cannot fit within the configured model context."""


class _OutputTokenLimitError(ValueError):
    pass


# ============================================================
# LEGAL-SPECIFIC PROMPT
# ============================================================

SYSTEM_PROMPT = """
You are a legal contract summarization assistant.

Summarize Terms & Conditions clauses in plain English.

Rules:
1. Preserve all material legal facts:
   rights, duties, restrictions, deadlines,
   amounts, conditions, exceptions and penalties.

2. Preserve exact numbers and durations,
   including liability limits and notice periods.

3. Preserve the original legal meaning.
   "May" must not become "must".
   Preserve whether an action is optional or mandatory.

4. Do not invent facts, conditions or exceptions.

5. Use 1-2 concise sentences, preferably 25-45 words.
   Use more words only when necessary to preserve facts.

6. Prioritize legal factual accuracy over compression.

7. Avoid repetition and unnecessary explanations.

Choose exactly one category:
Privacy & Data Sharing, Payment, Liability,
Confidentiality, Intellectual Property,
Termination, Warranty, Dispute Resolution,
User Obligations, General.

Return ONLY valid JSON:
{"category":"category name","summary":"legal summary"}
"""


# ============================================================
# OVERALL CONTRACT PROMPT
# ============================================================

OVERALL_PROMPT = """
You summarize legal contracts in plain English.

Create an overall summary from the clause summaries.

Rules:
1. Preserve important rights and obligations.
2. Include material deadlines, financial conditions,
   liability limits, restrictions and exceptions.
3. Mention major dispute and termination conditions.
4. Do not invent facts.
5. Avoid repetition.
6. Target approximately 100-130 words.
7. Prioritize accuracy over strict word limits.

Return ONLY valid JSON:
{"summary":"overall contract summary"}
"""


# ============================================================
# UTILITY FUNCTIONS
# ============================================================

def _field(obj, key, default=0):

    value = (
        obj.get(key, default)
        if isinstance(obj, dict)
        else getattr(obj, key, default)
    )

    if isinstance(value, (int, float)):
        return value

    return default


def _parse(raw):

    try:
        result = json.loads(raw)

    except (json.JSONDecodeError, TypeError) as exc:
        raise ValueError(
            "Incomplete or invalid JSON returned by Qwen. "
            f"Output: {str(raw)[:200]}"
        ) from exc

    if not isinstance(result, dict):
        raise ValueError("Expected JSON object.")

    return result


def _validate_response(parsed, schema):
    expected_fields = set(schema["required"])
    actual_fields = set(parsed)
    if actual_fields != expected_fields:
        missing = expected_fields - actual_fields
        unexpected = actual_fields - expected_fields
        raise ValueError(
            "Invalid JSON response fields. "
            f"Missing: {sorted(missing)}; "
            f"unexpected: {sorted(unexpected)}."
        )

    summary = parsed.get("summary")
    if not isinstance(summary, str) or not summary.strip():
        raise ValueError("JSON response must contain a non-empty summary.")

    if "category" in expected_fields and parsed["category"] not in CATEGORIES:
        raise ValueError("JSON response contains an unsupported category.")


def _estimate_tokens(text):
    return (len(text.encode("utf-8")) + 2) // 3


def _context_usage(system, user, response_schema):
    context_window = int(os.getenv("SUMMARIZER_CTX", "4096"))
    schema_text = json.dumps(response_schema, separators=(",", ":"))
    estimated_input_tokens = _estimate_tokens(
        f"{system}\n{user}\n{schema_text}"
    )
    return context_window, estimated_input_tokens


def _category(name):

    if not isinstance(name, str):
        return "General"

    for category in CATEGORIES:

        if name.strip().casefold() == category.casefold():
            return category

    return "General"


def _clean_summary(value):

    text = str(value or "")

    text = re.sub(
        r"<[^>]+>",
        " ",
        text
    )

    text = " ".join(text.split()).strip('" ')

    if not text:
        raise ValueError("Empty summary generated.")

    return text


# ============================================================
# OLLAMA INFERENCE WITH RETRY
# ============================================================

def _chat(
    system,
    user,
    *,
    max_tokens=180,
    model=None,
    client=None,
    response_schema=OVERALL_RESPONSE_SCHEMA,
    stage="summarizer request",
):

    if client is None:
        client = ollama

    context_window, estimated_input_tokens = _context_usage(
        system,
        user,
        response_schema
    )
    context_reserve = 128
    if max_tokens + context_reserve >= context_window:
        raise RuntimeError(
            "Summarizer output budget exceeds the configured context window."
        )

    available_output_tokens = (
        context_window - estimated_input_tokens - context_reserve
    )
    if available_output_tokens < max_tokens:
        raise SummarizerInputTooLargeError(
            f"The {stage} is too large for the configured model context. "
            "Split the clause or reduce the input and retry."
        )

    started = time.perf_counter()

    last_error = None
    response = None
    content = None
    attempts = 0
    retry_max_tokens = max_tokens

    # Try once normally, then retry with stronger
    # repetition controls if generation fails.

    for attempt in range(2):

        attempts += 1

        temperature = (
            0.1 if attempt == 0 else 0.3
        )

        repeat_penalty = (
            1.1 if attempt == 0 else 1.2
        )

        try:

            response = client.chat(
                model=model or MODEL,

                messages=[
                    {
                        "role": "system",
                        "content": system
                    },
                    {
                        "role": "user",
                        "content": user
                    }
                ],

                format=response_schema,

                options={
                    "temperature": temperature,
                    "top_p": 0.9,
                    "num_ctx": int(
                        os.getenv(
                            "SUMMARIZER_CTX",
                            "4096"
                        )
                    ),
                    "num_predict": retry_max_tokens,
                    "repeat_penalty": repeat_penalty,
                    "repeat_last_n": 64,
                },

                keep_alive="30m"
            )

            message = (
                response["message"]
                if isinstance(response, dict)
                else response.message
            )

            content = (
                message["content"]
                if isinstance(message, dict)
                else message.content
            )

            done_reason = (
                response.get("done_reason")
                if isinstance(response, dict)
                else getattr(response, "done_reason", None)
            )
            if done_reason in {"length", "max_tokens"}:
                raise _OutputTokenLimitError(
                    "Qwen stopped at its output token limit."
                )

            parsed = _parse(content)
            _validate_response(parsed, response_schema)

            last_error = None
            break

        except Exception as exc:

            last_error = exc

            if attempt == 0:
                if isinstance(exc, _OutputTokenLimitError):
                    expanded_budget = min(
                        max_tokens * 2,
                        available_output_tokens
                    )
                    if expanded_budget <= retry_max_tokens:
                        break
                    retry_max_tokens = expanded_budget

                print(
                    "Generation failed; retrying once...",
                    flush=True
                )
                continue

    if last_error is not None:
        raise RuntimeError(
            f"Ollama generation failed after "
            f"{attempts} attempts: {last_error}"
        ) from last_error

    metric = {
        "wall_seconds": round(
            time.perf_counter() - started, 3
        ),
        "load_seconds": round(
            _field(response, "load_duration") / 1e9,
            3
        ),
        "inference_seconds": round(
            _field(response, "eval_duration") / 1e9,
            3
        ),
        "input_tokens": _field(
            response,
            "prompt_eval_count"
        ),
        "output_tokens": _field(
            response,
            "eval_count"
        ),
        "attempts": attempts,
    }

    return content, metric


# ============================================================
# CATEGORY SUMMARY WITHOUT EXTRA MODEL CALLS
# ============================================================

def _category_summary(summaries, max_chars=1200):

    if not summaries:
        return ""

    if len(summaries) == 1:
        return summaries[0]

    included = []

    for summary in summaries:

        candidate = " ".join(
            included + [summary]
        )

        if included and len(candidate) > max_chars:
            break

        included.append(summary)

    remaining = len(summaries) - len(included)

    result = " ".join(included)

    if remaining > 0:
        result += (
            f" [See {remaining} additional "
            "clause summaries below.]"
        )

    return result


# ============================================================
# MAIN CONTRACT ANALYSIS
# ============================================================

def analyze_contract(
    clauses,
    *,
    client=None,
    model=None,
    verbose=True
):

    start_total = time.perf_counter()

    clauses = list(clauses)

    grouped = defaultdict(list)

    digest = []

    metrics = []

    # --------------------------------------------------------
    # STEP 1: CLAUSE SUMMARIZATION
    # --------------------------------------------------------

    for index, clause in enumerate(
        clauses,
        start=1
    ):

        title = str(
            clause.get("title")
            or f"Clause {index}"
        )

        original = " ".join(
            str(
                clause.get("clause") or ""
            ).split()
        )

        if not original:
            continue

        if verbose:
            print(
                f"[{index}/{len(clauses)}] {title}",
                flush=True
            )

        raw, timing = _chat(
            SYSTEM_PROMPT,

            (
                f"Clause title: {title}\n\n"
                f"Original clause:\n{original}"
            ),

            client=client,
            model=model,
            response_schema=CLAUSE_RESPONSE_SCHEMA,
            stage=f"clause '{title}'",

            max_tokens=int(
                os.getenv(
                    "SUMMARIZER_CLAUSE_TOKENS",
                    "180"
                )
            )
        )

        timing["stage"] = title

        metrics.append(timing)

        decoded = _parse(raw)

        summary = _clean_summary(
            decoded.get("summary")
        )

        category = _category(
            decoded.get("category")
        )

        grouped[category].append({
            "title": title,
            "original_clause": original,
            "summary": summary
        })

        digest.append(
            f"- {title}: {summary}"
        )

    # --------------------------------------------------------
    # STEP 2: CATEGORY AGGREGATION
    # --------------------------------------------------------

    report = []

    for category, items in grouped.items():

        category_summary = _category_summary(
            [
                item["summary"]
                for item in items
            ]
        )

        report.append({
            "category": category,
            "category_summary": category_summary,
            "clauses": items
        })

    # --------------------------------------------------------
    # STEP 3: OVERALL CONTRACT SUMMARY
    # --------------------------------------------------------

    if not digest:

        overall = ""

    elif len(digest) == 1:

        overall = next(
            iter(grouped.values())
        )[0]["summary"]

    else:

        if verbose:
            print(
                "[overall] Contract overview",
                flush=True
            )

        raw, timing = _chat(
            OVERALL_PROMPT,
            "\n".join(digest),

            client=client,
            model=model,
            response_schema=OVERALL_RESPONSE_SCHEMA,
            stage="overall contract summary",

            max_tokens=int(
                os.getenv(
                    "SUMMARIZER_OVERALL_TOKENS",
                    "450"
                )
            )
        )

        timing["stage"] = "overall_summary"

        metrics.append(timing)

        overall = _clean_summary(
            _parse(raw).get("summary")
        )

    # --------------------------------------------------------
    # STEP 4: PERFORMANCE METRICS
    # --------------------------------------------------------

    analyze_contract.last_metrics = metrics

    total_seconds = (
        time.perf_counter() - start_total
    )

    total_output_tokens = sum(
        item["output_tokens"]
        for item in metrics
    )

    total_attempts = sum(
        item.get("attempts", 1)
        for item in metrics
    )

    print("\n" + "=" * 55)
    print("QWEN2.5 LEGAL SUMMARIZATION REPORT")
    print("=" * 55)

    print(f"Model: {model or MODEL}")
    print(f"Clauses: {len(digest)}")
    print(f"Successful model calls: {len(metrics)}")
    print(f"Total attempts: {total_attempts}")
    print(f"Generated tokens: {total_output_tokens}")

    print(
        f"Total analysis time: "
        f"{total_seconds:.2f} seconds"
    )

    print("=" * 55)

    return overall, report


analyze_contract.last_metrics = []



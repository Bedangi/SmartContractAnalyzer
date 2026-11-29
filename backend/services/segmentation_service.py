
# import os
# import re
# from typing import Optional

# from dotenv import load_dotenv
# from google import genai
# from google.genai import types
# from pydantic import BaseModel, Field
# import time
# from google.genai import errors

# load_dotenv()

# API_KEY = os.getenv("GEMINI_API_KEY")

# if not API_KEY:
#     raise RuntimeError(
#         "GEMINI_API_KEY is missing. Check backend/.env"
#     )

# MODEL_NAME = "gemini-3.8-flash"

# # Keep chunks small enough to leave room for structured JSON output.
# CHUNK_SIZE = 10_000
# MIN_DOCUMENT_LENGTH = 50
# MAX_DOCUMENT_LENGTH = 500_000

# client = genai.Client(
#     api_key=API_KEY,
#     http_options=types.HttpOptions(timeout=90000),
# )


# class LegalClause(BaseModel):
#     section: str = Field(
#         description="Original heading or section number, if identifiable"
#     )
#     parent_section: Optional[str] = Field(
#         description="Parent heading, or null if not applicable"
#     )
#     text: str = Field(
#         description="Exact original text of this legal provision"
#     )


# class SegmentationResult(BaseModel):
#     clauses: list[LegalClause]


# def normalize_text(text: str) -> str:
#     """Normalize whitespace for source-text validation."""
#     return re.sub(r"\s+", " ", text).strip()


# def split_long_paragraph(paragraph: str) -> list[str]:
#     """Split oversized paragraphs without cutting ordinary words."""
#     pieces = []
#     remaining = paragraph.strip()

#     while len(remaining) > CHUNK_SIZE:
#         limit = remaining.rfind(" ", 0, CHUNK_SIZE)

#         if limit < CHUNK_SIZE // 2:
#             limit = CHUNK_SIZE

#         pieces.append(remaining[:limit].strip())
#         remaining = remaining[limit:].strip()

#     if remaining:
#         pieces.append(remaining)

#     return pieces


# def split_into_chunks(text: str) -> list[str]:
#     """
#     Split at paragraph boundaries where possible.
#     Oversized paragraphs are split separately.
#     """
#     paragraphs = [
#         p.strip()
#         for p in re.split(r"\n\s*\n", text)
#         if p.strip()
#     ]

#     chunks = []
#     current_parts = []
#     current_length = 0

#     for paragraph in paragraphs:
#         if len(paragraph) > CHUNK_SIZE:
#             if current_parts:
#                 chunks.append("\n\n".join(current_parts))
#                 current_parts = []
#                 current_length = 0

#             chunks.extend(split_long_paragraph(paragraph))
#             continue

#         extra_length = len(paragraph) + (
#             2 if current_parts else 0
#         )

#         if (
#             current_parts
#             and current_length + extra_length > CHUNK_SIZE
#         ):
#             chunks.append("\n\n".join(current_parts))
#             current_parts = []
#             current_length = 0

#         current_parts.append(paragraph)
#         current_length += len(paragraph) + (
#             2 if len(current_parts) > 1 else 0
#         )

#     if current_parts:
#         chunks.append("\n\n".join(current_parts))

#     return chunks


# def generate_with_retry(prompt, chunk_number, max_attempts=4):
#     for attempt in range(1, max_attempts + 1):
#         try:
#             return client.models.generate_content(
#                 model=MODEL_NAME,
#                 contents=prompt,
#                 config={
#                     "response_mime_type": "application/json",
#                     "response_schema": SegmentationResult,
#                     "temperature": 0,
#                 },
#             )

#         except errors.APIError as exc:
#             status_code = getattr(exc, "code", None)

#             if status_code not in (429, 500, 502, 503, 504):
#                 raise

#             if attempt == max_attempts:
#                 raise

#             delay = 2 ** attempt
#             print(
#                 f"[Segmentation] Chunk {chunk_number}: Gemini "
#                 f"returned {status_code}. Retrying in {delay}s "
#                 f"(attempt {attempt + 1}/{max_attempts})...",
#                 flush=True,
#             )
#             time.sleep(delay)

#     raise RuntimeError("Gemini request failed after retries.")

# def segment_chunk(chunk: str, chunk_number: int) -> list[dict]:
#     """Ask Gemini to segment one source chunk."""
#     prompt = f"""
# You are a legal-document segmentation assistant.

# Segment SOURCE CHUNK {chunk_number} into independently meaningful
# legal provisions, clauses, and subsections.

# Rules:
# 1. Preserve each clause's wording exactly as it appears in the source.
# 2. Do not summarize, paraphrase, correct, or invent text.
# 3. Do not omit any source provision, heading, list item, or exception.
# 4. Include the original clause heading/number in the text when it
#    is part of the source provision.
# 5. Put the original heading or section number in the section field.
# 6. Use parent_section for a subsection's parent heading when clear.
# 7. Do not split every sentence into a separate clause.
# 8. Keep related sentences together when they form one provision.
# 9. Preserve source order.
# 10. This is only segmentation. Do not classify clauses or assess risk.
# 11. Do not add content from outside this chunk.

# SOURCE CHUNK:
# <document>
# {chunk}
# </document>
# """

#     print(
#         f"[Segmentation] Starting chunk {chunk_number} "
#         f"({len(chunk)} characters)",
#         flush=True,
#     )

#     response = generate_with_retry(prompt, chunk_number)
    
#     print(
#         f"[Segmentation] Gemini responded for chunk {chunk_number}",
#         flush=True,
#     )

#     if not response.text:
#         raise RuntimeError(
#             f"Gemini returned an empty response for chunk {chunk_number}."
#         )

#     result = SegmentationResult.model_validate_json(response.text)
#     source_normalized = normalize_text(chunk)
#     output = []

#     for clause in result.clauses:
#         clause_text = clause.text.strip()

#         if not clause_text:
#             continue

#         # Do not silently accept wording that Gemini has rewritten.
#         if normalize_text(clause_text) not in source_normalized:
#             raise RuntimeError(
#                 f"Chunk {chunk_number} returned text that could not "
#                 "be matched to the original source. Retry or inspect "
#                 "this chunk rather than accepting potentially rewritten "
#                 "legal wording."
#             )

#         output.append({
#             "section": clause.section,
#             "parent_section": clause.parent_section,
#             "text": clause_text,
#         })

#     if not output:
#         raise RuntimeError(
#             f"No usable clauses were returned for chunk {chunk_number}."
#         )

#     return output


# def segment_document(document: dict) -> dict:
#     title = document.get("title", "Legal Document")
#     document_id = document.get("document_id", "UNKNOWN")

#     if isinstance(document.get("text"), str):
#         full_text = document["text"].strip()
#     else:
#         source_clauses = document.get("clauses", [])
#         full_text = "\n\n".join(
#             str(clause.get("text", clause.get("clause", ""))).strip()
#             for clause in source_clauses
#             if isinstance(clause, dict)
#         ).strip()

#     if len(full_text) < MIN_DOCUMENT_LENGTH:
#         raise ValueError("Document text is empty or too short.")

#     if len(full_text) > MAX_DOCUMENT_LENGTH:
#         raise ValueError(
#             "Document exceeds 500,000 characters. "
#             "Please reduce irrelevant page text or process it in batches."
#         )

#     chunks = split_into_chunks(full_text)
    
#     if not chunks:
#         raise ValueError("No readable document text was found.")

#     print(
#         f"[Segmentation] Document split into {len(chunks)} chunks",
#         flush=True,
#     )

#     all_clauses = []

#     # Sequential processing avoids a burst of simultaneous API calls.
#     # for chunk_number, chunk in enumerate(chunks, start=1):
#     #     print(
#     #         f"[Segmentation] Processing chunk {chunk_number}/{len(chunks)}",
#     #         flush=True,
#     #     )
#     #     chunk_clauses = segment_chunk(chunk, chunk_number)
#     #     all_clauses.extend(chunk_clauses)
    
#     selected_chunk = chunks[0]
#     all_clauses = segment_chunk(selected_chunk, 1)

#     clauses = [
#         {
#             "id": f"C{index}",
#             "section": clause["section"],
#             "parent_section": clause["parent_section"],
#             "text": clause["text"],
#         }
#         for index, clause in enumerate(all_clauses, start=1)
#     ]

#     return {
#         "document_id": document_id,
#         "title": title,
#         "source_url": document.get("source_url"),
#         "chunk_count": 1,
#         "total_chunks": len(chunks),
#         "clauses": clauses,
#     }
import os
import re
from typing import Optional
from pydantic import BaseModel, Field
from docling.document_converter import DocumentConverter

class LegalClause(BaseModel):
    section: str = Field(
        description="Original heading or section number, if identifiable"
    )
    parent_section: Optional[str] = Field(
        description="Parent heading, or null if not applicable"
    )
    text: str = Field(
        description="Exact original text of this legal provision"
    )

class SegmentationResult(BaseModel):
    clauses: list[LegalClause]


_HEADING_VERBS = {
    "are",
    "be",
    "been",
    "being",
    "can",
    "could",
    "did",
    "do",
    "does",
    "had",
    "has",
    "have",
    "is",
    "may",
    "might",
    "must",
    "shall",
    "should",
    "was",
    "were",
    "will",
}

_TITLE_SMALL_WORDS = {
    "a",
    "an",
    "and",
    "as",
    "at",
    "by",
    "for",
    "in",
    "of",
    "on",
    "or",
    "the",
    "to",
}


def _looks_like_plain_heading(text: str) -> bool:
    heading = text.strip().rstrip(".:")
    if not heading or len(heading) > 120 or any(
        punctuation in heading for punctuation in ",;?!"
    ):
        return False

    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9'’&/-]*", heading)
    if not words or any(word.casefold() in _HEADING_VERBS for word in words):
        return False

    if words[0].casefold() == "no" and len(words) <= 8:
        return True

    if len(words) == 1:
        return words[0][0].isupper()

    significant_words = [
        word for word in words
        if word.casefold() not in _TITLE_SMALL_WORDS
    ]
    if not significant_words:
        return False

    capitalized = sum(word[0].isupper() for word in significant_words)
    return capitalized / len(significant_words) >= 0.65


def _split_inline_heading(text: str) -> tuple[str, str] | None:
    match = re.match(r"^([^.!?]{1,120})[.:]\s+(\S.*)$", text.strip())
    if not match:
        return None

    heading, body = match.groups()
    if _looks_like_plain_heading(heading):
        return heading.strip(), body.strip()

    return None


def parse_markdown_to_clauses(markdown_text: str) -> list[dict]:
    """
    Parses Docling markdown and plain text into hierarchical clauses.
    """
    lines = markdown_text.splitlines()
    clauses = []

    current_parent = "Introduction"
    current_section = "General"
    current_text_buffer = []
    current_level = 0
    heading_stack = {}
    last_heading_kind = None
    numbered_level_base = None
    list_item_count = 0
    list_base_section = None

    def flush_buffer():
        if current_text_buffer:
            text_content = "\n".join(current_text_buffer).strip()
            if text_content:
                clauses.append({
                    "section": current_section,
                    "parent_section": current_parent,
                    "text": text_content
                })
            current_text_buffer.clear()

    def set_heading(level, heading, kind):
        nonlocal current_parent, current_section, current_level
        nonlocal heading_stack, numbered_level_base, list_item_count
        nonlocal list_base_section, last_heading_kind

        flush_buffer()

        parent = None
        for ancestor_level in sorted(heading_stack):
            if ancestor_level < level:
                parent = heading_stack[ancestor_level]

        heading_stack = {
            ancestor_level: value
            for ancestor_level, value in heading_stack.items()
            if ancestor_level < level
        }
        heading_stack[level] = heading

        current_parent = parent
        current_section = heading
        current_level = level
        last_heading_kind = kind
        numbered_level_base = None
        list_item_count = 0
        list_base_section = None

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue

        if stripped.startswith("#"):
            level = len(stripped) - len(stripped.lstrip("#"))
            heading_text = stripped.lstrip("#").strip()
            if heading_text:
                set_heading(level, heading_text, "markdown")
            continue

        numbered = re.match(
            r"^(\d+(?:\.\d+)*)([.)])?\s+(.+)$",
            stripped
        )
        if numbered:
            number, punctuation, remainder = numbered.groups()
            marker = f"{number}{punctuation or ''}"
            if numbered_level_base is None:
                numbered_level_base = (
                    current_level
                    if current_level > 1
                    and last_heading_kind in {"inline", "lettered"}
                    else current_level + 1
                    if current_level
                    else 1
                )
            level = numbered_level_base + number.count(".")
            inline_heading = _split_inline_heading(remainder)

            if inline_heading:
                heading_text, body_text = inline_heading
                section = f"{marker} {heading_text}"
            elif _looks_like_plain_heading(remainder):
                section = f"{marker} {remainder.rstrip('.:')}"
                body_text = ""
            else:
                section = marker
                body_text = remainder

            set_heading(level, section, "numbered")
            numbered_level_base = level - number.count(".")
            if body_text:
                current_text_buffer.append(body_text)
            continue

        lettered = re.match(
            r"^(\([A-Za-z]\)|[A-Za-z][.)])\s+(.+)$",
            stripped
        )
        if lettered:
            marker, remainder = lettered.groups()
            inline_heading = _split_inline_heading(remainder)
            if inline_heading:
                heading_text, body_text = inline_heading
                section = f"{marker} {heading_text}"
            elif _looks_like_plain_heading(remainder):
                section = f"{marker} {remainder.rstrip('.:')}"
                body_text = ""
            else:
                section = marker
                body_text = remainder

            level = (
                current_level
                if last_heading_kind == "lettered"
                else current_level + 1
                if current_level
                else 1
            )
            set_heading(level, section, "lettered")
            if body_text:
                current_text_buffer.append(body_text)
            continue

        inline_heading = _split_inline_heading(stripped)
        if inline_heading:
            heading_text, body_text = inline_heading
            level = (
                current_level
                if last_heading_kind == "inline"
                else current_level + 1
                if current_level
                else 1
            )
            set_heading(level, heading_text, "inline")
            current_text_buffer.append(body_text)
            continue

        bullet = re.match(r"^[-*•]\s+.+$", stripped)
        if bullet:
            flush_buffer()
            if list_base_section is None:
                list_base_section = current_section
            list_item_count += 1
            current_parent = list_base_section
            current_section = (
                f"{list_base_section} - Item {list_item_count}"
            )
            current_text_buffer.append(stripped)
            continue

        if _looks_like_plain_heading(stripped):
            set_heading(1, stripped.rstrip(".:"), "plain")
            continue

        current_text_buffer.append(stripped)

    flush_buffer()

    # Fallback if no markdown headers were found
    if not clauses and markdown_text.strip():
        clauses.append({
            "section": "Document Body",
            "parent_section": None,
            "text": markdown_text.strip()
        })

    return clauses


def segment_document(document: dict) -> dict:
    """
    Segments a legal document using IBM Docling.
    Accepts a document dict containing 'file_path', 'source_url', or raw 'text'.
    """
    title = document.get("title", "Legal Document")
    document_id = document.get("document_id", "UNKNOWN")
    
    file_source = document.get("file_path") or document.get("source_url")
    raw_text = document.get("text")

    converter = DocumentConverter()
    markdown_content = ""

    if file_source:
        print(f"[Docling] Converting file/URL: {file_source}", flush=True)
        result = converter.convert(file_source)
        markdown_content = result.document.export_to_markdown()
    elif isinstance(raw_text, str) and raw_text.strip():
        # If raw text is passed directly, we can process it or save temporarily if needed.
        # For direct text without a file, we treat it as markdown/text content.
        markdown_content = raw_text.strip()
    else:
        # Fallback to checking source clauses if provided
        source_clauses = document.get("clauses", [])
        markdown_content = "\n\n".join(
            str(clause.get("text", clause.get("clause", ""))).strip()
            for clause in source_clauses
            if isinstance(clause, dict)
        ).strip()

    if not markdown_content:
        raise ValueError("Document text or file source is empty or invalid.")

    print("[Docling] Parsing extracted layout into structured clauses...", flush=True)
    raw_clauses = parse_markdown_to_cls_format = parse_markdown_to_clauses(markdown_content)

    clauses = [
        {
            "id": f"C{index}",
            "section": clause["section"],
            "parent_section": clause["parent_section"],
            "text": clause["text"],
        }
        for index, clause in enumerate(raw_clauses, start=1)
    ]

    return {
        "document_id": document_id,
        "title": title,
        "source_url": document.get("source_url"),
        "chunk_count": 1,
        "total_chunks": 1,
        "clauses": clauses,
    }
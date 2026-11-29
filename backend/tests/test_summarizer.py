import contextlib
import io
import json
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from modules.summarizer import summarizer
from routes.summarizer import analyze as analyze_route


class FakeOllamaClient:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def chat(self, **kwargs):
        self.calls.append(kwargs)
        response = self.responses.pop(0)
        return {
            "message": {"content": response["content"]},
            "done_reason": response.get("done_reason", "stop"),
            "prompt_eval_count": 10,
            "eval_count": 12,
            "load_duration": 1_000_000,
            "eval_duration": 2_000_000,
        }


def response(content, done_reason="stop"):
    return {
        "content": content,
        "done_reason": done_reason,
    }


class SummarizerTests(unittest.TestCase):
    def test_clause_response_schema_is_enforced_and_invalid_output_retried(self):
        client = FakeOllamaClient([
            response(
                json.dumps({
                    "category": "Unsupported",
                    "summary": "First response.",
                })
            ),
            response(
                json.dumps({
                    "category": "Liability",
                    "summary": "The provider excludes indirect damages.",
                })
            ),
        ])

        with contextlib.redirect_stdout(io.StringIO()):
            raw, metrics = summarizer._chat(
                "system prompt",
                "user prompt",
                client=client,
                response_schema=summarizer.CLAUSE_RESPONSE_SCHEMA,
            )

        self.assertEqual(
            json.loads(raw)["category"],
            "Liability",
        )
        self.assertEqual(metrics["attempts"], 2)
        self.assertEqual(
            client.calls[0]["format"],
            summarizer.CLAUSE_RESPONSE_SCHEMA,
        )

    def test_output_limit_retry_increases_generation_budget(self):
        client = FakeOllamaClient([
            response('{"summary":"unfinished', "length"),
            response(json.dumps({"summary": "Complete summary."})),
        ])

        with contextlib.redirect_stdout(io.StringIO()):
            _, metrics = summarizer._chat(
                "system prompt",
                "user prompt",
                max_tokens=20,
                client=client,
                response_schema=summarizer.OVERALL_RESPONSE_SCHEMA,
            )

        self.assertEqual(metrics["attempts"], 2)
        self.assertEqual(
            [
                call["options"]["num_predict"]
                for call in client.calls
            ],
            [20, 40],
        )

    def test_analysis_preserves_category_groups_and_performance_metrics(self):
        client = FakeOllamaClient([
            response(json.dumps({
                "category": "Liability",
                "summary": "Indirect damages are excluded.",
            })),
            response(json.dumps({
                "category": "Payment",
                "summary": "Payment is due monthly.",
            })),
            response(json.dumps({
                "summary": "The agreement excludes certain damages and requires monthly payment.",
            })),
        ])

        with contextlib.redirect_stdout(io.StringIO()):
            overall, report = summarizer.analyze_contract(
                [
                    {
                        "title": "Liability",
                        "clause": "The provider excludes indirect damages.",
                    },
                    {
                        "title": "Payment",
                        "clause": "The user must pay monthly.",
                    },
                ],
                client=client,
                verbose=False,
            )

        self.assertIn("monthly payment", overall)
        self.assertEqual(
            [group["category"] for group in report],
            ["Liability", "Payment"],
        )
        self.assertEqual(
            len(summarizer.analyze_contract.last_metrics),
            3,
        )
        self.assertEqual(len(client.calls), 3)

    def test_oversized_clause_returns_http_400_without_model_substitution(self):
        document = {
            "document_id": "large-input",
            "title": "Terms",
            "clauses": [{
                "id": "C1",
                "section": "Long Clause",
                "text": "legal obligation " * 400,
            }],
        }

        with patch.dict(
            os.environ,
            {
                "SUMMARIZER_CTX": "512",
                "SUMMARIZER_CLAUSE_TOKENS": "30",
            },
        ):
            with self.assertRaises(HTTPException) as raised:
                analyze_route(document)

        self.assertEqual(raised.exception.status_code, 400)
        self.assertIn("too large", raised.exception.detail)


if __name__ == "__main__":
    unittest.main()


import os
from datetime import datetime, timezone
from urllib.parse import urlparse
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient
import socket
import dns.resolver
import dns.name

# dnspython is failing because the system hostname contains an invalid character.
# Temporarily provide a valid hostname while initializing its resolver.

original_gethostname = socket.gethostname

try:
    socket.gethostname = lambda: "localhost"

    resolver = dns.resolver.Resolver(configure=False)

finally:
    socket.gethostname = original_gethostname

resolver.domain = dns.name.root
resolver.nameservers = ["8.8.8.8", "1.1.1.1"]

dns.resolver.default_resolver = resolver

ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=ENV_PATH, override=True)

MONGODB_URI = os.getenv("MONGODB_URI")

DATABASE_NAME = os.getenv(
    "MONGODB_DATABASE",
    "legal_analyzer"
)

COLLECTION_NAME = os.getenv(
    "MONGODB_COLLECTION",
    "website_analyses"
)

if not MONGODB_URI:
    raise RuntimeError("MONGODB_URI is not configured in .env")


# Create the client without connecting during module import.
client = MongoClient(
    MONGODB_URI,
    serverSelectionTimeoutMS=10000,
    connect=False
)

database = client[DATABASE_NAME]
collection = database[COLLECTION_NAME]


def test_connection():
    try:
        client.admin.command("ping")
        print("MongoDB Atlas connected successfully!")
        return True

    except Exception as e:
        print("MongoDB connection failed:", repr(e))
        raise


def get_saved_analysis_for_site(source_url: str):
    parsed_url = urlparse(source_url)
    hostname = (parsed_url.hostname or "").lower().rstrip(".")

    if parsed_url.scheme not in ("http", "https") or not hostname:
        raise ValueError("A valid website URL is required.")

    hostnames = {hostname}
    if hostname.startswith("www."):
        hostnames.add(hostname[4:])
    else:
        hostnames.add(f"www.{hostname}")

    saved = collection.find_one(
        {
            "website_name": {"$in": list(hostnames)},
            "overall_summary": {"$exists": True, "$ne": ""},
            "segmented_clauses": {"$exists": True, "$ne": []},
        },
        sort=[("created_at", -1)]
    )

    if saved is None:
        return None

    segmented_clauses = saved.get("segmented_clauses", [])
    summary_clauses = []
    risk_clauses = []
    classification_clauses = []
    ranked_clauses = {
        "High Risk": [],
        "Medium Risk": [],
        "Low Risk": [],
    }

    for clause in segmented_clauses:
        clause_id = clause.get("clause_id")
        text = clause.get("text", "")
        section = clause.get("section", "")
        risk = clause.get("risk") or {}
        risk_level = risk.get("level", "Low Risk")
        risk_result = {
            "clause_id": clause_id,
            "section": section,
            "text": text,
            "risk_score": risk.get("score", 0),
            "risk_level": risk_level,
            "labels": clause.get("labels", []),
            "red_flags": clause.get("red_flags", []),
            "all_probabilities": clause.get("all_probabilities", {}),
            "flag": clause.get("flag", False),
        }

        summary_clauses.append({
            "id": clause_id,
            "section": section,
            "original_text": text,
            "summary": clause.get("summary", ""),
        })
        risk_clauses.append(risk_result)
        classification_clauses.append({
            "id": clause_id,
            "clause": text,
            "text": text,
            "category": clause.get("category", "Uncategorized"),
            "reason": clause.get("reason", ""),
            "confidence": clause.get("confidence"),
        })

        normalized_level = str(risk_level).lower()
        group_name = (
            "High Risk" if "high" in normalized_level
            else "Medium Risk" if "medium" in normalized_level
            else "Low Risk"
        )
        ranked_clauses[group_name].append(risk_result)

    overall_risk = saved.get("overall_risk") or {}
    title = saved.get("title") or saved.get("website_name")
    document_id = saved.get("document_id")
    document_risk = {
        "score": overall_risk.get("score", 0),
        "level": overall_risk.get("level", "Unknown Risk"),
        "flagged_clauses": sum(
            1 for clause in segmented_clauses if clause.get("flag")
        ),
        "total_clauses": len(segmented_clauses),
    }

    return {
        "source_url": saved.get("source_url"),
        "summary_data": {
            "document_id": document_id,
            "title": title,
            "overall_summary": saved.get("overall_summary", ""),
            "clauses": summary_clauses,
        },
        "risk_data": {
            "document_id": document_id,
            "title": title,
            "clauses": risk_clauses,
            "ranked_clauses": ranked_clauses,
            "document_risk": document_risk,
        },
        "classification_data": {
            "document_id": document_id,
            "title": title,
            "clauses": classification_clauses,
        },
    }


def save_analysis_document(
    source_document: dict,
    summary_data: dict,
    risk_data: dict,
    classification_data: list
):
    """
    Merge all three analysis results and insert
    one complete document into MongoDB.
    """

    summary_clauses = summary_data.get("clauses", [])
    risk_clauses = risk_data.get("clauses", [])
    risk_overall = risk_data.get("document_risk", {})

    if not summary_clauses or not risk_clauses:
        raise ValueError("Missing clause results.")

    if not isinstance(classification_data, list) or not classification_data:
        raise ValueError("Missing classification results.")

    # Build lookup dictionaries using clause IDs.
    summary_by_id = {
        str(clause["id"]): clause
        for clause in summary_clauses
    }

    classification_by_id = {
        str(clause["id"]): clause
        for clause in classification_data
    }

    risk_by_id = {
        str(clause["clause_id"]): clause
        for clause in risk_clauses
    }

    # Ensure all three APIs processed the same clauses.
    expected_ids = set(summary_by_id)

    if (
        expected_ids != set(classification_by_id)
        or expected_ids != set(risk_by_id)
    ):
        raise ValueError(
            "Clause IDs do not match across all three analysis results."
        )

    if (
        len(summary_by_id) != len(summary_clauses)
        or len(classification_by_id) != len(classification_data)
        or len(risk_by_id) != len(risk_clauses)
    ):
        raise ValueError("Duplicate clause IDs detected.")

    # Build the final segmented clauses.
    segmented_clauses = []

    for clause_id, summary_clause in summary_by_id.items():

        classification = classification_by_id[clause_id]
        risk = risk_by_id[clause_id]

        segmented_clauses.append({
            "clause_id": clause_id,

            "section": summary_clause["section"],

            "text": summary_clause["original_text"],

            "risk": {
                "score": risk["risk_score"],
                "level": risk["risk_level"]
            },

            "flag": bool(risk.get("red_flags")),
            "labels": risk.get("labels", []),
            "red_flags": risk.get("red_flags", []),
            "all_probabilities": risk.get("all_probabilities", {}),

            "category": classification["category"],

            "reason": classification["reason"],

            "confidence": classification["confidence"],

            "summary": summary_clause["summary"]
        })

    # Determine website name and URL.
    source_url = (
        source_document.get("source_url")
        or source_document.get("url")
    )

    title = (
        source_document.get("title")
        or summary_data.get("title")
    )

    if source_url:
        website_name = urlparse(source_url).hostname or title
    else:
        website_name = title

    if not website_name:
        raise ValueError("Website name could not be determined.")

    # Final MongoDB document.
    document = {
        "document_id": source_document.get("document_id"),
        "title": title,
        "website_name": website_name,
        "source_url": source_url,

        "segmented_clauses": segmented_clauses,

        "overall_summary": summary_data["overall_summary"],

        "overall_risk": {
            "score": risk_overall["score"],
            "level": risk_overall["level"]
        },

        "created_at": datetime.now(timezone.utc)
    }

    # Insert only after the entire document is constructed.
    result = collection.insert_one(document)

    return {
        "success": True,
        "message": "Analysis saved successfully.",
        "inserted_id": str(result.inserted_id)
    }



if __name__ == "__main__":
    test_connection()
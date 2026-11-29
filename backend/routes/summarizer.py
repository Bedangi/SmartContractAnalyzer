
import logging
from collections import defaultdict

from fastapi import APIRouter, HTTPException

from modules.summarizer.summarizer import (
    SummarizerInputTooLargeError,
    analyze_contract,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/summarizer",
    tags=["Summarizer"]
)


@router.post("/analyze")
def analyze(document: dict):

    try:
        # --------------------------------------------------
        # STEP 1: VALIDATE AND EXTRACT INCOMING CLAUSES
        # --------------------------------------------------

        incoming_clauses = document.get("clauses", [])

        if not isinstance(incoming_clauses, list) or not incoming_clauses:
            raise HTTPException(
                status_code=400,
                detail="No clauses provided for summarization."
            )

        normalized_clauses = []
        original_metadata = []

        # --------------------------------------------------
        # STEP 2: CONVERT LEGACY INPUT TO QWEN INPUT
        # --------------------------------------------------

        for index, clause in enumerate(incoming_clauses, start=1):

            if isinstance(clause, str):
                original_text = clause
                clause_id = f"C{index}"
                section = f"Clause {index}"

            elif isinstance(clause, dict):
                original_text = (
                    clause.get("text")
                    or clause.get("clause")
                    or clause.get("original_text")
                    or ""
                )

                clause_id = clause.get("id", f"C{index}")

                section = (
                    clause.get("section")
                    or clause.get("title")
                    or f"Clause {index}"
                )

            else:
                continue

            original_text = " ".join(str(original_text).split())

            if not original_text:
                continue

            section = str(section)

            # Qwen expects title and clause.
            normalized_clauses.append({
                "title": section,
                "clause": original_text
            })

            # Preserve original metadata for the API response.
            original_metadata.append({
                "id": clause_id,
                "section": section,
                "original_text": original_text
            })

        if not normalized_clauses:
            raise HTTPException(
                status_code=400,
                detail="No valid clause text found."
            )

        # --------------------------------------------------
        # STEP 3: RUN QWEN2.5 SUMMARIZATION
        # --------------------------------------------------

        overall_summary, category_report = analyze_contract(
            normalized_clauses
        )

        # --------------------------------------------------
        # STEP 4: FLATTEN CATEGORY-GROUPED RESULTS
        # --------------------------------------------------

        summary_lookup = defaultdict(list)

        for group in category_report:

            category = group.get("category", "General")

            for item in group.get("clauses", []):

                key = (
                    item.get("title", ""),
                    item.get("original_clause", "")
                )

                summary_lookup[key].append({
                    "summary": item.get("summary", ""),
                    "category": category
                })

        # --------------------------------------------------
        # STEP 5: RESTORE LEGACY CLAUSE RESPONSE FORMAT
        # --------------------------------------------------

        segment_summaries = []

        for original in original_metadata:

            key = (
                original["section"],
                original["original_text"]
            )

            matches = summary_lookup.get(key, [])

            if not matches:
                continue

            result = matches.pop(0)

            segment_summaries.append({
                "id": original["id"],
                "section": original["section"],
                "original_text": original["original_text"],
                "summary": result["summary"]
            })

        # --------------------------------------------------
        # STEP 6: RETURN LEGACY API RESPONSE
        # --------------------------------------------------

        return {
            "document_id": document.get("document_id"),
            "title": document.get("title"),
            "overall_summary": overall_summary,
            "clauses": segment_summaries
        }

    except HTTPException:
        raise

    except SummarizerInputTooLargeError as exc:
        logger.warning(
            "Summarizer request rejected because it exceeds the model context."
        )
        raise HTTPException(
            status_code=400,
            detail=(
                "The document is too large to summarize. "
                "Split it into smaller clauses and retry."
            )
        ) from exc

    except Exception:
        logger.exception("Summarizer analysis failed")

        raise HTTPException(
            status_code=500,
            detail="Summarization failed. Check backend logs for details."
        )

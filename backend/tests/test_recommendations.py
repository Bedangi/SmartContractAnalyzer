import unittest
from unittest.mock import patch

from database import mongodb


class FakeCursor(list):
    def sort(self, key, direction):
        return FakeCursor(
            sorted(
                self,
                key=lambda document: document.get(key),
                reverse=direction < 0,
            )
        )


class FakeCollection:
    def __init__(self, documents):
        self.documents = documents

    def find_one(self, query, sort=None):
        hostnames = query["website_name"]["$in"]
        matches = [
            document
            for document in self.documents
            if document.get("website_name") in hostnames
            and (
                "overall_summary" not in query
                or (
                    document.get("overall_summary")
                    and document.get("segmented_clauses")
                )
            )
        ]
        if sort:
            matches.sort(
                key=lambda document: document.get(sort[0][0]),
                reverse=sort[0][1] < 0,
            )
        return matches[0] if matches else None

    def find(self, query, projection=None):
        results = []
        for document in self.documents:
            if "score" not in document.get("overall_risk", {}):
                continue
            results.append({
                key: document[key]
                for key, included in (projection or {}).items()
                if included and key in document
            })
        return FakeCursor(results)

    def insert_one(self, document):
        stored = dict(document)
        stored["_id"] = document.get("document_id", "inserted")
        self.documents.append(stored)
        return type("InsertResult", (), {"inserted_id": stored["_id"]})()


def saved_document(
    document_id,
    website_name,
    score,
    domain="shows",
    created_at=1,
):
    document = {
        "_id": document_id,
        "document_id": document_id,
        "title": website_name,
        "website_name": website_name,
        "source_url": f"https://{website_name}/terms",
        "overall_summary": "Saved summary",
        "segmented_clauses": [{"clause_id": "C1"}],
        "overall_risk": {"score": score, "level": "Low Risk"},
        "created_at": created_at,
    }
    if domain:
        document["domain"] = domain
    return document


class RecommendationTests(unittest.TestCase):
    def setUp(self):
        self.documents = [
            saved_document("prime", "www.primevideo.com", 36, created_at=3),
            saved_document("netflix", "netflix.com", 62),
            saved_document("disney", "disneyplus.com", 28),
            saved_document("crunchyroll", "crunchyroll.com", 49, domain="anime"),
            saved_document(
                "annie-watch",
                "anniewatch.tv",
                33,
                domain="anime",
            ),
            saved_document("old-prime", "primevideo.com", 20, created_at=1),
            saved_document("spotify", "spotify.com", 15, domain="music"),
        ]
        self.collection = FakeCollection(self.documents)
        self.collection_patch = patch.object(
            mongodb, "collection", self.collection
        )
        self.collection_patch.start()
        self.addCleanup(self.collection_patch.stop)

    def test_recommendations_compare_latest_other_sites_in_same_domain(self):
        result = mongodb.get_domain_recommendations_for_site(
            "https://primevideo.com/watch"
        )

        self.assertTrue(result["found"])
        self.assertEqual(result["domain"], "shows")
        self.assertEqual(
            [row["website_name"] for row in result["comparisons"]],
            ["disneyplus.com", "netflix.com"],
        )
        self.assertEqual(result["recommendation"]["website_name"], "disneyplus.com")
        self.assertEqual(result["current"]["title"], "Amazon Prime Video")
        self.assertEqual(result["recommendation"]["title"], "Disney+")

    def test_saved_anime_domain_is_not_reclassified_as_shows(self):
        result = mongodb.get_domain_recommendations_for_site(
            "https://primevideo.com/watch"
        )

        self.assertNotIn(
            "anniewatch.tv",
            [row["website_name"] for row in result["comparisons"]],
        )

    def test_existing_current_domain_skips_classification(self):
        with patch.object(
            mongodb,
            "_classify_domain",
            side_effect=AssertionError("Saved domains should be reused."),
        ):
            result = mongodb.get_domain_recommendations_for_site(
                "https://primevideo.com/watch"
            )

        self.assertEqual(result["domain"], "shows")

    def test_existing_peer_domain_is_used_before_url_classification(self):
        spotify = next(
            document
            for document in self.documents
            if document["website_name"] == "spotify.com"
        )
        spotify["domain"] = "shows"

        result = mongodb.get_domain_recommendations_for_site(
            "https://primevideo.com/watch"
        )

        self.assertIn(
            "spotify.com",
            [row["website_name"] for row in result["comparisons"]],
        )

    def test_music_peer_with_only_risk_data_is_included(self):
        listen_free = saved_document(
            "listen-free",
            "listenfree.com",
            44,
            domain="Music",
        )
        listen_free["title"] = "Listen Free - Stream Music"
        listen_free.pop("website_name")
        listen_free.pop("overall_summary")
        listen_free.pop("segmented_clauses")
        self.documents.append(listen_free)

        result = mongodb.get_domain_recommendations_for_site(
            "https://spotify.com/terms"
        )

        recommendation = next(
            row
            for row in result["comparisons"]
            if row["website_name"] == "listenfree.com"
        )
        self.assertEqual(recommendation["title"], "Listen Free")

    def test_missing_current_domain_uses_classifier(self):
        prime = self.documents[0]
        prime.pop("domain")
        with patch.object(
            mongodb,
            "_classify_domain",
            wraps=mongodb._classify_domain,
        ) as classify:
            result = mongodb.get_domain_recommendations_for_site(
                "https://primevideo.com/watch"
            )

        self.assertEqual(result["domain"], "shows")
        classify.assert_called_once_with(
            prime["source_url"],
            prime["title"],
            prime["website_name"],
        )

    def test_saved_site_response_preserves_database_title(self):
        prime = self.documents[0]
        prime["title"] = "Prime Video Terms and Conditions"

        result = mongodb.get_saved_analysis_for_site(
            "https://primevideo.com/terms"
        )

        self.assertEqual(
            result["summary_data"]["title"],
            "Prime Video Terms and Conditions",
        )

    def test_invalid_urls_are_rejected(self):
        with self.assertRaises(ValueError):
            mongodb.get_domain_recommendations_for_site("file:///terms")

    def test_save_uses_url_derived_name_instead_of_pasted_page_title(self):
        with patch.object(
            mongodb,
            "_classify_domain",
            side_effect=AssertionError("The saved domain should be reused."),
        ):
            mongodb.save_analysis_document(
                source_document={
                    "document_id": "new-netflix",
                    "title": "Netflix Terms of Use (pasted Terms)",
                    "source_url": "https://www.netflix.com/legal/termsofuse",
                },
                summary_data={
                    "overall_summary": "Summary",
                    "clauses": [{
                        "id": "C1",
                        "section": "Terms",
                        "original_text": "Original clause",
                        "summary": "Clause summary",
                    }],
                },
                risk_data={
                    "document_risk": {"score": 20, "level": "Low Risk"},
                    "clauses": [{
                        "clause_id": "C1",
                        "risk_score": 20,
                        "risk_level": "Low Risk",
                    }],
                },
                classification_data=[{
                    "id": "C1",
                    "category": "Terms",
                    "reason": "Specific reason",
                    "confidence": 0.9,
                }],
            )

        self.assertEqual(self.documents[-1]["title"], "Netflix")
        self.assertNotIn("(pasted", self.documents[-1]["title"])
        self.assertEqual(self.documents[-1]["domain"], "shows")

    def test_domain_is_inferred_from_url_and_title(self):
        self.assertEqual(
            mongodb._classify_domain(
                "https://www.spotify.com/terms",
                "Terms of Service",
                "www.spotify.com",
            ),
            "music",
        )
        self.assertEqual(
            mongodb._classify_domain(
                "https://www.crunchyroll.com/tos",
                "Terms of Use",
                "www.crunchyroll.com",
            ),
            "anime",
        )
        self.assertEqual(
            mongodb._classify_domain(
                "https://www.primevideo.com/terms",
                "Prime Video Terms",
                "www.primevideo.com",
            ),
            "shows",
        )

    def test_unrecognized_sites_default_to_shows_domain(self):
        self.assertEqual(
            mongodb._classify_domain(
                "https://example.com/terms",
                "Terms of Service",
                "example.com",
            ),
            "shows",
        )


if __name__ == "__main__":
    unittest.main()

import unittest

from services.segmentation_service import parse_markdown_to_clauses


class ParseMarkdownToClausesTests(unittest.TestCase):
    def test_plain_headings_inline_labels_and_nested_items(self):
        source = """Brand Assets Terms and Conditions
Opening paragraph establishing the agreement.

Your Rights to Use Brand Assets
You may use the marks for the approved purpose.

Requirements
No Modification. Do not alter the supplied mark.
No Confusingly Similar Marks. Do not create a misleading variation.
1. Approval
Written approval is required before publication.
1.1 Request Process
Send a written request to the owner.
1.2 Review
The owner may approve or reject the request.
- Keep attribution with the mark.
- Include all required notices.

General Provisions
California law governs disputes.
"""

        clauses = parse_markdown_to_clauses(source)

        sections = [clause["section"] for clause in clauses]
        self.assertIn("Brand Assets Terms and Conditions", sections)
        self.assertIn("Your Rights to Use Brand Assets", sections)
        self.assertIn("No Modification", sections)
        self.assertIn("No Confusingly Similar Marks", sections)
        self.assertIn("1. Approval", sections)
        self.assertIn("1.1 Request Process", sections)
        self.assertIn("1.2 Review", sections)
        self.assertIn("1.2 Review - Item 1", sections)
        self.assertIn("1.2 Review - Item 2", sections)
        self.assertIn("General Provisions", sections)

        by_section = {clause["section"]: clause for clause in clauses}
        self.assertEqual(
            by_section["No Modification"]["parent_section"],
            "Requirements",
        )
        self.assertEqual(
            by_section["No Confusingly Similar Marks"]["parent_section"],
            "Requirements",
        )
        self.assertEqual(
            by_section["1.1 Request Process"]["parent_section"],
            "1. Approval",
        )
        self.assertEqual(
            by_section["1.2 Review - Item 1"]["parent_section"],
            "1.2 Review",
        )
        self.assertIn(
            "Do not alter the supplied mark.",
            by_section["No Modification"]["text"],
        )
        self.assertIn(
            "- Include all required notices.",
            by_section["1.2 Review - Item 2"]["text"],
        )

    def test_markdown_heading_hierarchy_and_paragraphs_remain_supported(self):
        source = """# Agreement
Introductory paragraph.
## Liability
The provider limits its liability.
### Exceptions
The limit does not apply to fraud.
"""

        clauses = parse_markdown_to_clauses(source)

        self.assertEqual(
            clauses,
            [
                {
                    "section": "Agreement",
                    "parent_section": None,
                    "text": "Introductory paragraph.",
                },
                {
                    "section": "Liability",
                    "parent_section": "Agreement",
                    "text": "The provider limits its liability.",
                },
                {
                    "section": "Exceptions",
                    "parent_section": "Liability",
                    "text": "The limit does not apply to fraud.",
                },
            ],
        )


if __name__ == "__main__":
    unittest.main()

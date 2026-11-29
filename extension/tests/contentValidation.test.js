import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_DOCUMENT_LENGTH,
  validateLegalContent,
  validatePastedDocument,
} from "../contentValidation.js";
import {
  getSiteAdapter,
  isAllowedCandidateUrl,
  isSafeHttpUrl,
  rankLegalLinks,
} from "../siteAdapters.js";
import { extractLegalDocument } from "../extraction.js";

const termsText = `
Terms of Service
1. Agreement. This agreement governs your use of the service.
2. Termination. We may terminate an account for a material breach.
3. Limitation of liability. Our liability is limited by applicable law.
4. Governing law. Disputes are subject to arbitration.
${"These terms describe the rights and obligations of the parties. ".repeat(5)}
`;

test("validates structured legal content and rejects ordinary page copy", () => {
  const accepted = validateLegalContent({
    title: "Terms of Service",
    text: termsText,
    headings: ["Agreement", "Termination", "Governing law"],
    semanticArea: true,
  });
  assert.equal(accepted.valid, true);

  const rejected = validateLegalContent({
    title: "Travel blog",
    text: "Welcome to our travel blog. " + "Photos and stories. ".repeat(30),
  });
  assert.equal(rejected.valid, false);
  assert.equal(rejected.reason, "legal_signals_insufficient");
});

test("rejects oversized content instead of silently truncating it", () => {
  const result = validateLegalContent({
    title: "Terms of Service",
    text: "Agreement ".repeat(Math.ceil(MAX_DOCUMENT_LENGTH / 10) + 2),
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "document_too_large");
});

test("validates manually pasted Terms and rejects empty paste", () => {
  assert.equal(
    validatePastedDocument(termsText, "Netflix Terms of Use (pasted)").valid,
    true
  );
  assert.equal(validatePastedDocument("", "Pasted Terms").valid, false);
});

test("selects the Netflix restriction and Crunchyroll adapter by host", () => {
  assert.equal(
    getSiteAdapter("https://help.netflix.com/legal/termsofuse").restricted,
    true
  );
  assert.equal(
    getSiteAdapter("https://www.crunchyroll.com/tos/").id,
    "crunchyroll"
  );
  assert.equal(getSiteAdapter("https://example.org/terms").id, "generic");
});

test("requires manual paste for Netflix without invoking page extraction", async () => {
  const result = await extractLegalDocument({
    tabId: 1,
    pageUrl: "https://help.netflix.com/legal/termsofuse",
  });
  assert.equal(result.status, "manual_required");
  assert.equal(result.diagnostics.attempts.length, 0);
  assert.match(result.diagnostics.notes[0], /AI\/ML use/);
});

test("discovers same-site Terms links and excludes privacy or unsafe links", () => {
  const baseUrl = "https://example.org/";
  const adapter = getSiteAdapter(baseUrl);
  const links = rankLegalLinks(
    [
      { text: "Terms of Service", href: "/legal/terms-of-service" },
      { text: "Privacy Policy", href: "/privacy" },
      { text: "Terms", href: "http://example.org/legal/terms" },
      { text: "Terms", href: "/terms?access_token=secret" },
      { text: "Terms", href: "http://127.0.0.1/terms" },
      { text: "Terms", href: "https://unrelated.example/terms" },
    ],
    baseUrl,
    adapter
  );

  assert.equal(links.length, 1);
  assert.equal(links[0].url, "https://example.org/legal/terms-of-service");
});

test("rejects private-network and credential-bearing URLs", () => {
  assert.equal(isSafeHttpUrl("http://127.0.0.1/terms"), false);
  assert.equal(isSafeHttpUrl("http://192.168.1.5/terms"), false);
  assert.equal(isSafeHttpUrl("http://[::1]/terms"), false);
  assert.equal(isSafeHttpUrl("https://user:pass@example.org/terms"), false);
  assert.equal(isSafeHttpUrl("https://example.org/terms"), true);
  assert.equal(
    isAllowedCandidateUrl(
      "https://other.example/terms",
      "https://example.org/",
      getSiteAdapter("https://example.org/")
    ),
    false
  );
});

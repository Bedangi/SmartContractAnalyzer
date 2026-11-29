export const MIN_DOCUMENT_LENGTH = 150;
export const MAX_DOCUMENT_LENGTH = 500_000;

const LEGAL_TITLE_PATTERN =
  /\b(terms(?:\s+and\s+conditions|\s+of\s+(?:service|use))?|user\s+agreement|subscriber\s+agreement|service\s+agreement|legal\s+terms)\b/i;

const LEGAL_SIGNAL_PATTERNS = [
  /\b(arbitration|arbitral)\b/i,
  /\b(limitation|limit(?:ed|ing)?)\s+of\s+liability\b/i,
  /\b(governing|applicable)\s+law\b/i,
  /\b(indemnif(?:y|ication))\b/i,
  /\b(terminate|termination)\b/i,
  /\b(dispute\s+resolution)\b/i,
  /\b(warrant(?:y|ies)|disclaim(?:s|er|ed)?)\b/i,
  /\b(license|licence|intellectual\s+property)\b/i,
  /\b(agreement|contract|obligation|parties)\b/i,
  /\b(subscription|renewal|payment\s+terms)\b/i,
];

const BOILERPLATE_SELECTORS =
  "nav, footer, aside, form, script, style, noscript, [role='navigation'], " +
  "[role='dialog'], [aria-modal='true'], [class*='cookie' i], " +
  "[id*='cookie' i], [class*='consent' i], [id*='consent' i]";

export function normalizeLegalText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractStructuredContent(root) {
  if (!root) return { text: "", headings: [] };

  const content = root.cloneNode(true);
  content.querySelectorAll(BOILERPLATE_SELECTORS).forEach((element) => {
    element.remove();
  });

  const text = normalizeLegalText(content.innerText || content.textContent);
  const headings = [...content.querySelectorAll("h1, h2, h3, h4, h5, h6")]
    .map((heading) => normalizeLegalText(heading.innerText || heading.textContent))
    .filter(Boolean)
    .slice(0, 100);

  return { text, headings };
}

export function validateLegalContent(candidate = {}) {
  const text = normalizeLegalText(candidate.text);
  const title = normalizeLegalText(candidate.title);
  const headings = Array.isArray(candidate.headings)
    ? candidate.headings.map(normalizeLegalText).filter(Boolean)
    : [];
  const length = text.length;

  if (length > MAX_DOCUMENT_LENGTH) {
    return {
      valid: false,
      score: 0,
      reason: "document_too_large",
      length,
      legalSignals: [],
    };
  }

  if (length < MIN_DOCUMENT_LENGTH) {
    return {
      valid: false,
      score: 0,
      reason: "document_too_short",
      length,
      legalSignals: [],
    };
  }

  const titleHasLegalSignal = LEGAL_TITLE_PATTERN.test(title);
  const legalSignals = LEGAL_SIGNAL_PATTERNS
    .filter((pattern) => pattern.test(text))
    .map((pattern) => pattern.source);
  const sectionStructure =
    headings.length >= 3 || /^\s*(?:\d+(?:\.\d+)*[.)]|\([a-z0-9]+\))\s+/im.test(text);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const semanticArea = candidate.semanticArea === true;
  const navTextLength = Number(candidate.navTextLength) || 0;
  const navRatio = navTextLength / Math.max(length, 1);
  let score = 0;

  if (titleHasLegalSignal) score += 22;
  score += Math.min(legalSignals.length, 4) * 11;
  if (sectionStructure) score += 15;
  if (wordCount >= 100) score += 12;
  if (semanticArea) score += 5;

  if (navRatio > 0.55) {
    return {
      valid: false,
      score,
      reason: "navigation_dominated",
      length,
      legalSignals,
    };
  }

  const sufficientLegalSignals = titleHasLegalSignal
    ? legalSignals.length >= 1
    : legalSignals.length >= 2;

  return {
    valid: score >= 42 && sufficientLegalSignals,
    score,
    reason:
      score >= 42 && sufficientLegalSignals
        ? "legal_content_validated"
        : "legal_signals_insufficient",
    length,
    legalSignals,
  };
}

export function validatePastedDocument(text, title = "Pasted Terms") {
  const normalizedText = normalizeLegalText(text);
  if (normalizedText.length > MAX_DOCUMENT_LENGTH) {
    return {
      valid: false,
      reason: "Pasted text exceeds 500,000 characters.",
    };
  }

  const validation = validateLegalContent({
    title,
    text: normalizedText,
  });
  return {
    valid: validation.valid,
    reason: validation.valid
      ? ""
      : "The pasted text is too short or does not contain enough legal-document indicators.",
    text: normalizedText,
    validation,
  };
}

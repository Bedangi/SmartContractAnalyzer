import { Readability } from "./vendor/readability/Readability.js";
import {
  MAX_DOCUMENT_LENGTH,
  extractStructuredContent,
  normalizeLegalText,
  validateLegalContent,
} from "./contentValidation.js";
import {
  getSiteAdapter,
  isAllowedCandidateUrl,
  isSafeHttpUrl,
  rankLegalLinks,
} from "./siteAdapters.js";

const LEGACY_WAIT_MS = 15_000;
const DYNAMIC_WAIT_MS = 8_000;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PDF_PAGES = 500;

let pdfjsLibPromise;

async function getPdfjsLib() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import("./vendor/pdfjs/pdf.mjs").then((pdfjsLib) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL(
        "vendor/pdfjs/pdf.worker.mjs"
      );
      return pdfjsLib;
    });
  }
  return pdfjsLibPromise;
}

function attempt(strategy, result, validation) {
  return {
    strategy,
    status: validation?.valid ? "accepted" : "rejected",
    characters: result?.text?.length || 0,
    reason: validation?.reason || "no_content",
  };
}

async function executeInPage(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args,
  });
  return results?.[0]?.result || null;
}

function validateCandidate(candidate, strategy, diagnostics) {
  const text = normalizeLegalText(candidate?.text);
  const normalized = { ...candidate, text };
  const validation = validateLegalContent(normalized);
  diagnostics.attempts.push(attempt(strategy, normalized, validation));
  if (!validation.valid) return null;

  return {
    status: "success",
    strategy,
    title: normalized.title || "Legal Document",
    sourceUrl: normalized.url || normalized.sourceUrl,
    text,
    validation,
    diagnostics,
  };
}

function isCurrentPageResultAllowed(resultUrl, pageUrl, adapter) {
  if (!isSafeHttpUrl(resultUrl) || !isSafeHttpUrl(pageUrl)) return false;
  const resultHost = new URL(resultUrl).hostname;
  const pageHost = new URL(pageUrl).hostname;
  const allowedHosts = adapter?.officialHosts || [pageHost];
  return resultHost === pageHost && allowedHosts.includes(resultHost);
}

function extractLegacyDom(tabId) {
  return executeInPage(
    tabId,
    async (timeoutMs) => {
      const visibleText = (element) => {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return "";
        return element.innerText?.trim() || "";
      };

      const extractPage = () => {
        const candidates = [
          ...document.querySelectorAll("main, article, [role='main']"),
        ];
        let bestText = "";
        let bestElement = null;

        for (const element of candidates) {
          const text = visibleText(element);
          if (text.length > bestText.length) {
            bestText = text;
            bestElement = element;
          }
        }

        if (candidates.length === 0) {
          bestElement = document.body;
          bestText = visibleText(document.body);
        }

        return {
          title: document.title,
          url: location.href,
          text: bestText,
          navTextLength: [
            ...document.querySelectorAll("nav, [role='navigation']"),
          ]
            .map((element) => element.innerText || "")
            .join(" ").length,
          headings: bestElement
            ? [...bestElement.querySelectorAll("h1, h2, h3, h4, h5, h6")]
                .map((heading) => heading.innerText?.trim() || "")
                .filter(Boolean)
            : [],
          semanticArea: Boolean(bestElement && bestElement !== document.body),
        };
      };

      const deadline = Date.now() + timeoutMs;
      do {
        const page = extractPage();
        if (page.text.length >= 500 || Date.now() >= deadline) return page;
        await new Promise((resolve) => setTimeout(resolve, 250));
      } while (true);
    },
    [LEGACY_WAIT_MS]
  );
}

function extractAdapterDom(tabId, selectors) {
  return executeInPage(
    tabId,
    (candidateSelectors) => {
      const visible = (element) => {
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden";
      };
      const matches = candidateSelectors.flatMap((selector) => {
        try {
          return [...document.querySelectorAll(selector)];
        } catch {
          return [];
        }
      });
      let best = null;
      let bestText = "";

      for (const element of matches) {
        if (!visible(element)) continue;
        const text = element.innerText?.trim() || "";
        if (text.length > bestText.length) {
          best = element;
          bestText = text;
        }
      }

      return {
        title: document.title,
        url: location.href,
        text: bestText,
        navTextLength: [
          ...document.querySelectorAll("nav, [role='navigation']"),
        ]
          .map((element) => element.innerText || "")
          .join(" ").length,
        headings: best
          ? [...best.querySelectorAll("h1, h2, h3, h4, h5, h6")]
              .map((heading) => heading.innerText?.trim() || "")
              .filter(Boolean)
          : [],
        semanticArea: Boolean(best),
      };
    },
    [selectors]
  );
}

function inspectCurrentPage(tabId) {
  return executeInPage(tabId, () => {
    const isVisible = (element) => {
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const selectors = [
      "main",
      "article",
      "[role='main']",
      "#main-content",
      "#content",
      ".legal-content",
      ".terms-content",
      ".tos-content",
    ];
    const roots = selectors.flatMap((selector) => {
      try {
        return [...document.querySelectorAll(selector)];
      } catch {
        return [];
      }
    });
    const uniqueRoots = [...new Set(roots)].filter(isVisible);
    const toText = (element) => {
      const clone = element.cloneNode(true);
      clone
        .querySelectorAll(
          "nav, footer, aside, form, script, style, noscript, " +
            "[role='navigation'], [role='dialog'], [aria-modal='true'], " +
            "[class*='cookie' i], [id*='cookie' i], [class*='consent' i], [id*='consent' i]"
        )
        .forEach((node) => node.remove());
      return (clone.innerText || clone.textContent || "").trim();
    };

    let root = uniqueRoots
      .map((element) => ({ element, text: toText(element) }))
      .sort((a, b) => b.text.length - a.text.length)[0];
    if (!root) root = { element: document.body, text: toText(document.body) };

    const links = [...document.querySelectorAll("a[href]")]
      .slice(0, 1000)
      .map((link) => ({
        text: link.innerText?.trim() || "",
        ariaLabel: link.getAttribute("aria-label") || "",
        href: link.href,
      }));
    const navText = [...document.querySelectorAll("nav, [role='navigation']")]
      .map((element) => element.innerText || "")
      .join(" ");

    return {
      title: document.title,
      url: location.href,
      text: root.text,
      html: root.element?.innerHTML?.slice(0, 2_000_000) || "",
      headings: root.element
        ? [...root.element.querySelectorAll("h1, h2, h3, h4, h5, h6")]
            .map((heading) => heading.innerText?.trim() || "")
            .filter(Boolean)
            .slice(0, 100)
        : [],
      links,
      navTextLength: navText.length,
      semanticArea: root.element !== document.body,
      description:
        document.querySelector("meta[name='description']")?.content || "",
    };
  });
}

function extractDynamicDom(tabId) {
  return executeInPage(
    tabId,
    async (timeoutMs) => {
      const originalScrollY = window.scrollY;
      const endAt = Date.now() + timeoutMs;
      const selectText = () => {
        const roots = [
          ...document.querySelectorAll(
            "main, article, [role='main'], #main-content, .legal-content"
          ),
        ];
        let best = "";
        let bestElement = null;
        for (const element of roots) {
          const style = getComputedStyle(element);
          const text =
            style.display === "none" || style.visibility === "hidden"
              ? ""
              : element.innerText?.trim() || "";
          if (text.length > best.length) {
            best = text;
            bestElement = element;
          }
        }
        return { best, bestElement };
      };

      try {
        let result;
        let scrollStep = 0;
        do {
          result = selectText();
          if (result.best.length >= 500 || Date.now() >= endAt) break;
          if (scrollStep < 4) {
            window.scrollTo(0, Math.min(
              document.documentElement.scrollHeight,
              (scrollStep + 1) * Math.max(window.innerHeight * 0.75, 1)
            ));
            scrollStep += 1;
          }
          await new Promise((resolve) => setTimeout(resolve, 300));
        } while (true);

        const element = result?.bestElement;
        return {
          title: document.title,
          url: location.href,
          text: result?.best || "",
          navTextLength: [
            ...document.querySelectorAll("nav, [role='navigation']"),
          ]
            .map((element) => element.innerText || "")
            .join(" ").length,
          headings: element
            ? [...element.querySelectorAll("h1, h2, h3, h4, h5, h6")]
                .map((heading) => heading.innerText?.trim() || "")
                .filter(Boolean)
            : [],
          semanticArea: Boolean(element),
        };
      } finally {
        window.scrollTo(0, originalScrollY);
      }
    },
    [DYNAMIC_WAIT_MS]
  );
}

function extractWithReadability(html, title) {
  if (!html || typeof DOMParser === "undefined") return null;
  const documentNode = new DOMParser().parseFromString(html, "text/html");
  const article = new Readability(documentNode, { charThreshold: 100 }).parse();
  if (!article?.textContent) return null;

  const contentNode = new DOMParser().parseFromString(
    article.content || "",
    "text/html"
  );
  return {
    title: article.title || title,
    text: contentNode.body?.innerText || contentNode.body?.textContent || "",
    headings: [...contentNode.querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .map((heading) => heading.innerText?.trim() || "")
      .filter(Boolean),
    semanticArea: true,
  };
}

async function readResponseLimited(response, maxBytes) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error("The linked document exceeds the safe download limit.");
  }

  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new Error("The linked document exceeds the safe download limit.");
    }
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("The linked document exceeds the safe download limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function extractPdfText(bytes) {
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error("The PDF exceeds the 25 MB download limit.");
  }

  const pdfjsLib = await getPdfjsLib();
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;

  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`The PDF exceeds the ${MAX_PDF_PAGES}-page limit.`);
    }

    const pages = [];
    let characterCount = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText =
        content.items
          .map((item) => `${item.str || ""}${item.hasEOL ? "\n" : " "}`)
          .join("");
      characterCount += pageText.length;
      if (characterCount > MAX_DOCUMENT_LENGTH) {
        throw new Error("The PDF text exceeds 500,000 characters.");
      }
      pages.push(pageText);
    }

    return {
      title: pdf.getMetadata
        ? (await pdf.getMetadata()).info?.Title || ""
        : "",
      text: pages.join("\n\n"),
      headings: [],
      semanticArea: true,
    };
  } finally {
    await pdf.destroy();
  }
}

async function fetchOfficialCandidate(candidate, baseUrl, adapter) {
  if (!isAllowedCandidateUrl(candidate.url, baseUrl, adapter)) {
    throw new Error("The candidate URL is outside the verified site.");
  }

  const response = await fetch(candidate.url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: {
      Accept: "text/html,application/pdf;q=0.9,*/*;q=0.1",
    },
  });
  if (!response.ok) {
    throw new Error(`The official document returned HTTP ${response.status}.`);
  }

  const contentType = response.headers.get("content-type") || "";
  const isPdf =
    candidate.isPdf ||
    /application\/pdf/i.test(contentType) ||
    /\.pdf(?:$|[?#])/i.test(candidate.url);
  const bytes = await readResponseLimited(
    response,
    isPdf ? MAX_PDF_BYTES : MAX_HTML_BYTES
  );

  if (isPdf) {
    const text = new TextDecoder().decode(bytes.subarray(0, 5));
    if (text !== "%PDF-") throw new Error("The linked file is not a valid PDF.");
    const pdfDocument = await extractPdfText(bytes);
    return {
      ...pdfDocument,
      title: pdfDocument.title || candidate.label,
      url: candidate.url,
    };
  }

  const html = new TextDecoder("utf-8").decode(bytes);
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const roots = [
    ...parsed.querySelectorAll(
      "main, article, [role='main'], #main-content, .legal-content, .terms-content"
    ),
  ];
  const root =
    roots.sort((a, b) => b.textContent.length - a.textContent.length)[0] ||
    parsed.body;
  const { text, headings } = extractStructuredContent(root);

  return {
    title: parsed.title || candidate.label,
    url: candidate.url,
    text,
    headings,
    html: root?.innerHTML || "",
    semanticArea: Boolean(root && root !== parsed.body),
  };
}

export async function extractLegalDocument({
  tabId,
  pageUrl,
  strategy = "auto",
}) {
  const adapter = getSiteAdapter(pageUrl);
  const diagnostics = {
    site: adapter.id,
    pageUrl,
    selectedStrategy: strategy === "auto" ? "automatic" : strategy,
    attempts: [],
    discoveredCandidates: [],
    notes: [],
  };

  if (adapter.restricted) {
    return {
      status: "manual_required",
      title: "Netflix Terms of Use",
      sourceUrl: adapter.termsUrl,
      diagnostics: {
        ...diagnostics,
        selectedStrategy: "manual paste required",
        notes: [
          "Netflix’s terms restrict automated scraping, data extraction, and AI/ML use. No page content was fetched or analyzed.",
        ],
      },
    };
  }

  if (!isSafeHttpUrl(pageUrl)) {
    return {
      status: "failure",
      diagnostics: {
        ...diagnostics,
        notes: ["This page URL is not a safe public HTTP(S) address."],
      },
    };
  }

  if (strategy === "existing_dom") {
    try {
      const legacy = await extractLegacyDom(tabId);
      if (!isCurrentPageResultAllowed(legacy?.url, pageUrl, adapter)) {
        diagnostics.attempts.push({
          strategy: "existing_dom",
          status: "failed",
          reason: "active_page_changed_to_an_unverified_host",
        });
        return { status: "failure", diagnostics };
      }
      const accepted = validateCandidate(legacy, "existing_dom", diagnostics);
      if (accepted) return accepted;
    } catch (error) {
      diagnostics.attempts.push({
        strategy: "existing_dom",
        status: "failed",
        reason: error.message,
      });
    }

    diagnostics.notes.push(
      "The existing DOM extractor did not produce validated legal text."
    );
    return { status: "failure", diagnostics };
  }

  const acceptCurrentResult = (result, strategyName) => {
    if (!result) return null;
    if (!isCurrentPageResultAllowed(result.url, pageUrl, adapter)) {
      diagnostics.attempts.push({
        strategy: strategyName,
        status: "failed",
        reason: "active_page_changed_to_an_unverified_host",
      });
      return null;
    }

    return validateCandidate(
      {
        ...result,
        navTextLength: result.navTextLength || 0,
      },
      strategyName,
      diagnostics
    );
  };

  try {
    const legacy = await extractLegacyDom(tabId);
    if (!legacy) {
      diagnostics.attempts.push({
        strategy: "existing_dom",
        status: "failed",
        reason: "page_script_unavailable",
      });
    } else {
      const accepted = acceptCurrentResult(legacy, "existing_dom");
      if (accepted) return accepted;
    }
  } catch (error) {
    diagnostics.attempts.push({
      strategy: "existing_dom",
      status: "failed",
      reason: error.message,
    });
  }

  if (adapter.selectors?.length) {
    try {
      const siteResult = await extractAdapterDom(tabId, adapter.selectors);
      const accepted = acceptCurrentResult(
        siteResult,
        `${adapter.id}_adapter`
      );
      if (accepted) return accepted;
    } catch (error) {
      diagnostics.attempts.push({
        strategy: `${adapter.id}_adapter`,
        status: "failed",
        reason: error.message,
      });
    }
  }

  try {
    const dynamic = await extractDynamicDom(tabId);
    const accepted = acceptCurrentResult(dynamic, "dynamic_dom");
    if (accepted) return accepted;
  } catch (error) {
    diagnostics.attempts.push({
      strategy: "dynamic_dom",
      status: "failed",
      reason: error.message,
    });
  }

  let snapshot = null;
  try {
    snapshot = await inspectCurrentPage(tabId);
  } catch (error) {
    diagnostics.attempts.push({
      strategy: "page_inspection",
      status: "failed",
      reason: error.message,
    });
  }

  if (snapshot) {
    const accepted = acceptCurrentResult(snapshot, "browser_dom");
    if (accepted) return accepted;

    try {
      const readable = extractWithReadability(snapshot.html, snapshot.title);
      if (readable) {
        const readableResult = acceptCurrentResult(
          {
            ...readable,
            url: snapshot.url,
            navTextLength: snapshot.navTextLength,
          },
          "readability"
        );
        if (readableResult) return readableResult;
      }
    } catch (error) {
      diagnostics.attempts.push({
        strategy: "readability",
        status: "failed",
        reason: error.message,
      });
    }
  }

  if (
    snapshot?.links &&
    isCurrentPageResultAllowed(snapshot.url, pageUrl, adapter)
  ) {
    const candidates = rankLegalLinks(snapshot.links, pageUrl, adapter);
    diagnostics.discoveredCandidates = candidates.map(({ url, label }) => ({
      url,
      label,
    }));

    for (const candidate of candidates) {
      try {
        const result = await fetchOfficialCandidate(candidate, pageUrl, adapter);
        const readability = result.html
          ? extractWithReadability(result.html, result.title)
          : null;
        const resultCandidates = [
          [`official_${candidate.isPdf ? "pdf" : "html"}`, result],
          ...(readability
            ? [["official_readability", { ...readability, url: result.url }]]
            : []),
        ];

        for (const [strategy, candidateResult] of resultCandidates) {
          const accepted = validateCandidate(
            candidateResult,
            strategy,
            diagnostics
          );
          if (accepted) return accepted;
        }
      } catch (error) {
        diagnostics.attempts.push({
          strategy: candidate.isPdf ? "official_pdf" : "official_html",
          status: "failed",
          reason: error.message,
        });
      }
    }
  } else if (snapshot) {
    diagnostics.attempts.push({
      strategy: "discovery",
      status: "failed",
      reason: "active_page_changed_to_an_unverified_host",
    });
  }

  if (!diagnostics.attempts.length) {
    diagnostics.attempts.push({
      strategy: "discovery",
      status: "failed",
      reason: "no_legal_document_found",
    });
  }
  diagnostics.notes.push(
    "No validated Terms document was found. The page may be blocked, require sign-in, or contain no extractable text."
  );
  return { status: "failure", diagnostics };
}

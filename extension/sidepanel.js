import { currentContract } from "./contractData.js";
import { extractLegalDocument } from "./extraction.js";
import { getSiteAdapter } from "./siteAdapters.js";
import { validatePastedDocument } from "./contentValidation.js";

// --------------------------------------------------
// 0. ELEMENTS + CONFIG
// --------------------------------------------------

const statusElement = document.getElementById("status");
const titleElement = document.getElementById("page-title");
const summaryContent = document.getElementById("summary-content");
const riskCounts = document.getElementById("risk-counts");
const riskContent = document.getElementById("risk-content");
const categoryCounts = document.getElementById("category-counts");
const classificationContent = document.getElementById("classification-content");
const clauseCountElement = document.getElementById("clause-count");
const highRiskCountElement = document.getElementById("high-risk-count");
const serviceCountElement = document.getElementById("service-count");
const analyzeButton = document.getElementById("analyze-button");
const documentRiskElement = document.getElementById("document-risk");
const projectAnalysisLinkElement = document.getElementById(
  "project-analysis-link"
);
const manualPastePanel = document.getElementById("manual-paste-panel");
const manualPasteNotice = document.getElementById("manual-paste-notice");
const manualTermsInput = document.getElementById("manual-terms-input");
const analyzePastedButton = document.getElementById("analyze-pasted-button");
const recommendationsContent = document.getElementById(
  "recommendations-content"
);
let clauseSummaries = [];
let currentSourceUrl = null;

// Backend API
const API_BASE = "http://127.0.0.1:8000";
const PROJECT_APP_URL = "http://localhost:3000";

let isAnalyzing = false;

// --------------------------------------------------
// 1. API HELPER
// --------------------------------------------------

async function callAPI(path, documentData) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(documentData),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`${path} failed (${response.status}): ${details}`);
  }

  return response.json();
}

async function getSavedAnalysis(sourceUrl) {
  const query = new URLSearchParams({ source_url: sourceUrl });
  const response = await fetch(
    `${API_BASE}/api/analysis/site?${query.toString()}`
  );

  if (!response.ok) {
    const details = await response.text();
    throw new Error(
      `/api/analysis/site failed (${response.status}): ${details}`
    );
  }

  return response.json();
}

async function getDomainRecommendations(sourceUrl) {
  const query = new URLSearchParams({ source_url: sourceUrl });
  const response = await fetch(
    `${API_BASE}/api/analysis/recommendations?${query.toString()}`
  );

  if (!response.ok) {
    const details = await response.text();
    throw new Error(
      `/api/analysis/recommendations failed (${response.status}): ${details}`
    );
  }

  return response.json();
}

// --------------------------------------------------
// 2. DOM HELPERS
// --------------------------------------------------
function attachReadMoreToggle(button, elements) {
  const targets = Array.isArray(elements) ? elements : [elements];

  const updateVisibility = () => {
    // If any target is currently expanded, always keep "Read less" visible
    if (targets.some((el) => el.classList.contains("expanded"))) {
      button.hidden = false;
      return;
    }

    // Check if any clamped element actually overflows its container
    const isTruncated = targets.some(
      (el) => el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1
    );
    button.hidden = !isTruncated;
  };

  // Hide by default until layout confirms overflow
  button.hidden = true;

  // Re-check automatically when tabs switch from hidden to visible or window resizes
  const observer = new ResizeObserver(updateVisibility);
  targets.forEach((el) => observer.observe(el));

  return updateVisibility;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

function setError(container, message) {
  container.replaceChildren(
    el("p", "empty-state", `Could not complete: ${message}`)
  );
}

function cleanDocumentTitle(title) {
  return String(title || "Legal Document")
    .replace(/\s*\(pasted(?:\s+terms?)?\)\s*$/i, "")
    .trim();
}

function setProjectAnalysisLink(sourceUrl) {
  if (!projectAnalysisLinkElement) return;
  if (!sourceUrl) {
    projectAnalysisLinkElement.removeAttribute("href");
    projectAnalysisLinkElement.hidden = true;
    return;
  }

  const projectUrl = new URL("/analysis/site", PROJECT_APP_URL);
  projectUrl.searchParams.set("source_url", sourceUrl);
  projectAnalysisLinkElement.href = projectUrl.toString();
  projectAnalysisLinkElement.hidden = false;
}

function showManualPaste({ message, sourceUrl, title, termsUrl } = {}) {
  if (!manualPastePanel) return;
  manualPastePanel.hidden = false;
  manualPastePanel.dataset.sourceUrl = sourceUrl || "";
  manualPastePanel.dataset.title = title || "Pasted Terms";
  if (manualPasteNotice) {
    manualPasteNotice.textContent =
      message || "You can paste the Terms text here to analyze it.";
  }

  const officialLink = manualPastePanel.querySelector(".official-terms-link");
  if (officialLink) {
    if (termsUrl) {
      officialLink.href = termsUrl;
      officialLink.hidden = false;
    } else {
      officialLink.removeAttribute("href");
      officialLink.hidden = true;
    }
  }
}

async function segmentAndAnalyzeText({ title, sourceUrl, text }) {
  const documentData = {
    document_id: `EXT_${Date.now()}`,
    title: cleanDocumentTitle(title),
    source_url: sourceUrl,
    text,
  };
  if (titleElement) titleElement.textContent = documentData.title;
  const segmentationRequest = {
    document_id: documentData.document_id,
    title: documentData.title,
    text: documentData.text,
  };

  statusElement.textContent = "Sending document for segmentation...";
  const segmentedDocument = await callAPI(
    "/api/segmentation/analyze",
    segmentationRequest
  );
  const clauses = segmentedDocument.clauses || [];
  if (!clauses.length) {
    throw new Error("Segmentation returned no clauses.");
  }

  const analysisDocument = {
    ...documentData,
    ...segmentedDocument,
    source_url: documentData.source_url,
    clauses,
  };
  clauseCountElement.textContent = clauses.length;
  statusElement.textContent = `Segmented into ${clauses.length} clauses. Starting analysis...`;
  await runAnalysis(analysisDocument);
}

function resetResults() {
  currentSourceUrl = null;
  summaryContent.className = "empty-state";
  summaryContent.replaceChildren(
    document.createTextNode("Your contract summary will appear here.")
  );
  riskCounts.replaceChildren();
  riskContent.replaceChildren(
    el("p", "empty-state", "Risk findings will appear here.")
  );
  categoryCounts.replaceChildren();
  classificationContent.replaceChildren(
    el("p", "empty-state", "Classification results will appear here.")
  );
  clauseCountElement.textContent = "—";
  highRiskCountElement.textContent = "—";
  serviceCountElement.textContent = "0/3";
  if (documentRiskElement) {
    documentRiskElement.replaceChildren();
    documentRiskElement.hidden = true;
  }
  recommendationsContent?.replaceChildren(
    el("p", "empty-state", "Analyze a website to see domain recommendations.")
  );
}

// --------------------------------------------------
// 3. TABS
// --------------------------------------------------

function initTabs() {
  const tabs = document.querySelectorAll(".tab");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      document
        .querySelectorAll(".tab-panel")
        .forEach((p) => p.classList.remove("active"));

      tab.classList.add("active");
      document
        .getElementById(`${tab.dataset.tab}-panel`)
        ?.classList.add("active");
    });
  });
}

// --------------------------------------------------
// 4. RENDERERS
// --------------------------------------------------

function renderSummary(data) {
  clauseSummaries = Array.isArray(data.clauses) ? data.clauses : [];

  summaryContent.classList.remove("empty-state");
  const summaryCard = el("div", "result-card");
  summaryCard.append(
    el("h4", null, "Overall Summary"),
    el("p", null, data.overall_summary || "No summary returned.")
  );
  summaryContent.replaceChildren(summaryCard);
}


function renderRiskDetails(clause, riskClass) {
  const details = el(
    "div",
    `risk-detail result-card ${riskClass || ""}`
  );

  // Helper to create a collapsed section.
  function createDisclosure(title) {
    const section = el("details", "risk-disclosure");
    const heading = el("summary", null, title);
    const content = el("div", "disclosure-content");

    section.append(heading, content);

    return { section, content };
  }

  // 1. Risk Details
  const riskSection = createDisclosure("Risk Details");

  const level = clause.risk_level || "Not provided";
  const score = Number(clause.risk_score ?? 0);

  const levelText = el("p");
  levelText.append(
    document.createTextNode("Overall risk level: "),
    el("strong", null, level)
  );

  const scoreText = el("p");
  scoreText.append(
    document.createTextNode("Overall risk score: "),
    el("strong", null, `${score.toFixed(2)} / 9.5`)
  );

  riskSection.content.append(levelText, scoreText);

  details.appendChild(riskSection.section);

  // 2. Category Probabilities
  
  // 2. Category Probabilities
  const probabilities = clause.all_probabilities;

  if (
    probabilities &&
    typeof probabilities === "object" &&
    !Array.isArray(probabilities)
  ) {
    const probabilitySection = createDisclosure(
      "Category Probabilities"
    );

    const topFour = Object.entries(probabilities)
      .map(([category, value]) => ({
        category,
        probability: Number(value)
      }))
      .filter(({ probability }) => Number.isFinite(probability))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 4);

    topFour.forEach(({ category, probability }) => {
      const percentage = Math.max(
        0,
        Math.min(100, probability * 100)
      );

      const row = el("div", "probability-row");
      const label = el("div", "probability-label");

      label.append(
        el("span", null, category),
        el("span", null, `${percentage.toFixed(1)}%`)
      );

      const track = el("div", "probability-track");
      const bar = el("div", "probability-bar");

      bar.style.width = `${percentage}%`;

      track.appendChild(bar);
      row.append(label, track);

      probabilitySection.content.appendChild(row);
    });

    details.appendChild(probabilitySection.section);
  }


  // 3. Triggered Red Flags
  const redFlags = Array.isArray(clause.red_flags)
    ? clause.red_flags
    : [];

  const flagSection = createDisclosure(
    `Triggered Red Flags (${redFlags.length})`
  );

  if (redFlags.length === 0) {
    flagSection.content.appendChild(
      el(
        "p",
        "empty-state",
        clause.flag
          ? "One or more categories crossed their configured thresholds."
          : "No categories crossed their configured thresholds."
      )
    );
  } else {
    redFlags.forEach((flag) => {
      const flagCard = el("div", "red-flag-detail");

      flagCard.appendChild(
        el("p", null, flag.category || "Unknown category")
      );

      flagSection.content.appendChild(flagCard);
    });
  }

  details.appendChild(flagSection.section);

  // 4. Clause Summary
  const clauseSummary = clauseSummaries.find((item) => {
    if (item.id != null && clause.clause_id != null) {
      return String(item.id) === String(clause.clause_id);
    }

    return (
      item.section != null &&
      clause.section != null &&
      item.section === clause.section
    );
  });

  if (clauseSummary?.summary) {
    const summarySection = createDisclosure("Clause Summary");

    summarySection.content.appendChild(
      el("p", null, clauseSummary.summary)
    );

    details.appendChild(summarySection.section);
  }

  return details;
}


function renderDocumentRisk(documentRisk) {
  if (!documentRiskElement) return;

  documentRiskElement.replaceChildren();

  if (
    !documentRisk ||
    !Number.isFinite(Number(documentRisk.score))
  ) {
    documentRiskElement.hidden = true;
    return;
  }

  const score = Math.max(
    0,
    Math.min(100, Number(documentRisk.score))
  );

  const level = documentRisk.level || "Unknown Risk";

  const levelClass = level.toLowerCase().includes("high")
    ? "high"
    : level.toLowerCase().includes("medium")
      ? "medium"
      : level.toLowerCase().includes("low")
        ? "low"
        : "unknown";

  const ring = el("div", `document-risk-ring ${levelClass}`);

  ring.style.setProperty(
    "--score-angle",
    `${score * 3.6}deg`
  );

  const ringInner = el("div", "document-risk-ring-inner");

  ringInner.append(
    el("strong", "document-risk-number", String(Math.round(score))),
    el("span", "document-risk-total", "/ 100")
  );

  ring.appendChild(ringInner);

  const levelLabel = el(
    "span",
    `document-risk-level ${levelClass}`,
    level
  );

  const flaggedLabel = el(
    "span",
    "document-risk-flagged",
    `${documentRisk.flagged_clauses ?? 0}/${documentRisk.total_clauses ?? 0} flagged`
  );

  documentRiskElement.append(
    ring,
    levelLabel,
    flaggedLabel
  );

  documentRiskElement.hidden = false;
}


function renderRisk(data) {
  renderDocumentRisk(data.document_risk);
  const ranked = data.ranked_clauses || {};

  const groups = [
    { label: "High Risk", key: "High Risk", cls: "risk-high" },
    { label: "Medium Risk", key: "Medium Risk", cls: "risk-medium" },
    { label: "Low Risk", key: "Low Risk", cls: "risk-low" },
  ];

  const lists = groups.map((g) =>
    Array.isArray(ranked[g.key]) ? ranked[g.key] : []
  );

  highRiskCountElement.textContent = lists[0].length;

  function renderRiskGroup(index) {
    const group = groups[index];
    const clauses = lists[index];
    riskContent.replaceChildren();
    riskContent.appendChild(
      el("h4", `risk-heading ${group.cls}`, group.label)
    );

    if (clauses.length === 0) {
      riskContent.appendChild(
        el("p", "empty-state", "No clauses in this category.")
      );
      return;
    }

    clauses.forEach((clause) => {
      const card = el("div", `result-card ${group.cls}`);

      card.appendChild(
        el("strong", null, clause.section || clause.clause_id || "Clause")
      );

      const clauseText = el(
        "p",
        "clause-preview",
        clause.text || clause.clause || "Clause text unavailable"
      );

      card.appendChild(clauseText);

      // Read more / Read less button.
      const readMoreButton = el(
        "button",
        "read-more-button",
        "Read more"
      );

      readMoreButton.type = "button";
      
      const syncReadMore = attachReadMoreToggle(readMoreButton, clauseText);
      
      readMoreButton.addEventListener("click", (event) => {
        event.stopPropagation();

        const expanded = clauseText.classList.toggle("expanded");

        readMoreButton.textContent = expanded
          ? "Read less"
          : "Read more";
        syncReadMore();
      });

      card.appendChild(readMoreButton);

      if (clause.reason) {
        card.appendChild(
          el("p", "reason", `Reason: ${clause.reason}`)
        );
      }

      card.style.cursor = "pointer";
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");

      card.setAttribute(
        "aria-label",
        `View risk details for ${
          clause.section || clause.clause_id || "this clause"
        }`
      );

      function toggleRiskDetails() {
        const previousDetails = riskContent.querySelector(".risk-detail");

        const wasThisClauseOpen =
          previousDetails?.previousElementSibling === card;

        previousDetails?.remove();

        if (wasThisClauseOpen) return;

        const riskDetails = renderRiskDetails(clause, group.cls);

        card.insertAdjacentElement("afterend", riskDetails);
      }

      card.addEventListener("click", (event) => {
        if (event.target.closest(".read-more-button")) return;
        toggleRiskDetails();
      });

      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          if (event.target !== card) return;

          event.preventDefault();
          toggleRiskDetails();
        }
      });

      riskContent.appendChild(card);

      
    });
  }

  const riskButtons = groups.map((group, index) => {
    const selected = index === 0;
    const button = el(
      "button",
      `risk-pill ${group.cls}${selected ? " selected" : ""}`
    );
    button.type = "button";
    button.setAttribute("aria-pressed", String(selected));
    button.append(
      el("span", null, `${group.label}: `),
      el("strong", "risk-count-number", String(lists[index].length))
    );
    button.addEventListener("click", () => {
      riskButtons.forEach((riskButton, buttonIndex) => {
        const isSelected = buttonIndex === index;
        riskButton.classList.toggle("selected", isSelected);
        riskButton.setAttribute("aria-pressed", String(isSelected));
      });
      renderRiskGroup(index);
    });
    return button;
  });

  riskCounts.replaceChildren(...riskButtons);
  renderRiskGroup(0);
}


function renderClassification(data) {
  const clauses = Array.isArray(data.clauses) ? data.clauses : [];

  const tally = new Map();
  clauses.forEach((c) => {
    const cat = c.category || "Uncategorized";
    tally.set(cat, (tally.get(cat) || 0) + 1);
  });

  categoryCounts.replaceChildren();
  classificationContent.replaceChildren();

  if (clauses.length === 0) {
    categoryCounts.replaceChildren();
    classificationContent.appendChild(
      el("p", "empty-state", "No classifications returned.")
    );
    return;
  }

  const categories = [...tally.keys()];
  let selectedCategory = categories[0];
  const filters = categories.map((category) => {
    const filter = el("button", "category-filter");
    const name = el("span", "category-filter-name", category);
    const count = el(
      "span",
      "category-filter-count",
      String(tally.get(category))
    );

    filter.type = "button";
    filter.setAttribute("aria-controls", "classification-content");
    filter.setAttribute("aria-pressed", String(category === selectedCategory));
    filter.append(name, count);

    return { category, filter };
  });

  function renderCategoryClauses() {
    const matchingClauses = clauses.filter(
      (clause) =>
        (clause.category || "Uncategorized") === selectedCategory
    );

    classificationContent.replaceChildren();
    matchingClauses.forEach((clause) => {
      const card = el("div", "result-card");
      const header = el("div", "classification-card-header");

      header.appendChild(
        el(
          "strong",
          "classification-category",
          clause.category || "Uncategorized"
        )
      );

      if (clause.confidence != null) {
        const confidenceValue = Number(clause.confidence);
        const confidence = Number.isFinite(confidenceValue)
          ? confidenceValue.toFixed(3)
          : String(clause.confidence);

        header.appendChild(
          el("span", "classification-confidence", `Confidence: ${confidence}`)
        );
      }

      card.appendChild(header);

      // Compact two-line clause preview.
      const clauseText = el(
        "p",
        "classification-clause-preview",
        clause.clause || clause.text || ""
      );

      card.appendChild(clauseText);

      // Reason appears below the clause.
      let reasonText = null;
      const reason = String(clause.reason || "").trim();
      const genericSvmReason =
        /^Classified by the local calibrated SVM model\.?$/i.test(reason);
      const hasSpecificReason =
        reason &&
        clause.classification_method !== "local_ml" &&
        !genericSvmReason;

      if (hasSpecificReason) {
        reasonText = el(
          "p",
          "classification-reason-preview",
          `Reason: ${reason}`
        );

        card.appendChild(reasonText);
      }

      // Read more / Read less button.
      const readMoreButton = el(
        "button",
        "read-more-button",
        "Read more"
      );

      readMoreButton.type = "button";
      
      const expandableTargets = reasonText
        ? [clauseText, reasonText]
        : [clauseText];
      const syncReadMore = attachReadMoreToggle(
        readMoreButton,
        expandableTargets
      );

      readMoreButton.addEventListener("click", () => {
        const expanded = clauseText.classList.toggle("expanded");

        if (reasonText) {
          reasonText.classList.toggle("expanded", expanded);
        }

        readMoreButton.textContent = expanded
          ? "Read less"
          : "Read more";
        syncReadMore();
      });

      card.appendChild(readMoreButton);

      classificationContent.appendChild(card);
    });
  }

  filters.forEach(({ category, filter }) => {
    filter.addEventListener("click", () => {
      selectedCategory = category;
      filters.forEach(({ category: filterCategory, filter: button }) => {
        const selected = filterCategory === selectedCategory;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      renderCategoryClauses();
    });
  });

  categoryCounts.replaceChildren(...filters.map(({ filter }) => filter));
  filters[0].filter.classList.add("selected");
  renderCategoryClauses();
}

function riskLevelClass(level) {
  const normalized = String(level || "").toLowerCase();
  if (normalized.includes("high")) return "high";
  if (normalized.includes("medium")) return "medium";
  if (normalized.includes("low")) return "low";
  return "unknown";
}

function renderRecommendationRow(result, { current, recommended }) {
  const row = el(
    "article",
    `recommendation-row${current ? " current" : ""}${
      recommended ? " recommended" : ""
    }`
  );
  const identity = el("div", "recommendation-identity");
  const name = String(result.title || result.website_name || "Website");
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const logo = el("span", "recommendation-logo", initial);
  const copy = el("div", "recommendation-copy");
  const titleLine = el("div", "recommendation-title-line");
  titleLine.appendChild(el("strong", null, name));
  if (current) titleLine.appendChild(el("span", "recommendation-current", "Current"));
  copy.append(
    titleLine,
    el("span", "recommendation-website", result.website_name || "")
  );
  identity.append(logo, copy);

  const score = result.score == null ? NaN : Number(result.score);
  const scoreClass = riskLevelClass(result.level);
  const scoreRing = el("div", `recommendation-score-ring ${scoreClass}`);
  if (Number.isFinite(score)) {
    scoreRing.style.setProperty(
      "--recommendation-angle",
      `${Math.max(0, Math.min(100, score)) * 3.6}deg`
    );
    const scoreInner = el("div", "recommendation-score-inner");
    scoreInner.append(
      el("strong", null, String(Math.round(score))),
      el("span", null, "/ 100")
    );
    scoreRing.appendChild(scoreInner);
  } else {
    scoreRing.appendChild(el("span", "recommendation-score-missing", "—"));
  }

  const metrics = el("div", "recommendation-metrics");
  metrics.append(
    scoreRing,
    el("strong", `recommendation-level ${scoreClass}`, result.level || "Unknown Risk")
  );

  row.append(identity, metrics);
  return row;
}

function renderRecommendations(data) {
  if (!data.found || !data.current) {
    recommendationsContent.replaceChildren(
      el("p", "empty-state", "Analyze and save this website before comparing recommendations.")
    );
    return;
  }

  const currentRow = renderRecommendationRow(data.current, {
    current: true,
    recommended:
      data.recommendation?.website_name === data.current.website_name,
  });

  recommendationsContent.replaceChildren();
  const comparisonCard = el("section", "recommendation-comparison");
  const comparisonHeader = el("div", "recommendation-comparison-header");
  comparisonHeader.append(
    el("strong", "recommendation-domain-badge", `Domain: ${data.domain}`),
    el("span", "recommendation-comparison-note", "Compared by overall document risk")
  );
  const list = el("div", "recommendation-list");
  list.appendChild(currentRow);
  (data.comparisons || []).forEach((comparison) => {
    const isRecommended =
      data.recommendation?.website_name === comparison.website_name;
    list.appendChild(
      renderRecommendationRow(comparison, {
        current: false,
        recommended: isRecommended,
      })
    );
  });
  comparisonCard.append(comparisonHeader, list);

  if (!data.comparisons?.length) {
    recommendationsContent.append(
      comparisonCard,
      el("p", "empty-state", "No other saved websites currently share this domain.")
    );
    return;
  }

  const recommendationName =
    data.recommendation?.title || data.recommendation?.website_name;
  if (!recommendationName) {
    recommendationsContent.append(
      comparisonCard,
      el("p", "empty-state", "No overall risk scores are available to compare.")
    );
    return;
  }

  const recommendationSummary = el("div", "recommendation-summary");
  recommendationSummary.append(
    el("span", "recommendation-summary-icon", "✓"),
    el("strong", null, "Recommendation"),
    el("p", null, recommendationName)
  );
  recommendationsContent.append(comparisonCard, recommendationSummary);
}

async function loadDomainRecommendations(sourceUrl) {
  if (!sourceUrl) {
    recommendationsContent?.replaceChildren(
      el("p", "empty-state", "Analyze a website to see domain recommendations.")
    );
    return;
  }

  try {
    const data = await getDomainRecommendations(sourceUrl);
    if (currentSourceUrl !== sourceUrl) return;
    renderRecommendations(data);
  } catch (error) {
    if (currentSourceUrl !== sourceUrl) return;
    console.error("Could not load domain recommendations:", error);
    setError(
      recommendationsContent,
      error.message || "Could not load domain recommendations."
    );
  }
}

function renderSavedAnalysis(savedAnalysis, sourceUrl) {
  const { summary_data, risk_data, classification_data } = savedAnalysis;

  if (!summary_data || !risk_data || !classification_data) {
    throw new Error("Saved analysis is incomplete.");
  }

  renderSummary(summary_data);
  renderRisk(risk_data);
  renderClassification(classification_data);

  const clauseCount = summary_data.clauses?.length || 0;
  clauseCountElement.textContent = String(clauseCount);
  serviceCountElement.textContent = "3/3";

  const hostname = new URL(sourceUrl).hostname;
  if (titleElement && summary_data.title) {
    titleElement.textContent = summary_data.title;
  }
  statusElement.textContent = `Loaded saved analysis for ${hostname}.`;
  currentSourceUrl = sourceUrl;
  setProjectAnalysisLink(sourceUrl);
  loadDomainRecommendations(sourceUrl);
}

// --------------------------------------------------
// 5. SUMMARY, RISK, AND CLASSIFICATION
// --------------------------------------------------

async function runAnalysis(documentData) {
  currentSourceUrl = documentData.source_url || null;
  setProjectAnalysisLink(null);
  const tasks = [
    {
      label: "Summary",
      path: "/api/summarizer/analyze",
      render: renderSummary,
      target: summaryContent,
    },
    {
      label: "Risk Analysis",
      path: "/api/risk/analyze",
      render: renderRisk,
      target: riskContent,
    },
    {
      label: "Clause Classification",
      path: "/api/classification/analyze",
      render: renderClassification,
      target: classificationContent,
    },
  ];

  // Run each API independently.
  const results = await Promise.allSettled(
    tasks.map((t) => callAPI(t.path, documentData))
  );

  let successCount = 0;

  results.forEach((result, i) => {
    const task = tasks[i];

    if (result.status === "rejected") {
      console.error(`${task.label} failed:`, result.reason);
      setError(task.target, result.reason?.message || String(result.reason));
      return;
    }

    console.log(`${task.label} response:`, result.value);

    try {
      task.render(result.value || {});
      successCount++;
    } catch (err) {
      console.error(`Rendering ${task.label} failed:`, err);
      setError(
        task.target,
        `Response received but could not be displayed (${err.message})`
      );
    }
  });

  serviceCountElement.textContent = `${successCount}/${tasks.length}`;
  statusElement.textContent = `Analysis finished: ${successCount} of ${tasks.length} services succeeded.`;
  
    // SAVE TO MONGODB ONLY IF ALL THREE APIs SUCCEEDED
    // --------------------------------------------------
    if (results.some(result => result.status === "rejected")) {
        console.warn("MongoDB save skipped: One or more analysis APIs failed.");
        return;
    }
    try {
        const summaryData = results[0].value;
        const riskData = results[1].value;
        const classificationResponse = results[2].value;
        const classificationData = Array.isArray(classificationResponse)
            ? classificationResponse
            : classificationResponse?.clauses;

        // Validate that all three APIs returned usable results.
        if (!summaryData ||!Array.isArray(summaryData.clauses) || !summaryData.overall_summary || !riskData || !Array.isArray(riskData.clauses) || !riskData.document_risk || !Array.isArray(classificationData)) {
            throw new Error("One or more analysis APIs returned incomplete data.");
        }

        const savePayload = {
            source_document: documentData,
            summary_data: summaryData,
            risk_data: riskData,
            classification_data: classificationData
        };
        const saveResult = await callAPI("/api/analysis/save", savePayload);
        if (!saveResult?.success) {
            throw new Error("Analysis was not saved to the database.");
        }
        console.log("MongoDB save successful:", saveResult);
        statusElement.textContent = "Analysis completed and saved successfully.";
        setProjectAnalysisLink(documentData.source_url);
        if (documentData.source_url) {
          await loadDomainRecommendations(documentData.source_url);
        }

    } catch (error) {
        console.error("MongoDB save failed:", error);
        statusElement.textContent = "Analysis completed, but saving to MongoDB failed.";

    }
}

// --------------------------------------------------
// 6. LOAD PRE-SEGMENTED CLAUSES FROM contractData.js
// --------------------------------------------------

async function analyzeStoredContract() {
  if (isAnalyzing) return;
  isAnalyzing = true;

  if (analyzeButton) {
    analyzeButton.disabled = true;
    analyzeButton.textContent = "Analyzing...";
  }

  try {
    if (!currentContract || !Array.isArray(currentContract.clauses)) {
      throw new Error(
        "Invalid contractData.js: expected currentContract.clauses."
      );
    }

    if (currentContract.clauses.length === 0) {
      throw new Error("No clauses found in contractData.js.");
    }

    // Normalize clause objects so downstream APIs receive text fields.
    const normalizedClauses = currentContract.clauses.map((clause, index) => {
      const text =
        typeof clause === "string" ? clause : clause.text ?? clause.clause ?? "";

      return {
        ...(typeof clause === "object" && clause !== null ? clause : {}),
        id: clause?.id ?? `C${index + 1}`,
        text: String(text),
      };
    });

    if (normalizedClauses.some((c) => !c.text.trim())) {
      throw new Error("At least one stored clause has no text.");
    }

    resetResults();

    if (titleElement) {
      titleElement.textContent = currentContract.title || "Legal Document";
    }
    clauseCountElement.textContent = normalizedClauses.length;
    statusElement.textContent = `Loaded ${normalizedClauses.length} clauses. Starting analysis...`;

    await runAnalysis({ ...currentContract, clauses: normalizedClauses });
  } catch (error) {
    console.error("Stored contract analysis error:", error);
    statusElement.textContent =
      error.message || "Could not analyze the contract.";
  } finally {
    isAnalyzing = false;

    if (analyzeButton) {
      analyzeButton.disabled = false;
      analyzeButton.textContent = "Analyze contract";
    }
  }
}

// --------------------------------------------------
// 7. WEBSITE EXTRACTION + SEGMENTATION
// --------------------------------------------------

async function extractPageText() {
  if (isAnalyzing) return;
  isAnalyzing = true;

  if (analyzeButton) {
    analyzeButton.disabled = true;
    analyzeButton.textContent = "Analyzing...";
  }

  resetResults();
  statusElement.textContent = "Extracting page text...";
  setProjectAnalysisLink(null);
  if (manualPastePanel) manualPastePanel.hidden = true;

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });

    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      throw new Error("Open a regular website before using the extension.");
    }

    if (titleElement) {
      titleElement.textContent = tab.title || "Legal Document";
    }

    const adapter = getSiteAdapter(tab.url);
    const siteIdentity =
      adapter.id === "generic"
        ? `${adapter.id}:${new URL(tab.url).hostname.toLowerCase()}`
        : adapter.id;
    if (manualPastePanel) {
      if (
        manualPastePanel.dataset.siteIdentity &&
        manualPastePanel.dataset.siteIdentity !== siteIdentity &&
        manualTermsInput
      ) {
        manualTermsInput.value = "";
      }
      manualPastePanel.dataset.siteIdentity = siteIdentity;
    }

    if (adapter.restricted) {
      const restriction = await extractLegalDocument({
        tabId: tab.id,
        pageUrl: tab.url,
      });
      if (titleElement) titleElement.textContent = restriction.title;
      showManualPaste({
        message:
          "Netflix’s Terms restrict automated scraping, data extraction, and AI/ML use. SmartContractAnalyzer will not fetch this page. Open the official Terms, and paste text only if you have permission to analyze it.",
        sourceUrl: adapter.termsUrl,
        title: "Netflix Terms of Use (pasted)",
        termsUrl: adapter.termsUrl,
      });
      statusElement.textContent =
        "Automated extraction is disabled for Netflix. Paste the Terms text to continue.";
      return;
    }

    statusElement.textContent = "Checking for saved site analysis...";
    const savedAnalysis = await getSavedAnalysis(tab.url);

    if (savedAnalysis.found) {
      renderSavedAnalysis(savedAnalysis, tab.url);
      return;
    }

    statusElement.textContent = "Trying legal-document extraction strategies...";
    const extraction = await extractLegalDocument({
      tabId: tab.id,
      pageUrl: tab.url,
    });

    if (extraction.status !== "success") {
      const candidate = extraction.diagnostics?.discoveredCandidates?.[0];
      showManualPaste({
        message:
          "No accessible Terms document passed validation. The page may be dynamic, blocked, or require sign-in. You can paste the Terms text instead.",
        sourceUrl: candidate?.url || tab.url,
        title: `${tab.title || "Legal Document"} (pasted Terms)`,
        termsUrl: candidate?.url,
      });
      statusElement.textContent =
        "No validated Terms document was found. Paste the Terms text to continue.";
      return;
    }

    if (titleElement) {
      titleElement.textContent = extraction.title || "Legal Document";
    }
    await segmentAndAnalyzeText({
      title: extraction.title,
      sourceUrl: extraction.sourceUrl || tab.url,
      text: extraction.text,
    });
  } catch (error) {
    console.error("Extraction/segmentation error:", error);
    statusElement.textContent = error.message || "An error occurred.";
    showManualPaste({
      message: "Automatic extraction failed. You can paste the Terms text instead.",
    });
  } finally {
    isAnalyzing = false;

    if (analyzeButton) {
      analyzeButton.disabled = false;
      analyzeButton.textContent = "Analyze contract";
    }
    if (analyzePastedButton) analyzePastedButton.disabled = false;
  }
}

async function analyzePastedTerms() {
  if (isAnalyzing) return;
  isAnalyzing = true;
  setProjectAnalysisLink(null);
  if (analyzeButton) analyzeButton.disabled = true;
  if (analyzePastedButton) analyzePastedButton.disabled = true;

  try {
    const validation = validatePastedDocument(
      manualTermsInput?.value || "",
      manualPastePanel?.dataset.title || "Pasted Terms"
    );
    if (!validation.valid) {
      throw new Error(validation.reason);
    }

    let activeTabUrl = "";
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      activeTabUrl = tab?.url || "";
    } catch (error) {
      console.warn("Could not read the active tab URL:", error);
    }

    const sourceUrl =
      manualPastePanel?.dataset.sourceUrl || activeTabUrl || undefined;
    await segmentAndAnalyzeText({
      title: manualPastePanel?.dataset.title || "Pasted Terms",
      sourceUrl,
      text: validation.text,
    });
  } catch (error) {
    console.error("Pasted Terms analysis error:", error);
    statusElement.textContent = error.message || "Could not analyze pasted text.";
  } finally {
    isAnalyzing = false;
    if (analyzeButton) {
      analyzeButton.disabled = false;
      analyzeButton.textContent = "Analyze contract";
    }
    if (analyzePastedButton) analyzePastedButton.disabled = false;
  }
}

// --------------------------------------------------
// 8. STARTUP
// --------------------------------------------------

// Analyze the active website and retain contractData.js for the stored-contract flow.

function initializeExtension() {
  initTabs();
  analyzeButton?.addEventListener("click", extractPageText);
  analyzePastedButton?.addEventListener("click", analyzePastedTerms);

  // Analyze the active site when the panel opens.
  extractPageText();
}

initializeExtension();
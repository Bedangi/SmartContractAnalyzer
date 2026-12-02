import { useState } from "react";
import { useNavigate } from "react-router-dom";

import AppLayout from "../../components/layout/AppLayout";
import { useAnalysis } from "../../context/AnalysisContext";
import { analyzeRisk } from "../../services/riskService";
import { runAnalysis } from "../../services/analysisService";
import { classifyDocument } from "../../services/classificationService";
import { apiRequest } from "../../services/api";

function getPublicWebsiteUrl(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a valid website URL.");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use a public HTTP or HTTPS website URL.");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const privateHostnameSuffixes = [
    ".localhost",
    ".local",
    ".internal",
    ".lan",
    ".corp",
    ".intranet",
    ".home.arpa",
    ".test",
    ".invalid",
  ];
  if (
    !hostname ||
    hostname === "localhost" ||
    privateHostnameSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
    hostname.includes(":")
  ) {
    throw new Error("Enter a public website URL, not a local network address.");
  }

  const octets = hostname.split(".");
  if (octets.length === 4 && octets.every((part) => /^\d+$/.test(part))) {
    const [first, second, third] = octets.map(Number);
    const isPrivateAddress =
      first === 0 ||
      first === 10 ||
      first === 127 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 100 && second >= 64 && second <= 127) ||
      (first === 192 && second === 0 && third <= 2) ||
      (first === 198 && (second === 18 || second === 19 || second === 51)) ||
      (first === 203 && second === 0 && third === 113) ||
      first >= 224;
    if (isPrivateAddress) {
      throw new Error("Enter a public website URL, not a local network address.");
    }
  }

  url.hash = "";
  return url.toString();
}

function documentIdFrom(savedAnalysis) {
  return (
    savedAnalysis?.summary_data?.document_id ||
    savedAnalysis?.risk_data?.document_id ||
    savedAnalysis?.classification_data?.document_id
  );
}

function AnalysisLauncher() {
  const navigate = useNavigate();
  const {
    setContract,
    setAnalysisResult,
    setRiskAnalysisResult,
    setClassificationResult,
  } = useAnalysis();
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function displaySavedAnalysis(savedAnalysis, sourceUrl) {
    const { summary_data, risk_data, classification_data } = savedAnalysis;
    const classificationClauses = Array.isArray(classification_data)
      ? classification_data
      : classification_data?.clauses;
    const documentId = documentIdFrom(savedAnalysis);

    if (
      !documentId ||
      !summary_data ||
      !Array.isArray(summary_data.clauses) ||
      !risk_data ||
      !Array.isArray(risk_data.clauses) ||
      !Array.isArray(classificationClauses)
    ) {
      throw new Error("The saved analysis is incomplete and cannot be displayed.");
    }

    setContract({
      document_id: documentId,
      title: summary_data.title || new URL(sourceUrl).hostname,
      source_url: sourceUrl,
      clauses: summary_data.clauses.map((clause) => ({
        ...clause,
        text: clause.original_text ?? clause.text ?? "",
      })),
    });
    setAnalysisResult(summary_data);
    setRiskAnalysisResult(risk_data);
    setClassificationResult(
      Array.isArray(classification_data)
        ? { clauses: classification_data }
        : classification_data
    );

    navigate(
      `/analysis/${encodeURIComponent(documentId)}?source_url=${encodeURIComponent(
        sourceUrl
      )}`
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;

    setLoading(true);
    setError("");
    setStatus("");

    try {
      const sourceUrl = getPublicWebsiteUrl(websiteUrl);
      setWebsiteUrl(sourceUrl);
      setStatus("Checking for a saved analysis...");

      const query = new URLSearchParams({ source_url: sourceUrl });
      const savedAnalysis = await apiRequest(
        `/api/analysis/site?${query.toString()}`
      );
      if (savedAnalysis.found) {
        displaySavedAnalysis(savedAnalysis, sourceUrl);
        return;
      }

      const parsedUrl = new URL(sourceUrl);
      const title = parsedUrl.hostname
        .replace(/^www\./i, "")
        .split(".")[0]
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
      const documentId = `WEB_${Date.now()}`;
      setStatus("Extracting and segmenting the website Terms...");

      const segmentedDocument = await apiRequest(
        "/api/segmentation/analyze",
        {
          method: "POST",
          body: JSON.stringify({
            document_id: documentId,
            title,
            source_url: sourceUrl,
          }),
        }
      );
      if (!Array.isArray(segmentedDocument.clauses) || !segmentedDocument.clauses.length) {
        throw new Error("Segmentation did not find any clauses on this website.");
      }

      const document = {
        ...segmentedDocument,
        document_id: documentId,
        title: segmentedDocument.title || title,
        source_url: sourceUrl,
        clauses: segmentedDocument.clauses,
      };
      setStatus("Running summary, risk, and classification services...");

      const [summaryData, riskData, classificationResponse] =
        await Promise.all([
          runAnalysis(document),
          analyzeRisk(document),
          classifyDocument(document),
        ]);
      const classificationClauses = Array.isArray(classificationResponse)
        ? classificationResponse
        : classificationResponse?.clauses;

      if (
        !summaryData?.overall_summary ||
        !Array.isArray(summaryData.clauses) ||
        !Array.isArray(riskData?.clauses) ||
        !riskData.document_risk ||
        !Array.isArray(classificationClauses)
      ) {
        throw new Error("An analysis service returned incomplete results.");
      }

      setStatus("Saving the completed analysis...");
      const saveResult = await apiRequest("/api/analysis/save", {
        method: "POST",
        body: JSON.stringify({
          source_document: document,
          summary_data: summaryData,
          risk_data: riskData,
          classification_data: classificationClauses,
        }),
      });
      if (!saveResult?.success) {
        throw new Error("The analysis completed but could not be saved.");
      }

      setContract(document);
      setAnalysisResult(summaryData);
      setRiskAnalysisResult(riskData);
      setClassificationResult({ clauses: classificationClauses });
      navigate(
        `/analysis/${encodeURIComponent(documentId)}?source_url=${encodeURIComponent(
          sourceUrl
        )}`
      );
    } catch (submitError) {
      console.error("Website analysis failed:", submitError);
      setError(submitError.message || "Could not analyze this website.");
      setStatus("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppLayout>
      <div className="flex min-h-[50vh] items-center justify-center">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-2xl space-y-5 rounded-2xl border border-outline-variant bg-white p-6 shadow-sm md:p-8"
        >
          <div>
            <h1 className="text-xl font-bold text-primary">Analyze a website</h1>
            <p className="mt-2 text-sm text-on-surface-variant">
              Provide a public Terms and Conditions URL. Saved analyses are reused;
              otherwise, the site is segmented, analyzed, and saved.
            </p>
          </div>

          <label className="block space-y-2 text-sm font-semibold text-on-surface">
            <span>Website URL</span>
            <input
              type="url"
              required
              value={websiteUrl}
              onChange={(event) => setWebsiteUrl(event.target.value)}
              placeholder="https://example.com/terms"
              autoComplete="url"
              className="w-full rounded-lg border border-outline-variant px-4 py-3 font-normal outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </label>

          {error && (
            <div
              className="rounded-lg bg-error-container p-4 text-sm text-on-error-container"
              role="alert"
            >
              {error}
            </div>
          )}

          {status && (
            <p className="text-sm text-on-surface-variant" role="status">
              {status}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-primary py-3 font-bold text-on-primary transition hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
          >
            {loading ? "Analyzing website..." : "Provide Link"}
          </button>
        </form>
      </div>
    </AppLayout>
  );
}

export default AnalysisLauncher;

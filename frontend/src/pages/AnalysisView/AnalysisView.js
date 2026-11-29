import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout from "../../components/layout/AppLayout";
import LegalDocument from "../../components/analysis/LegalDocument";
import AIRiskPanel from "../../components/analysis/AIRiskPanel";
import { useAnalysis } from "../../context/AnalysisContext";
import { apiRequest } from "../../services/api";

function AnalysisView() {
  const [searchParams] = useSearchParams();
  const sourceUrl = searchParams.get("source_url") || null;
  const {
    contract,
    analysisResult,
    riskAnalysisResult,
    classificationResult,
  } = useAnalysis();

  const [siteAnalysisRequest, setSiteAnalysisRequest] = useState({
    sourceUrl: null,
    status: "idle",
    data: null,
    error: "",
  });
  const [selectedClause, setSelectedClause] =
    useState(null);

  useEffect(() => {
    if (!sourceUrl) return undefined;

    const controller = new AbortController();
    setSiteAnalysisRequest({
      sourceUrl,
      status: "loading",
      data: null,
      error: "",
    });

    const query = new URLSearchParams({ source_url: sourceUrl });
    apiRequest(`/api/analysis/site?${query.toString()}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!data || typeof data !== "object") {
          throw new Error("Saved analysis response was invalid.");
        }

        const classificationClauses = Array.isArray(
          data.classification_data
        )
          ? data.classification_data
          : data.classification_data?.clauses;

        if (
          !data.found ||
          !data.summary_data ||
          !Array.isArray(data.summary_data.clauses) ||
          !data.risk_data ||
          !Array.isArray(data.risk_data.clauses) ||
          !Array.isArray(classificationClauses)
        ) {
          throw new Error("No saved analysis was found for this website.");
        }

        setSiteAnalysisRequest({
          sourceUrl,
          status: "success",
          data,
          error: "",
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSiteAnalysisRequest({
          sourceUrl,
          status: "error",
          data: null,
          error: error.message || "Could not load the saved website analysis.",
        });
      });

    return () => controller.abort();
  }, [sourceUrl]);

  const currentSiteAnalysisRequest =
    siteAnalysisRequest.sourceUrl === sourceUrl
      ? siteAnalysisRequest
      : null;
  const savedSiteAnalysis =
    sourceUrl && currentSiteAnalysisRequest?.status === "success"
      ? currentSiteAnalysisRequest.data
      : null;
  const displayedContract = useMemo(() => {
    if (!sourceUrl) return contract;

    const summaryData = savedSiteAnalysis?.summary_data;
    if (!summaryData) return null;

    return {
      ...summaryData,
      clauses: summaryData.clauses.map((clause) => ({
        ...clause,
        text: clause.original_text ?? clause.text ?? "",
      })),
    };
  }, [contract, savedSiteAnalysis, sourceUrl]);
  const displayedSummary = sourceUrl
    ? savedSiteAnalysis?.summary_data
    : analysisResult;
  const displayedRisk = sourceUrl
    ? savedSiteAnalysis?.risk_data
    : riskAnalysisResult;
  const displayedClassification = sourceUrl
    ? savedSiteAnalysis?.classification_data
    : classificationResult;

  useEffect(() => {
    if (!displayedContract?.clauses?.length) {
      setSelectedClause(null);
      return;
    }

    const clauseFromUrl =
      searchParams.get("clause");

    const clauseExists =
      displayedContract.clauses.some(
        (clause) =>
          clause.id === clauseFromUrl
      );

    setSelectedClause(
      clauseExists
        ? clauseFromUrl
        : displayedContract.clauses[0].id
    );
  }, [
    displayedContract,
    searchParams,
  ]);

  // Original clause from the current contract
  const selectedClauseData =
    displayedContract?.clauses?.find(
      (clause) =>
        clause.id === selectedClause
    );
  const selectedClauseSummary =
    displayedSummary?.clauses?.find(
      (clause) =>
        clause.id === selectedClause
    );

  // AI result for the selected clause
  const selectedClauseAnalysis =
    displayedRisk?.clauses?.find(
      (clause) =>
        clause.clause_id === selectedClause
    );

  const siteAnalysisLoading =
    sourceUrl &&
    (!currentSiteAnalysisRequest ||
      currentSiteAnalysisRequest.status === "loading");
  const siteAnalysisError =
    sourceUrl && currentSiteAnalysisRequest?.status === "error"
      ? currentSiteAnalysisRequest.error
      : "";

  if (siteAnalysisLoading) {
    return (
      <AppLayout activePage="History">
        <div className="flex min-h-[40vh] items-center justify-center text-on-surface-variant">
          Loading saved website analysis...
        </div>
      </AppLayout>
    );
  }

  if (siteAnalysisError) {
    return (
      <AppLayout activePage="History">
        <div
          className="flex min-h-[40vh] items-center justify-center text-center text-error"
          role="alert"
        >
          {siteAnalysisError}
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout activePage="History">

      <div
        className="
          h-[calc(100vh-64px)]
          -m-lg
          lg:-m-xl
          flex
          flex-col
          md:flex-row
          bg-background
        "
      >

        {/* LEFT: Original Contract */}
        <LegalDocument
          title={displayedContract?.title || "Legal Document"}
          clauses={displayedContract?.clauses || []}
          riskAnalysisResult={displayedRisk}
          classificationResult={displayedClassification}
          selectedClause={selectedClause}
          onClauseSelect={setSelectedClause}
        />

        {/* RIGHT: AI Analysis */}
        <AIRiskPanel
          selectedClause={selectedClause}
          selectedClauseData={selectedClauseData}
          selectedClauseAnalysis={selectedClauseAnalysis}
          selectedClauseSummary={selectedClauseSummary}
          overallSummary={
            sourceUrl ? displayedSummary?.overall_summary : undefined
          }
        />

      </div>

    </AppLayout>
  );
}

export default AnalysisView;
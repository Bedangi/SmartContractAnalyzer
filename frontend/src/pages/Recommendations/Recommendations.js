import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import AppLayout from "../../components/layout/AppLayout";
import ComparisonHeader from "../../components/recommendations/ComparisonHeader";
import ComparisonTable from "../../components/recommendations/ComparisonTable";
import { useAnalysis } from "../../context/AnalysisContext";
import { getSiteRecommendations } from "../../services/recommendationService";

function displayName(site) {
  if (site.title || site.website_name) {
    return site.title || site.website_name;
  }

  if (site.source_url) {
    try {
      return new URL(site.source_url).hostname;
    } catch {
      return "Saved website";
    }
  }

  return "Saved website";
}

function riskType(level) {
  const normalizedLevel = (level || "").toLowerCase();
  if (normalizedLevel.includes("high")) return "danger";
  if (normalizedLevel.includes("low")) return "safe";
  if (normalizedLevel.includes("medium")) return "warning";
  return "neutral";
}

function Recommendations() {
  const [searchParams] = useSearchParams();
  const { contract } = useAnalysis();
  const sourceUrl = searchParams.get("source_url") || contract?.source_url || "";
  const [request, setRequest] = useState({
    sourceUrl: "",
    status: "idle",
    data: null,
    error: "",
  });

  useEffect(() => {
    if (!sourceUrl) {
      setRequest({
        sourceUrl: "",
        status: "idle",
        data: null,
        error: "",
      });
      return undefined;
    }

    const controller = new AbortController();
    setRequest({
      sourceUrl,
      status: "loading",
      data: null,
      error: "",
    });

    getSiteRecommendations(sourceUrl, { signal: controller.signal })
      .then((data) => {
        setRequest({
          sourceUrl,
          status: data.found ? "success" : "empty",
          data,
          error: "",
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRequest({
          sourceUrl,
          status: "error",
          data: null,
          error: error.message || "Could not load website recommendations.",
        });
      });

    return () => controller.abort();
  }, [sourceUrl]);

  const currentRequest =
    request.sourceUrl === sourceUrl ? request : null;
  const data = currentRequest?.status === "success"
    ? currentRequest.data
    : null;

  const sites = useMemo(() => {
    if (!data?.current) return [];
    return [
      { ...data.current, type: "current" },
      ...(Array.isArray(data.comparisons) ? data.comparisons : []).map(
        (site) => ({ ...site, type: "comparison" })
      ),
    ];
  }, [data]);

  const companies = useMemo(
    () =>
      sites.map((site, index) => ({
        id:
          site.document_id ||
          site.source_url ||
          `${site.website_name || "website"}-${index}`,
        name: displayName(site),
        type: site.type,
        document: site,
      })),
    [sites]
  );

  const rows = useMemo(() => {
    const scoreValues = {};
    const levelValues = {};
    const domainValues = {};

    companies.forEach((company) => {
      const score = company.document.score;
      scoreValues[company.id] = {
        title: Number.isFinite(score) ? String(score) : "Unavailable",
        description: "Stored overall score",
        type: riskType(company.document.level),
      };
      levelValues[company.id] = {
        title: company.document.level || "Unknown",
        description: "Stored risk level",
        type: riskType(company.document.level),
      };
      domainValues[company.id] = {
        title: data?.domain || "Unclassified",
        description: "Saved domain",
        type: "neutral",
      };
    });

    return [
      {
        id: "score",
        feature: "Overall risk score",
        description: "Score stored for this website",
        values: scoreValues,
      },
      {
        id: "level",
        feature: "Risk level",
        description: "Level stored for this website",
        values: levelValues,
      },
      {
        id: "domain",
        feature: "Domain",
        description: "Saved site classification",
        values: domainValues,
      },
    ];
  }, [companies, data?.domain]);

  const verdicts = useMemo(() => {
    const recommendation = data?.recommendation;
    return Object.fromEntries(
      companies.map((company) => {
        const isRecommended = Boolean(
          recommendation &&
          ((recommendation.document_id &&
            recommendation.document_id === company.document.document_id) ||
            (recommendation.source_url &&
              recommendation.source_url === company.document.source_url))
        );
        return [
          company.id,
          {
            title: isRecommended ? "Recommended" : "Alternative",
            description: isRecommended
              ? "Lowest stored score in this comparison."
              : "Saved site in the same domain.",
            type: isRecommended ? "safe" : "neutral",
          },
        ];
      })
    );
  }, [companies, data?.recommendation]);

  const recommendedName = data?.recommendation
    ? displayName(data.recommendation)
    : "";

  return (
    <AppLayout activePage="Recommendations">
      <div className="space-y-lg">
        <section className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary-container/40 via-white to-secondary-container/40 p-lg shadow-sm">
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary shadow-sm">
                <span className="material-symbols-outlined" aria-hidden="true">
                  recommend
                </span>
              </div>
              <div>
                <h1 className="font-headline-lg text-primary">Recommendations</h1>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Saved websites in the{" "}
                  <span className="font-semibold text-on-surface">
                    {data?.domain || "selected"}
                  </span>{" "}
                  domain.
                </p>
              </div>
            </div>
            {data?.domain && (
              <span className="rounded-full border border-primary/15 bg-white/80 px-3 py-1 text-sm font-semibold capitalize text-primary">
                {data.domain}
              </span>
            )}
          </div>
          {recommendedName && (
            <div className="relative z-10 mt-5 flex items-center gap-3 rounded-xl border border-secondary/20 bg-secondary-container/50 p-4 text-on-secondary-container">
              <span className="material-symbols-outlined" aria-hidden="true">
                verified
              </span>
              <p className="text-sm">
                Lowest stored score: <strong>{recommendedName}</strong>
                {Number.isFinite(data.recommendation.score)
                  ? ` (${data.recommendation.score})`
                  : ""}
              </p>
            </div>
          )}
        </section>

        <section>
          <ComparisonHeader />
          {currentRequest?.status === "loading" && (
            <p className="py-6 text-center text-on-surface-variant" role="status">
              Loading saved recommendations...
            </p>
          )}
          {currentRequest?.status === "error" && (
            <p className="py-6 text-center text-error" role="alert">
              {currentRequest.error}
            </p>
          )}
          {(!sourceUrl || currentRequest?.status === "empty") && (
            <p className="py-6 text-center text-on-surface-variant">
              {sourceUrl
                ? "No saved analysis is available for this website."
                : "Open recommendations from an analyzed website to compare saved results."}
            </p>
          )}
          {data && (
            <ComparisonTable
              companies={companies}
              rows={rows}
              verdicts={verdicts}
            />
          )}
        </section>
      </div>
    </AppLayout>
  );
}

export default Recommendations;

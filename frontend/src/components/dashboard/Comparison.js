import { useEffect, useState } from "react";
import ComparisonCard from "./ComparisonCard";
import { useNavigate } from "react-router-dom";
import { useAnalysis } from "../../context/AnalysisContext";
import { getSiteRecommendations } from "../../services/recommendationService";

function Comparison() {
  const navigate = useNavigate();
  const { contract } = useAnalysis();
  const sourceUrl = contract?.source_url || "";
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
          status: "success",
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
          error: error.message || "Could not load website comparisons.",
        });
      });

    return () => controller.abort();
  }, [sourceUrl]);

  const currentRequest =
    request.sourceUrl === sourceUrl ? request : null;
  const currentScore = currentRequest?.data?.current?.score;
  const comparisons = Number.isFinite(currentScore)
    ? (currentRequest?.data?.comparisons || []).filter(
        (site) => Number.isFinite(site.score) && site.score < currentScore
      )
    : [];
  const recommendationPath = sourceUrl
    ? `/recommendations/demo?source_url=${encodeURIComponent(sourceUrl)}`
    : "/recommendations/demo";

  return (
    <section className="space-y-3">

      <h3 className="font-headline-lg text-headline-lg text-primary">
        Comparison
      </h3>

      <div className="space-y-4 bg-white border shadow-sm rounded-xl border-outline-variant p-lg">

        <p className="text-label-md text-on-surface-variant">
          Websites with a lower score than the current site
        </p>

        {currentRequest?.status === "loading" && (
          <p className="text-sm text-on-surface-variant" role="status">
            Loading saved website comparisons...
          </p>
        )}

        {currentRequest?.status === "error" && (
          <p className="text-sm text-error" role="alert">
            {currentRequest.error}
          </p>
        )}

        {!sourceUrl && (
          <p className="text-sm text-on-surface-variant">
            Analyze a website to see its saved comparisons.
          </p>
        )}

        {currentRequest?.status === "success" && comparisons.length === 0 && (
          <p className="text-sm text-on-surface-variant">
            No saved websites have a lower score than the current site.
          </p>
        )}

        {comparisons.length > 0 && (
          <div className="space-y-3">
            {comparisons.map((site) => (
              <ComparisonCard
                key={site.document_id || site.source_url || site.website_name}
                name={site.title || site.website_name || "Saved website"}
                score={site.score}
                level={site.level}
              />
            ))}
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => navigate(recommendationPath)}
            className="w-full py-3 font-bold transition-opacity rounded-xl bg-primary text-on-primary hover:opacity-90"
          >
            Detailed Comparison
          </button>
        </div>
      </div>
    </section>
  );
}

export default Comparison;
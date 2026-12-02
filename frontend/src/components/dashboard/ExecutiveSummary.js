import { useAnalysis } from "../../context/AnalysisContext";

function ExecutiveSummary() {
  const { analysisResult } = useAnalysis();

  return (
    <section className="rounded-xl border border-l-4 border-l-error border-outline-variant bg-white p-lg shadow-sm">
      <h3 className="font-title-md text-title-md text-primary">
        Document Summary
      </h3>
      {analysisResult?.overall_summary ? (
        <p className="mt-4 leading-relaxed text-on-surface-variant">
          {analysisResult.overall_summary}
        </p>
      ) : (
        <p className="mt-4 italic leading-relaxed text-on-surface-variant">
          Start an analysis to generate the executive summary.
        </p>
      )}
    </section>
  );
}

export default ExecutiveSummary;

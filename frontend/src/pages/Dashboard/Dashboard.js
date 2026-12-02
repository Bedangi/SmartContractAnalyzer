import AppLayout from "../../components/layout/AppLayout";

import AnalysisOverview from "../../components/dashboard/AnalysisOverview";
import ExecutiveSummary from "../../components/dashboard/ExecutiveSummary";
import RiskBreakdown from "../../components/dashboard/RiskBreakdown";
import HighlightedClauses from "../../components/dashboard/HighlightedClauses";
import Comparison from "../../components/dashboard/Comparison";

import { useAnalysis } from "../../context/AnalysisContext";
import { useNavigate } from "react-router-dom";

function Dashboard() {
  const {riskAnalysisResult,}= useAnalysis();
  const navigate = useNavigate();
  
  return (
    <AppLayout>

      <div className="space-y-lg">

        <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-outline-variant bg-white p-lg shadow-sm sm:flex-row sm:items-center">
          <div>
            <h2 className="font-title-md text-title-md text-primary">
              Analyze a website
            </h2>
            <p className="mt-1 text-sm text-on-surface-variant">
              Provide a Terms and Conditions link to view its analysis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/analysis/new")}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-primary px-5 py-3 font-bold text-on-primary transition hover:opacity-90"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              link
            </span>
            Provide Link
          </button>
        </section>

        {/* Analysis Overview */}
        <section className="grid grid-cols-1 items-start gap-lg lg:grid-cols-10">
          <div className="lg:col-span-3">
            <AnalysisOverview />
          </div>
          <div className="lg:col-span-7">
            <ExecutiveSummary />
          </div>

        </section>

        {/* Risk Breakdown */}
        <RiskBreakdown riskAnalysisResult={riskAnalysisResult}/>

        {/* Clauses + Comparison */}
        <section className="grid grid-cols-1 xl:grid-cols-3 gap-xl">

          <HighlightedClauses />

          <Comparison />

        </section>

        {/* Mobile bottom navigation spacing */}
        <div className="h-20 lg:hidden" />

      </div>

    </AppLayout>
  );
}

export default Dashboard;
import { useAnalysis } from "../../context/AnalysisContext";

function AnalysisOverview() {
  const {
    contract,
    riskAnalysisResult,
  } = useAnalysis();

  const clauses =
    riskAnalysisResult?.clauses || [];

  
  // -----------------------------------------
  // Document-level risk score
  // -----------------------------------------

  const documentRisk = riskAnalysisResult?.document_risk;

  const rawScore = Number(documentRisk?.score);

  const hasDocumentScore =
    documentRisk?.score != null &&
    Number.isFinite(rawScore);

  const safeScore = hasDocumentScore
    ? Math.round(Math.min(Math.max(rawScore, 0), 100))
    : 0;

  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const offset =
    circumference -
    (safeScore / 100) * circumference;
  const scoreProgress = safeScore / 100;
  const scoreColor = `rgb(${Math.round(34 + 186 * scoreProgress)}, ${Math.round(
    197 - 159 * scoreProgress
  )}, ${Math.round(94 - 56 * scoreProgress)})`;


  // -----------------------------------------
  // Contract information
  // -----------------------------------------

  const companyName =
    contract?.metadata?.company ||
    contract?.company ||
    contract?.title ||
    "Contract";

  // -----------------------------------------
  // Description
  // -----------------------------------------

  const description =
    riskAnalysisResult
      ? `${clauses.length} clauses analyzed.`
      : "Start an analysis to evaluate the contract's legal and risk profile.";

  return (
    <div className="group relative flex flex-col items-center gap-4 overflow-hidden rounded-xl border border-outline-variant bg-white p-lg text-center shadow-sm">

      {/* Decorative background */}
      <div className="absolute w-64 h-64 transition-colors duration-700 rounded-full -right-20 -top-20 bg-secondary/5 blur-3xl group-hover:bg-secondary/10" />

      {/* Document Risk Score Ring */}
      <div className="relative z-10 flex items-center justify-center w-36 h-36 shrink-0">

        <svg
          className="w-full h-full -rotate-90"
          viewBox="0 0 100 100"
        >
          {/* Background ring */}
          <circle
            className="text-surface-container-highest"
            cx="50"
            cy="50"
            fill="transparent"
            r={radius}
            stroke="currentColor"
            strokeWidth="8"
          />

          {/* Document score ring */}
          <circle
            className="transition-all duration-1000 ease-out"
            cx="50"
            cy="50"
            fill="transparent"
            r={radius}
            stroke="currentColor"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            strokeWidth="8"
            style={{
              color: hasDocumentScore
                ? scoreColor
                : "#cbd5e1",
            }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">

          <span
            className="text-3xl font-extrabold"
            style={{
              color: hasDocumentScore
                ? scoreColor
                : "#475569",
            }}
          >
            {hasDocumentScore ? safeScore : "--"}
          </span>

          <span className="text-sm text-on-surface-variant">
            / 100
          </span>

        </div>
      </div>


        {/* Analysis Information */}
        <div className="z-10 min-w-0">
          <h2 className="break-words font-headline-lg text-headline-lg text-primary">
            {companyName}
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            {description}
          </p>
        </div>
    </div>
  );
}

export default AnalysisOverview;
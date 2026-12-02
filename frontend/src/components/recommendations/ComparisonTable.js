import ComparisonCell from "./ComparisonCell";
import VerdictCell from "./VerdictCell";

function borderForRisk(type) {
  if (type === "danger") return "border-l-error";
  if (type === "warning") return "border-l-amber-500";
  if (type === "safe") return "border-l-secondary";
  return "border-l-primary";
}

function ComparisonTable({ companies, rows, verdicts }) {
  const riskLevelRow = rows.find((row) => row.id === "level");

  return (
    <div className="space-y-4">
      {companies.map((company) => (
        <article
          key={company.id}
          className={`overflow-hidden rounded-2xl border border-l-4 bg-white shadow-sm ${borderForRisk(
            riskLevelRow?.values[company.id]?.type
          )}`}
        >
          <header className="flex items-center justify-between gap-4 bg-gradient-to-r from-primary-container/20 via-white to-white px-lg py-md">
            <div className="flex items-center min-w-0 gap-3">
              {/* <div className="flex items-center justify-center font-bold h-11 w-11 shrink-0 rounded-xl bg-primary-container text-on-primary-container">
                {company.abbreviation || initialsFor(company.name)}
              </div> */}
              <div className="min-w-0">
                <h3 className="truncate font-title-md text-primary">
                  {company.name}
                </h3>
                {company.type === "current" && (
                  <span className="text-xs font-semibold tracking-wide uppercase text-on-surface-variant">
                    Current website
                  </span>
                )}
              </div>
            </div>
          </header>

          <div className="grid gap-3 p-lg sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((row) => (
              <ComparisonCell
                key={row.id}
                feature={row.feature}
                value={row.values[company.id]}
              />
            ))}
          </div>

          <div className="px-lg pb-lg">
            <VerdictCell verdict={verdicts[company.id]} />
          </div>
        </article>
      ))}
    </div>
  );
}

export default ComparisonTable;

function ComparisonCard({
  name,
  score,
  level,
}) {
  return (
    <div className="flex items-center gap-4 p-4 transition-shadow border rounded-xl border-outline-variant bg-surface-container-low hover:shadow-sm">

      {/* Icon */}
      {/* <div className="flex items-center justify-center w-12 h-12 rounded-lg shrink-0 bg-primary-container text-on-primary-container">

        <span className="material-symbols-outlined text-primary text-[24px]" aria-hidden="true">
          language
        </span>

      </div> */}

      {/* Information */}
      <div className="flex-1">

        <h6 className="font-bold font-label-md text-primary">
          {name}
        </h6>

        <p className="text-label-sm text-on-surface-variant">
          {level || "Risk level unavailable"}
        </p>

      </div>

      {/* Score */}
      <div className="text-right">

        <span className="text-title-md font-display-lg text-secondary">
          {score}
        </span>

        <p className="text-[10px] text-secondary font-bold uppercase">
          Risk score
        </p>

      </div>

    </div>
  );
}

export default ComparisonCard;
function ComparisonCell({ feature, value }) {
  const styles = {
    danger: {
      frame: "border-error/25 bg-error-container/20",
      badge: "bg-error-container text-on-error-container",
      score: "text-error",
    },
    warning: {
      frame: "border-amber-300 bg-amber-50",
      badge: "bg-amber-100 text-amber-900",
      score: "text-amber-700",
    },
    safe: {
      frame: "border-secondary/20 bg-secondary-container/15",
      badge: "bg-secondary-container text-on-secondary-container",
      score: "text-secondary",
    },
    neutral: {
      frame: "border-outline-variant bg-white",
      badge: "bg-surface-container-highest text-on-surface-variant",
      score: "text-on-surface-variant",
    },
  };
  const style = styles[value.type] || styles.neutral;
  const isScore = feature === "Overall risk score";
  const frameStyle = isScore
    ? "border-outline-variant bg-white"
    : style.frame;

  return (
    <div className={`rounded-xl border p-4 ${frameStyle}`}>
      <h4 className="text-xs font-bold tracking-wide uppercase text-on-surface-variant">
        {feature}
      </h4>
      {isScore ? (
        <p className={`mt-2 text-2xl font-extrabold ${style.score}`}>
          {value.title}
        </p>
      ) : (
        <div className={`mt-3 inline-flex rounded-lg px-3 py-2 font-bold ${style.badge}`}>
          {value.title}
        </div>
      )}
      {/* {value.description && (
        <p className="mt-2 text-sm text-on-surface-variant">
          {value.description}
        </p>
      )} */}
    </div>
  );
}

export default ComparisonCell;

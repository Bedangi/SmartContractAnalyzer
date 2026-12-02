function VerdictCell({ verdict }) {
  const styles = {
    danger: {
      icon: "warning",
      wrapper: "border-error/30 bg-error-container/40 text-on-error-container",
    },
    safe: {
      icon: "verified",
      wrapper: "border-secondary/30 bg-secondary-container/50 text-on-secondary-container",
    },
    neutral: {
      icon: "info",
      wrapper: "border-outline-variant bg-surface-container-low text-on-surface-variant",
    },
  };
  const style = styles[verdict.type] || styles.neutral;

  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 ${style.wrapper}`}>
      <span className="material-symbols-outlined" aria-hidden="true">
        {style.icon}
      </span>
      <div>
        <p className="font-bold">{verdict.title}</p>
        {/* {verdict.description && (
          <p className="mt-1 text-sm">{verdict.description}</p>
        )} */}
      </div>
    </div>
  );
}

export default VerdictCell;

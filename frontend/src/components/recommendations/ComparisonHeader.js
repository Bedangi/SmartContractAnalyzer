function ComparisonHeader() {
  return (
    <div className="mb-4 flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-container text-on-primary-container">
        <span className="material-symbols-outlined" aria-hidden="true">
          compare_arrows
        </span>
      </div>
      <h2 className="font-headline-lg text-primary">Risk comparison</h2>
    </div>
  );
}

export default ComparisonHeader;
import { render, screen, waitFor } from "@testing-library/react";
import { AnalysisProvider } from "../../context/AnalysisContext";
import AnalysisView from "./AnalysisView";

jest.mock("react-router-dom", () => ({
  useSearchParams: () => [
    new URLSearchParams(global.location.search),
  ],
}));

jest.mock("../../components/layout/AppLayout", () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
}));

jest.mock("../../components/analysis/LegalDocument", () => ({
  __esModule: true,
  default: ({ title, clauses }) => (
    <div data-testid="saved-document">
      {title}|{clauses[0]?.text}
    </div>
  ),
}));

jest.mock("../../components/analysis/AIRiskPanel", () => ({
  __esModule: true,
  default: ({ overallSummary, selectedClauseSummary }) => (
    <div data-testid="saved-analysis">
      {overallSummary && <p>{overallSummary}</p>}
      <p>{selectedClauseSummary?.summary}</p>
    </div>
  ),
}));

const originalFetch = global.fetch;

afterEach(() => {
  if (originalFetch) {
    global.fetch = originalFetch;
  } else {
    delete global.fetch;
  }
});

test("loads and displays the saved website analysis from the site URL", async () => {
  const sourceUrl = "https://example.com/terms";
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      found: true,
      summary_data: {
        title: "Saved Website Terms",
        overall_summary: "Saved overall summary.",
        clauses: [{
          id: "C1",
          section: "Liability",
          original_text: "Original clause text.",
          summary: "Saved clause summary.",
        }],
      },
      risk_data: {
        clauses: [{
          clause_id: "C1",
          section: "Liability",
          text: "Original clause text.",
          risk_level: "High Risk",
        }],
      },
      classification_data: {
        clauses: [{
          id: "C1",
          category: "Liability",
        }],
      },
    }),
  });
  window.history.replaceState(
    {},
    "",
    `/analysis/site?source_url=${encodeURIComponent(sourceUrl)}`
  );

  render(
    <AnalysisProvider>
      <AnalysisView />
    </AnalysisProvider>
  );

  const savedDocument = await screen.findByTestId("saved-document");
  expect(savedDocument.textContent).toContain("Saved Website Terms");
  expect(savedDocument.textContent).toContain("Original clause text.");
  await waitFor(() => {
    expect(
      screen.getByTestId("saved-analysis").textContent
    ).toContain("Saved clause summary.");
  });
  expect(screen.queryByText("Saved overall summary.")).toBeNull();

  const requestedUrl = new URL(global.fetch.mock.calls[0][0]);
  expect(requestedUrl.pathname).toBe("/api/analysis/site");
  expect(requestedUrl.searchParams.get("source_url")).toBe(sourceUrl);
});

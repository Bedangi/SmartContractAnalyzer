import { render, screen, waitFor } from "@testing-library/react";
import { AnalysisProvider } from "../../context/AnalysisContext";
import { getSiteRecommendations } from "../../services/recommendationService";
import Recommendations from "./Recommendations";

jest.mock("react-router-dom", () => ({
  useSearchParams: () => [
    new URLSearchParams(global.location.search),
  ],
}));

jest.mock("../../components/layout/AppLayout", () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
}));

jest.mock("../../services/recommendationService", () => ({
  getSiteRecommendations: jest.fn(),
}));

test("renders only recommendation fields returned by the backend", async () => {
  const sourceUrl = "https://current.example/terms";
  getSiteRecommendations.mockResolvedValue({
    found: true,
    domain: "music",
    current: {
      document_id: "CURRENT",
      title: "Current Site",
      website_name: "current.example",
      source_url: sourceUrl,
      score: 60,
      level: "Medium Risk",
    },
    comparisons: [{
      document_id: "OTHER",
      title: "Other Site",
      website_name: "other.example",
      source_url: "https://other.example/terms",
      score: 25,
      level: "Low Risk",
    }],
    recommendation: {
      document_id: "OTHER",
      title: "Other Site",
      score: 25,
    },
  });
  window.history.replaceState(
    {},
    "",
    `/recommendations/demo?source_url=${encodeURIComponent(sourceUrl)}`
  );

  render(
    <AnalysisProvider>
      <Recommendations />
    </AnalysisProvider>
  );

  await waitFor(() => {
    expect(screen.getByText("Current Site")).toBeTruthy();
    expect(screen.getAllByText("Other Site").length).toBeGreaterThan(0);
  });
  expect(screen.getAllByText("Other Site")).toHaveLength(2);
  expect(screen.getByText(/Lowest stored score:/)).toBeTruthy();
  expect(screen.getByText("60")).toBeTruthy();
  expect(screen.getByText("25")).toBeTruthy();
  expect(screen.getByText("60").className).toContain("text-2xl");
  expect(screen.getByText("60").className).not.toContain("bg-");
  expect(screen.getByText("Medium Risk").className).toContain("bg-amber-100");
  expect(screen.queryByText("Reliability Score")).toBeNull();
  expect(screen.queryByText("AES-256")).toBeNull();
  expect(getSiteRecommendations).toHaveBeenCalledWith(
    sourceUrl,
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
});

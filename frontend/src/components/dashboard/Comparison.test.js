import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getSiteRecommendations } from "../../services/recommendationService";
import Comparison from "./Comparison";

jest.mock("react-router-dom", () => ({
  useNavigate: () => global.mockNavigate,
}));

jest.mock("../../context/AnalysisContext", () => ({
  useAnalysis: () => ({
    contract: { source_url: "https://current.example/terms" },
  }),
}));

jest.mock("../../services/recommendationService", () => ({
  getSiteRecommendations: jest.fn(),
}));

beforeEach(() => {
  global.mockNavigate = jest.fn();
  getSiteRecommendations.mockResolvedValue({
    found: true,
    current: { title: "Current Site", score: 40 },
    comparisons: [
      { document_id: "LOW", title: "Lower Score Site", score: 20 },
      { document_id: "HIGH", title: "Higher Score Site", score: 75 },
    ],
  });
});

afterEach(() => {
  delete global.mockNavigate;
  jest.clearAllMocks();
});

test("shows only lower-scoring sites and opens the detailed comparison", async () => {
  render(<Comparison />);

  expect(await screen.findByText("Lower Score Site")).toBeTruthy();
  expect(screen.queryByText("Higher Score Site")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Detailed Comparison" }));
  await waitFor(() => {
    expect(global.mockNavigate).toHaveBeenCalledWith(
      "/recommendations/demo?source_url=https%3A%2F%2Fcurrent.example%2Fterms"
    );
  });
});

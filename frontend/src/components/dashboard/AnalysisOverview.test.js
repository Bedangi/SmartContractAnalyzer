import { render } from "@testing-library/react";
import AnalysisOverview from "./AnalysisOverview";

jest.mock("../../context/AnalysisContext", () => ({
  useAnalysis: () => global.mockAnalysis,
}));

afterEach(() => {
  delete global.mockAnalysis;
});

test.each([
  [0, "rgb(34, 197, 94)"],
  [100, "rgb(220, 38, 38)"],
])("colors the score ring according to score %s", (score, expectedColor) => {
  global.mockAnalysis = {
    contract: { title: "Test Terms" },
    riskAnalysisResult: {
      document_risk: { score },
      clauses: [],
    },
  };

  const { container } = render(<AnalysisOverview />);
  const scoreRing = container.querySelectorAll("circle")[1];

  expect(scoreRing.style.color).toBe(expectedColor);
});

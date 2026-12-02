import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AnalysisProvider } from "../../context/AnalysisContext";
import AnalysisLauncher from "./AnalysisLauncher";

jest.mock("react-router-dom", () => ({
  useNavigate: () => global.mockNavigate,
}));

jest.mock("../../components/layout/AppLayout", () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
}));

function jsonResponse(data) {
  return {
    ok: true,
    json: async () => data,
  };
}

function renderLauncher() {
  return render(
    <AnalysisProvider>
      <AnalysisLauncher />
    </AnalysisProvider>
  );
}

beforeEach(() => {
  global.mockNavigate = jest.fn();
});

afterEach(() => {
  delete global.mockNavigate;
  jest.restoreAllMocks();
});

test("uses a saved analysis without rerunning the analysis services", async () => {
  const sourceUrl = "https://example.com/terms";
  global.fetch = jest.fn().mockResolvedValue(
    jsonResponse({
      found: true,
      summary_data: {
        document_id: "SAVED_1",
        title: "Saved Terms",
        clauses: [{ id: "C1", original_text: "Saved clause" }],
      },
      risk_data: { document_id: "SAVED_1", clauses: [] },
      classification_data: { document_id: "SAVED_1", clauses: [] },
    })
  );

  renderLauncher();
  fireEvent.change(screen.getByLabelText("Website URL"), {
    target: { value: sourceUrl },
  });
  fireEvent.click(screen.getByRole("button", { name: "Provide Link" }));

  await waitFor(() => {
    expect(global.mockNavigate).toHaveBeenCalledWith(
      `/analysis/SAVED_1?source_url=${encodeURIComponent(sourceUrl)}`
    );
  });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test("segments, analyzes, saves, and opens an uncached website", async () => {
  jest.spyOn(Date, "now").mockReturnValue(123);
  const sourceUrl = "https://example.com/terms";
  const summaryData = {
    document_id: "WEB_1",
    title: "Example",
    overall_summary: "Overall summary",
    clauses: [{
      id: "C1",
      section: "Terms",
      original_text: "Original clause",
      summary: "Clause summary",
    }],
  };
  const riskData = {
    document_id: "WEB_1",
    title: "Example",
    clauses: [{
      clause_id: "C1",
      section: "Terms",
      text: "Original clause",
      risk_score: 1,
      risk_level: "Low",
    }],
    document_risk: { score: 10, level: "Low Risk" },
  };
  const classificationData = {
    document_id: "WEB_1",
    title: "Example",
    clauses: [{ id: "C1", category: "Terms", reason: "Specific", confidence: 0.9 }],
  };

  global.fetch = jest.fn(async (input) => {
    const pathname = new URL(input).pathname;
    if (pathname === "/api/analysis/site") {
      return jsonResponse({ found: false });
    }
    if (pathname === "/api/segmentation/analyze") {
      return jsonResponse({
        document_id: "WEB_1",
        title: "Example",
        clauses: [{
          id: "C1",
          section: "Terms",
          parent_section: null,
          text: "Original clause",
        }],
      });
    }
    if (pathname === "/api/summarizer/analyze") {
      return jsonResponse(summaryData);
    }
    if (pathname === "/api/risk/analyze") {
      return jsonResponse(riskData);
    }
    if (pathname === "/api/classification/analyze") {
      return jsonResponse(classificationData);
    }
    if (pathname === "/api/analysis/save") {
      return jsonResponse({ success: true });
    }
    throw new Error(`Unexpected request: ${pathname}`);
  });

  renderLauncher();
  fireEvent.change(screen.getByLabelText("Website URL"), {
    target: { value: sourceUrl },
  });
  fireEvent.click(screen.getByRole("button", { name: "Provide Link" }));

  await waitFor(() => {
    expect(global.mockNavigate).toHaveBeenCalledWith(
      `/analysis/WEB_123?source_url=${encodeURIComponent(sourceUrl)}`
    );
  });
  expect(global.fetch).toHaveBeenCalledTimes(6);

  const saveCall = global.fetch.mock.calls.find(
    ([input]) => new URL(input).pathname === "/api/analysis/save"
  );
  const savePayload = JSON.parse(saveCall[1].body);
  expect(savePayload.source_document.source_url).toBe(sourceUrl);
  expect(savePayload.summary_data).toEqual(summaryData);
  expect(savePayload.risk_data).toEqual(riskData);
  expect(savePayload.classification_data).toEqual(classificationData.clauses);
});

test("rejects local addresses without sending them to the backend", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  global.fetch = jest.fn();
  renderLauncher();
  fireEvent.change(screen.getByLabelText("Website URL"), {
    target: { value: "http://127.0.0.1/terms" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Provide Link" }));

  expect((await screen.findByRole("alert")).textContent).toContain(
    "not a local network address"
  );
  expect(global.fetch).not.toHaveBeenCalled();
});

import { fireEvent, render, screen } from "@testing-library/react";
import Sidebar from "./Sidebar";

jest.mock("react-router-dom", () => ({
  useNavigate: () => global.mockNavigate,
  useLocation: () => ({ pathname: global.mockPathname }),
}));

beforeEach(() => {
  global.mockNavigate = jest.fn();
});

afterEach(() => {
  delete global.mockNavigate;
  delete global.mockPathname;
});

test.each([
  ["/", "Dashboard"],
  ["/analysis/C1", "Analysis"],
  ["/analysis/new", "Analysis"],
  ["/recommendations/demo", "Recommendations"],
])("highlights %s route as %s", (pathname, activeLabel) => {
  global.mockPathname = pathname;
  render(<Sidebar />);

  const activeButton = screen
    .getAllByRole("button")
    .find((button) => button.textContent.includes(activeLabel));
  expect(activeButton).toBeTruthy();
  expect(activeButton.className).toContain("bg-primary-container");
  expect(
    screen.getAllByRole("button").filter((button) =>
      button.className.includes("bg-primary-container")
    )
  ).toHaveLength(1);
});

test("Provide Link opens the URL analysis form", () => {
  global.mockPathname = "/";
  render(<Sidebar />);
  fireEvent.click(screen.getByRole("button", { name: /Provide Link/ }));
  expect(global.mockNavigate).toHaveBeenCalledWith("/analysis/new");
});

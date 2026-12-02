import { fireEvent, render, screen } from "@testing-library/react";
import ExpandableText from "./ExpandableText";

const originalScrollHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollHeight"
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      return this.textContent.length > 40 ? 80 : 20;
    },
  });
});

afterAll(() => {
  if (originalScrollHeight) {
    Object.defineProperty(
      HTMLElement.prototype,
      "scrollHeight",
      originalScrollHeight
    );
  } else {
    delete HTMLElement.prototype.scrollHeight;
  }
});

test("shows read more only when text exceeds two lines and toggles expansion", () => {
  const { rerender } = render(<ExpandableText text="Short clause." />);
  expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();

  rerender(
    <ExpandableText text={"A long clause. ".repeat(10)} />
  );
  const readMoreButton = screen.getByRole("button", { name: "Read more" });
  fireEvent.click(readMoreButton);
  expect(
    screen.getByRole("button", { name: "Read less" }).getAttribute("aria-expanded")
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Read less" }));
  expect(
    screen.getByRole("button", { name: "Read more" }).getAttribute("aria-expanded")
  ).toBe("false");
});

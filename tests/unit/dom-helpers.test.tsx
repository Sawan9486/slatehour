import { render, screen } from "@testing-library/react";
import { hasDescription, hasName, isChecked, isDisabled, text } from "../dom";

// The helpers replace jest-dom matchers, so they must say "no" as readily as "yes".
describe("tests/dom helpers", () => {
  it("match and reject names and descriptions", () => {
    render(
      <>
        <button type="button" aria-describedby="d">
          Pay <span>$30</span>
        </button>
        <p id="d">A Razorpay window will open.</p>
      </>,
    );
    const b = screen.getByRole("button");
    expect(hasName(b, "Pay $30")).toBe(true);
    expect(hasName(b, /Pay/)).toBe(true);
    expect(hasName(b, "Pay")).toBe(false);
    expect(hasName(null, "Pay $30")).toBe(false);
    expect(hasDescription(b, "A Razorpay window will open.")).toBe(true);
    expect(hasDescription(b, "Something else")).toBe(false);
  });

  it("read disabled, checked and text", () => {
    render(
      <>
        <button type="button" disabled>
          A
        </button>
        <div role="radio" aria-checked="true" aria-disabled="true" tabIndex={-1}>
          B
        </div>
        <input type="checkbox" aria-label="C" />
        <p>{"  spaced \n  out "}</p>
      </>,
    );
    expect(isDisabled(screen.getByRole("button"))).toBe(true);
    expect(isDisabled(screen.getByRole("radio"))).toBe(true);
    expect(isChecked(screen.getByRole("radio"))).toBe(true);
    expect(isChecked(screen.getByRole("checkbox"))).toBe(false);
    expect(isDisabled(screen.getByRole("checkbox"))).toBe(false);
    expect(text(screen.getByText(/spaced/))).toBe("spaced out");
  });
});

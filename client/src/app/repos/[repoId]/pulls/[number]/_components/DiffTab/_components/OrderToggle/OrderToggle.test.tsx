import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../../../messages/en/prReview.json";
import { OrderToggle } from "./OrderToggle";

afterEach(cleanup);

function renderToggle(value: "smart" | "original", onChange = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview }}>
      <OrderToggle value={value} onChange={onChange} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

describe("OrderToggle", () => {
  it("marks the active order as pressed and reports the other one when clicked", () => {
    const onChange = renderToggle("smart");
    expect(screen.getByRole("button", { name: "Smart order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(onChange).toHaveBeenCalledWith("original");
  });

  it("reflects the original order as pressed", () => {
    renderToggle("original");
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Smart order" })).toHaveAttribute("aria-pressed", "false");
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComposerMenuSelect } from "./ComposerMenuSelect";

beforeEach(() => {
  document.head.append(Object.assign(document.createElement("style"), {
    textContent: ".composer-picker__menu { position: absolute }",
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.head.replaceChildren();
});

const show = (): HTMLElement => {
  render(
    <ComposerMenuSelect
      ariaLabel="Role" className="" icon={null} menuOpen onChange={vi.fn()} onOpenChange={vi.fn()}
      options={[{ value: "a", label: "A", description: "" }]} value="a"
    />,
  );
  return screen.getByRole("menu");
};
const placeAt = (top: number): void => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, top, 300, 252));
};

it("scrolls instead of reaching past the top of a low window", () => {
  placeAt(-47);
  const menu = show();
  expect(menu.style.maxHeight).toBe("197px");
  placeAt(100);
  fireEvent(window, new Event("resize"));
  expect(menu.style.maxHeight).toBe("");
});

it("keeps its size where it fits", () => {
  placeAt(40);
  expect(show().style.maxHeight).toBe("");
});

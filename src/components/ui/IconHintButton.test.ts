import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackToZeroIcon, IconHintButton } from "./IconHintButton";

describe("bouton icône avec bulle", () => {
  const html = renderToStaticMarkup(createElement(IconHintButton, { label: "Remettre à zéro", onClick: () => undefined, children: createElement(BackToZeroIcon) }));
  it("icône seule, nom lu par les lecteurs d'écran, sans bulle du navigateur", () => {
    expect(html).toContain('aria-label="Remettre à zéro"');
    expect(html).not.toContain("title=");
    expect(html.replace(/<[^>]*>/g, "")).toBe("");
  });
});

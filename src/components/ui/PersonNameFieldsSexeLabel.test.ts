import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PersonNameFields } from "./PersonNameFields";

// 11/12/2026 : la liste Sexe garde le nom « Sexe » seul (lecteurs d'écran et essais la trouvent sous ce nom).
describe("case Sexe : nom propre", () => {
  const draft = { lastName: "", middleName: "", firstName: "", gender: "" };
  it("forme normale : la liste s'appelle « Sexe »", () => {
    const html = renderToStaticMarkup(createElement(PersonNameFields, { value: draft, onChange: () => undefined }));
    expect(html).toMatch(/<select aria-label="Sexe"/);
  });
  it("forme compacte : le nom compact est gardé", () => {
    const html = renderToStaticMarkup(createElement(PersonNameFields, { value: draft, onChange: () => undefined, compactFor: "du parent" }));
    expect(html).toContain('aria-label="Sexe du parent"');
    expect(html).not.toContain('aria-label="Sexe"');
  });
});

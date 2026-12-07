import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoginScreen } from "./LoginScreen";

const styles = readFileSync("src/styles.css", "utf8").replace(/\r\n/g, "\n");
const html = renderToStaticMarkup(createElement(LoginScreen, { onLogin: async () => undefined, platformLogoUrl: "/logo-choisi.png" }));
const inputs = html.match(/<input[^>]*>/g) ?? [];

describe("écran de connexion en mode sombre (7/12/2026)", () => {
  it("garde un texte tapé foncé sur les champs blancs, sans couleur qui s'éclaircit en sombre", () => {
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input).toContain("text-[#14213d]");
      expect(input).toContain("placeholder:text-[#64748b]");
      expect(input).not.toMatch(/text-ink|text-slate/);
    }
  });

  it("garde des champs clairs pour le remplissage automatique du navigateur", () => {
    expect(html.match(/\[color-scheme:light\]/g)).toHaveLength(2);
  });

  it("pose l'image choisie par le Super administrateur sur une plaque blanche, en sombre seulement", () => {
    expect(html).toMatch(/class="logo-plaque [^"]*"><img src="\/logo-choisi\.png"/);
    expect(styles).toMatch(/html\.dark \.logo-plaque \{[^}]*background-color: #ffffff;/);
    expect(styles).not.toMatch(/^\.logo-plaque/m);
  });

  it("rend le texte d'exemple lisible dans les autres champs en sombre", () => {
    expect(styles).toContain("html.dark .input::placeholder { color: #94a3b8; }");
    expect(styles).toContain(":where(html.dark) :where(input, textarea)::placeholder { color: #94a3b8; }");
  });
});

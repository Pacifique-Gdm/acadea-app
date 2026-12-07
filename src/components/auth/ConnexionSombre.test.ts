import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoginScreen } from "./LoginScreen";
import { ACADEA_LOGO_SVG, isCurrentOfficialLogo } from "../ui/acadeaWordmark";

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

  it("affiche telle quelle toute autre image choisie par le Super administrateur", () => {
    expect(html).toContain('<img src="/logo-choisi.png" alt="Logo de l&#x27;application"');
    expect(html).not.toContain("acadea-logo");
    expect(isCurrentOfficialLogo("")).toBe(false);
    expect(isCurrentOfficialLogo("x".repeat(63659))).toBe(false);
  });

  it("garde le même bleu pour « Se connecter » en clair et en sombre, aussi pendant l'attente", () => {
    const button = html.match(/<button class="([^"]*)">Se connecter/)?.[1] ?? "";
    expect(button).toContain("bg-[#1d4ed8]");
    expect(button).toContain("disabled:bg-[#4a6bd0]");
    expect(button).not.toMatch(/bg-ink|disabled:opacity/);
  });

  it("le dessin du logo officiel n'est pas animé sur la page de connexion", () => {
    expect(ACADEA_LOGO_SVG).toContain('class="acadea-logo"');
    expect(ACADEA_LOGO_SVG).not.toContain("acadea-splash__word");
  });

  it("rend le texte d'exemple lisible dans les autres champs en sombre", () => {
    expect(styles).toContain("html.dark .input::placeholder { color: #94a3b8; }");
    expect(styles).toContain(":where(html.dark) :where(input, textarea)::placeholder { color: #94a3b8; }");
  });
});

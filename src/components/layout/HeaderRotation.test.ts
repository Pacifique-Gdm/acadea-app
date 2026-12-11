// 5/12/2026 — lot « Accueil » : informations de l'en-tête compact en alternance (décision de Pacifique).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HEADER_ROTATION_DELAY_MS, HeaderRotation, visibleHeaderRotationItems } from "./HeaderRotation";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");

describe("en-tête : informations en alternance", () => {
  it("une information absente est sautée, jamais affichée vide ; une ligne seule devient la ligne principale", () => {
    expect(visibleHeaderRotationItems([
      { primary: "Bonjour, Marie KABILA", secondary: "Administrateur d'école · 2026-2027" },
      { primary: "G.S AGAPÉ", secondary: "" },
      { primary: "", secondary: "  " },
      { primary: null, secondary: "+243 900 000 000" },
    ])).toEqual([
      { primary: "Bonjour, Marie KABILA", secondary: "Administrateur d'école · 2026-2027" },
      { primary: "G.S AGAPÉ", secondary: "" },
      { primary: "+243 900 000 000", secondary: "" },
    ]);
  });

  it("toutes les 10 secondes, fondu doux, pause au survol, hauteur fixe, « … », lecteurs d'écran sans annonce", () => {
    expect(HEADER_ROTATION_DELAY_MS).toBe(10_000);
    const html = renderToStaticMarkup(createElement(HeaderRotation, { items: [
      { primary: "Bonjour, Marie KABILA", secondary: "Caissier · 2026-2027" },
      { primary: "G.S AGAPÉ", secondary: "TRAVAIL – EFFICACITÉ – EXCELLENCE" },
      { primary: "", secondary: "" },
    ] }));
    expect(html).toContain('data-header-rotation-count="2"');
    expect(html).toContain('class="relative h-9 min-w-0 flex-1"');
    expect(html).toContain('aria-live="off"');
    expect(html).toContain("Bonjour, Marie KABILA · Caissier · 2026-2027. G.S AGAPÉ · TRAVAIL – EFFICACITÉ – EXCELLENCE");
    expect(html.match(/data-header-info-current="true"/g)).toHaveLength(1);
    expect(html).toContain("truncate font-bold leading-5 text-ink");
    expect(html).toContain("truncate text-xs leading-4 text-slate-500");
    const source = read("./HeaderRotation.tsx");
    expect(source).toContain("onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}");
    const styles = read("../../styles.css");
    expect(styles).toContain(".header-rotation-item { transition: opacity 1s ease-in-out; }");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce) { .header-rotation-item { transition: none; } }");
  });

  it("chaque en-tête a ses propres informations : écoles (tous les rôles), Coordination, Super admin", () => {
    const school = read("./Header.tsx");
    expect(school).toContain('{ primary: userDisplayName ? `Bonjour, ${userDisplayName}` : "", secondary: `${roleLabel} · ${year.name}` }');
    expect(school).toContain("{ primary: school.name, secondary: schoolMotto }");
    expect(school).toContain("{ primary: school.address },");
    expect(school).toContain("{ primary: school.phone },");
    const coordination = read("../../modules/coordination/CoordinationPortal.tsx");
    expect(coordination).toContain('{ primary: `Bonjour, ${user.name}`, secondary: isSubCoordinator ? "Sous-coordinateur" : "Coordinateur principal" }');
    expect(coordination).toContain("{ primary: institutionName, secondary:");
    expect(coordination).toContain("{ primary: coordination?.address },");
    expect(coordination).toContain("{ primary: coordination?.phone },");
    expect(coordination).toContain("{ primary: coordination?.email },");
    const platform = read("../../modules/platform/PlatformModule.tsx");
    expect(platform).toContain('{ primary: user.name ? `Bonjour, ${user.name}` : "", secondary: roleLabels[user.role] }');
    for (const source of [school, coordination, platform]) expect(source).toContain("<HeaderRotation");
  });
});

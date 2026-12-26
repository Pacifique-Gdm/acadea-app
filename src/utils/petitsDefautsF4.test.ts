import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminDrawer } from "../components/ui/AdminDrawer";
import { etiquetteCourte } from "./coupureMots";

// Petits défauts d'affichage notés, lot F4 (26/12/2026) : un essai par point. Mesure réelle : e2e/captures-petits-defauts-f4.local.spec.ts.
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("petits défauts F4", () => {
  it("1. la note de « Résultats » est une phrase : justifiée comme les autres notes", () => {
    const note = "Résultats en lecture seule (dernière période complète de la classe) · Vos sections : Secondaire";
    expect(etiquetteCourte(note, true)).toBe(false);
    // Une étiquette courte reste à gauche, sous un titre ou ailleurs.
    expect(etiquetteCourte("Active · 1 école", true)).toBe(true);
    expect(etiquetteCourte(note)).toBe(true);
  });

  it("2. « Message » : un titre d'écran chez tous les rôles, un titre de partie dans un tiroir", () => {
    expect(source("modules/parent/ParentPortal.tsx")).toContain('<section className="grid min-w-0 gap-4" data-titre-carte>');
    expect(source("modules/messages/MessagesModule.tsx")).toContain('<section className="grid min-w-0 gap-4" data-titre-carte>');
    expect(source("modules/platform/PlatformMessages.tsx")).toContain("<h1>Nouveau message</h1>");
    expect(source("styles/titres.css")).toContain("[data-titre-carte] > aside > h2:not([data-drawer-panel] *, .acadea-pdf *) { font-size: 1.5rem; line-height: 2rem; }");
  });

  it("3. « Montant en USD » et « Montant en FC » : toute la largeur au téléphone, plus de chevauchement", () => {
    expect(source("modules/coordination/AllocationTemplateLines.tsx")).toContain('<div className="min-w-0 flex-1 basis-full sm:basis-0">{amountFields');
  });

  it("4. un titre ne finit jamais par « ? » ou « » » seul sur sa ligne", () => {
    const titre = (title: string) => renderToStaticMarkup(createElement(AdminDrawer, { title, closeLabel: "Fermer", onClose: () => undefined, children: null }));
    expect(titre("Partager « Personnel »")).toContain("Partager «\u00a0Personnel\u00a0»</h2>");
    expect(source("components/ui/AppearanceSettings.tsx")).toContain("{espacesInsecables(appearanceQuestion(value))}</h2>");
  });
});

// 19/12/2026 — lot « Petits défauts » (demande de Pacifique) : messagerie et formulaires.
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SenderNameAndFunction } from "../components/messages/SenderNameAndFunction";
import { FileChooserButton } from "../components/ui/FileChooserButton";
import { FrenchDateField } from "../components/ui/FrenchDateField";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const sources = (readdirSync("src", { recursive: true }) as string[]).map((path) => `src/${path.replace(/\\/g, "/")}`)
  .filter((path) => /\.(tsx|ts|js)$/.test(path) && !path.includes(".test."));

describe("Messagerie (19/12/2026)", () => {
  it("le nom est « Messagerie » partout, plus jamais « Boîte à Messagerie »", () => {
    for (const path of [...sources, "api/_lib/studentChangeLog.js"]) expect(read(path), path).not.toMatch(/Boîte à Messagerie|boîte à messagerie/);
    for (const path of ["src/components/layout/Header.tsx", "src/modules/coordination/CoordinationPortal.tsx", "src/modules/platform/PlatformModule.tsx"])
      expect(read(path), path).toContain('aria-label="Messagerie"');
    expect(read("src/components/messages/MessagingDrawerShell.tsx")).toContain('title="Messagerie"');
  });

  it("plus de phrase « Notifications chargées par pages de 30 éléments »", () => {
    for (const path of sources) expect(read(path), path).not.toContain("pages de 30");
  });

  it("le texte des messages est justifié (écoles et Super admin)", () => {
    expect(read("src/components/messages/MessageDrawerContent.tsx")).toContain('<p data-texte-libre className="msg-texte ');
    expect(read("src/modules/platform/PlatformMessages.tsx")).toContain('<p data-texte-libre className=');
    // 25/12/2026 : la règle commune à toute l'application remplace celle de la Messagerie.
    expect(read("src/styles/textesJustifies.css")).toMatch(/:is\(p, [\s\S]*?\{ text-align: justify; -webkit-hyphens: auto; hyphens: auto;/);
  });

  it("un parent n'a plus « Parent : » devant son nom", () => {
    const source = read("src/components/messages/MessageDrawerContent.tsx");
    expect(source).not.toContain("`${sender.role} : ${sender.name}`");
    expect(source).toContain('sender.type === "parent" ? (sender.children.length > 0 ? undefined : "Parent")');
    expect(renderToStaticMarkup(createElement(SenderNameAndFunction, { name: "Mbuyi Kalala" }))).not.toContain("Parent");
  });

  it("nom sur une ligne, fonction dessous au téléphone ; le tiret est collé à la fonction", () => {
    const html = renderToStaticMarkup(createElement(SenderNameAndFunction, { name: "Kabongo Ilunga Marie", role: "Caissier" }));
    expect(html).toContain('<span class="block sm:inline">Kabongo Ilunga Marie</span>');
    expect(html).toContain('<span class="hidden sm:inline"> —\u00a0</span>Caissier');
    expect(html).toMatch(/data-fonction[^>]*class="block|class="block[^"]*"[^>]*data-fonction/);
    expect(read("src/components/messages/MessageDrawerContent.tsx")).not.toContain("`${sender.name} — ${sender.role}`");
    expect(read("src/modules/platform/PlatformMessages.tsx")).not.toContain("`${sender.name} — ${sender.role}`");
  });
});

describe("Formulaires (19/12/2026)", () => {
  it("plus aucun champ fichier visible en anglais : un bouton en français", () => {
    for (const path of sources.filter((item) => item.endsWith(".tsx"))) {
      for (const tag of read(path).match(/<input[^>]*type="file"[^>]*>/g) ?? []) expect(tag, path).toContain('className="sr-only"');
    }
    const html = renderToStaticMarkup(createElement(FileChooserButton, { buttonLabel: "Choisir une photo", emptyLabel: "Aucune photo choisie", "aria-label": "Photo", accept: "image/png" }));
    expect(html).toContain("Choisir une photo");
    expect(html).toContain("Aucune photo choisie");
    expect(html).toContain('type="file"');
    expect(html).toContain('aria-label="Photo"');
    expect(read("src/modules/menu/PersonnelDrawerContent.tsx")).toContain('"Choisir une photo"');
  });

  it("les dates du personnel se tapent « jj/mm/aaaa », comme la fiche élève", () => {
    const html = renderToStaticMarkup(createElement(FrenchDateField, { label: "Date de naissance", value: "2001-03-09", onChange: () => undefined }));
    expect(html).toContain('placeholder="jj/mm/aaaa"');
    expect(html).toContain('value="09/03/2001"');
    expect(html).not.toContain('type="date"');
    const personnel = read("src/modules/menu/PersonnelDrawerContent.tsx");
    expect(personnel).toContain('<FrenchDateField label="Date de naissance"');
    expect(personnel).toContain('<FrenchDateField label="Date d’engagement"');
    expect(personnel).not.toContain('type="date"');
  });

  it("« Post-nom » avec un trait d'union (fiche élève, historique des changements)", () => {
    expect(read("src/components/students/StudentForm.tsx")).toContain('<Field label="Post-nom"');
    expect(read("api/_lib/studentChangeLog.js")).toContain('postnom: "Post-nom"');
    for (const path of [...sources, "api/_lib/studentChangeLog.js"]) expect(read(path), path).not.toMatch(/["'>]Postnom["'<]/);
  });
});

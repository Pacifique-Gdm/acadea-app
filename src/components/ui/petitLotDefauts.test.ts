// Petit lot d'affichage du 10/12/2026 : 8 défauts notés pendant la journée.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frenchLongDate } from "../../utils/frenchDate";
import { outgoingCorrespondencePdfSections } from "../../modules/secretary/outgoingCorrespondencePdf";
import { wideMedicalField } from "../../modules/secretary/SecretaryMedicalTools";
import { medicalRecordSections } from "../../modules/secretary/medicalRecordFields";
import type { Correspondence } from "../../modules/secretary/secretaryTypes";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("petit lot du 10/12/2026", () => {
  it("2. connexion : sur petit écran, la zone de la carte garde la hauteur de la carte", () => {
    expect(read("components/auth/LoginScreen.tsx")).toContain("overflow-y-auto max-lg:min-h-fit");
  });

  it("2 bis. connexion sur ordinateur : le bas du bloc de gauche est aligné sur le bas de la carte", () => {
    const login = read("components/auth/LoginScreen.tsx");
    expect(login).toContain("aside.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom");
    expect(login).toContain('card.addEventListener("animationend", align);');
    expect(login).toContain('style={desktopTextBottom === null ? undefined : { bottom: desktopTextBottom }}');
    expect(login).toContain('window.matchMedia?.("(min-width: 1024px)").matches');
  });

  it("3. Coordination : l'adresse de l'en-tête tient sur une ligne, terminée par « … » si trop longue", () => {
    expect(read("modules/coordination/CoordinationPortal.tsx")).not.toContain("address={coordination?.address}");
  });

  it("4. dates écrites en français", () => {
    expect(frenchLongDate("2026-10-12")).toBe("12 octobre 2026");
    expect(frenchLongDate("2027-03-01")).toBe("1er mars 2027");
    expect(frenchLongDate("2026-08-03T10:00:00.000Z")).toBe("3 août 2026");
    expect(frenchLongDate("")).toBe("");
    expect(frenchLongDate(undefined)).toBe("");
    expect(frenchLongDate("—")).toBe("—");
    expect(read("modules/secretary/SecretaryCorrespondenceModule.tsx")).toContain("<TableCell value={frenchLongDate(item.date)} />");
    expect(read("modules/secretary/secretaryListPdf.ts")).toContain('{ header: "DATE", render: (item) => frenchLongDate(item.date) }');
    expect(read("components/discipline/DisciplineHistoryDrawer.tsx")).toContain("Début : {frenchLongDate(sanction.startDate)}");
  });

  it("5. PDF du courrier sortant : date lisible et « TRÈS URGENT » en français", () => {
    const item = {
      id: "c1", referenceNumber: "", date: "2026-10-12", subject: "Objet", sender: "", recipient: "", content: "",
      outgoing: { issuePlace: "Kinshasa", priority: "very_urgent", confidentiality: "confidential", announcedAttachments: [], copies: [],
        recipient: { salutation: "mr" }, salutation: "Monsieur,", signatories: [], signer: { name: "", functionTitle: "", signatureSpace: "small", stampRequired: false } },
    } as unknown as Correspondence;
    const html = outgoingCorrespondencePdfSections(item).join("");
    expect(html).toContain("Kinshasa, le 12 octobre 2026");
    expect(html).toContain("Très urgent · Confidentiel");
    expect(html).not.toContain("very urgent");
    expect(html).not.toContain("2026-10-12");
  });

  it("6. fiche médicale consultée : texte long et champ seul sur toute la ligne (pas de trou)", () => {
    const [infos, urgence, suivi] = medicalRecordSections;
    expect(infos.fields.map((_, index) => wideMedicalField(infos.fields, index))).toEqual([false, false, false, false, true, true, true, true, true, true, true]);
    expect(urgence.fields.map((_, index) => wideMedicalField(urgence.fields, index))).toEqual([false, false, true]);
    expect(suivi.fields.map((_, index) => wideMedicalField(suivi.fields, index))).toEqual([false, false, true]);
    expect(read("modules/secretary/SecretaryMedicalTools.tsx")).toContain('className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3');
  });

  it("7. Répartition des frais : plus de grande marge entre les tableaux", () => {
    const drawer = read("modules/menu/FeeAllocationDrawer.tsx");
    expect(drawer).toContain('data-allocation-table className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3 sm:p-4"');
    expect(drawer).not.toContain("first-of-type:mt-2");
  });

  it("8. Menu de l'Administrateur : titre de la maquette en haut", () => {
    const menu = read("modules/menu/MenuModule.tsx");
    expect(menu).toContain('<div className="min-w-0" data-admin-menu-title>');
    expect(menu).toContain(">Menu</h1>");
    expect(menu).toContain("Tous vos outils, rangés par famille.");
  });
});

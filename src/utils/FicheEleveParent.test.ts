// 8/12/2026 — petit lot d'affichage « fiche élève et module Parent » (demande de Pacifique).
import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeaderRotation } from "../components/layout/HeaderRotation";
import { StudentDetailPage } from "../components/students/StudentDetailPage";
import { closeButtonClass } from "../components/ui/closeButton";

const read = (path: string) => readFileSync(path, "utf8").split("\r\n").join("\n");

function fiche(student: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const data = { students: [{ id: "e", schoolId: "s", schoolYearId: "y", nom: "FICTIF", postnom: "ENFANT", prenom: "Un", matricule: "1", className: "4ème Primaire", status: "ACTIVE", birthDate: "2015-01-01", ...student }], parents: [], feeTypes: [], payments: [], auditLogs: [] };
  return renderToStaticMarkup(createElement(StudentDetailPage, {
    studentId: "e", user: { id: "u", role: "school_admin", schoolId: "s" }, data, yearData: data,
    year: { id: "y", name: "2026-2027", status: "active", currency: "USD" }, school: { id: "s", name: "École fictive", currency: "USD" },
    updateData: () => undefined, onBack: () => undefined, createId: () => "x", formatArchiveDate: () => "", ...props,
  } as unknown as ComponentProps<typeof StudentDetailPage>));
}

describe("fiche élève", () => {
  it("croix des tiroirs, nommée « Retour à la liste des élèves », à la place du bouton sur une ligne", () => {
    const drawer = read("src/components/ui/AdminDrawer.tsx");
    expect(drawer).toContain(`className={\`${closeButtonClass}$`);
    expect(drawer).toContain('<X className="h-4 w-4" />');
    for (const html of [fiche({ sexe: "M" }), fiche({ sexe: "M" }, { studentId: "absent" })]) {
      expect(html).not.toContain("←");
      expect(html.match(/aria-label="Retour à la liste des élèves"/g)).toHaveLength(1);
      expect(html).toContain('title="Retour à la liste des élèves"');
      expect(html).toContain(`absolute right-3 top-3 ${closeButtonClass}`);
    }
  });

  it("un en-tête fourni garde son propre retour, sans deuxième croix", () => {
    expect(fiche({ sexe: "M" }, { header: createElement("header") })).not.toContain("Retour à la liste des élèves");
  });

  it("sexe en toutes lettres et adresse vide « Non renseignée »", () => {
    expect(fiche({ sexe: "M", address: "" })).toMatch(/>Sexe<\/p><p[^>]*>Masculin<.*>Adresse<\/p><p[^>]*>Non renseignée</);
    expect(fiche({ sexe: "F", address: "  " })).toMatch(/>Sexe<\/p><p[^>]*>Féminin<.*>Adresse<\/p><p[^>]*>Non renseignée</);
    expect(fiche({ sexe: "F", address: "12, avenue Fictive" })).toMatch(/>Adresse<\/p><p[^>]*>12, avenue Fictive</);
  });

  it("conseillers : même croix pour revenir aux fiches et aux notes", () => {
    for (const [file, label] of [["ClassVisitsContent", "Retour aux fiches"], ["OrientationNotesContent", "Retour aux notes"]]) {
      const source = read(`src/modules/advisors/${file}.tsx`);
      expect(source).toContain(`title="${label}" aria-label="${label}"`);
      expect(source).toContain("${closeButtonClass}");
      expect(source).not.toContain(`>${label}</button>`);
    }
  });
});

describe("module Parent", () => {
  const source = read("src/modules/parent/ParentPortal.tsx");
  const card = source.slice(source.indexOf('<div className="flex min-w-0 items-center gap-3 sm:gap-4">'), source.indexOf("Progression par type de frais"));

  it("photo à gauche du nom, puis « classe | année », à toutes les largeurs", () => {
    expect(card.indexOf("<StudentPhoto")).toBeGreaterThan(-1);
    expect(card.indexOf("<StudentPhoto")).toBeLessThan(card.indexOf("{student.nom} {student.postnom} {student.prenom}"));
    expect(card).toContain("{formatStudentClassName(student)} | {year.name}");
    expect(card).not.toContain("truncate");
  });

  it("la bande « X % payé » est la seule barre : fond pâle, partie foncée au pourcentage, texte dedans", () => {
    expect(card).toContain("overflow-hidden rounded px-2 py-1 text-xs font-semibold ${childProgressLabelTone(progress)}");
    expect(card).toContain("style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}");
    expect(card).toContain("${progressTone}");
    // Le texte répété sur la partie foncée n'est pas lu deux fois.
    expect(card.match(/\{formatPercentFr\(progress\)\} payé/g)).toHaveLength(2);
    expect(card.match(/aria-hidden="true"/g)).toHaveLength(1);
    expect(card).not.toContain("style={{ width:");
  });
});

describe("en-tête", () => {
  it("l'adresse n'est jamais coupée par « … » ; les autres informations et la hauteur ne changent pas", () => {
    const address = "128, avenue Kasa-Vubu, quartier Matonge, commune de Kalamu, Kinshasa";
    const html = renderToStaticMarkup(createElement(HeaderRotation, { items: [{ primary: "École fictive", secondary: "Devise" }, { primary: address, secondary: "+243 900 000 000" }], address: ` ${address} ` }));
    expect(html).toContain('class="relative h-9 min-w-0 flex-1"');
    expect(html.match(/<p class="([^"]*)">École fictive</)?.[1]).toContain("truncate");
    expect(html.match(/<p class="([^"]*)">128, avenue/)?.[1]).not.toContain("truncate");
    expect(read("src/components/layout/Header.tsx")).toContain("]} address={school.address} />");
  });
});

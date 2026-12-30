// 30/12/2026 (Pacifique, « OUI, code les fiches ») : haut commun des fiches d'un élève et d'un membre du personnel.
import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudentDetailPage } from "./StudentDetailPage";
import { AdminDrawer } from "../ui/AdminDrawer";
import { FicheTete } from "../ui/FicheTete";
import { openPageAtTop } from "../layout/tabScrollReset";
import { PersonnelProfileReadOnly } from "../personnel/PersonnelProfileReadOnly";
import { personnelFiche } from "../personnel/personnelFiche";

const read = (path: string) => readFileSync(path, "utf8").split("\r\n").join("\n");
/** Textes lus à l'écran, balises retirées. */
const textes = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|+/g, "|");
const LONG = "Kabongo-Tshibangu Mwamba Ilunga Jean-Christophe Emmanuel";

function eleve(role: string, student: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  const data = { students: [{ id: "e", schoolId: "s", schoolYearId: "y", nom: "Kabongo-Tshibangu", postnom: "Mwamba Ilunga", prenom: "Jean-Christophe Emmanuel", matricule: "ACD-27-0162", className: "8ème CTEB", sexe: "F", status: "ACTIVE", birthDate: "2012-04-05", address: "12, avenue Fictive", parentId: "p", ...student }], parents: [{ id: "p", schoolId: "s", fullName: "Ilunga Marie", studentIds: ["e"] }], feeTypes: [], payments: [], auditLogs: [] };
  return renderToStaticMarkup(createElement(StudentDetailPage, {
    studentId: "e", user: { id: "u", role, schoolId: "s" }, data, yearData: data, year: { id: "y", name: "2026-2027", status: "active", currency: "USD" },
    school: { id: "s", name: "École fictive", currency: "USD" }, updateData: () => undefined, onBack: () => undefined, createId: () => "x", formatArchiveDate: () => "30/12/2026", ...props,
  } as unknown as ComponentProps<typeof StudentDetailPage>));
}
const compte = { id: "a", role: "teacher", schoolId: "s", name: "Mbuyi Ilunga Anne", email: "anne@example.invalid", phone: "+243 900 000 000", status: "active", active: true, sectionIds: ["Secondaire"], section: "Secondaire" };
const fiche = { id: "a", personnelId: "a", schoolId: "s", matricule: "PER-000006", gender: "F", birthDate: "1990-04-05", birthPlace: "Kinshasa", address: "128, avenue Kasa-Vubu", contractType: "Contrat fictif", diploma: "Licence", observations: "Note fictive" };
function personnel(statut: string, enTete: boolean) {
  const personne = { ...compte, status: statut, active: statut === "active" } as never;
  const corps = createElement(PersonnelProfileReadOnly, { personnel: personne, profile: fiche as never, enTete });
  return enTete
    ? renderToStaticMarkup(createElement(AdminDrawer, { title: "Personnel — Mbuyi Ilunga Anne", fiche: personnelFiche(personne, fiche as never), onClose: () => undefined, closeLabel: "Fermer la fiche Personnel" } as never, corps))
    : renderToStaticMarkup(corps);
}

describe("fiche d'un élève : mêmes informations qu'avant pour chaque rôle", () => {
  // Les options de chaque rôle sont celles posées par App.tsx et StudyDirectorPortal.tsx.
  const ROLES: [string, Record<string, unknown>, boolean][] = [
    ["school_admin", {}, true], ["secretary", { canLinkParent: true }, true], ["study_director", { canLinkParent: false, showPayments: false, showParent: false }, false],
  ];
  it.each(ROLES)("%s", (role, props, parent) => {
    const page = textes(eleve(role, {}, props));
    for (const texte of [LONG, "8ème CTEB", "ACD-27-0162", "Actif", "Sexe|Féminin", "Date de naissance|", "Numéro pour le terminal : |ACD270162", "Adresse|12, avenue Fictive"]) expect(page).toContain(texte);
    expect(page.split("8ème CTEB")).toHaveLength(2);
    expect(page.includes("Parent|Ilunga Marie")).toBe(parent);
    expect(page.includes("Paiements")).toBe(parent);
    const archivee = textes(eleve(role, { status: "ARCHIVED", isDeleted: true, exitReason: "Départ fictif", deletedAt: "2026-12-30" }, props));
    for (const texte of ["Archivé", "Motif d'archivage|Départ fictif", "Date d'archivage|30/12/2026"]) expect(archivee).toContain(texte);
  });
  it("fiche ouverte depuis le Contrôle de la Coordination (en-tête à elle) : aucune information ajoutée", () => {
    const page = eleve("coordination_admin", {}, { header: createElement("header"), canLinkParent: false });
    expect(page).not.toContain("Numéro pour le terminal");
    expect(page).not.toContain("data-fiche-tete");
    expect(textes(page)).toContain("Parent|Ilunga Marie");
  });
  it("l'année n'est écrite que si ce n'est pas l'année en cours", () => {
    expect(eleve("school_admin")).not.toContain("data-fiche-eleve-annee");
    expect(eleve("school_admin", {}, { year: { id: "y", name: "2025-2026", status: "archived", currency: "USD" } })).toMatch(/data-fiche-eleve-annee[^>]*>2025-2026</);
  });
});

describe("fiche d'un membre du personnel : mêmes informations qu'avant", () => {
  it.each(["active", "disabled"])("compte %s", (statut) => {
    const avant = textes(personnel(statut, false)), apres = textes(personnel(statut, true));
    const absents = [...new Set(avant.split("|"))].filter((texte) => texte.trim() && !["Matricule", "Fonction", "Statut"].includes(texte) && !apres.includes(texte));
    expect(absents).toEqual([]);
    for (const texte of ["Mbuyi Ilunga Anne", "PER-000006", "Enseignant"]) expect(apres).toContain(texte);
  });
  it("nom lu du tiroir inchangé ; sur ordinateur, la barre du titre garde sa hauteur et la carte est dans la page", () => {
    const html = personnel("active", true);
    expect(html).toMatch(/<h2 id="([^"]+)" aria-label="Personnel — Mbuyi Ilunga Anne" class="hidden min-w-0 lg:block">Personnel<\/h2>/);
    const tete = html.slice(html.indexOf("data-drawer-head"), html.indexOf("data-drawer-body"));
    expect(tete).toMatch(/lg:hidden"><div[^>]*data-fiche-tete/);
    expect(html.slice(html.indexOf("data-drawer-body"))).toMatch(/hidden lg:block"><div [^>]*data-fiche-carte/);
    // Tiroir avec une barre de boutons fixe (Coordination) : la carte vient juste sous le titre, avant les boutons.
    const avecBoutons = renderToStaticMarkup(createElement(AdminDrawer, { title: "Personnel", toolbar: "PDF", fiche: personnelFiche(compte as never, fiche as never), onClose: () => undefined, closeLabel: "Fermer" } as never, "Corps"));
    expect(avecBoutons.match(/data-fiche-carte/g)).toHaveLength(1);
    expect(avecBoutons.indexOf("data-fiche-carte")).toBeLessThan(avecBoutons.indexOf("data-drawer-toolbar"));
    expect(html.match(/aria-label="Fermer la fiche Personnel"/g)).toHaveLength(1);
  });
  it("aucun « Matricule non renseigné » pendant le chargement de la fiche administrative", () => {
    const infos = (pret: boolean) => renderToStaticMarkup(personnelFiche(compte as never, undefined, pret).infos);
    expect(infos(false)).not.toContain("Matricule non renseigné");
    expect(infos(true)).toContain("Matricule non renseigné");
  });
});

describe("haut de fiche commun", () => {
  const html = renderToStaticMarkup(createElement(FicheTete, { photo: "J", nom: LONG, balise: "h1", infos: createElement("p", null, "8ème CTEB"), statut: "Archivé", archive: true }));
  it("statut juste sous la photo, de sa largeur exacte : une seule colonne fixe, rien d'autre dessous", () => {
    expect(html).toMatch(/<div class="flex w-\[3\.25rem\] shrink-0 flex-col gap-0\.5 min-\[360px\]:w-16"><div class="[^"]*" data-fiche-photo="true">J<\/div><span class="block [^"]*text-center[^"]*" data-fiche-statut="true">Archivé<\/span><\/div>/);
  });
  it("nom entier, jamais coupé ; la place de la croix (32) et 8 px sont réservés", () => {
    expect(html).toContain(`<h1 class="titre-fenetre">${LONG}</h1>`);
    expect(html).not.toMatch(/truncate|line-clamp|text-ellipsis/);
    expect(html).toContain('<span class="float-right h-9 w-10" aria-hidden="true"></span><h1');
  });
  it("bloc de droite : toute la hauteur de la photo et du statut, dernière ligne en bas ; nom sur une ligne, une information par ligne", () => {
    expect(html).toMatch(/<div class="group\/infos -mb-0\.5 -mt-1 flex min-w-0 flex-1 flex-col has-\[\[data-nom-long\]\]:-mt-0\.5" data-fiche-infos="true">/);
    expect(html).not.toContain("self-center");
    expect(html).toContain("mt-auto flex min-w-0 flex-col overflow-hidden");
    expect(html).toContain("group-data-[nom-court]/infos:flex-col");
    expect(html).toContain("group-data-[nom-court]/infos:justify-between");
  });
  it("la fiche s'ouvre tout en haut ; au retour, la liste revient où elle était", () => {
    const main = { scrollTop: 420 }, fenetre = { scrollTop: 35 };
    const remettre = openPageAtTop({ querySelectorAll: () => [main], scrollingElement: fenetre });
    expect([main.scrollTop, fenetre.scrollTop]).toEqual([0, 0]);
    remettre();
    expect([main.scrollTop, fenetre.scrollTop]).toEqual([420, 35]);
  });
  it("nom de plus de deux lignes : 15 px, taille écrite dans la règle commune des titres", () => {
    expect(read("src/styles/titres.css")).toMatch(/\.titre-fenetre\[data-nom-long\][^{]*\{ font-size: 0\.9375rem; line-height: 1\.25rem; \}/);
    expect(read("src/components/ui/FicheTete.tsx")).toContain("titre.offsetHeight > 2.5 * parseFloat(getComputedStyle(titre).lineHeight)");
  });
});

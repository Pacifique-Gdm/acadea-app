// 25/12/2026 : textes justifiés, coupure des mots en français, jamais un nom de personne, un matricule ou un numéro de série.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { texteSansNom, etiquetteCourte, ligneInfo } from "./coupureMots";

const read = (path: string) => readFileSync(path, "utf8").split("\r\n").join("\n");

describe("coupure des mots", () => {
  it.each([
    "Choisissez l’année à afficher. Une année archivée se consulte en lecture seule : aucune modification possible.",
    "Statistiques limitées à l'année scolaire sélectionnée.",
    "Votre compte Enseignant est actif. Veuillez contacter l'administration de votre établissement.",
    "Le PDF contient 12 lignes et 3 colonnes ; revenez à l'année 2026-2027 pour écrire.",
  ])("permise : %s", (texte) => expect(texteSansNom(texte)).toBe(true));

  it.each([
    "Voulez-vous supprimer le compte de Kabongo Ilunga Marie ?",
    "KABONGO est absent depuis trois jours dans cette classe.",
    "Kabongo Ilunga a été ajouté à la liste des élèves de la classe.",
    "Parent de : Mbuyi, inscrit depuis le début de l'année scolaire.",
    "La demande d'Ilunga a été envoyée à la direction des études.",
    "Le matricule ACD27A0162 est déjà utilisé par un autre élève.",
  ])("interdite, un nom ou un numéro est possible : %s", (texte) => expect(texteSansNom(texte)).toBe(false));

  it("étiquettes courtes jamais étirées ; une phrase l'est toujours", () => {
    for (const texte of ["ESSAI-h1 · 1ère Sciences", "1 parent / tuteur", "Minerval | 400,00 FC | 25/12/2026", "Entrée fictive · aucune clé", "Compte : ecole@example.invalid", "Solde après paiement : 330,00 FC", "Numéro pour le terminal : ESSAIC1", "Motif : Fournitures · Description : Fictif · Montant : 50,00 FC · Date : 25/12/2026 · Heure : 22:09 · Enregistré par : Compte fictif caissier"]) expect(etiquetteCourte(texte), texte).toBe(true);
    for (const texte of ["Aucun paiement sur cette période.", "Sur 100 FC encaissés, 18 FC ont été dépensés", "Horaire validé ou publié : modification de cette classe bloquée.", "", null]) expect(etiquetteCourte(texte), String(texte)).toBe(false);
  });

  it("exception : « Ajouté par… le… » reste à gauche ; une phrase reste justifiée", () => {
    for (const texte of ["Ajouté par Kabongo Ilunga Marie le 25/12/2026 à 18 h 09", "Modifié par Compte fictif le 24/12/2026", "Validée par Direction des études le 3 décembre 2026", "Version publiée : 1, le 25/12/2026 à 18 h 09 par Compte fictif coordination.", "Créée le 24/12/2026 à 07 h 00", "Modifiée par : Mbuyi Jean · le 24/12/2026", "Paiement enregistré par Mbuyi Jean le 24/12/2026", "Dernière modification par Mbuyi Jean le 24/12/2026"]) expect(ligneInfo(texte), texte).toBe(true);
    for (const texte of ["Enseignants créés par l’Administrateur et affectations pédagogiques.", "La demande a été envoyée le 12/12/2026 à la direction des études.", "Le document est validé par la direction le 12/12/2026.", "Les périodes historiques restent partagées ; les nouvelles périodes ciblent les classes.", "Ajoutez un élève le 12/12/2026 au plus tard.", "", null]) expect(ligneInfo(texte), String(texte)).toBe(false);
    const css = read("src/styles/textesJustifies.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/\[data-ligne-info\][^{}]*\{ text-align: justify;/);
    expect(css).toMatch(/\[data-ligne-info\]:not\([^{]*\{ text-align: left; \}/);
  });

  it("la règle commune ne change jamais un caractère d'un texte (montants, guillemets, deux-points)", () => {
    expect(read("src/utils/coupureMots.ts")).not.toMatch(/\\u00a0|\.data = |textContent = |nodeValue|innerHTML/);
  });

  it("aucun mot coupé par défaut ; permis seulement avec la marque ; démarré avec l'application", () => {
    const css = read("src/styles/textesJustifies.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/hyphens: auto/g)).toHaveLength(2);
    expect(css).toMatch(/\[data-coupe\][^{]*\{ -webkit-hyphens: auto; hyphens: auto; \}/);
    // Le dernier mot peut être coupé aussi (sinon grands vides à 320), jamais avec un reste de moins de 3 lettres.
    expect(css).toContain("hyphenate-limit-chars: 5 2 3;");
    expect(css).toMatch(/\[data-coupe\][^{]*::after \{ content: ""; display: inline-block; width: 0; \}/);
    expect(read("src/main.tsx")).toContain("startCoupureMots();");
    expect(read("index.html")).toContain('<html lang="fr">');
  });
});

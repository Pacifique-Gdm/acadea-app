// 25/12/2026 : textes justifiés, coupure des mots en français, jamais un nom de personne, un matricule ou un numéro de série.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { texteSansNom, etiquetteCourte } from "./coupureMots";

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
    for (const texte of ["ESSAI-h1 · 1ère Sciences", "1 parent / tuteur", "Entrée fictive · aucune clé", "Compte : ecole@example.invalid"]) expect(etiquetteCourte(texte), texte).toBe(true);
    for (const texte of ["Aucun paiement sur cette période.", "Sur 100 FC encaissés, 18 FC ont été dépensés", "", null]) expect(etiquetteCourte(texte), String(texte)).toBe(false);
  });

  it("aucun mot coupé par défaut ; permis seulement avec la marque ; démarré avec l'application", () => {
    const css = read("src/styles/textesJustifies.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/hyphens: auto/g)).toHaveLength(2);
    expect(css).toMatch(/\[data-coupe\][^{]*\{ -webkit-hyphens: auto; hyphens: auto; \}/);
    expect(read("src/main.tsx")).toContain("startCoupureMots();");
    expect(read("index.html")).toContain('<html lang="fr">');
  });
});

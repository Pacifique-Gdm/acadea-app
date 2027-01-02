// 25/12/2026 : textes justifiés, et depuis le 29/12/2026 aucun mot coupé automatiquement.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { etiquetteCourte, ligneInfo } from "./coupureMots";

const read = (path: string) => readFileSync(path, "utf8").split("\r\n").join("\n");

describe("textes justifiés", () => {
  it("étiquettes courtes jamais étirées ; une phrase l'est toujours", () => {
    for (const texte of ["ESSAI-h1 · 1ère Sciences", "1 parent / tuteur", "Minerval | 400,00 FC | 25/12/2026", "Entrée fictive · aucune clé", "Compte : ecole@example.invalid", "Solde après paiement : 330,00 FC", "Numéro pour le terminal : ESSAIC1", "Motif : Fournitures · Description : Fictif · Montant : 50,00 FC · Date : 25/12/2026 · Heure : 22:09 · Enregistré par : Compte fictif caissier"]) expect(etiquetteCourte(texte), texte).toBe(true);
    for (const texte of ["Aucun paiement sur cette période.", "Sur 100 FC encaissés, 18 FC ont été dépensés", "Horaire validé ou publié : modification de cette classe bloquée.", "", null]) expect(etiquetteCourte(texte), String(texte)).toBe(false);
  });

  it("exception : « Ajouté par… le… » reste à gauche ; une phrase reste justifiée", () => {
    for (const texte of ["Préparé par Marie Kasongo, Directrice des études le 28/12/2026 à 08:00", "Commencé par Marie Kasongo, Directrice des études le 05/01/2027 à 09:00", "Ajouté par Kabongo Ilunga Marie le 25/12/2026 à 18 h 09", "Modifié par Compte fictif le 24/12/2026", "Validée par Direction des études le 3 décembre 2026", "Version publiée : 1, le 25/12/2026 à 18 h 09 par Compte fictif coordination.", "Créée le 24/12/2026 à 07 h 00", "Modifiée par : Mbuyi Jean · le 24/12/2026", "Paiement enregistré par Mbuyi Jean le 24/12/2026", "Dernière modification par Mbuyi Jean le 24/12/2026"]) expect(ligneInfo(texte), texte).toBe(true);
    for (const texte of ["Enseignants créés par l’Administrateur et affectations pédagogiques.", "La demande a été envoyée le 12/12/2026 à la direction des études.", "Le document est validé par la direction le 12/12/2026.", "Les périodes historiques restent partagées ; les nouvelles périodes ciblent les classes.", "Ajoutez un élève le 12/12/2026 au plus tard.", "", null]) expect(ligneInfo(texte), String(texte)).toBe(false);
    const css = read("src/styles/textesJustifies.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/\[data-ligne-info\][^{}]*\{ text-align: justify;/);
    expect(css).toMatch(/\[data-ligne-info\]:not\([^{]*\{ text-align: left; \}/);
  });

  it("la règle commune ne change jamais un caractère d'un texte (montants, guillemets, deux-points)", () => {
    expect(read("src/utils/coupureMots.ts")).not.toMatch(/\\u00a0|\.data = |textContent = |nodeValue|innerHTML/);
  });

  it("aucun mot coupé automatiquement, sur aucun écran (Pacifique, 29/12/2026) ; démarré avec l'application", () => {
    const styles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((item) => item.isDirectory() ? styles(`${dir}/${item.name}`) : /\.(css|tsx?)$/.test(item.name) && !/\.test\./.test(item.name) ? [`${dir}/${item.name}`] : []);
    for (const path of styles("src")) expect(read(path), path).not.toMatch(/hyphens(?:: ?|: ?["'])auto|hyphens-auto|data-coupe|data-texte-gauche/);
    expect(read("src/styles/textesJustifies.css")).toContain(":root { -webkit-hyphens: manual; hyphens: manual; }");
    expect(read("src/main.tsx")).toContain("startCoupureMots();");
    expect(read("index.html")).toContain('<html lang="fr">');
  });
});

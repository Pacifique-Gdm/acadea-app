import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generatePassword, ownPasswordProblem } from "../../services/userAccounts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Changer mon mot de passe (Menu)", () => {
  it("est dans le Menu de chaque rôle, juste avant Apparence", () => {
    expect(read("../../modules/platform/PlatformModule.tsx")).toMatch(/<OwnPasswordEntry email=\{user\.email\} \/>\s*<AppearanceSettings \/>/);
    // 14/12/2026 : Menu en familles pour tous les rôles : « Mon espace » (modèle commun) met le mot de passe juste avant Apparence.
    expect(read("../../modules/menu/RoleMenuFamilies.tsx")).toMatch(/<OwnPasswordEntry email=\{user\.email\} trigger=\{trigger\} \/> \},\s*\{ key: "appearance"/);
    for (const file of [
      "../../modules/menu/MenuModule.tsx", "../../modules/coordination/CoordinationMenu.tsx",
      "../../modules/parent/ParentPortal.tsx", "../../modules/studies/StudyDirectorPortal.tsx",
      "../../modules/discipline/DisciplinePortal.tsx", "../../modules/teacher/TeacherPortal.tsx",
      "../../modules/advisors/PedagogicalAdvisorPortal.tsx", "../../modules/advisors/OrientationAdvisorPortal.tsx",
    ]) expect(read(file), file).toContain("myOwnSpaceFamily(");
    // Secrétaire (Menu en familles, 12/12/2026) : dans « Mon espace », « Changer mon mot de passe » juste avant « Apparence ».
    expect(read("../../modules/secretary/SecretaryMenuModule.tsx")).toMatch(/<OwnPasswordEntry email=\{user\.email\} trigger=\{trigger\} \/> \},\s*\{ key: "appearance"/);
  });

  it("demande l'actuel puis le nouveau deux fois, sans obligation ni faux message de réussite", () => {
    const source = read("./OwnPasswordEntry.tsx");
    expect(source).toContain('label="Mot de passe actuel"');
    expect(source).toContain('label="Nouveau mot de passe"');
    expect(source).toContain('label="Confirmer le nouveau mot de passe"');
    expect(source).toContain("grid min-w-0 grid-cols-2 gap-2");
    expect(source).not.toContain("Exemple de message");
    expect(source).not.toContain(">Afficher<");
    expect(ownPasswordProblem("a", "123456", "123457")).toBe("Les deux nouveaux mots de passe ne sont pas identiques.");
    expect(ownPasswordProblem("a", "12345", "12345")).toContain("au moins 6");
    expect(ownPasswordProblem("", "123456", "123456")).toBe("Tapez votre mot de passe actuel.");
    expect(ownPasswordProblem("ancien1", "nouveau1", "nouveau1")).toBe("");
  });

  it("n'envoie jamais le mot de passe au serveur Acadéa (Firebase seulement)", () => {
    const service = read("../../services/userAccounts.ts");
    expect(service).toContain("reauthenticateWithCredential");
    expect(service).toContain('{ action: "own-password-changed" }');
  });
});

describe("Modifier l'utilisateur (Super admin)", () => {
  it("œil dans le champ, Générer en pleine largeur, Annuler et Enregistrer à 50/50", () => {
    const source = read("./UserAccountDrawer.tsx");
    expect(source).toContain("<PasswordField");
    expect(source).not.toContain(">Afficher<");
    expect(source).toContain('className="secondary-button w-full min-w-0 justify-center" disabled={saving} onClick={() => { setPassword(generatePassword()); setPasswordVisible(true); }}');
    expect(source).toContain("grid min-w-0 grid-cols-2 gap-2");
    expect(source).toContain('placeholder="Laisser vide pour ne pas le changer"');
  });

  it("montre Nom, Post-nom, Prénom et Sexe pour tous les comptes (un seul nom avec la fiche)", () => {
    const source = read("./UserAccountDrawer.tsx");
    expect(source).toContain("<PersonNameFields");
  });

  it("génère 10 caractères sans lettres ambiguës, différents à chaque fois", () => {
    const first = generatePassword();
    expect(first).toMatch(/^[a-km-np-zA-HJ-NP-Z2-9]{10}$/);
    expect(generatePassword()).not.toBe(first);
  });
});

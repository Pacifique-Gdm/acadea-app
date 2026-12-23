// 6/12/2026 — petit lot d'affichage : « Email » devient « E-mail » partout (textes visibles), pas de faux « (0) »
// dans le choix des écoles de la Coordination, fond sombre de la page de la Coordination.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8").split("\r\n").join("\n");
const sources = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => {
  const path = `${dir}/${name}`;
  if (statSync(join(root, path)).isDirectory()) return sources(path);
  return /\.(tsx?|js)$/.test(name) && !/\.(test|spec)\./.test(name) ? [path] : [];
});

// Exceptions nommées : seul le texte exact indiqué est retiré avant la recherche, le reste du fichier est vérifié.
const IMPOSED: Record<string, string> = {
  // Format imposé par le modèle HikVision, colonne vide, jamais affiché.
  "src/utils/terminalExport.ts": '"Contact", "Email", "Effective Time"',
};

describe("« E-mail » partout", () => {
  it("plus aucun mot « Email » tout seul dans le code de l'application et du serveur", () => {
    const left = [...sources("src"), ...sources("api")].filter((path) => /\bEmail\b/.test(read(path).split(IMPOSED[path] ?? "\u0000").join("")));
    expect(left).toEqual([]);
  }, 60000); // relit tous les fichiers : lent sur un PC chargé

  it("les textes visibles disent « E-mail » / « e-mail »", () => {
    expect(read("src/components/auth/LoginScreen.tsx")).toContain('"E-mail ou mot de passe incorrect."');
    expect(read("src/modules/menu/MenuModule.tsx")).toContain('<Field label="E-mail" value={schoolForm.email}');
    expect(read("src/modules/messages/MessagesModule.tsx")).toContain('placeholder="Rechercher parent, téléphone ou e-mail"');
    expect(read("src/modules/parent/ParentPortal.tsx")).toContain('<Metric label="E-mail" value={user.email} />');
    expect(read("src/modules/platform/PlatformModule.tsx")).toContain('<Field label="E-mail admin école"');
    expect(read("api/_lib/firebaseAdmin.js")).toContain('"Cette adresse e-mail est déjà utilisée"');
    expect(read("src/modules/coordination/SubCoordinationManagement.tsx")).toContain('font-medium">E-mail<input');
  });

  it("les noms de champs de la base restent « email »", () => {
    expect(read("src/modules/menu/MenuModule.tsx")).toContain("schoolForm.email");
    expect(read("src/modules/platform/PlatformModule.tsx")).toContain('type="email"');
  });
});

describe("Coordination : pas de faux « (0) » pendant le chargement", () => {
  it("le choix des écoles montre « (…) » au premier chargement", () => {
    expect(read("src/modules/coordination/CoordinationDashboard.tsx")).toContain('"Toutes les écoles"}{firstLoad ? " (…)" : ` (${formatCount(schools.length)})`}</option>');
  });
});

describe("mode sombre : fond de la page de la Coordination", () => {
  it("la classe écrite en majuscules a aussi son fond sombre", () => {
    expect(read("src/modules/coordination/CoordinationPortal.tsx")).toContain("bg-[#F5F7FB]");
    expect(read("src/styles.css")).toContain("html.dark .bg-\\[\\#F5F7FB\\]:not(.acadea-pdf *),");
  });
});

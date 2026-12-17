import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 17/12/2026 (décision de Pacifique) : la case « Responsable des réglages de la section » n'existe plus.
// Les anciens choix (collection sectionSettingsManagers) restent enregistrés : RIEN n'est effacé ni réécrit.
const files = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
  return /\.(js|ts|tsx|mjs)$/.test(name) && !/\.test\.|\.rules\.ts$/.test(name) ? [path] : [];
});
const cache = new Map();
const read = (path) => { if (!cache.has(path)) cache.set(path, readFileSync(path, "utf8")); return cache.get(path); };
const sources = [...files("api"), ...files("src")];

describe("anciens choix « responsable de section » : rien n'est effacé", () => {
  it("le serveur ne retire plus aucune désignation quand un compte change ou est archivé", () => {
    const source = read("api/provision-school-account.js");
    expect(source).not.toContain("prepareManagerCleanup");
    expect(source).not.toContain("managerCleanup");
    expect(source).not.toContain("setSectionSettingsManager(");
  });

  it("l'ancienne action répond « n'existe plus » sans rien écrire", () => {
    const source = read("api/provision-school-account.js");
    const start = source.indexOf('if (action === "set-section-settings-manager")');
    const block = source.slice(start, source.indexOf("return;", start));
    expect(start).toBeGreaterThan(0);
    expect(block).toContain("410");
    expect(block).not.toMatch(/\.(set|update|delete|create)\(|runTransaction|batch/);
  });

  it("aucun fichier de l'application ou du serveur (hors ancien module non appelé) n'écrit ni ne lit sectionSettingsManagers", () => {
    const used = sources
      .filter((path) => !path.replace(/\\/g, "/").endsWith("api/_lib/sectionSettingsManagers.js"))
      .filter((path) => /sectionSettingsManagers\/|SECTION_MANAGERS_COLLECTION|"sectionSettingsManagers"|set-section-settings-manager"\s*[,}]/.test(read(path)) && !path.endsWith("provision-school-account.js"));
    expect(used).toEqual([]);
    // L'ancien module n'est plus importé par aucun fichier.
    const importers = sources.filter((path) => /from "\.\/(_lib\/)?sectionSettingsManagers\.js"/.test(read(path)));
    expect(importers).toEqual([]);
  }, 60000);

  it("l'écran n'a plus la case ni l'appel au serveur", () => {
    const personnel = read("src/modules/menu/PersonnelDrawerContent.tsx");
    expect(personnel).not.toContain("SectionSettingsManagerField");
    expect(personnel).not.toContain("Responsable des réglages");
    const screen = sources.filter((path) => !path.replace(/\\/g, "/").startsWith("api/")).filter((path) => /set-section-settings-manager|setSectionSettingsManager|useSectionSettingsManagers|SectionManagedBy/.test(read(path)));
    expect(screen).toEqual([]);
  }, 60000);
});

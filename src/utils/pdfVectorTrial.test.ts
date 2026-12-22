import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyPdfVectorTrialClaims, pdfVectorTrialAccount } from "./pdfVectorTrial";
import { pdfVectorTextActive } from "./pdfVectorText";

const require = createRequire(import.meta.url);
const { TRIAL_MARK, findTrialMark } = require("../../scripts/verifyPdfTrialAbsent.cjs") as { TRIAL_MARK: string; findTrialMark: (dir: string) => string[] };

function build(env: string, projectId: string) {
  vi.stubEnv("VITE_APP_ENV", env);
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", projectId);
}

describe("réglage d'essai des PDF d'argent (site d'essai seulement)", () => {
  afterEach(() => {
    applyPdfVectorTrialClaims(null);
    vi.unstubAllEnvs();
  });

  it("production : aucun effet, même avec la marque sur le compte", () => {
    build("production", "acadea-production");
    applyPdfVectorTrialClaims({ acadeaPdfVraiTexteEssai: true });
    expect(pdfVectorTrialAccount()).toBe(false);
    expect(pdfVectorTextActive(false)).toBe(false);
  });

  it("site d'essai : actif seulement pour un compte marqué par l'outil d'administration", () => {
    build("staging", "acadea-staging");
    applyPdfVectorTrialClaims({ role: "school_admin" });
    expect(pdfVectorTextActive(false)).toBe(false);
    applyPdfVectorTrialClaims({ acadeaPdfVraiTexteEssai: "true" });
    expect(pdfVectorTextActive(false)).toBe(false);
    applyPdfVectorTrialClaims({ acadeaPdfVraiTexteEssai: true });
    expect(pdfVectorTextActive(false)).toBe(true);
    applyPdfVectorTrialClaims(null); // déconnexion
    expect(pdfVectorTextActive(false)).toBe(false);
  });

  it("environnement staging relié à un autre projet : aucun effet", () => {
    build("staging", "acadea-production");
    applyPdfVectorTrialClaims({ acadeaPdfVraiTexteEssai: true });
    expect(pdfVectorTrialAccount()).toBe(false);
  });

  it("jamais activable par l'adresse, le stockage du navigateur ou un bouton", () => {
    const source = readFileSync(join(__dirname, "pdfVectorTrial.ts"), "utf8");
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|location|URLSearchParams|document\.|window\.|cookie/);
    // Seule la connexion (droits du compte) appelle le réglage.
    const auth = readFileSync(join(__dirname, "../services/auth.ts"), "utf8");
    expect(auth.match(/applyPdfVectorTrialClaims\(/g)).toHaveLength(2);
    expect(auth).toContain("applyPdfVectorTrialClaims(result.claims)");
  });

  it("la construction de production est refusée si le réglage d'essai y reste", () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["build:production"]).toMatch(/vite build --mode production && node scripts\/verifyPdfTrialAbsent\.cjs dist$/);
    const dir = mkdtempSync(join(tmpdir(), "acadea-essai-pdf-"));
    try {
      mkdirSync(join(dir, "assets"));
      writeFileSync(join(dir, "assets", "index.js"), "const a=1;");
      expect(findTrialMark(dir)).toEqual([]);
      writeFileSync(join(dir, "assets", "auth.js"), `x.${TRIAL_MARK}===!0`);
      expect(findTrialMark(dir)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

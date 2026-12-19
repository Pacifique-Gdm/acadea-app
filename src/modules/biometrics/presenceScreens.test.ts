// Lot 2 présence (maquettes P1, P2a, P2b, P3 validées par Pacifique le 19/12/2026) : règles d'affichage et de droits des écrans.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TerminalSyncPanel } from "../platform/TerminalSyncPanel";
import { lastPassageText } from "./presenceDesk";
import type { BiometricTerminal } from "../../types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const desk = read("./PresenceDeskPage.tsx");
const sheet = read("./StaffAttendanceSheet.tsx");
const panel = read("../platform/TerminalSyncPanel.tsx");
const screens = [desk, sheet, panel, read("./presenceDesk.ts")];

describe("Aucun texte de maquette, vrais noms", () => {
  it("ni « MAQUETTE », ni « Logique B », ni « 5 + 2 + 1 + 1 », ni « Nom complet », ni « Africa/ »", () => {
    for (const source of screens) expect(source).not.toMatch(/MAQUETTE|Logique B|\d \+ \d \+ \d|Nom complet|Fictif|"Africa\/Kinshasa \(/);
  });
  it("pas de colonne « Matricule » en double avec le numéro pour le terminal", () => {
    for (const source of [desk, sheet]) {
      expect(source).toContain('"Numéro pour le terminal"');
      expect(source).not.toMatch(/"Matricule"/);
    }
  });
});

describe("Listes sous 900 px, tableaux au-dessus : titres de colonnes jamais coupés", () => {
  it("chaque tableau est caché sous 900 px et doublé d'une liste", () => {
    for (const [source, count] of [[desk, 2], [sheet, 1]] as const) {
      expect(source.match(/hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-\[900px\]:block/g)?.length).toBe(count);
      expect(source.match(/grid min-w-0 gap-2 min-\[900px\]:hidden/g)?.length).toBe(count);
      expect(source.match(/<th key=\{title\} className="whitespace-nowrap/g)?.length).toBe(count);
    }
  });
});

describe("Fiche de présence (P3)", () => {
  it("« PDF du jour » sur toute la largeur, à 320 comme sur ordinateur", () => {
    expect(sheet).toMatch(/className="pdf-export-button w-full justify-center" data-pdf-du-jour/);
    expect(sheet).not.toMatch(/sm:w-auto|md:w-auto|lg:w-auto/);
  });
  it("chiffres sur la même sélection que la liste (recherche et fonction)", () => {
    expect(sheet).toContain("const { rows, totals } = useMemo(() => buildDaySheet(shownPeople, passages)");
  });
});

describe("Drawers en pleine largeur sur ordinateur, avec la croix seulement", () => {
  const root = new URL("../../", import.meta.url);
  const src = (path: string) => readFileSync(new URL(path, root), "utf8");
  it("Administrateur, Secrétaire, Directeur de discipline et Super admin", () => {
    expect(src("modules/menu/MenuModule.tsx")).toContain('width={activeMenuSection === "biometrics" || activeMenuSection === "staffAttendance" ? "full" : undefined}');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toContain('<AdminDrawer title="Fiche de présence" width="full"');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toMatch(/"Empreintes et Cartes"\} width="full"/);
    expect(src("modules/discipline/DisciplinePortal.tsx")).toContain('<AdminDrawer title="Empreintes et Cartes · Élèves" width="full"');
    expect(src("modules/platform/PlatformModule.tsx")).toContain('<AdminDrawer title="Terminal biométrique" width="full"');
  });
  it("aucun bouton Actualiser ni flèche ronde dans ces écrans", () => {
    for (const source of screens) expect(source).not.toMatch(/RefreshCw|RotateCw|Actualiser/);
  });
});

describe("Droits : chacun son écran", () => {
  const root = new URL("../../", import.meta.url);
  const src = (path: string) => readFileSync(new URL(path, root), "utf8");
  it("Directeur de discipline : élèves ; Administrateur et Secrétaire : personnel", () => {
    expect(src("modules/discipline/DisciplinePortal.tsx")).toContain('<PresenceDeskPage schoolId={school.id} scope="students" />');
    expect(src("modules/menu/MenuModule.tsx")).toContain('if (sectionId === "biometrics" && canReadAdmin) return <PresenceDeskPage schoolId={school.id} scope="personnel" />;');
    expect(src("modules/menu/MenuModule.tsx")).toContain('if (sectionId === "staffAttendance" && canReadAdmin) return <StaffAttendanceSheet school={school} />;');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toContain('<PresenceDeskPage schoolId={school.id} scope="personnel" />');
  });
  it("aucun écran ne lit la base directement : tout passe par le serveur", () => {
    for (const source of screens) expect(source).not.toMatch(/firebase\/firestore|onSnapshot|getDocs|collection\(/);
  });
});

describe("« Bientôt disponible » : en bleu (information), jamais en rouge", () => {
  it("nulle part dans un message rouge", () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) files.push(path);
    });
    walk(fileURLToPath(new URL("../../", import.meta.url)));
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/tone="error"[^\n]{0,80}Bientôt disponible/);
    }
  });
});

describe("Super admin (P1)", () => {
  const terminal = { id: "t1", terminalId: "t1", schoolId: "s1", serialNumber: "SN1", brand: "HikVision", model: "DS-K1T804AMF", name: "Entrée", location: "", status: "connected",
    createdAt: "2026-12-14T09:00:00Z", updatedAt: "2026-12-14T09:00:00Z", keyStatus: "active", keyIssuedAt: "2026-12-14T09:12:00Z", lastSyncAt: "2026-12-18T08:00:00Z",
    lastClockOffsetSeconds: -17, timeZoneMismatch: true, clockNeedsCheck: false } as BiometricTerminal;
  const markup = renderToStaticMarkup(createElement(TerminalSyncPanel, { terminal, timeZone: "Africa/Kinshasa" }));
  it("clé active, dates à l'heure de Kinshasa, « Kinshasa (UTC+1) »", () => {
    expect(markup).toContain("Connexion d&#x27;Acadéa Sync");
    expect(markup).toContain(">Active<");
    expect(markup).toContain("le\u00a014/12/2026 à\u00a010\u00a0h\u00a012");
    expect(markup).toContain("le\u00a018/12/2026 à\u00a009\u00a0h\u00a000");
    expect(markup).toContain("Heure de l&#x27;école : Kinshasa (UTC+1).");
    expect(markup).toContain("Nouvelle clé");
    expect(markup).toContain("Annuler la clé");
  });
  it("vérification exigée : « Carte ou empreinte » par défaut, et l'écart d'horloge", () => {
    expect(markup).toMatch(/aria-checked="true"[^>]*>.*?Carte ou empreinte/);
    expect(markup).toContain("−17\u00a0s");
    expect(markup).toContain(">juste<");
    expect(markup).toContain(">différent<");
  });
  it("la clé n'est jamais dans la page avant d'être créée ; « Clé perdue » en note grise", () => {
    expect(markup).not.toContain("data-terminal-key");
    expect(panel).toContain('<p className="text-sm text-slate-500">Clé perdue : créez-en une nouvelle');
  });
});

describe("Dernier passage", () => {
  const base = { personType: "student" as const, personId: "a", name: "A", terminalNumber: "ACD270162", fingerprintAt: null, cardAt: null };
  it("« 18/12 à 07 h 25 », « 18/12, à vérifier », « aucun passage compté »", () => {
    expect(lastPassageText({ ...base, last: { localDate: "2026-12-18", localTime: "07:25", outcome: "present" } })).toBe("18/12 à 07\u00a0h\u00a025");
    expect(lastPassageText({ ...base, last: { localDate: "2026-12-18", localTime: "07:38", outcome: "to_check" } })).toBe("18/12, à vérifier");
    expect(lastPassageText({ ...base, last: null })).toBe("aucun passage compté");
  });
});

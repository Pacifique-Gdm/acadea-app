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
    expect(sheet).toContain("const { rows, tiles } = useMemo(() => presence ? buildStaffDaySheet(shownPeople, passages, presence, overview?.timeZone)");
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
    // 22/12/2026 : + onglet « Préparer le terminal » (terminalExport), donné seulement à l'Administrateur et au Secrétaire.
    expect(src("modules/menu/MenuModule.tsx")).toContain('if (sectionId === "biometrics" && canReadAdmin) return <PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={{ schoolId: school.id, schoolYearId: selectedYear.id, schoolName: school.name, students: yearData.students }} />;');
    expect(src("modules/menu/MenuModule.tsx")).toContain('if (sectionId === "staffAttendance" && canReadAdmin) return <StaffAttendanceSheet school={school} />;');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toContain('<PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={user.role === "secretary" ? { schoolId: school.id, schoolYearId: year.id, schoolName: school.name, students: yearData.students } : undefined} />');
    expect(src("modules/discipline/DisciplinePortal.tsx")).not.toContain("terminalExport");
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

describe("Super admin : une clé par appareil (22/12/2026)", () => {
  const terminal = { id: "t1", terminalId: "t1", schoolId: "s1", serialNumber: "SN1", brand: "HikVision", model: "DS-K1T804AMF", name: "Entrée", location: "", status: "connected",
    createdAt: "2026-12-14T09:00:00Z", updatedAt: "2026-12-14T09:00:00Z", keyStatus: "active", keyIssuedAt: "2026-12-14T09:12:00Z", lastSyncAt: "2026-12-22T07:30:00Z",
    keyDevices: {
      pc: { lastSyncAt: "2026-12-22T07:00:00Z" },
      a1b2c3d4e5f6: { name: "Téléphone", status: "active", issuedAt: "2026-12-20T08:00:00Z", revokedAt: null, lastSyncAt: "2026-12-22T07:30:00Z" },
      ffffffffffff: { name: "Ancienne tablette", status: "revoked", issuedAt: "2026-12-15T08:00:00Z", revokedAt: "2026-12-19T08:00:00Z", lastSyncAt: null },
    } } as BiometricTerminal;
  const markup = renderToStaticMarkup(createElement(TerminalSyncPanel, { terminal, timeZone: "Africa/Kinshasa" }));
  it("PC d'abord, puis chaque appareil avec son état et son dernier envoi", () => {
    const order = ['data-terminal-device="pc"', 'data-terminal-device="ffffffffffff"', 'data-terminal-device="a1b2c3d4e5f6"'].map((mark) => markup.indexOf(mark));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup).toContain(">Téléphone<");
    expect(markup).toContain("le\u00a022/12/2026 à\u00a008\u00a0h\u00a030");
    expect(markup).toContain("le\u00a022/12/2026 à\u00a008\u00a0h\u00a000");
    expect(markup).toContain(">Annulée<");
    expect(markup).toContain("Ajouter un appareil");
  });
  it("aucune clé ni empreinte de clé dans la page", () => {
    expect(markup).not.toContain("data-terminal-key");
    expect(markup).not.toMatch(/acs_|keyHash/);
  });
  // 24/12/2026 (Pacifique) : tous les appareils ont exactement les mêmes actions et le même aspect.
  const cardOf = (id: string) => { const start = markup.indexOf(`data-terminal-device="${id}"`); const next = markup.indexOf("data-terminal-device=", start + 5); return markup.slice(start, next < 0 ? markup.indexOf("<form", start) : next); };
  const actionsOf = (id: string) => { const card = cardOf(id); const start = card.indexOf("data-terminal-device-actions"); return card.slice(start, card.indexOf("</div>", start)); };
  it("PC et Téléphone : « Nouvelle clé » et « Annuler la clé » identiques, note bleue au nom de l'appareil", () => {
    expect(markup.match(/>Nouvelle clé</g)).toHaveLength(2);
    expect(markup.match(/>Annuler la clé</g)).toHaveLength(2);
    expect(actionsOf("a1b2c3d4e5f6")).toBe(actionsOf("pc"));
    expect(cardOf("pc")).toContain("«\u00a0Nouvelle clé\u00a0» remplace celle de «\u00a0PC\u00a0»\u00a0: Acadéa Sync sur cet appareil devra recevoir la nouvelle.");
    expect(cardOf("a1b2c3d4e5f6")).toContain("«\u00a0Nouvelle clé\u00a0» remplace celle de «\u00a0Téléphone\u00a0»\u00a0: Acadéa Sync sur cet appareil devra recevoir la nouvelle.");
  });
  it("appareil annulé : seulement « Créer la clé », pour tous, PC compris", () => {
    const revokedPc = renderToStaticMarkup(createElement(TerminalSyncPanel, { terminal: { ...terminal, keyStatus: "revoked" } as BiometricTerminal, timeZone: "Africa/Kinshasa" }));
    const tablet = actionsOf("ffffffffffff");
    expect(tablet).toContain("Créer la clé");
    expect(tablet).not.toMatch(/Nouvelle clé|Annuler la clé/);
    expect(revokedPc.slice(revokedPc.indexOf("data-terminal-device-actions"))).toContain(tablet);
  });
  it("aucune action sur une clé valable sans la question Non / Oui ; la croix ferme la question seule", () => {
    expect(panel).toContain('onClick={() => setQuestion({ action: "issue", deviceId: device.id })}>Nouvelle clé<');
    expect(panel).toContain('onClick={() => setQuestion({ action: "revoke", deviceId: device.id })}>Annuler la clé<');
    expect(panel).toContain("onClick={closeQuestion}>Non<");
    expect(panel.match(/>Oui<\/ButtonLoading>/g)).toHaveLength(2);
    expect(panel).toContain("useBackLevel(Boolean(question)");
    expect(markup).not.toContain("data-terminal-device-question");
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

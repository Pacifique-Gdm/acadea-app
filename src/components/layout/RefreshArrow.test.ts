import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ failed: false, reloading: false }));
vi.mock("../ui/loadFailures", () => ({ useLoadFailures: () => state, reloadFailures: vi.fn() }));
import { RefreshArrow } from "./RefreshArrow";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
/** Écrans de l'application, sans les tests. */
const screens = (readdirSync("src", { recursive: true }) as string[]).map((path) => `src/${path.replace(/\\/g, "/")}`).filter((path) => path.endsWith(".tsx") && !path.includes(".test."));
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const arrow = (refreshing = false) => renderToStaticMarkup(createElement(RefreshArrow, { onRefresh: vi.fn(), refreshing }));

describe("flèche ↻ de l'en-tête", () => {
  beforeEach(() => { state.failed = false; state.reloading = false; });

  it("sans échec : la flèche d'aujourd'hui, sans point", () => {
    expect(arrow()).toContain('aria-label="Actualiser"');
    expect(arrow()).not.toContain("refresh-failed-dot");
  });

  it("données non chargées : point rouge, avec un texte pour les lecteurs d'écran", () => {
    state.failed = true;
    expect(arrow()).toContain("refresh-failed-dot");
    expect(arrow()).toContain("bg-red-600");
    expect(arrow()).toContain("Actualiser : des données n&#x27;ont pas pu être chargées");
  });

  it("pendant la reprise : elle tourne et ne peut pas être appuyée une seconde fois", () => {
    state.failed = true; state.reloading = true;
    expect(arrow()).toContain("animate-spin");
    expect(arrow()).toContain("disabled");
    expect(arrow()).toContain("Actualisation en cours");
    expect(arrow()).not.toContain("refresh-failed-dot");
  });
});

describe("en-têtes et messages de toute l'application", () => {
  it("l'en-tête ne contient aucun message (école, Coordination, Plateforme)", () => {
    for (const path of ["src/components/layout/Header.tsx", "src/modules/coordination/CoordinationPortal.tsx", "src/modules/platform/PlatformModule.tsx"]) {
      const source = read(path);
      const headers = source.match(/<header[\s>][\s\S]*?<\/header>/g) ?? [];
      const main = headers.filter((header) => header.includes("<RefreshArrow") || header.includes("{compactRow}"));
      expect(main.length, path).toBeGreaterThan(0);
      for (const header of main) expect(header, path).not.toMatch(/<(?:ErrorNotice|Notice|FeedbackMessage)\b|role="alert"|role="status"|refreshMessage/);
    }
  });

  it("la carte générale ne se compte pas elle-même (elle s'affichait et se cachait sans fin : écran blanc)", () => {
    expect(read("src/components/layout/Header.tsx")).toContain("<ErrorNotice declare={false} error={refreshMessage}");
    expect(read("src/components/ui/ErrorNotice.tsx")).toContain('useDeclareNotice(declare ? message : "");');
  });

  it("aucun bouton « Réessayer » pour un chargement : seuls restent le démarrage et l'envoi d'une action", () => {
    const withButton = screens.filter((path) => withoutComments(read(path)).includes("Réessayer"));
    expect(withButton.sort()).toEqual(["src/App.tsx", "src/components/auth/OfflineAccessScreen.tsx", "src/components/offline/OfflineQueuePanel.tsx", "src/components/ui/ErrorNotice.tsx"]);
  });

  it("les textes des messages et des fenêtres sont alignés à gauche, jamais justifiés", () => {
    for (const path of screens) {
      const source = read(path);
      if (/SecretaryCorrespondenceModule/.test(path)) continue; // Courrier officiel imprimé, pas un message.
      expect(source, path).not.toMatch(/text-justify|textAlign:\s*"justify"/);
    }
    // Aucune feuille de style ne justifie un texte, sauf DEUX exceptions nommées : le texte bleu du Passage d'année
    // (demande de Pacifique, 16/12/2026) et le corps des messages de la Messagerie (demande de Pacifique, 19/12/2026),
    // chacune dans le CSS de son module et pour sa seule classe.
    const sheets = (readdirSync("src", { recursive: true }) as string[]).map((path) => `src/${path.replace(/\\/g, "/")}`).filter((path) => path.endsWith(".css"));
    expect(sheets).toContain("src/styles.css");
    const exceptions: Record<string, string[]> = {
      "src/components/students/passageExplication.css": [".passage-explication-justifiee .acadea-notice__text"],
      "src/components/messages/messagerie.css": [".msg-texte-justifie"],
      "src/modules/platform/terminalSuppression.css": [".terminal-suppression-justifiee"],
    };
    for (const path of sheets) {
      const rules = withoutComments(read(path)).split("}").filter((rule) => /text-align:\s*justify/.test(rule));
      if (!exceptions[path]) { expect(rules, path).toEqual([]); continue; }
      expect(rules.map((rule) => rule.split("{")[0].trim())).toEqual(exceptions[path]);
    }
    const usages = screens.filter((path) => read(path).includes("passage-explication-justifiee"));
    expect(usages).toEqual(["src/components/students/ArchivedStudentsImportDrawer.tsx"]);
    expect(read(usages[0]).match(/passage-explication-justifiee/g)).toHaveLength(1);
    // Le texte justifié de la Messagerie : seulement le corps des messages (écoles et Super admin).
    const messageUsages = screens.filter((path) => withoutComments(read(path)).includes("msg-texte-justifie"));
    expect(messageUsages.sort()).toEqual(["src/components/messages/MessageDrawerContent.tsx", "src/modules/platform/PlatformMessages.tsx"]);
  });
});

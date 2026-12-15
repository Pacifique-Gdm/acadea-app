import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLoadFailure, beginLoad, cardRole, hasLoadFailures, reloadFailures, rereadOnReopen, trackLoad } from "./loadFailures";
import { ErrorNotice } from "./ErrorNotice";
import { failedLoadText, RELOAD_HINT, REOPEN_HINT } from "../../utils/failedLoadText";
import { LOAD_MESSAGES, loadFailureKind, refreshErrorMessage, setLoadMessageReader } from "../../utils/refreshErrors";
import { SERVER_MESSAGES } from "../../utils/userFacingError";
import { ServerReachError } from "../../services/serverRequest";

vi.mock("../../services/clientFailureTelemetry", () => ({ reportClientFailure: vi.fn() }));
vi.mock("../../services/auth", () => ({ getCurrentFirebaseIdToken: vi.fn() }));

/** Carte fictive : sa place dans la page, son tiroir et son onglet (caché ou non). */
const dialog = {};
const card = (position: number, { inDrawer = false, hidden = false, fresh = false } = {}) => ({
  position,
  closest: (selector: string) => selector === '[role="dialog"]' ? (inDrawer ? dialog : null)
    : selector === "[hidden]" ? (hidden ? {} : null) : selector === "[data-drawer-fresh]" ? (fresh ? {} : null) : null,
  compareDocumentPosition: (other: { position: number }) => (other.position < position ? 2 : 4),
}) as unknown as HTMLElement;

const undo: Array<() => void> = [];
function fail(cause: string, retry: () => unknown, node: HTMLElement | null = card(1)) {
  const id = Symbol(cause);
  undo.push(addLoadFailure(id, { cause, retry, node }));
  return id;
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { undo.splice(0).forEach((remove) => remove()); setLoadMessageReader(undefined); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("flèche ↻ : relance tout ce qui a échoué sur la page, et seulement cela", () => {
  it("sans échec, ne fait rien elle-même : l'actualisation habituelle est gardée", async () => {
    expect(hasLoadFailures()).toBe(false);
    expect(await reloadFailures()).toBe(false);
  });

  it("relance chaque chargement en échec une seule fois, même affiché par deux cartes", async () => {
    const payments = vi.fn(), students = vi.fn();
    fail("réseau", payments, card(1)); fail("réseau", payments, card(2)); fail("réseau", students, card(3));
    expect(hasLoadFailures()).toBe(true);
    const run = reloadFailures();
    await vi.runAllTimersAsync();
    expect(await run).toBe(true);
    expect(payments).toHaveBeenCalledTimes(1);
    expect(students).toHaveBeenCalledTimes(1);
  });

  it("double appui : aucune seconde lecture tant que la première n'est pas finie", async () => {
    let finish!: () => void;
    const retry = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    fail("réseau", retry);
    const first = reloadFailures();
    expect(await reloadFailures()).toBe(true);
    finish();
    await vi.runAllTimersAsync(); await first;
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("un chargement qui échoue encore n'empêche pas les autres, et la flèche s'arrête", async () => {
    const other = vi.fn();
    fail("réseau", () => Promise.reject(new Error("encore"))); fail("réseau", other, card(2));
    const run = reloadFailures();
    await vi.runAllTimersAsync();
    expect(await run).toBe(true);
    expect(other).toHaveBeenCalledTimes(1);
    expect(hasLoadFailures()).toBe(true);
  });

  it("tourne jusqu'à la fin des lectures lancées, jamais sans fin", async () => {
    let finish!: () => void; let stopped = false;
    fail("réseau", () => { void trackLoad(new Promise<void>((resolve) => { finish = resolve; })); });
    const run = reloadFailures().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stopped).toBe(false);
    finish();
    await vi.advanceTimersByTimeAsync(1_000); await run;
    expect(stopped).toBe(true);
    beginLoad(); // Une réponse qui n'arrive jamais.
    stopped = false;
    const endless = reloadFailures().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(31_000); finish?.(); await vi.runAllTimersAsync(); await endless;
    expect(stopped).toBe(true);
  });

  it("un tiroir (il couvre la flèche) ou un onglet caché ne met pas de point rouge et n'est pas relu", async () => {
    const drawer = vi.fn(), hidden = vi.fn();
    fail("réseau", drawer, card(1, { inDrawer: true })); fail("réseau", hidden, card(2, { hidden: true }));
    expect(hasLoadFailures()).toBe(false);
    expect(await reloadFailures()).toBe(false);
    expect(drawer).not.toHaveBeenCalled();
    expect(hidden).not.toHaveBeenCalled();
  });

  it("tiroir rouvert avec un ancien échec en mémoire : il est vraiment relu ; déjà ouvert : rien de plus", () => {
    const retry = vi.fn();
    rereadOnReopen(card(1, { inDrawer: true, fresh: true }), retry);
    expect(retry).toHaveBeenCalledTimes(1);
    rereadOnReopen(card(1, { inDrawer: true }), retry);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(readFileSync("src/components/ui/AdminDrawer.tsx", "utf8")).toContain("data-drawer-fresh");
  });
});

describe("texte des cartes : ce qui manque, la cause et la consigne, une seule fois", () => {
  it("la première carte écrit tout, les suivantes ne répètent ni la cause ni la consigne", () => {
    const noop = () => undefined;
    const first = fail("réseau", noop, card(1)), same = fail("réseau", noop, card(2)), other = fail("autre", noop, card(3)), drawer = fail("réseau", noop, card(4, { inDrawer: true }));
    expect([first, same, other, drawer].map(cardRole)).toEqual(["page:full", "page:short", "page:cause", "drawer:full"]);
  });

  it("chez le Préfet, « Impossible de joindre Acadéa » n'apparaît qu'une fois", () => {
    const cause = SERVER_MESSAGES.unreachable;
    const text = ["Les disponibilités n'ont pas pu être chargées", "Les présences n'ont pas pu être chargées", "Les cotes n'ont pas pu être chargées"]
      .map((load, index) => failedLoadText({ load, cause, role: index ? "short" : "full", retryable: true })).join(" ");
    expect(text.match(/Impossible de joindre Acadéa/g)).toHaveLength(1);
    expect(text.match(/Appuyez sur ↻ en haut/gi)).toHaveLength(1);
    expect(text).toContain("Les cotes n'ont pas pu être chargées.");
  });

  it("page : la flèche ; tiroir : fermer puis rouvrir ; jamais « Réessayez » en plus", () => {
    const params = { load: "Les paiements n'ont pas pu être chargés", cause: LOAD_MESSAGES.slow, role: "full" as const, retryable: true };
    expect(failedLoadText(params)).toBe(`Les paiements n'ont pas pu être chargés. Connexion Internet trop lente. ${RELOAD_HINT}, ou rapprochez-vous d'un meilleur réseau.`);
    expect(failedLoadText({ ...params, place: "drawer" })).toContain(REOPEN_HINT);
    expect(failedLoadText({ ...params, place: "drawer" })).not.toMatch(/↻|Réessayez/);
    expect(failedLoadText({ ...params, cause: SERVER_MESSAGES.unreachable, place: "drawer" })).toContain(", puis fermez et rouvrez cette fenêtre pour réessayer.");
    expect(failedLoadText({ ...params, cause: LOAD_MESSAGES.acadea })).toBe("Les paiements n'ont pas pu être chargés. Problème de chargement chez Acadéa. Appuyez sur ↻ en haut pour réessayer ; si cela continue, prévenez l'Administrateur.");
  });

  it("une carte de chargement n'a plus de bouton ; une action garde « Réessayer »", () => {
    const load = renderToStaticMarkup(createElement(ErrorNotice, { error: LOAD_MESSAGES.slow, onRetry: vi.fn(), load: "Les paiements n'ont pas pu être chargés" }));
    expect(load).toContain("Les paiements n&#x27;ont pas pu être chargés.");
    expect(load).not.toContain("<button");
    const action = renderToStaticMarkup(createElement(ErrorNotice, { error: LOAD_MESSAGES.slow, onRetry: vi.fn() }));
    expect(action).toContain(">Réessayer</button>");
  });
});

describe("qui prévenir, et quelle cause", () => {
  it("l'Administrateur est envoyé au support Acadéa, les autres rôles à l'Administrateur", () => {
    const refused = { code: "permission-denied" };
    vi.stubGlobal("navigator", { onLine: true });
    setLoadMessageReader("school_admin");
    expect(refreshErrorMessage(refused)).toMatch(/prévenez le support Acadéa\.$/);
    for (const role of ["cashier", "secretary", "study_director", "teacher", "parent"]) {
      setLoadMessageReader(role);
      expect(refreshErrorMessage(refused)).toMatch(/prévenez l'Administrateur\.$/);
    }
    expect(readFileSync("src/App.tsx", "utf8")).toContain("setLoadMessageReader(readerRole)");
  });

  it("notre site ne répond pas : « Impossible de joindre Acadéa », pas « connexion trop lente »", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(loadFailureKind(new ServerReachError("unreachable"))).toBe("business");
    expect(refreshErrorMessage(new ServerReachError("unreachable"))).toBe(SERVER_MESSAGES.unreachable);
    vi.stubGlobal("navigator", { onLine: false });
    expect(refreshErrorMessage(new ServerReachError("unreachable"))).toBe(LOAD_MESSAGES.offline);
  });
});

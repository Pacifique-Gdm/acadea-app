// 9/12/2026 — « Saisie perdue » : partout où du texte a été tapé, jamais de saisie perdue sans « Abandonner la saisie ? ».
// Endroits ajoutés : boutons « Annuler », onglet quitté depuis une page, cotes et décision sociale, Campagnes,
// « Effacer l'élève sélectionné » et « Réinitialiser » de la fiche élève.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPhoneBack } from "./phoneBack";
import { leaveDrawersThen, registerOpenDrawer, registerPageInput, type OpenDrawer, type PageInput } from "./drawerNavigation";
import { dropsInput, inputZone } from "./typedFields";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function fakeWindow() {
  return {
    history: { state: null, pushState: vi.fn(), replaceState: vi.fn(), go: vi.fn() },
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  };
}

describe("une seule question, même quand l'action demande à son tour", () => {
  it("« Abandonner » lance l'action sans reposer la question", () => {
    const back = createPhoneBack(fakeWindow());
    const close = vi.fn();
    // Le bouton « Annuler » demande, puis refait le clic ; ce clic redemande lui-même (Campagnes, tarifs…).
    back.requestClose({ losesInput: () => true, close: () => back.requestClose({ losesInput: () => true, close }) });
    expect(back.getNotice().question).not.toBeNull();
    expect(close).not.toHaveBeenCalled();
    back.answer(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(back.getNotice().question).toBeNull();
  });

  it("« Continuer la saisie » : rien ne change, et la question revient au clic suivant", () => {
    const back = createPhoneBack(fakeWindow());
    const close = vi.fn();
    back.requestClose({ losesInput: () => true, close });
    back.answer(false);
    expect(close).not.toHaveBeenCalled();
    back.requestClose({ losesInput: () => true, close });
    expect(back.getNotice().question).not.toBeNull();
  });

  it("rien de tapé : on part sans question", () => {
    const back = createPhoneBack(fakeWindow());
    const close = vi.fn();
    back.requestClose({ losesInput: () => false, close });
    expect(close).toHaveBeenCalledTimes(1);
    expect(back.getNotice().question).toBeNull();
  });
});

describe("changement d'onglet depuis une page sans tiroir", () => {
  let unregister: (() => void) | undefined;
  afterEach(() => { unregister?.(); unregister = undefined; });

  function page(dirty: boolean) {
    return { isDirty: () => dirty, confirm: vi.fn() } satisfies PageInput;
  }

  it("texte tapé sur la page : la question d'abord, l'onglet ne change qu'après « Abandonner »", () => {
    const current = page(true);
    unregister = registerPageInput(current);
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(next).not.toHaveBeenCalled();
    expect(current.confirm).toHaveBeenCalledTimes(1);
    current.confirm.mock.calls[0][0]();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("page vide ou inchangée : l'onglet change tout de suite", () => {
    const current = page(false);
    unregister = registerPageInput(current);
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(current.confirm).not.toHaveBeenCalled();
  });

  it("tiroir en saisie au-dessus : une seule question, celle du tiroir", () => {
    const current = page(true);
    unregister = registerPageInput(current);
    const drawer = { isDirty: () => true, isBlocked: () => false, leave: vi.fn(), confirm: vi.fn() } satisfies OpenDrawer;
    const removeDrawer = registerOpenDrawer(drawer);
    leaveDrawersThen(vi.fn());
    expect(drawer.confirm).toHaveBeenCalledTimes(1);
    expect(current.confirm).not.toHaveBeenCalled();
    removeDrawer();
  });

  it("enregistrement en cours dans un tiroir : le clic ne fait rien", () => {
    const current = page(true);
    unregister = registerPageInput(current);
    const drawer = { isDirty: () => false, isBlocked: () => true, leave: vi.fn(), confirm: vi.fn() } satisfies OpenDrawer;
    const removeDrawer = registerOpenDrawer(drawer);
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(next).not.toHaveBeenCalled();
    expect(current.confirm).not.toHaveBeenCalled();
    removeDrawer();
  });

  it("branché sur la barre d'onglets (ordinateur et téléphone)", () => {
    const nav = read("../layout/MobileBottomNavigation.tsx");
    expect(nav).toContain("useEffect(() => registerPageInput(pageInput), []);");
    expect(nav).toContain("isDirty: pageHasTypedText,");
    // Onglet gardé en mémoire (Coordination, Super administrateur) : le texte reste, donc pas de question.
    expect(read("../layout/KeptTab.tsx")).toContain("useLayoutEffect(() => (shown ? showKeptTab() : undefined), [shown]);");
    expect(read("./typedFields.ts")).toContain("return keptTabsShown === 0 && Array.from(marks)");
  });
});

type FakeNode = {
  tagName: string; type?: string; placeholder?: string; parentElement: FakeNode | null; children: FakeNode[];
  attrs: Record<string, string>; text?: string; role?: string; drawer?: boolean;
};

function node(tagName: string, extra: Partial<FakeNode> = {}, children: FakeNode[] = []): FakeNode {
  const self: FakeNode = { tagName, parentElement: null, children, attrs: {}, ...extra };
  children.forEach((child) => { child.parentElement = self; });
  return self;
}

function descendants(item: FakeNode): FakeNode[] {
  return item.children.flatMap((child) => [child, ...descendants(child)]);
}

function matches(item: FakeNode, selector: string) {
  return selector.split(",").map((part) => part.trim()).some((part) =>
    part === "form" ? item.tagName === "FORM"
      : part === "[data-drawer-panel]" ? Boolean(item.drawer)
        : part === "[role=dialog]" ? item.role === "dialog"
          : part === "[role=alertdialog]" ? item.role === "alertdialog"
            : part === "input, textarea" ? false : false);
}

function asElement(item: FakeNode): Element {
  const element = {
    tagName: item.tagName, type: item.type ?? "text", placeholder: item.placeholder ?? "",
    get parentElement() { return item.parentElement ? asElement(item.parentElement) : null; },
    get textContent() { return item.text ?? ""; },
    hasAttribute: (name: string) => name in item.attrs,
    getAttribute: (name: string) => item.attrs[name] ?? null,
    matches: (selector: string) => matches(item, selector),
    closest: (selector: string) => {
      for (let current: FakeNode | null = item; current; current = current.parentElement) if (matches(current, selector)) return asElement(current);
      return null;
    },
    querySelectorAll: () => descendants(item).filter((child) => child.tagName === "INPUT" || child.tagName === "TEXTAREA").map(asElement),
    __node: item,
  };
  return element as unknown as Element;
}
const nodeOf = (element: Element | null) => (element as unknown as { __node?: FakeNode } | null)?.__node ?? null;

describe("quels boutons, et quelle saisie ils perdraient", () => {
  const body = node("BODY");
  afterEach(() => { vi.unstubAllGlobals(); });

  it("« Annuler » exact ou marque `data-perd-saisie` ; « Annuler la validation » ne compte pas", () => {
    expect(dropsInput(asElement(node("BUTTON", { text: " Annuler " })))).toBe(true);
    expect(dropsInput(asElement(node("BUTTON", { text: "Annuler la validation" })))).toBe(false);
    expect(dropsInput(asElement(node("BUTTON", { attrs: { "data-perd-saisie": "" } })))).toBe(true);
  });

  it("une petite confirmation ne compte que son propre champ, pas le formulaire autour", () => {
    vi.stubGlobal("document", { body: asElement(body) });
    const cancel = node("BUTTON", { text: "Annuler" });
    const confirmation = node("DIV", {}, [node("INPUT", { attrs: { "aria-label": "Phrase de confirmation" } }), cancel]);
    const form = node("FORM", {}, [node("INPUT", { placeholder: "Nom" }), confirmation]);
    body.children = [form]; form.parentElement = body;
    expect(nodeOf(inputZone(asElement(cancel)))).toBe(confirmation);
  });

  it("une recherche ne compte pas : la zone remonte jusqu'au formulaire", () => {
    vi.stubGlobal("document", { body: asElement(body) });
    const cancel = node("BUTTON", { text: "Annuler" });
    const row = node("DIV", {}, [node("INPUT", { placeholder: "Rechercher un élève" }), cancel]);
    const panel = node("DIV", { drawer: true }, [node("TEXTAREA", { placeholder: "Message" }), row]);
    body.children = [panel]; panel.parentElement = body;
    expect(nodeOf(inputZone(asElement(cancel)))).toBe(panel);
  });

  it("jamais au-delà du tiroir ou de la fenêtre, même sans champ", () => {
    vi.stubGlobal("document", { body: asElement(body) });
    const cancel = node("BUTTON", { text: "Annuler" });
    const dialog = node("DIV", { role: "alertdialog" }, [cancel]);
    const page = node("DIV", {}, [node("INPUT", { placeholder: "Nom" }), dialog]);
    body.children = [page]; page.parentElement = body;
    expect(nodeOf(inputZone(asElement(cancel)))).toBe(dialog);
  });

  it("bouton marqué (Effacer l'élève sélectionné) : tout le tiroir", () => {
    const clear = node("BUTTON", { attrs: { "data-perd-saisie": "" } });
    const panel = node("DIV", { drawer: true }, [node("DIV", {}, [node("INPUT", { placeholder: "Montant" })]), node("DIV", {}, [clear])]);
    expect(nodeOf(inputZone(asElement(clear)))).toBe(panel);
  });
});

describe("branchements dans les écrans", () => {
  it("la question commune est posée avant le clic des boutons « Annuler », puis le clic est refait", () => {
    const host = read("../layout/PhoneBackHost.tsx");
    expect(host).toContain('window.addEventListener("click", onCancelClick, true);');
    expect(host).toContain("!clickLosesTypedText(button)");
    expect(host).toContain("button.disabled");
    expect(host).toContain("button.click();");
  });

  it("« Effacer l'élève sélectionné » (paiement, ancien élève) et « Réinitialiser » (fiche élève) sont marqués", () => {
    expect(read("../../modules/control/ControlModule.tsx")).toContain('data-perd-saisie onClick={clearPaymentStudent}');
    expect(read("../finance/FormerStudentPaymentForm.tsx")).toContain("data-perd-saisie onClick={clear}");
    expect(read("../students/StudentForm.tsx")).toContain("disabled={isSaving} data-perd-saisie>Réinitialiser</button>");
  });

  it("cotes et décision sociale : clic sur un onglet = « Abandonner la saisie ? », puis fermeture sans deuxième question", () => {
    const drawer = read("./AdminDrawer.tsx");
    expect(drawer).toContain("const discards = asksBeforeClose && onDiscard !== undefined;");
    expect(drawer).toContain("dirty: dirty || discards, blocked, leave: discards ? onDiscard : leave");
    expect(read("../../modules/teacher/TeacherGradingDrawer.tsx")).toContain('asksBeforeClose={hasUnsavedChanges} onDiscard={() => applyTransition({ type: "close" })}');
    expect(read("../../modules/menu/SocialSupportDrawer.tsx")).toContain("asksBeforeClose={editDirty} onDiscard={() => setEditTarget(null)}");
  });

  it("Campagnes : Annuler, un autre onglet, la croix ou le retour demandent si le formulaire a changé", () => {
    const ads = read("../platform/AdCampaignsDrawer.tsx");
    expect(ads).toContain('const formChanged = view === "form" && !sameDraft(draft, openedDraft);');
    expect(ads).toContain("useDrawerLevel({ dirty: formChanged });");
    expect(ads).toContain('onClick={() => leaveForm("list")} disabled={busy}>Annuler</button>');
    expect(ads).toContain('view === "form" && tab.id !== "form" ? leaveForm(tab.id)');
  });
});

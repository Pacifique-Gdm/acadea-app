import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createPhoneBack, TOP_STEP, type PhoneBackLevel } from "./phoneBack";
import { isTypedTextField, isUnsaved } from "./typedFields";

/** Faux navigateur : `go` est traité plus tard, comme dans un vrai navigateur ; sortir de la liste = quitter. */
function browser(entries: unknown[] = [null]) {
  let index = entries.length - 1;
  let left = false;
  const urls: string[] = entries.map(() => "/login");
  const queue: number[] = [];
  const timers = new Map<number, () => void>();
  let timerId = 0;
  const win = {
    history: {
      get state() { return entries[index]; },
      pushState(state: unknown, _title: string, url?: string | URL | null) { entries.length = index + 1; urls.length = index + 1; entries.push(state); urls.push(String(url ?? urls[index])); index += 1; },
      replaceState(state: unknown, _title: string, url?: string | URL | null) { entries[index] = state; if (url) urls[index] = String(url); },
      go(delta = 0) { queue.push(delta); },
    },
    setTimeout(callback: () => void) { timers.set(++timerId, callback); return timerId; },
    clearTimeout(timer: never) { timers.delete(timer); },
  };
  let back = createPhoneBack(win);
  const move = (delta: number) => {
    const target = index + delta;
    if (target < 0) { left = true; return; }
    if (target >= entries.length) return;
    index = target;
    back.onPopState(entries[index]);
  };
  const settle = () => { while (queue.length) move(queue.shift()!); };
  settle();
  return {
    get back() { return back; },
    settle,
    press() { move(-1); settle(); },
    pressWithoutWaiting() { move(-1); },
    forward() { move(1); settle(); },
    wait() { const due = [...timers.values()]; timers.clear(); due.forEach((run) => run()); settle(); },
    reload() { back = createPhoneBack(win); settle(); },
    get left() { return left; },
    get index() { return index; },
    get length() { return entries.length; },
    get url() { return urls[index]; },
  };
}

function open(app: ReturnType<typeof browser>, name: string, log: string[], level: PhoneBackLevel = "fenetre") {
  const remove = app.back.register({ level, close: () => { log.push(name); remove(); } });
  return remove;
}

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

function started() { const app = browser(); app.back.gesture(); return app; }

describe("retour du téléphone : même chose que la croix", () => {
  it("ferme le dernier ouvert en premier : fenêtre, tiroir, fiche, onglet, puis message de sortie", () => {
    const app = started(); const log: string[] = [];
    open(app, "tiroir", log); open(app, "fiche", log, "fiche"); open(app, "onglet", log, "onglet"); open(app, "fenêtre", log);
    for (let i = 0; i < 4; i += 1) app.press();
    expect(log).toEqual(["fenêtre", "tiroir", "fiche", "onglet"]);
    expect(app.back.getNotice().quitting).toBe(false);
    app.press();
    expect(app.back.getNotice().quitting).toBe(true);
    expect(app.left).toBe(false);
    app.press();
    expect(app.left).toBe(true);
  });

  it("oublie la sortie après le délai, ou si la personne touche l'écran", () => {
    const app = started();
    app.press(); app.wait();
    expect(app.back.getNotice().quitting).toBe(false);
    app.press();
    expect(app.left).toBe(false);
    app.back.gesture(); app.settle();
    expect(app.index).toBe(TOP_STEP);
    app.press();
    expect(app.left).toBe(false);
  });

  it("confirmation refusée ou enregistrement en cours : l'élément reste, et le retour suivant marche encore", () => {
    const app = started(); const close = vi.fn();
    app.back.register({ level: "fenetre", close });
    for (let i = 0; i < 12; i += 1) app.press();
    expect(close).toHaveBeenCalledTimes(12);
    expect(app.left).toBe(false);
    expect(app.index).toBe(TOP_STEP);
  });

  it("fermer par la croix ne laisse aucune étape vide", () => {
    const app = started(); const log: string[] = [];
    for (let i = 0; i < 10; i += 1) open(app, "croix", log)();
    expect(app.length).toBe(TOP_STEP + 1);
    open(app, "tiroir", log);
    app.press();
    expect(log).toEqual(["tiroir"]);
  });

  it("double appui rapide : deux fermetures, jamais une sortie", () => {
    const app = started(); const log: string[] = [];
    open(app, "onglet", log, "onglet"); open(app, "tiroir", log); open(app, "fenêtre", log);
    app.pressWithoutWaiting(); app.pressWithoutWaiting(); app.settle();
    expect(log).toEqual(["fenêtre", "tiroir"]);
    expect(app.left).toBe(false);
    expect(app.index).toBe(TOP_STEP);
  });

  it("texte tapé que la croix ne protège pas : question d'abord, rien n'est perdu sans « Abandonner »", () => {
    const app = started(); const close = vi.fn();
    app.back.register({ level: "fenetre", close, losesInput: () => true });
    app.press();
    expect(close).not.toHaveBeenCalled();
    app.back.answer(false);
    expect(close).not.toHaveBeenCalled();
    app.press(); app.back.answer(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(app.back.getNotice().question).toBeNull();
  });

  it("rechargement et bouton « avancer » : les étapes sont reprises, sans en ajouter", () => {
    const app = started(); const log: string[] = [];
    app.reload(); app.back.gesture();
    expect(app.length).toBe(TOP_STEP + 1);
    app.forward();
    open(app, "tiroir", log);
    app.press();
    expect(log).toEqual(["tiroir"]);
    app.press(); app.forward(); app.wait();
    expect(app.index).toBe(TOP_STEP);
  });

  it("sans aucun geste, aucune étape n'est ajoutée", () => {
    expect(browser().length).toBe(1);
  });

  it("changement d'écran ou de compte : l'adresse change sans nouvelle étape, et suit le retour", () => {
    const app = started(); const log: string[] = [];
    app.back.setAddress("/dashboard"); app.back.setAddress("/admin/eleves/a");
    expect(app.length).toBe(TOP_STEP + 1);
    const remove = app.back.register({ level: "fiche", close: () => { log.push("fiche"); remove(); app.back.setAddress("/dashboard"); } });
    app.press();
    expect(log).toEqual(["fiche"]);
    expect(app.url).toBe("/dashboard");
  });

  it("déconnexion : redescend à la première étape avant le rechargement, sans message ni fermeture", async () => {
    const app = started(); const log: string[] = [];
    open(app, "tiroir", log);
    const left = app.back.leaveSteps(); app.settle();
    await left;
    expect(app.index).toBe(0);
    app.reload();
    expect(app.index).toBe(0);
    app.back.gesture();
    expect(app.length).toBe(TOP_STEP + 1);
    expect(log).toEqual([]);
    expect(app.back.getNotice().quitting).toBe(false);
  });
});

describe("retour du téléphone : branchements", () => {
  it.each([
    ["src/components/ui/AdminDrawer.tsx", "usePhoneBack(true, onClose)"],
    ["src/components/layout/MobileBottomNavigation.tsx", "leaveDrawersThen(() => onSelect(homeId))"],
    ["src/components/layout/KeptTab.tsx", "<PhoneBackVisibleContext.Provider value={id === active}>"],
    ["src/components/students/StudentDetailPage.tsx", 'const onBack = usePhoneBack(true, leavePage, "fiche"'],
    ["src/modules/coordination/CoordinationStudentRecord.tsx", 'usePhoneBack(true, onBack, "fiche")'],
    ["src/modules/reports/FinancialReportPage.tsx", 'usePhoneBack(true, onBack, "fiche")'],
    ["src/modules/control/ControlModule.tsx", 'usePhoneBack(Boolean(selectedHistoryStudent), () => setSelectedHistoryStudentId("")'],
    ["src/modules/parent/ParentPortal.tsx", "() => setSelectedParentChildId(null), \"fiche\")"],
    ["src/modules/advisors/ClassVisitsContent.tsx", "usePhoneBack(Boolean(editing), closeForm"],
    ["src/modules/advisors/OrientationNotesContent.tsx", "usePhoneBack(Boolean(editing), closeForm"],
    ["src/components/auth/LogoutDraftsDialog.tsx", "usePhoneBack(true, onStay)"],
    ["src/main.tsx", "<PhoneBackHost />"],
  ])("%s", (path, call) => { expect(read(path)).toContain(call); });

  it("toute grande fenêtre par-dessus l'écran est branchée", () => {
    const files = ["components/layout/Header", "components/pwa/InstallHelpDialog", "components/ui/AppearanceSettings", "components/valves/AttachmentViewer",
      "components/valves/ValvesDrawerContent", "modules/dashboard/Dashboard", "modules/menu/FeeAllocationSharing", "modules/menu/MenuModule",
      "modules/platform/PlatformModule", "modules/secretary/SecretaryDocumentDeleteDialog"];
    for (const file of files) expect(read(`src/${file}.tsx`), file).toMatch(/usePhoneBack\(/);
  });

  it("la zone du message n'existe que pendant le message", () => {
    expect(read("src/components/layout/PhoneBackHost.tsx")).toContain('{quitting && <div role="status"');
  });

  it("App.tsx n'ajoute plus d'étape d'historique elle-même", () => {
    expect(read("src/App.tsx")).not.toMatch(/history\.(pushState|replaceState)/);
  });
});

describe("texte tapé protégé", () => {
  it("compte les champs de texte, pas les recherches, filtres, listes ni dates", () => {
    expect(isTypedTextField({ tag: "TEXTAREA", label: "Message" })).toBe(true);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: "Nom" })).toBe(true);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: "Rechercher un élève" })).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: "Filtre" })).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "search", label: "Nom" })).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "date", label: "Date" })).toBe(false);
    expect(isTypedTextField({ tag: "SELECT", label: "Classe" })).toBe(false);
  });

  it("ne compte pas les champs de recherche reconnus à leur seul exemple", () => {
    for (const label of ["Nom, postnom, prénom, matricule ou classe", "Nom, téléphone, e-mail, enfant, matricule, classe...", "Nom, prénom ou matricule", "Arriérés ≥"])
      expect(isTypedTextField({ tag: "INPUT", type: "text", label }), label).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: "Matricule" })).toBe(true);
  });

  it("texte tapé = à protéger ; rien tapé, formulaire vidé ou texte enregistré = rien à protéger", () => {
    expect(isUnsaved({ before: "", typed: "Bonjour" }, "Bonjour")).toBe(true);
    expect(isUnsaved({ before: "", typed: "" }, "")).toBe(false);
    expect(isUnsaved({ before: "", typed: "Bonjour" }, "")).toBe(false);
    expect(isUnsaved({ before: "Ancien", typed: "Nouveau" }, "Valeur du serveur")).toBe(false);
    expect(isUnsaved({ before: "Nouveau", typed: "Nouveau" }, "Nouveau")).toBe(false);
  });
});

describe("la croix pose la même question que le retour", () => {
  it("saisie puis croix : question ; « Continuer » garde, « Abandonner » ferme", () => {
    const app = started(); const close = vi.fn(); const item = { close, losesInput: () => true };
    app.back.requestClose(item);
    expect(app.back.getNotice().question).not.toBeNull();
    app.back.answer(false);
    expect(close).not.toHaveBeenCalled();
    expect(app.back.getNotice().question).toBeNull();
    app.back.requestClose(item); app.back.answer(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("sans saisie, ou après un enregistrement : fermé tout de suite, sans question", () => {
    const app = started(); const close = vi.fn();
    app.back.requestClose({ close, losesInput: () => false });
    expect(close).toHaveBeenCalledTimes(1);
    expect(app.back.getNotice().question).toBeNull();
  });

  it("tous les tiroirs : croix, Échap, appui à côté, retour et changement d'onglet passent par la même détection", () => {
    const drawer = read("src/components/ui/AdminDrawer.tsx");
    expect(drawer).toContain("|| typed()) setPendingClose(() => action)");
    expect(drawer).toContain("usePhoneBack(true, onClose);");
    expect(drawer).toContain("|| navigationRef.current.typed()");
  });

  it("une seule question là où l'écran pose déjà la sienne", () => {
    expect(read("src/modules/menu/SocialSupportDrawer.tsx")).toContain("asksBeforeClose={editDirty}");
    expect(read("src/modules/teacher/TeacherGradingDrawer.tsx")).toContain("asksBeforeClose={hasUnsavedChanges}");
  });

  it.each([
    ["src/components/students/StudentDetailPage.tsx", "onClick={onBack}"],
    ["src/modules/control/ControlModule.tsx", "onClick={askCloseHistoryStudent}"],
    ["src/modules/advisors/ClassVisitsContent.tsx", "onClick={askCloseForm}"],
    ["src/modules/advisors/OrientationNotesContent.tsx", "onClick={askCloseForm}"],
    ["src/modules/platform/PlatformModule.tsx", "onClick={askCloseAdminModal}"],
    ["src/modules/platform/PlatformModule.tsx", "onClick={askCloseTerminalForm}"],
    ["src/modules/menu/MenuModule.tsx", "onClick={askCloseFeeAdd}"],
    ["src/modules/menu/MenuModule.tsx", "onClick={askCloseFeeEdit}"],
    ["src/modules/menu/MenuModule.tsx", "onClick={askCloseFeeDelete}"],
    ["src/modules/studies/SchoolCalendarDrawer.tsx", "dirty={staged}"],
  ])("croix hors tiroir commun : %s %s", (path, call) => { expect(read(path)).toContain(call); });

  it.each(["src/components/platform/AdCampaignsDrawer.tsx", "src/modules/coordination/CoordinationMenu.tsx", "src/modules/menu/FeeAllocationSocialPart.tsx",
    "src/modules/platform/PlatformModule.tsx", "src/modules/teacher/TeacherProgressDrawer.tsx"])("texte resté affiché après l'enregistrement : pas de question (%s)", (path) => {
    expect(read(path)).toContain("typedTextSaved(");
  });
});

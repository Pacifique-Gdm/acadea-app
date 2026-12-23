import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseDrawerClose, type DrawerLevel } from "./drawerLevel";
import { createPhoneBack, TOP_STEP } from "./phoneBack";

// 23/12/2026, demande de Pacifique : ✕, Retour du téléphone et « Annuler » reviennent d'un seul niveau,
// dans tous les tiroirs et formulaires, pour tous les rôles.

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("croix ✕ et Retour d'un tiroir : le niveau le plus haut seulement", () => {
  const log: string[] = [];
  const level = (name: string, extra: Partial<DrawerLevel> = {}): DrawerLevel => ({ back: () => log.push(name), ...extra });

  it("une confirmation posée dessus se ferme en premier, la dernière ouverte d'abord", () => {
    const choice = chooseDrawerClose([level("formulaire"), level("liste", { above: true }), level("question", { above: true })]);
    expect(choice.kind).toBe("above");
    if (choice.kind === "above") choice.run();
    expect(log.at(-1)).toBe("question");
  });

  it("une confirmation fermée (sans retour) ne compte plus : on passe au niveau du contenu", () => {
    const choice = chooseDrawerClose([{ above: true }, level("fiche")]);
    expect(choice.kind).toBe("back");
    if (choice.kind === "back") choice.run();
    expect(log.at(-1)).toBe("fiche");
  });

  it("sans niveau donné par le contenu : fermer le tiroir", () => {
    expect(chooseDrawerClose([{ dirty: true }]).kind).toBe("leave");
    expect(chooseDrawerClose([]).kind).toBe("leave");
  });
});

describe("Retour du téléphone : tiroir dans un tiroir = deux niveaux, sans entrée d'historique en trop", () => {
  function phone() {
    const entries: unknown[] = [null];
    let index = 0;
    const queue: number[] = [];
    let left = false;
    const back = createPhoneBack({
      history: {
        get state() { return entries[index]; },
        pushState(state: unknown) { entries.length = index + 1; entries.push(state); index += 1; },
        replaceState(state: unknown) { entries[index] = state; },
        go(delta = 0) { queue.push(delta); },
      },
      setTimeout: () => 0,
      clearTimeout: () => undefined,
    });
    const move = (delta: number) => { const target = index + delta; if (target < 0) { left = true; return; } if (target < entries.length) { index = target; back.onPopState(entries[index]); } };
    const settle = () => { while (queue.length) move(queue.shift()!); };
    return { back, press: () => { move(-1); settle(); }, get index() { return index; }, get length() { return entries.length; }, get left() { return left; } };
  }

  it("Retour ferme le tiroir du dessus, puis celui de dessous, puis l'écran reste (message de sortie)", () => {
    const app = phone();
    app.back.gesture();
    const closed: string[] = [];
    const removeOuter = app.back.register({ level: "fenetre", close: () => { closed.push("tiroir"); removeOuter(); } });
    const removeInner = app.back.register({ level: "fenetre", close: () => { closed.push("tiroir dans le tiroir"); removeInner(); } });
    app.press();
    expect(closed).toEqual(["tiroir dans le tiroir"]);
    app.press();
    expect(closed).toEqual(["tiroir dans le tiroir", "tiroir"]);
    expect(app.left).toBe(false);
    expect(app.length).toBe(TOP_STEP + 1);
    expect(app.back.getNotice().quitting).toBe(false);
  });

  it("la croix ✕ ferme par le même chemin sans toucher à l'historique : le Retour suivant ferme le niveau d'en dessous", () => {
    const app = phone();
    app.back.gesture();
    const closed: string[] = [];
    const removeOuter = app.back.register({ level: "fenetre", close: () => { closed.push("tiroir"); removeOuter(); } });
    const inner = { level: "fenetre" as const, close: () => { closed.push("formulaire"); removeInner(); } };
    const removeInner = app.back.register(inner);
    const before = app.index;
    app.back.requestClose(inner);
    expect(app.index).toBe(before);
    app.press();
    expect(closed).toEqual(["formulaire", "tiroir"]);
    expect(app.left).toBe(false);
  });
});

describe("toutes les petites fenêtres et confirmations passent par le mécanisme commun", () => {
  const files: Record<string, string> = {
    "src/modules/advisors/VisitUi.tsx": "useBackLevel(true",
    "src/modules/menu/FeeArrearsCarry.tsx": "useBackLevel(dialogOpen",
    "src/components/offline/OfflineQueuePanel.tsx": "useBackLevel(open && !initialOpen",
    "src/components/students/StudentsToPlaceDrawer.tsx": "useBackLevel(true",
    "src/components/students/StudentForm.tsx": "useBackLevel(subclassMode !== null",
    "src/components/parents/ParentFormEditor.tsx": "useBackLevel(Boolean(studentUnlinkTarget)",
    "src/modules/platform/CoordinationAdminActions.tsx": "<BackLevel",
    "src/modules/teacher/TeacherGradingDrawer.tsx": "<BackLevel",
    "src/modules/coordination/AllocationTemplateEditor.tsx": "<BackLevel",
    "src/modules/platform/CoordinationManagement.tsx": "<BackLevel",
    "src/modules/platform/PlatformModule.tsx": "<BackLevel open={!replacingTerminal}",
  };
  it.each(Object.entries(files))("%s", (file, marker) => {
    expect(read(file)).toContain(marker);
  });

  it("la croix ✕ du tiroir n'est plus prise pour « un clic à côté » qui fermerait d'abord le petit panneau", () => {
    expect(read("src/components/students/StudentForm.tsx")).toContain('closest?.("[data-drawer-head]")');
    expect(read("src/modules/platform/CoordinationManagement.tsx")).toContain('closest?.("[data-drawer-head]")');
  });

  it("« Remplacer le terminal » : une seule question « Abandonner la saisie ? »", () => {
    expect(read("src/modules/platform/PlatformModule.tsx")).toContain('onClose={askCloseReplaceTerminal} asksBeforeClose');
  });

  it("« Modifier l'utilisateur » ne se croit plus modifié à l'ouverture (sexe par défaut affiché) : ✕ et Retour ferment", () => {
    expect(read("src/components/account/UserAccountDrawer.tsx")).toContain("parts.gender !== (detail?.gender || DEFAULT_PERSON_GENDER)");
  });
});

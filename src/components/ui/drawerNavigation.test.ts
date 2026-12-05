// 4/12/2026 — onglets à gauche : un clic sur un onglet ferme les drawers ouverts, après « Abandonner la saisie ? » si besoin.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { leaveDrawersThen, registerOpenDrawer, type OpenDrawer } from "./drawerNavigation";

const drawerSource = readFileSync(new URL("./AdminDrawer.tsx", import.meta.url), "utf8");
const navSource = readFileSync(new URL("../layout/MobileBottomNavigation.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const desktop = styles.slice(styles.indexOf("@media screen and (min-width: 1024px)"));

function fakeDrawer(state: { dirty?: boolean; blocked?: boolean } = {}) {
  const drawer = { isDirty: () => Boolean(state.dirty), isBlocked: () => Boolean(state.blocked), leave: vi.fn(), confirm: vi.fn() } satisfies OpenDrawer;
  return { drawer, unregister: registerOpenDrawer(drawer) };
}

describe("clic sur un onglet pendant qu'un drawer est ouvert", () => {
  it("sans drawer : l'onglet s'ouvre tout de suite", () => {
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("sans saisie : le drawer se ferme puis l'onglet s'ouvre", () => {
    const { drawer, unregister } = fakeDrawer();
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(drawer.leave).toHaveBeenCalledTimes(1);
    expect(drawer.confirm).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    unregister();
  });

  it("avec une saisie en cours : « Abandonner la saisie ? » d'abord, rien ne change avant la réponse", () => {
    const outer = fakeDrawer();
    const inner = fakeDrawer({ dirty: true });
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(inner.drawer.confirm).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    expect(outer.drawer.leave).not.toHaveBeenCalled();
    // « Abandonner » : tous les drawers se ferment (le dernier ouvert d'abord), puis l'onglet s'ouvre.
    inner.drawer.confirm.mock.calls[0][0]();
    expect(inner.drawer.leave).toHaveBeenCalledTimes(1);
    expect(outer.drawer.leave).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    inner.unregister();
    outer.unregister();
  });

  it("enregistrement en cours : le clic ne fait rien", () => {
    const { drawer, unregister } = fakeDrawer({ blocked: true });
    const next = vi.fn();
    leaveDrawersThen(next);
    expect(drawer.leave).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    unregister();
  });

  it("branché sur le drawer commun et sur les onglets", () => {
    expect(drawerSource).toContain("registerOpenDrawer({");
    expect(drawerSource).toContain("confirm: (proceed) => setPendingClose(() => proceed)");
    expect(navSource).toContain("onClick={() => leaveDrawersThen(() => onSelect(item.id))}");
  });

  it("sur ordinateur, le drawer couvre toute la largeur à droite de la colonne, qui reste visible", () => {
    expect(drawerSource).toContain('role="presentation" data-drawer-overlay>');
    expect(drawerSource).toContain("data-drawer-panel");
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) [data-drawer-overlay] { left: 13rem; padding: 0; }");
    expect(desktop).toMatch(/body:has\(\.mobile-bottom-navigation\) \[data-drawer-panel\] \{\s*max-width: none;/);
  });
});

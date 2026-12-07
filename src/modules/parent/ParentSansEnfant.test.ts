import { readFileSync } from "node:fs";
import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ParentPortal } from "./ParentPortal";

// Valeurs posées par Vite au moment de la construction.
vi.hoisted(() => Object.assign(globalThis, { __ACADEA_BUILD_ID__: "essai", __ACADEA_APP_VERSION__: "0.0.0" }));

const MESSAGE = "Aucun enfant n&#x27;est rattaché à ce compte.";
const fiche = { id: "p", schoolId: "s", fullName: "Parent Fictif", studentIds: [] };
const enfant = { id: "e", schoolId: "s", schoolYearId: "y", parentId: "p", nom: "FICTIF", postnom: "ENFANT", prenom: "Un", className: "4ème Primaire", section: "Primaire", status: "ACTIVE" };

function ecran({ parents = [] as unknown[], students = [] as unknown[], childrenUnconfirmed = false }) {
  const data = { students, parents, feeTypes: [], payments: [], notifications: [], messages: [], auditLogs: [], valves: [], users: [], expenses: [] };
  const props = {
    user: { id: "u", role: "parent", parentId: "p", schoolId: "s", name: "Parent Fictif", status: "active" },
    data, yearData: data, school: { id: "s", name: "École fictive" }, year: { id: "y", schoolId: "s", name: "2026-2027", status: "active" },
    updateData: () => undefined, onLogout: () => undefined, renderEnvironmentBanner: () => null, renderHeader: () => null,
    renderBottomNavigation: () => null, renderActivityHistory: () => null, createId: () => "x", maxValveDocumentBytes: 1, childrenUnconfirmed,
  } as unknown as ComponentProps<typeof ParentPortal>;
  return renderToStaticMarkup(createElement(ParentPortal, props));
}

describe("Parent sans aucun enfant rattaché", () => {
  it("affiche le message quand la lecture a réussi et ne contient aucun enfant", () => {
    expect(ecran({ parents: [fiche] })).toContain(MESSAGE);
  });

  it("ne l'affiche pas pendant le premier chargement ni après son échec (la fiche du parent manque encore)", () => {
    expect(ecran({})).not.toContain(MESSAGE);
    expect(ecran({ childrenUnconfirmed: true })).not.toContain(MESSAGE);
  });

  it("ne l'affiche pas pendant une actualisation ni après une erreur d'actualisation", () => {
    expect(ecran({ parents: [fiche], childrenUnconfirmed: true })).not.toContain(MESSAGE);
    expect(readFileSync("src/App.tsx", "utf8")).toContain("childrenUnconfirmed={isRefreshing || Boolean(refreshError)}");
  });

  it("ne l'affiche pas à un parent qui a un enfant", () => {
    const html = ecran({ parents: [fiche], students: [enfant] });
    expect(html).toContain("FICTIF");
    expect(html).not.toContain(MESSAGE);
  });
});

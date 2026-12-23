import { describe, expect, it, vi } from "vitest";
import type { School, SchoolYear } from "../types";

// Vrai tableau (pdfTable) : seul l'affichage du PDF est remplacé.
const renderAcadPdfPreview = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("./pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pdf")>()), renderAcadPdfPreview }));

import { printParentsDirectoryPdf } from "./parentsDirectoryPdf";

describe("liste des parents en PDF (Pacifique, 22/12/2026)", () => {
  it("sans colonne E-mail ni adresse de connexion du parent", async () => {
    const entry = { parent: { id: "p1", fullName: "Kabeya Françoise", phone: "+243 99 000 11 22", email: "parent@exemple.test" }, children: [] };
    await printParentsDirectoryPdf({ school: { id: "s", name: "École A", email: "ecole@exemple.test" } as School, year: { id: "y", name: "2026-2027" } as SchoolYear, entries: [entry] as never, classFilterLabel: "", printedAt: new Date("2026-12-22T10:00:00Z") });
    const html = JSON.stringify(renderAcadPdfPreview.mock.calls.at(-1)?.[0].sections);
    expect(html).not.toContain("E-mail");
    expect(html).not.toContain("parent@exemple.test");
    for (const header of ["Parent / Tuteur", "Téléphone", "Enfants liés", "Classes"]) expect(html).toContain(header);
    expect(html).toContain("Kabeya Françoise");
  });
});

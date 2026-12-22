import { describe, expect, it, vi } from "vitest";
import type { AppUser, School } from "../types";

// Vrai tableau (pdfTable) : seul l'affichage du PDF est remplacé.
const renderAcadPdfPreview = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("./pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pdf")>()), renderAcadPdfPreview }));

import { printPersonnelListPdf } from "./personnelPdf";

const school = { id: "school-a", name: "École A", address: "Kinshasa", phone: "099", email: "ecole@exemple.test" } as School;
const withEmail = { id: "t-1", name: "Kabeya Ilunga Alice", email: "alice@exemple.test", phone: "099111", role: "teacher", schoolId: "school-a", sectionIds: [] } as unknown as AppUser;

describe("liste du personnel en PDF (Pacifique, 22/12/2026)", () => {
  it("sans colonne E-mail ni adresse de connexion ; sections vides écrites « — »", async () => {
    await printPersonnelListPdf(school, [withEmail], "active", new Date("2026-12-22T10:00:00Z"));
    const html = String(renderAcadPdfPreview.mock.calls.at(-1)?.[0].sections.join(""));
    expect(html).not.toContain(">E-mail<");
    expect(html).not.toContain("alice@exemple.test");
    expect(html).not.toContain("Sans compte Acadéa");
    expect(html).not.toContain("Non renseignées");
    expect(html).toContain(">—<");
    for (const header of ["Nom", "Matricule", "N° terminal", "Fonction", "Sections", "Téléphone", "Statut"]) expect(html).toContain(`>${header}<`);
    expect(html).toContain("Kabeya Ilunga Alice");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { shareLibraryLink } from "./LibraryDrawer";

// Lot 2 (16/12/2026) : « Partager » à droite de « Visiter le site », 50/50.
const resource = { name: "Bibliothèque fictive", url: "https://exemple.invalid/cours" };

describe("Bibliothèque : bouton Partager", () => {
  it("ouvre le partage du téléphone quand il existe", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    expect(await shareLibraryLink(resource, { share, clipboard: { writeText } as never })).toBe("");
    expect(share).toHaveBeenCalledWith({ title: resource.name, url: resource.url });
    expect(writeText).not.toHaveBeenCalled();
  });
  it("partage fermé par la personne : aucun message, rien de copié", async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("fermé"), { name: "AbortError" }));
    const writeText = vi.fn();
    expect(await shareLibraryLink(resource, { share, clipboard: { writeText } as never })).toBe("");
    expect(writeText).not.toHaveBeenCalled();
  });
  it("sans partage (ordinateur) : copie le lien et dit « Lien copié »", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareLibraryLink(resource, { clipboard: { writeText } as never })).toBe("Lien copié");
    expect(writeText).toHaveBeenCalledWith(resource.url);
  });
  it("copie impossible : message clair en français", async () => {
    expect(await shareLibraryLink(resource, {})).toMatch(/^Impossible de copier le lien/);
  });
  it("deux boutons côte à côte, moitié-moitié", () => {
    const source = readFileSync(new URL("./LibraryDrawer.tsx", import.meta.url), "utf8");
    expect(source).toContain('className="mt-4 grid min-w-0 grid-cols-2 gap-2" data-bibliotheque-actions');
    expect(source).toContain("<ShareButton resource={resource} />");
  });
});

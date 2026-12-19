import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("formulaire Élève partagé", () => {
  const form = readFileSync(new URL("./StudentForm.tsx", import.meta.url), "utf8");
  const upload = readFileSync(new URL("../ui/ImageUploadField.tsx", import.meta.url), "utf8");
  // 19/12/2026 (maquettes E1 et E2 validées par Pacifique) : la partie « Empreinte et carte » remplace l'ancienne
  // « Identification biométrique » ; le numéro (UID) de la carte n'est plus montré dans le formulaire.
  it("partage la photo pleine largeur ; plus de champ UID, la partie « Empreinte et carte » à la place", () => {
    expect(upload).toContain("secondary-button w-full cursor-pointer justify-center");
    expect(form).not.toContain(">UID</span>");
    expect(form).toContain("<TerminalEnrollmentPanel");
  });
});

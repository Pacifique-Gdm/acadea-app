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

describe("Identification biométrique : textes simples (18/12/2026, demande de Pacifique)", () => {
  const files = ["../students/StudentForm.tsx", "../../modules/biometrics/BiometricStudentsPage.tsx", "../../modules/menu/MenuModule.tsx"]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"));
  it("plus de ZKTeco, d'Acadéa Sync ni de « RFID » affichés ; formulaire élève : la vraie partie « Empreinte et carte » remplace « Bientôt disponible »", () => {
    for (const source of files) {
      expect(source).not.toMatch(/ZKTeco|Acadéa Sync|RFID/);
    }
    // 19/12/2026 (Pacifique) : dans le formulaire élève, « Bientôt disponible » est remplacé par la partie « Empreinte et carte ».
    expect(files[0]).not.toContain("Bientôt disponible");
    expect(files[0]).toContain("<TerminalEnrollmentPanel");
    expect(files[1]).toContain("Bientôt disponible : l’empreinte et la carte s’enregistrent sur le terminal de l’école.");
  });
});

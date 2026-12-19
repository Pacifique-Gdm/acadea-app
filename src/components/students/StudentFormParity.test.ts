import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("formulaire Élève partagé", () => {
  const form = readFileSync(new URL("./StudentForm.tsx", import.meta.url), "utf8");
  const upload = readFileSync(new URL("../ui/ImageUploadField.tsx", import.meta.url), "utf8");
  it("partage la photo pleine largeur et rapproche l'UID de son champ", () => {
    expect(upload).toContain("secondary-button w-full cursor-pointer justify-center");
    expect(form).toContain('className="flex min-w-0 items-center gap-3 text-sm font-medium text-slate-700"');
    expect(form).toContain('>UID</span><input className="input min-w-0 flex-1"');
    // 18/12/2026 (demande de Pacifique) : le champ UID est caché pour l'instant, la donnée reste enregistrée.
    expect(form).toContain('{SHOW_CARD_UID && <label className="flex min-w-0 items-center gap-3 text-sm font-medium text-slate-700">');
    expect(readFileSync(new URL("../../utils/biometrics.ts", import.meta.url), "utf8")).toContain("export const SHOW_CARD_UID: boolean = false;");
  });
});

describe("Identification biométrique : textes simples (18/12/2026, demande de Pacifique)", () => {
  const files = ["../students/StudentForm.tsx", "../../modules/biometrics/BiometricStudentsPage.tsx", "../../modules/menu/MenuModule.tsx"]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"));
  it("plus de ZKTeco, d'Acadéa Sync ni de « RFID » affichés ; message « Bientôt disponible »", () => {
    for (const source of files) {
      expect(source).not.toMatch(/ZKTeco|Acadéa Sync|RFID/);
    }
    expect(files[0].split("Bientôt disponible : l’empreinte et la carte s’enregistrent sur le terminal de l’école.").length - 1).toBe(2);
    expect(files[1]).toContain("Bientôt disponible : l’empreinte et la carte s’enregistrent sur le terminal de l’école.");
    expect(files[0]).toContain('<Radio className="h-4 w-4" /> Carte</div>');
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Croix des formulaires Parent", () => {
  const editorSource = readFileSync(new URL("./ParentFormEditor.tsx", import.meta.url), "utf8");
  const adminSource = readFileSync(new URL("../../modules/menu/MenuModule.tsx", import.meta.url), "utf8");
  const secretarySource = readFileSync(new URL("../../modules/secretary/SecretaryMenuModule.tsx", import.meta.url), "utf8");

  it("n'ajoute plus de bouton Retour : la croix fait le retour", () => {
    for (const source of [editorSource, adminSource, secretarySource]) expect(source).not.toContain("ParentDrawerBackButton");
    expect(secretarySource).toContain("onClose={() => { setParentFormRequest(null); setParentsDrawerOpen(true); }}");
    expect(secretarySource).toContain("onClose={() => { if (!parentDeleteBusy) { setParentDeleteOpen(false); setParentsDrawerOpen(true); } }}");
    expect(adminSource).toContain("locked={parentDeleteSaving}");
    expect(editorSource).toContain("useDrawerLevel(");
  });
});

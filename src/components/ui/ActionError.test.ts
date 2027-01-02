import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionError } from "./ActionError";

describe("message d'un enregistrement refusé, sous les boutons", () => {
  it("rien sans erreur ; sinon la phrase, lue à voix haute", () => {
    expect(renderToStaticMarkup(createElement(ActionError, { error: null }))).toBe("");
    const html = renderToStaticMarkup(createElement(ActionError, { error: new Error("Choisissez une classe.") }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("<p");
  });
  it.each([
    ["modules/advisors/ClassVisitsContent.tsx", "</TwoButtons>\n      <ActionError error={saveError} />\n    </form>"],
    ["modules/advisors/OrientationNotesContent.tsx", "</ButtonLoading></button>\n    <ActionError error={saveError} />\n  </form>"],
    ["modules/secretary/OutgoingCorrespondenceForm.tsx", "/>\n    <ActionError error={error} />\n  </form>"],
  ])("%s : le message est le dernier du formulaire, il ne pousse aucun champ ni bouton", (file, end) => {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
    expect(source).toContain(end);
    expect(source).not.toMatch(/<ErrorNotice error=\{(saveError|error)\} \/>/);
  });
});

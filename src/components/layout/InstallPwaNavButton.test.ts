// 29/11/2026 — barre du bas : « Installer Acadéa » quand il tient, « Installer » seul sinon ; jamais coupé ni sur deux lignes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InstallPwaNavButton } from "./InstallPwaNavButton";

const html = renderToStaticMarkup(createElement(InstallPwaNavButton, { onInstall: () => undefined }));

describe("libellé du bouton d'installation dans la barre du bas", () => {
  it("garde le nom complet pour les lecteurs d'écran et la même icône", () => {
    expect(html).toContain('aria-label="Installer Acadéa"');
    expect(html).toContain("📲");
  });
  it("une seule ligne visible ; « Acadéa » est un mot séparé qui disparaît en entier s'il ne tient pas", () => {
    const label = html.match(/<span class="([^"]*)" aria-hidden="true" data-install-label="true"><span>Installer<\/span><span>Acadéa<\/span><\/span>/);
    expect(label).not.toBeNull();
    for (const part of ["flex-wrap", "h-[1.5em]", "leading-[1.5]", "overflow-hidden", "whitespace-nowrap"]) expect(label![1].split(" ")).toContain(part);
    expect(label![1]).not.toContain("truncate");
  });
});

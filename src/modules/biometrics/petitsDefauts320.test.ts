// Petits défauts à 320 px (24/12/2026) : affichage seulement.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Line } from "./PresenceDeskPage";

describe("terminal biométrique à 320 px", () => {
  it("une valeur trop longue passe sous son libellé, jamais hors de la carte", () => {
    const markup = renderToStaticMarkup(createElement(Line, { label: "Dernier envoi reçu", children: "le 23/12/2026" }));
    expect(markup).toContain("flex-wrap");
    expect(markup.match(/max-w-full break-words/g)).toHaveLength(2);
    expect(markup).toContain("ml-auto");
  });
  it("jamais un guillemet, un « : » ou un « ? » seul en bout de ligne", () => {
    const source = readFileSync("src/modules/platform/TerminalSyncPanel.tsx", "utf8");
    for (const text of ["pour «\\u00a0${device.name}\\u00a0»\\u00a0?", "de «\\u00a0${device.name}\\u00a0»\\u00a0?", "celle de «\\u00a0${device.name}\\u00a0»\\u00a0: Acadéa", "pour «\\u00a0${keyFor}\\u00a0»\\u00a0: à copier"]) expect(source).toContain(text);
    // Note un peu plus serrée sous 360 px : « Téléphone » reste entier avec son guillemet.
    expect(source).toContain('<Notice tone="info" className="max-[359px]:gap-x-2 max-[359px]:p-2">');
  });
});

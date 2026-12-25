// « Les boutons ne bougent plus à l'ouverture d'un écran » (demande de Pacifique, 25/12/2026).
// La mesure écran par écran est dans e2e/captures-boutons-stables.local.spec.ts ; ici, les règles qui l'assurent.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { studentStatusReserve } from "../../hooks/useStudentStatusCounts";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const css = read("src/styles.css");
const scroll = read("src/components/ui/buttonBarScroll.ts");

describe("la barre reste au début", () => {
  it("elle ne se place plus sur le bouton choisi ni sur la liste ouverte", () => {
    expect(scroll).not.toMatch(/aria-(pressed|selected|current|expanded)|scrollIntoView|scrollTo\(/);
  });
  it("seul le clavier la déplace ; ailleurs, on remet seulement la position où elle était", () => {
    const moves = scroll.split("\n").filter((line) => /bar\.scrollLeft \+?= /.test(line)).map((line) => line.trim());
    expect(moves).toHaveLength(3);
    expect(moves.filter((line) => line === "if (bar.scrollLeft !== left) bar.scrollLeft = left;")).toHaveLength(2);
    expect(moves.find((line) => line.includes("scrollToShow"))).toMatch(/^if \(keyboard && /);
  });
});

describe("un nombre ou une année qui arrive ne change pas la largeur", () => {
  it("la place du plus long texte est gardée, et suit le texte agrandi", () => {
    expect(studentStatusReserve("active")).toMatch(/ \(0000\)$/);
    expect(css).toContain("select[data-reserved]");
    expect(css).toContain("var(--field-min, 0em)");
    expect(scroll).toContain("}em`");
  });
  it("au téléphone, dans une barre, toute liste dont un choix porte un nombre calculé réserve sa place", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx") && !file.includes(".test."));
    const faults = files.flatMap((file) => [...read(join("src", file)).matchAll(/<ButtonBar\b[\s\S]*?<\/ButtonBar>/g)].flatMap(([bar]) => [...bar.matchAll(/<select\b(?:(?!<\/select>)[\s\S])*<\/select>/g)])
      .filter(([select]) => /\(\$\{|Count\}\)|\.length\}\)/.test(select) && !select.includes("data-reserve")).map(([select]) => `${file} : ${select.slice(0, 90)}`));
    expect(faults).toEqual([]);
  });
});

it("ordinateur : la place de la barre de défilement est gardée, pour la page et pour les fenêtres", () => {
  // Téléphone : la barre flotte, aucun vide à droite.
  expect(css).toContain("@media screen and (min-width: 640px) {\n  html:has([aria-label=\"Navigation Super Administrateur\"]) { scrollbar-gutter: stable; }");
  expect(css.match(/scrollbar-gutter: stable/g)).toHaveLength(2);
  expect(css).toContain("#root main.overflow-y-auto, [data-drawer-body] { scrollbar-gutter: stable; }");
});

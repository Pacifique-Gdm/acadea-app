import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 11/12/2026 (accord de Pacifique) : les 6 cartes de l'Accueil du Super admin ont chacune leur icône.
const platform = readFileSync("src/modules/platform/PlatformModule.tsx", "utf8");
const start = platform.indexOf('<div className="sphere-trois"><SphereGrid items={[');
const cards = platform.slice(start, platform.indexOf("]} /></div>", start));

describe("icônes de l'Accueil du Super admin", () => {
  it("une icône par carte, dans l'ordre accepté par Pacifique", () => {
    const expected = [["Écoles", "Building2"], ["Élèves totalisés", "GraduationCap"], ["Parents", "Users"], ["Administrateurs", "ShieldCheck"], ["Coordinations", "Network"], ["Écoles actives", "CircleCheck"]];
    const found = [...cards.matchAll(/\{ label: "([^"]+)".*?icon: (\w+) \}/g)].map((match) => [match[1], match[2]]);
    expect(found).toEqual(expected);
  });

  it("petit carré gris clair ; sur ordinateur, le nombre commence au début du titre", () => {
    const styles = readFileSync("src/styles.css", "utf8");
    expect(styles).toContain("border-radius: 4px; background: #f1f5f9;");
    expect(styles).toContain(".sphere-block--icones .sphere-value, .sphere-block--icones .sphere-wait { margin-left: 46px; }");
  });
});

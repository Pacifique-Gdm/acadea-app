// Demande de Pacifique (25/12/2026) : un tableau qui défile de côté suit le doigt, sans retour en arrière, et ses colonnes
// gardent leur largeur. Le geste réel est vérifié par e2e/captures-defilement-tableaux.local.spec.ts.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createScrollLink, railSize, syncGroupScroll } from "./tableScroll";

const boite = (scrollWidth = 1000, clientWidth = 300) => ({ scrollLeft: 0, scrollWidth, clientWidth });
const lier = () => { let heure = 0; const link = createScrollLink(() => heure); return { link, avancer: (ms: number) => { heure += ms; } }; };

describe("tableau et barre liés", () => {
  it("l'écho de la barre, une image en retard (iPhone), ne ramène jamais le tableau en arrière", () => {
    const { link, avancer } = lier(), tableau = boite(), barre = boite();
    link.add(tableau); link.add(barre); link.touch(tableau);
    for (let image = 1; image <= 40; image += 1) {
      tableau.scrollLeft += 10; // le doigt avance
      link.moved(barre); // écho de l'image d'avant, traité en premier
      expect(tableau.scrollLeft).toBe(image * 10);
      link.moved(tableau);
      expect(barre.scrollLeft).toBe(image * 10);
      avancer(16);
    }
  });
  it("la barre fait bouger le tableau quand le doigt est sur elle, même pendant l'élan du tableau", () => {
    const { link } = lier(), tableau = boite(), barre = boite();
    link.add(tableau); link.add(barre);
    tableau.scrollLeft = 200; link.moved(tableau);
    link.touch(barre); barre.scrollLeft = 260;
    expect(link.moved(barre)).toBe(true);
    expect(tableau.scrollLeft).toBe(260);
    expect(link.moved(tableau)).toBe(false);
  });
  it("une boîte que personne ne touche ne prend pas la main pendant un geste, mais la prend au repos", () => {
    const { link, avancer } = lier(), tableau = boite(), barre = boite();
    link.add(tableau); link.add(barre); link.touch(tableau);
    tableau.scrollLeft = 200; link.moved(tableau);
    barre.scrollLeft = 50;
    expect(link.moved(barre)).toBe(false);
    expect(tableau.scrollLeft).toBe(200);
    avancer(200);
    expect(link.moved(barre)).toBe(true);
    expect(tableau.scrollLeft).toBe(50);
  });
  it("un tableau moins large s'arrête à son bout sans retenir les autres", () => {
    const { link } = lier(), large = boite(1000), court = boite(500);
    link.add(large); link.add(court); link.touch(large);
    large.scrollLeft = 600; link.moved(large);
    expect(court.scrollLeft).toBe(200);
    expect(link.moved(court)).toBe(false);
    expect(large.scrollLeft).toBe(600);
  });
  it("la barre dessinée place tous les tableaux et la poignée reste assez grande pour le doigt", () => {
    const boites = [boite(1000), boite(800)];
    syncGroupScroll(boites, 5000);
    expect(boites.map((b) => b.scrollLeft)).toEqual([700, 500]);
    expect(railSize(boite(100_000, 300), 300)).toMatchObject({ thumb: 40, room: 260 });
    expect(railSize(boite(600, 300), 300)).toEqual({ thumb: 150, room: 150, max: 300 });
  });
});

describe("une seule règle pour tous les tableaux", () => {
  const racine = new URL("../../", import.meta.url), dossier = decodeURIComponent(racine.pathname).replace(/^\/([A-Za-z]:)/, "$1");
  const fichiers = (readdirSync(dossier, { recursive: true }) as string[]).filter((nom) => nom.endsWith(".tsx"));
  // Tableaux qui tiennent toujours dans la largeur : aucun défilement de côté.
  const SANS_DEFILEMENT = ["AdCampaignsDrawer.tsx", "AdvisorContents.tsx", "FeeAllocationModel.tsx", "FeeAllocationModelClasses.tsx"];
  it("chaque tableau qui défile est dans le composant commun", () => {
    let tableaux = 0;
    for (const nom of fichiers) {
      if (SANS_DEFILEMENT.some((fin) => nom.endsWith(fin))) continue;
      const source = readFileSync(join(dossier, nom), "utf8");
      for (const morceau of source.split("<table").slice(0, -1)) {
        tableaux += 1;
        expect(morceau.slice(-700), `${nom} : tableau sans barre commune`).toMatch(/<(ReliefTable|StickyScrollTable|TimetableBar)\b/);
      }
    }
    expect(tableaux).toBeGreaterThanOrEqual(28);
  });
  it("aucun composant ne recopie lui-même la position d'un tableau dans une barre", () => {
    for (const nom of fichiers) expect(readFileSync(join(dossier, nom), "utf8"), nom).not.toMatch(/onScroll=\{[^}]*scrollLeft\s*=[^=]/);
  });
});

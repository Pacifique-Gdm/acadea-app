import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Règle permanente de Pacifique (26/12/2026) : tous les titres et toutes les notes sous les titres comme « Contrôle »,
// par UNE seule règle (src/styles/titres.css). Cet essai refuse un titre ou une note écrits à la main.
const read = (path: string) => readFileSync(path, "utf8").replace(/\r/g, "");
const files = (readdirSync("src", { recursive: true }) as string[]).map((path) => `src/${path.replace(/\\/g, "/")}`);
const screens = files.filter((path) => path.endsWith(".tsx") && !/\.test\.tsx$/.test(path));
const css = read("src/styles/titres.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** Taille, graisse, couleur, interligne, majuscules : réservés à la règle commune. */
const TYPO = /(?:^|[\s"'`:])(?:text-(?:xs|sm|base|lg|\d?xl|\[\d[^\]]*\]|ink|white|(?:slate|gray|red|amber|blue|violet|green|emerald)-\d+)|font-(?:normal|medium|semibold|bold|extrabold|black)|leading-\S+|tracking-\S+|uppercase)(?=$|[\s"'`])/;
const NOTE_GRISE = /^<p\b(?=[^>]*\btext-(?:xs|sm|\[1\dpx\]))(?=[^>]*\btext-slate-(?:400|500|600)\b)(?![^>]*(?:\brounded|\bborder\b|font-semibold|font-bold|data-modified-by))[^>]*>/;

/** Pas de vrais titres : le slogan de la connexion et le message d'une école suspendue. */
const LIBRES = ["src/components/auth/LoginScreen.tsx", "src/components/auth/SuspendedSchool.tsx"];
/** Écritures encore lues mot à mot par d'anciens essais : sans effet à l'écran, la règle commune l'emporte. Ne rien ajouter ici. */
const ANCIENS = ['<h2 className="text-lg font-bold">Élèves', '<h3 className="font-bold">1. Élève', '<h3 className="font-bold">2. Frais concernés', '<h3 className="text-left text-sm font-bold text-ink">{title}'];

/** Sous un titre, mais ce ne sont pas des notes : phrase à recopier pour confirmer, ou « aucune donnée ». */
const PAS_DES_NOTES = /^\s*(?:Cette action supprimera la publication|Pour confirmer|Aucune donnée financière)/;

function titresEcritsALaMain(source: string, path = "") {
  const fautes: string[] = [];
  for (const match of source.matchAll(/<h[1-6]\b[^>]*>/g)) {
    const tag = match[0];
    if (/\bsr-only\b/.test(tag) || ANCIENS.some((ancien) => source.startsWith(ancien, match.index))) continue;
    if (tag.includes("data-titre-libre") && LIBRES.includes(path)) continue;
    if (tag.includes("data-titre-libre") || /style=/.test(tag) || TYPO.test(tag)) fautes.push(tag);
  }
  // Note juste sous un titre (même fermé par un cadre), ou première phrase d'un tiroir.
  for (const match of source.matchAll(/<\/h[1-6]>\s*(?:<\/div>\s*)?(?:\{[^{}<>]*&&\s*)?(?=<p\b)|<AdminDrawer\b(?:[^>{]|\{(?:[^{}]|\{[^{}]*\})*\})*>\s*(?:<div[^>]*>\s*)?(?=<p\b)/g)) {
    const suite = source.slice(match.index + match[0].length), note = suite.match(NOTE_GRISE);
    if (note && !PAS_DES_NOTES.test(suite.slice(note[0].length))) fautes.push(note[0]);
  }
  for (const match of source.matchAll(/<\w+\b[^>]*\b(?:note-titre|titre-ecran|titre-fenetre)\b[^>]*>/g)) if (TYPO.test(match[0])) fautes.push(match[0]);
  return fautes;
}

describe("titres et notes uniformes", () => {
  it("aucun écran n'écrit la taille ou la couleur d'un titre ou d'une note", () => {
    expect(screens.length).toBeGreaterThan(150);
    const fautes = screens
      // PR 425 (Fiche de présence) en cours sur ce fichier : à passer sur la règle après sa fusion.
      .filter((path) => path !== "src/modules/biometrics/PresenceDeskPage.tsx")
      .flatMap((path) => titresEcritsALaMain(read(path), path).map((faute) => `${path} : ${faute}`));
    expect(fautes).toEqual([]);
  });

  it("l'essai voit bien un titre ou une note écrits à la main", () => {
    expect(titresEcritsALaMain('<h1 className="text-3xl">A</h1>')).toHaveLength(1);
    expect(titresEcritsALaMain('<h3 id="x" className="mb-2 font-bold text-ink">A</h3>')).toHaveLength(1);
    expect(titresEcritsALaMain('<h2 data-titre-libre>A</h2>', "src/App.tsx")).toHaveLength(1);
    expect(titresEcritsALaMain('<h2>A</h2>\n  <p className="mt-1 text-sm text-slate-500">B</p>')).toHaveLength(1);
    expect(titresEcritsALaMain('<h2>A</h2></div>{note && <p className="text-xs text-slate-600">B</p>}')).toHaveLength(1);
    expect(titresEcritsALaMain('<AdminDrawer title="A" onClose={() => { fermer(); }}><p className="text-sm text-slate-600">B</p>')).toHaveLength(1);
    expect(titresEcritsALaMain('<p className="note-titre text-sm">B</p>')).toHaveLength(1);
    expect(titresEcritsALaMain('<h2 className="mb-3">A</h2><p className="note-titre">B</p><p className="text-sm text-red-700">Erreur</p>')).toEqual([]);
  });

  it("une seule règle, avec exactement les valeurs de « Contrôle »", () => {
    expect(read("src/main.tsx")).toContain('import "./styles/titres.css";');
    expect(files.filter((path) => path.endsWith(".css") && /note-titre|titre-ecran|titre-fenetre/.test(read(path)))).toEqual(["src/styles/titres.css"]);
    expect(css).toMatch(/:is\(h1, \.titre-ecran, \[data-section-title\] > h2\)[^{]*\{ font-size: 1\.5rem; line-height: 2rem; \}/);
    expect(css).toMatch(/:is\(\.titre-fenetre, \[data-drawer-head\] > h2\)[^{]*\{ font-size: 1\.125rem; line-height: 1\.75rem; \}/);
    expect(css).toMatch(/\n\.note-titre[^{]*\{ font-size: 0\.75rem; line-height: 1rem; font-weight: 400; color: #64748b;/);
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.note-titre[^{]*\{ font-size: 0\.875rem; line-height: 1\.25rem; \}/);
    // Jamais de seconde justification, jamais les PDF.
    expect(css).not.toMatch(/text-align/);
    for (const rule of css.matchAll(/(?:^|\})\s*([^{}@]*font-size[^{}]*)\{/g)) expect(rule[1]).toContain(".acadea-pdf");
  });

  it("l'écran « Contrôle » et les autres passent par le même composant, sans option", () => {
    const title = read("src/components/ui/SectionTitle.tsx");
    expect(title).toContain("<h1>{title}</h1>");
    expect(title).toContain('<p className="note-titre">{subtitle}</p>');
    expect(screens.filter((path) => read(path).includes("compactSubtitle"))).toEqual([]);
    expect(read("src/modules/control/ControlModule.tsx")).toContain('<SectionTitle title="Contrôle" subtitle="Frais scolaires, paiements, historique et soldes restants." />');
    expect(read("src/components/ui/AdminDrawer.tsx")).toContain('<h2 id={titleId} className="min-w-0">');
  });
});

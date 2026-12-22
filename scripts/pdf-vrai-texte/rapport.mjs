// Transforme resultats-bruts.json (essai.mjs) en mesures.json et en tableau des montants avant / après (Markdown).
// Usage : node scripts/pdf-vrai-texte/rapport.mjs <dossier de l'essai>
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "tmp/pdf-vrai-texte");
const results = JSON.parse(await readFile(resolve(dir, "resultats-bruts.json"), "utf8"));
const ko = (bytes) => Math.round(bytes / 102.4) / 10;

const mesures = results.map((entry) => ({
  cas: entry.name,
  pdf: entry.label,
  argent: entry.money,
  bascule_dans_l_application: !entry.money,
  texte_extractible: { avant: entry.avant.characters > 120, apres: entry.apres.characters > 120, lettres_avant: entry.avant.characters, lettres_apres: entry.apres.characters },
  accents_justes: entry.accents.schoolNameFound && entry.accents.replacementCharacters === 0,
  pages: { avant: entry.avant.pages, apres: entry.apres.pages, identiques: entry.avant.pages === entry.apres.pages },
  poids_ko: { avant: ko(entry.avant.bytes), apres: ko(entry.apres.bytes) },
  images: { avant: entry.avant.images, apres: entry.apres.images },
  aucun_texte_hors_page: entry.apres.outsideText.length === 0,
  texte_hors_page: entry.apres.outsideText,
  duree_ms: { avant: entry.avant.milliseconds, apres: entry.apres.milliseconds },
  ...(entry.money ? { montants: { nombre_avant: entry.amounts.before.length, nombre_apres: entry.amounts.after.length, identiques_au_centime: entry.amounts.identical } } : {}),
}));
await writeFile(resolve(dir, "mesures.json"), JSON.stringify(mesures, null, 2), "utf8");

const lines = [
  "# PDF d'argent : montants avant / après",
  "",
  "Données d'essai fictives. « Avant » = montants écrits dans la page photographiée par l'ancien moteur (ce que montre l'image).",
  "« Après » = montants lus dans le TEXTE du nouveau PDF (copier-coller). Chaque montant doit être identique au centime.",
  "",
  "| PDF | Montants avant | Montants après | Identiques au centime |",
  "|---|---|---|---|",
];
for (const entry of results.filter((item) => item.money)) {
  lines.push(`| ${entry.label} | ${entry.amounts.before.length} | ${entry.amounts.after.length} | ${entry.amounts.identical ? "OUI" : "**NON**"} |`);
}
lines.push("", "## Détail par PDF (chaque montant, dans l'ordre)", "");
for (const entry of results.filter((item) => item.money)) {
  lines.push(`### ${entry.label}`, "", "| Avant (image) | Après (texte) | Même valeur |", "|---|---|---|");
  const count = Math.max(entry.amounts.before.length, entry.amounts.after.length);
  for (let index = 0; index < count; index++) {
    const before = entry.amounts.before[index] ?? "—";
    const after = entry.amounts.after[index] ?? "—";
    lines.push(`| ${before} | ${after} | ${before === after ? "oui" : "**non**"} |`);
  }
  lines.push("");
}
await writeFile(resolve(dir, "montants-avant-apres.md"), lines.join("\n"), "utf8");
const allMoneyIdentical = results.filter((item) => item.money).every((item) => item.amounts.identical);
console.log(`${mesures.length} PDF mesurés ; pages identiques : ${mesures.every((item) => item.pages.identiques)} ; texte hors page : ${mesures.some((item) => !item.aucun_texte_hors_page)} ; montants identiques : ${allMoneyIdentical}`);

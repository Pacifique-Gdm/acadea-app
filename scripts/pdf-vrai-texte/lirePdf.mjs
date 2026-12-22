// Lecture SEULE d'un PDF téléchargé : affiche le texte sélectionnable de chaque page et les montants trouvés.
// Ne modifie rien, n'envoie rien. Usage : node scripts/pdf-vrai-texte/lirePdf.mjs "C:\chemin\vers\fichier.pdf" [montant à chercher]
// Exemple : node scripts/pdf-vrai-texte/lirePdf.mjs recu.pdf "120,35 $"
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const file = process.argv[2];
const wanted = process.argv[3];
if (!file) { console.error('Usage : node scripts/pdf-vrai-texte/lirePdf.mjs <fichier.pdf> [montant à chercher]'); process.exit(1); }
const space = (text) => String(text).replace(/[\u00a0\u202f\u2007\u2009\s]+/g, ' ').trim();
const amountPattern = /[-−]?\d{1,3}(?: \d{3})*,\d{2} ?(?:\$|FC|USD|CDF)/g;

const pdf = await getDocument({ data: new Uint8Array(readFileSync(resolve(file))), useSystemFonts: false, standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/' }).promise;
let all = '';
for (let number = 1; number <= pdf.numPages; number++) {
  const page = await pdf.getPage(number);
  const content = await page.getTextContent();
  const lines = [];
  let line = '';
  for (const item of content.items) {
    line += item.str;
    if (item.hasEOL) { lines.push(line); line = ''; }
  }
  if (line) lines.push(line);
  const text = lines.join('\n');
  all += `${text}\n`;
  console.log(`\n===== Page ${number} / ${pdf.numPages} — texte sélectionnable (${text.replace(/\s/g, '').length} lettres) =====\n${text || '(AUCUN texte sélectionnable : page en image)'}`);
}
const amounts = space(all).match(amountPattern) ?? [];
const usd = amounts.filter((value) => /\$|USD/.test(value)).length;
console.log(`\n===== Montants trouvés : ${amounts.length} (USD : ${usd}, CDF : ${amounts.length - usd}) =====`);
amounts.forEach((value, index) => console.log(`${String(index + 1).padStart(3)}. ${value}`));
if (wanted) {
  const found = amounts.some((value) => space(value) === space(wanted));
  console.log(`\nMontant cherché « ${wanted} » : ${found ? 'TROUVÉ, identique au centime' : 'NON TROUVÉ'}`);
  process.exitCode = found ? 0 : 2;
}
await pdf.cleanup?.();

// Essai « PDF en vrai texte » (local, données fictives, aucun réseau).
// Usage : node scripts/pdf-vrai-texte/essai.mjs <dossier de sortie> [cas1,cas2…]
// Pour chaque cas : PDF avant (ancien moteur, image) et après (vrai texte), texte extrait, pages en PNG, mesures.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const outDir = resolve(process.argv[2] ?? resolve(root, "tmp/pdf-vrai-texte"));
const only = process.argv[3] ? new Set(process.argv[3].split(",")) : null;
await mkdir(outDir, { recursive: true });

const bundlePath = resolve(outDir, "essai-bundle.js");
await build({
  entryPoints: [resolve(here, "entree.mts")], outfile: bundlePath, bundle: true, platform: "browser", format: "iife", logLevel: "warning",
  define: { "import.meta.env": JSON.stringify({ DEV: false, VITE_APP_ENV: "staging", VITE_FIREBASE_API_KEY: "essai", VITE_FIREBASE_AUTH_DOMAIN: "acadea-staging.firebaseapp.com", VITE_FIREBASE_PROJECT_ID: "acadea-staging", VITE_FIREBASE_STORAGE_BUCKET: "acadea-staging.firebasestorage.app", VITE_FIREBASE_MESSAGING_SENDER_ID: "123", VITE_FIREBASE_APP_ID: "1:123:web:test" }), __ACADEA_APP_VERSION__: JSON.stringify("essai") },
  plugins: [{
    name: "polices-en-donnees",
    setup(builder) {
      // Les polices sont chargées par new URL("…ttf", import.meta.url) : ici on les remplace par des data URL.
      builder.onLoad({ filter: /pdfVectorText\.ts$/ }, async (args) => {
        let contents = await readFile(args.path, "utf8");
        for (const match of [...contents.matchAll(/new URL\("\.\.\/\.\.\/node_modules\/([^"]+\.ttf)", import\.meta\.url\)/g)]) {
          const data = `data:font/ttf;base64,${(await readFile(resolve(root, "node_modules", match[1]))).toString("base64")}`;
          contents = contents.replace(match[0], `new URL(${JSON.stringify(data)})`);
        }
        return { contents, loader: "ts" };
      });
    },
  }],
});

async function inspect(bytes, prefix) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: resolve(root, "node_modules/pdfjs-dist/standard_fonts") + "/" });
  const pdf = await task.promise;
  const pages = [];
  let text = "";
  let spaced = "";
  let images = 0;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => item.str + (item.hasEOL ? "\n" : "")).join("");
      // Texte hors de la page : un morceau dont la position sort du format.
      const outside = content.items.filter((item) => {
        const [, , , , x, y] = item.transform;
        return x < -1 || x + item.width > view.width + 1 || y < -1 || y > view.height + 1;
      }).map((item) => item.str);
      const ops = await page.getOperatorList();
      const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      images += ops.fnArray.filter((fn) => fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject).length;
      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext("2d"), viewport, canvas }).promise;
      const png = resolve(outDir, `${prefix}-page-${number}.png`);
      await writeFile(png, canvas.toBuffer("image/png"));
      pages.push({ number, characters: pageText.replace(/\s/g, "").length, outside });
      text += `\n===== Page ${number} =====\n${pageText}`;
      spaced += " " + content.items.map((item) => item.str).join(" ");
    }
    return { pages: pdf.numPages, text, spaced, images, pageDetails: pages };
  } finally {
    await task.destroy();
  }
}

const browser = await chromium.launch({ headless: true });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (error) => console.error("Erreur page :", error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("Console :", message.text()); });
  await page.route("**/*", (route) => route.request().url().startsWith("data:") ? route.continue() : route.abort());
  await page.setContent("<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"></head><body></body></html>", { timeout: 180000 });
  await page.addScriptTag({ path: bundlePath });
  // ESSAI_TELEPHONE=1 : simule un téléphone sans les polices du PC (Calibri / Arial absentes → police plus large).
  // Verdana sert de police de remplacement large : c'est une simulation, pas un vrai téléphone.
  if (process.env.ESSAI_TELEPHONE === "1") await page.addStyleTag({ content: ".acadea-pdf, .acadea-pdf * { font-family: Verdana, sans-serif !important; }" });
  // Texte de la page HTML photographiée par l'ancien moteur : c'est exactement ce que montre l'image.
  await page.evaluate(() => {
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.classList.contains("acadea-pdf")) requestAnimationFrame(() => {
          window.__acadeaPdfHtmlText = node.innerText;
          window.__acadeaPdfOverflow = [];
          // Débordement : un tableau plus large que le cadre du titre (marge de la page).
          // Mesure répétée tant que la page existe (après le chargement des polices et le filet de sécurité).
          const measure = () => {
            if (!node.isConnected) return;
            const frame = node.querySelector(".document-title")?.getBoundingClientRect();
            window.__acadeaPdfOverflow = frame ? [...node.querySelectorAll("table")].map((table) => table.getBoundingClientRect())
              .filter((box) => box.left < frame.left - 1 || box.right > frame.right + 1).map((box) => `${Math.round(frame.left - box.left)} px à gauche, ${Math.round(box.right - frame.right)} px à droite`) : [];
            setTimeout(measure, 150);
          };
          measure();
        });
      }
    }).observe(document.body, { childList: true });
  });
  const cases = await page.evaluate(() => window.AcadeaPdfEssai.cases);
  for (const item of cases) {
    if (only && !only.has(item.name)) continue;
    const entry = { ...item };
    for (const [mode, vector] of [["avant", false], ["apres", true]]) {
      const started = Date.now();
      await page.evaluate(({ name, vector: useVector }) => window.AcadeaPdfEssai.run(name, useVector), { name: item.name, vector });
      const dataUrl = await page.evaluate(async () => {
        const anchor = document.querySelector("[data-pdf-download]");
        if (!anchor?.href.startsWith("blob:")) throw new Error("Aucun PDF produit.");
        const blob = await (await fetch(anchor.href)).blob();
        return await new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.readAsDataURL(blob); });
      });
      const milliseconds = Date.now() - started;
      const htmlText = await page.evaluate(() => window.__acadeaPdfHtmlText ?? "");
      const overflow = await page.evaluate(() => window.__acadeaPdfOverflow ?? []);
      if (overflow.length) console.log(`DÉBORDEMENT ${item.name} ${mode} : ${overflow.length} tableau(x) — ${overflow[0]}`);
      await page.locator("[data-pdf-close]").click();
      const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
      await writeFile(resolve(outDir, `${item.name}-${mode}.pdf`), bytes);
      const info = await inspect(bytes, `${item.name}-${mode}`);
      await writeFile(resolve(outDir, `${item.name}-${mode}.txt`), info.text, "utf8");
      entry[mode + "Html"] = htmlText;
      entry[mode + "Spaced"] = info.spaced;
      entry[mode] = { bytes: bytes.length, pages: info.pages, images: info.images, characters: info.pageDetails.reduce((sum, p) => sum + p.characters, 0), outsideText: info.pageDetails.flatMap((p) => p.outside), milliseconds };
      console.log(`${item.name} ${mode} : ${info.pages} p., ${(bytes.length / 1024).toFixed(0)} Ko, ${entry[mode].characters} lettres de texte, ${info.images} images, ${milliseconds} ms`);
    }
    // Montants : ceux de la page photographiée (avant) et ceux lus dans le texte du nouveau PDF (après).
    const amountPattern = /[−-]?\d{1,3}(?: \d{3})*,\d{2} ?(?:\$|FC|USD|CDF)/g;
    const spaces = (value) => value.replace(/[\u00a0\u202f\u2009\u2007]/g, " ");
    const before = (spaces(entry.avantHtml).match(amountPattern) ?? []).sort();
    const after = (spaces(entry.apresSpaced).match(amountPattern) ?? []).sort();
    entry.amounts = { before, after, identical: before.length === after.length && before.every((value, index) => value === after[index]) };
    const school = "Complexe Scolaire Évangélique « Lumière » de Kinshasa";
    entry.accents = { schoolNameFound: entry.apresSpaced.includes(school) || !entry.avantHtml.includes(school), replacementCharacters: (entry.apresSpaced.match(/[\ufffd]/g) ?? []).length };
    delete entry.avantSpaced; delete entry.apresHtml;
    if (item.money) console.log(`  montants : ${before.length} avant, ${after.length} après, identiques : ${entry.amounts.identical}`);
    results.push(entry);
  }
} finally {
  await browser.close();
}
await writeFile(resolve(outDir, "resultats-bruts.json"), JSON.stringify(results, null, 2), "utf8");

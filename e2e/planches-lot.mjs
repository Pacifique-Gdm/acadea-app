import { chromium } from "@playwright/test"; import { readdirSync, readFileSync, existsSync } from "node:fs";
const D = "test-results/planches", noms = [...new Set(readdirSync(D).filter((f) => f.endsWith(".png")).map((f) => f.replace(/-(320|390|1440)-(avant|apres)\.png$/, "")))];
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const img = (f, h) => existsSync(`${D}/${f}`) ? `<img height="${h}" src="data:image/png;base64,${readFileSync(`${D}/${f}`).toString("base64")}">` : "<i>non ouvert</i>";
for (const n of noms) { const fig = (w, e, h) => `<figure><figcaption>${e === "avant" ? `AVANT (${process.env.V_AVANT})` : `APRÈS (${process.env.V_APRES})`} · ${w} px</figcaption>${img(`${n}-${w}-${e}.png`, h)}</figure>`;
  await p.setContent(`<style>body{font:700 18px sans-serif;background:#fff;margin:16px}div{display:flex;gap:18px}figure{margin:0 0 16px}img{border:1px solid #888}</style><h2>${n}</h2><div>${[320, 390].flatMap((w) => ["avant", "apres"].map((e) => fig(w, e, 640))).join("")}</div><div>${["avant", "apres"].map((e) => fig(1440, e, 420)).join("")}</div>`);
  await p.screenshot({ path: `${D}/planche-${n}.png`, fullPage: true }); }
await b.close();

import { chromium } from "@playwright/test"; import { readFileSync, existsSync } from "node:fs";
const D = "test-results/planches", version = { avant: process.env.V_AVANT, apres: process.env.V_APRES };
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1600, height: 900 } });
for (const role of ["administrateur", "secretaire"]) for (const w of [320, 390, 1440]) {
  const lu = Object.fromEntries(["avant", "apres"].map((e) => [e, existsSync(`${D}/${role}-${w}-${e}.json`) ? JSON.parse(readFileSync(`${D}/${role}-${w}-${e}.json`, "utf8")) : null]));
  const large = w === 1440, zoom = large ? 1 : w === 320 ? 1.1 : 1, haut = large ? 330 : 620;
  const image = (e, n) => { const f = `${D}/${role}-${w}-${n}-${e}.png`, j = lu[e]; if (!existsSync(f) || !j) return "<i>non ouvert</i>";
    // Traits rouges : bords des boutons À L'OUVERTURE, reportés sur les deux images. S'ils tombent juste en bas aussi, rien n'a bougé.
    const traits = j.ouverture.boutons.flatMap((x) => [x.gauche, x.gauche + x.largeur]).filter((x) => x >= 0 && x <= w).map((x) => `<i class="t" style="left:${x * zoom}px"></i>`).join("");
    return `<div class="im" style="width:${w * zoom}px;height:${haut}px"><img width="${w * zoom}" src="data:image/png;base64,${readFileSync(f).toString("base64")}">${traits}</div>`; };
  const fig = (e, n) => `<figure><figcaption>${e === "avant" ? "AVANT" : "APRÈS"} (${version[e]}) · ${n === 1 ? "à l'ouverture" : "données arrivées"}</figcaption>${image(e, n)}</figure>`;
  const table = (e) => { const j = lu[e]; if (!j) return ""; const lignes = j.ouverture.boutons.map((x, i) => { const y = j.donnees.boutons[i]; const d = y ? Math.round((y.largeur - x.largeur) * 10) / 10 : null, g = y ? Math.round((y.gauche - x.gauche) * 10) / 10 : null; return `<tr class="${d || g || !y ? "x" : ""}"><td>${x.nom}</td><td>${x.largeur}</td><td>${y ? y.largeur : "absent"}</td><td>${d}</td><td>${g}</td></tr>`; }).join(""); return `<table><tr><th>${e === "avant" ? "AVANT" : "APRÈS"} (${version[e]})</th><th>largeur à l'ouverture</th><th>données arrivées</th><th>écart largeur</th><th>écart place</th></tr>${lignes}</table>`; };
  const corps = large ? ["avant", "apres"].map((e) => fig(e, 1) + fig(e, 2)).join("") : `<div class="r">${["avant", "apres"].map((e) => fig(e, 1) + fig(e, 2)).join("")}</div>`;
  await p.setContent(`<style>body{font:700 16px sans-serif;background:#fff;margin:16px}.r{display:flex;gap:16px}figure{margin:0 0 14px}.im{position:relative;overflow:hidden;border:1px solid #888}.t{position:absolute;top:0;bottom:0;width:0;border-left:1px dashed #e11d48}table{border-collapse:collapse;font-size:13px;margin:0 16px 12px 0}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}.x{background:#fecaca}</style><h2>Onglet Élèves · ${role} · ${w} px (écran simulé)</h2><p style="font-weight:400">Traits rouges : bords des boutons à l'ouverture.</p>${corps}<div class="r">${table("avant")}${table("apres")}</div>`);
  await p.screenshot({ path: `${D}/planche-eleves-${role}-${w}.png`, fullPage: true });
}
await b.close();

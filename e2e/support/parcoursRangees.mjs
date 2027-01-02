// Parcours commun des écrans au téléphone : mesure des rangées de filtres et de boutons (demande de Pacifique, 24/12/2026).
// Utilisé par la recette du site d'essai et par l'essai sur émulateurs. MESURE SEULEMENT : il n'appuie jamais sur
// un bouton qui supprime, envoie, publie ou enregistre. Il ouvre onglets, tiroirs et fenêtres, tape dans une
// recherche, choisit dans une liste, coche une case, et mesure à 320, 360, 390 et 430 px, texte à 100 et 125 %.
// Avec p.mesure = 'espace' (25/12/2026) : même parcours sur ORDINATEUR, et mesure de l'espace entre la colonne des
// onglets et le cadre à 1280, 1366, 1440 et 1920 px, en clair et en sombre.
import { writeFileSync } from 'node:fs';

const JETON = /^\((recherche|liste|case)\) (\d+)\|(.*)$/;
const NEVER = /déconnexion|se déconnecter|recharger l'application|télécharger|imprimer|\bpdf\b|exporter|choisir (un|une|des) (fichier|photo|image)|prendre une photo|définitivement|^envoyer|^publier|installer|^supp|supprimer|^retirer|^révoquer|^vider/i;
const FINAL = /^(enregistrer|créer$|créer l'|confirmer|publier|envoyer|valider|oui|appliquer|ajouter$|transférer|activer|désactiver|clôturer|annuler|non$|fermer|retour|revenir|continuer la saisie|abandonner|générer(?! avec)|payer|encaisser|effacer|réessayer|sauver|créer et|se connecter)/i;

/**
 * p : { page, key, budget, sortie, captures, suite, version, foreign, photos, outils, connexion, accueil, onglets, noms, nettoyer, erreur, coupees }
 * outils = texte de la fonction posée dans la page (state, measure, rows) ; connexion = ouvre la session.
 */
export async function parcourirRangees(p) {
  const ESPACE = p.mesure === 'espace', STABLE = p.mesure === 'stable'; // stable (25/12/2026) : une seule taille, on note ce qui bouge sans geste
  const { page, key } = p, OUT = p.sortie, SHOTS = p.captures, SUITE = p.suite ?? '', VERSION = p.version, cut = p.coupees ?? {}, ctx = { foreign: p.foreign ?? [], photos: p.photos ?? new Set(), ...p.noms };
  const lines = [], notes = [], tried = [], skipped = new Set(), tabsSeen = [], end = Date.now() + p.budget, late = () => Date.now() > end; let failure = '', step = 'connexion';
  page.setDefaultTimeout(20000);
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await page.addInitScript(`(${p.outils.replace('function pageTools', 'function')})();`);
  await page.addInitScript(() => { window.open = () => null; window.print = () => {}; });
  const read = () => page.evaluate(({ foreign }) => {
    const st = window.__espace.state(); // une seule ligne d'une liste de noms fictifs, et jamais une autre école ni une autre coordination
    st.buttons = st.buttons.filter((b) => { const el = document.querySelector(`[data-essai="${b.id}"]`); for (let up = el; up && up.tagName !== 'MAIN'; up = up.parentElement) { const t = up.textContent ?? ''; if (t.length > 1500) break; if (foreign.some((n) => t.includes(n))) return false; } return true; });
    const seen = new Set(); st.buttons = st.buttons.map((b) => ({ ...b, genre: b.label.replace(/Eleve\w*#?( Fictif)?( Essai)?|Compte fictif[ \w-]*|Cours \w\b|Maternelle #|#ère Primaire|#ème CTEB|#ère Humanité( \w+)?|Agent fictif|(?<=^Partager ).+/g, '§') })).filter((b) => !seen.has(b.genre) && seen.add(b.genre));
    return st;
  }, { foreign: ctx.foreign });
  async function settle(max = 40) { if (!STABLE) return attendre(max); await page.waitForTimeout(120); await p.stable.calme(); let st = await attendre(max); await p.stable.calme(); if (st.loading) { await page.waitForTimeout(3000); await p.stable.calme(); st = await attendre(max); } await p.stable.releve(step, !st.loading); return st; }
  async function attendre(max) { await page.waitForTimeout(200); let cur = await read(), last = ''; for (let i = 0; i < max; i++) { const sig = JSON.stringify([cur.layers, cur.buttons.length, cur.heads]); if (!cur.loading && sig === last) return cur; last = sig; await page.waitForTimeout(180); cur = await read(); } return cur; }
  async function size(width, height, text) { await page.setViewportSize({ width, height }); await page.evaluate((v) => { Object.defineProperty(screen, 'orientation', { configurable: true, get: () => ({ type: 'portrait-primary', angle: 0, addEventListener() {}, removeEventListener() {} }) }); document.documentElement.style.fontSize = v === 100 ? '' : `${v}%`; window.dispatchEvent(new Event('resize')); }, text); await page.waitForTimeout(130); }
  const base = async () => { if (STABLE) return; if (!ESPACE) return size(390, 844, 100); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(130); };
  // Écrans d'onglet restés vides : la preuve est gardée, jamais cachée (demande du 25/12/2026).
  const vides = [], incidents = [];
  if (ESPACE) { page.on('console', (m) => { if (m.type() === 'error') incidents.push(`console : ${m.text().slice(0, 200)}`); }); page.on('pageerror', (e) => incidents.push(`erreur : ${String(e).slice(0, 200)}`)); page.on('requestfailed', (r) => incidents.push(`requête : ${r.url().slice(0, 120)} ${r.failure()?.errorText ?? ''}`)); }
  const views = new Set();
  const save = () => writeFileSync(`${OUT}/${ESPACE ? 'espace' : STABLE ? 'stable' : 'rangees'}-${key}${SUITE}.json`, JSON.stringify({ role: key, version: VERSION, onglets: tabsSeen, erreur: failure, notes, essayes: tried, nonOuverts: [...skipped], ecransVides: vides, ecrituresCoupees: cut, lignes: lines }));
  async function record(tab, path, st) {
    const vue = `${tab}|${st.layers.join('>')}|${st.heads}|${st.buttons.map((b) => b.genre).join(';')}`; if (views.has(vue)) return; views.add(vue);
    if (STABLE) { lines.push({ onglet: tab, chemin: path, vue: st.heads, couches: st.layers }); await p.stable.controle([tab, ...path].join(' > ')); return save(); }
    if (ESPACE) return recordEspace(tab, path, st);
    const rangees = {}; for (const text of [100, 125]) for (const [w, h] of [[320, 720], [360, 780], [390, 844], [430, 932]]) { await size(w, h, text); rangees[`${w}-${text}`] = await page.evaluate(() => window.__espace.rows()); }
    await page.evaluate(() => { if (!document.getElementById('sans-transition')) { const x = document.createElement('style'); x.id = 'sans-transition'; x.textContent = '*{transition:none!important}'; document.head.append(x); } }); await size(320, 720, 100); const shot = `${key}${SUITE}-${String(lines.length + 1).padStart(3, '0')}`;
    // Une image par vue, clair et sombre ; puis une par rangée nouvelle, amenée au milieu de l'écran.
    const theme = async (dark) => { await page.evaluate((d) => { document.documentElement.classList.toggle('dark', d); document.documentElement.classList.toggle('light', !d); }, dark); await page.waitForTimeout(60); };
    for (const dark of [false, true]) { await theme(dark); await page.screenshot({ path: `${SHOTS}/${shot}-${dark ? 'sombre' : 'clair'}-320.png` }); }
    // p.photosEnPlus (25/12/2026) : la même vue à 390, en texte agrandi (écran d'un onglet seulement) et à 1440 pour l'ordinateur.
    if (p.photosEnPlus) { await theme(false); if (!path.length) { await size(320, 720, 125); await page.screenshot({ path: `${SHOTS}/${shot}-clair-320-texte125.png` }); } await size(1440, 900, 100); await page.screenshot({ path: `${SHOTS}/${shot}-clair-1440.png` }); await size(390, 844, 100); for (const dark of [false, true]) { await theme(dark); await page.screenshot({ path: `${SHOTS}/${shot}-${dark ? 'sombre' : 'clair'}-390.png` }); } await size(320, 720, 100); }
    for (const row of rangees['320-100']) { const sig = `${row.classes}|${row.elements.map((e) => e.texte).join('|')}`; if (ctx.photos.has(sig)) continue; ctx.photos.add(sig); const seen = await page.evaluate((id) => { const el = document.querySelector(`[data-rangee="${id}"]`); const r = el?.getBoundingClientRect(); const inside = r && r.top > 60 && r.bottom < 640; if (el && !inside) el.scrollIntoView({ block: 'center' }); return inside; }, row.id); if (seen) continue; for (const dark of [false, true]) { await theme(dark); await page.screenshot({ path: `${SHOTS}/${shot}-r${row.id}-${dark ? 'sombre' : 'clair'}-320.png` }); } }
    await theme(false); await base(); const m = await page.evaluate(() => window.__espace.measure());
    const telechargements = await page.evaluate(() => { const top = [...document.querySelectorAll('[data-drawer-panel],[role="dialog"]')].filter((x) => x.getClientRects().length).at(-1) ?? document; return [...top.querySelectorAll('button,a')].filter((x) => x.getClientRects().length && /pdf|télécharg|imprim|reçu|justificatif|bulletin|exporter|excel|csv/i.test(`${x.getAttribute('aria-label') ?? ''} ${x.title} ${x.textContent}`)).slice(0, 40).map((x) => ({ ecrit: (() => { const c = x.cloneNode(true); c.querySelectorAll('.sr-only').forEach((n) => n.remove()); return c.textContent; })().replace(/\s+/g, ' ').trim().slice(0, 60), nom: (x.getAttribute('aria-label') || x.title || '').slice(0, 80), icone: Boolean(x.querySelector('svg')), classes: String(x.className).slice(0, 300), police: parseFloat(getComputedStyle(x).fontSize) })); });
    lines.push({ telechargements, onglet: tab, chemin: path, vue: st.heads, couches: st.layers, nom: m.nom, sorte: m.sorte, fermer: m.fermer, rangees, capture: shot }); save();
  }
  async function recordEspace(tab, path, st) {
    const mesures = {}, shot = `${key}${SUITE}-${String(lines.length + 1).padStart(3, '0')}`;
    await page.evaluate(() => { if (!document.getElementById('sans-transition')) { const x = document.createElement('style'); x.id = 'sans-transition'; x.textContent = '*{transition:none!important}'; document.head.append(x); } });
    // Écran encore vide (émulateurs lents) : on attend son contenu, sinon la mesure est ratée, jamais « bonne ».
    const plein = async () => { for (let i = 0; i < 60; i++) { if (await page.evaluate(() => window.__espace.espace().places.length)) return true; await page.waitForTimeout(500); } return false; };
    if (!(await plein()) && !path.length && tabsSeen.length > 1) {
      const preuve = { onglet: tab, image: `${shot}-vide.png`, contenu: await page.evaluate(() => document.querySelector('main')?.innerHTML.slice(0, 1500) ?? 'pas de main'), incidents: incidents.slice(-15) };
      await page.screenshot({ path: `${SHOTS}/${preuve.image}` });
      // Comme une personne : un autre onglet, puis retour. Toujours vide = mesure ratée.
      await toTab(tabsSeen.find((t) => t !== tab)); await toTab(tab);
      vides.push({ ...preuve, revenu: await plein() });
    }
    for (const width of [1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(110);
      for (const theme of ['clair', 'sombre']) {
        mesures[`${width}-${theme}`] = await page.evaluate((d) => { document.documentElement.classList.toggle('dark', d); document.documentElement.classList.toggle('light', !d); return window.__espace.espace(); }, theme === 'sombre');
        if (width === 1440) await page.screenshot({ path: `${SHOTS}/${shot}-${theme}-1440.png` });
      }
    }
    // Avec et sans la feuille « espace à gauche », dans la même page et au même instant : rien ne bouge au téléphone (couché compris)
    // ni sur tablette ; à 1280 px, aucun texte ni cadre nouvellement coupé.
    await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.classList.add('light'); });
    const comparaison = {};
    for (const [w, h] of [[320, 720], [390, 844], [844, 390], [1100, 800], [1280, 900]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(110);
      comparaison[w] = await page.evaluate(() => window.__espace.comparer());
      if ([320, 390, 1280].includes(w) && (!path.length || st.layers.length)) await page.screenshot({ path: `${SHOTS}/${shot}-clair-${w}.png` });
    }
    await page.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.classList.add('light'); });
    await base(); const m = await page.evaluate(() => ({ ...window.__espace.measure(), fichier: window.__espace.source() }));
    lines.push({ onglet: tab, chemin: path, vue: st.heads, couches: st.layers, nom: m.nom, sorte: m.sorte, fermer: m.fermer, fichier: m.fichier, mesures, comparaison, capture: shot }); save();
  }
  const press = (id) => page.evaluate((v) => { const el = document.querySelector(`[data-essai="${v}"]`); el?.scrollIntoView({ block: 'center' }); el?.click(); }, id);
  async function closeAll() { for (let i = 0; i < 8; i++) { const st = await read(); if (!st.layers.length) return true; const leave = st.buttons.find((b) => b.label === 'Abandonner'); if (leave) await press(leave.id); else await page.keyboard.press('Escape'); await page.waitForTimeout(250); } return !(await read()).layers.length; }
  async function toTab(tab) { const i = tabsSeen.indexOf(tab); await page.evaluate((n) => document.querySelectorAll('.mobile-bottom-navigation__item:not([data-install-pwa])')[n]?.click(), i); let st = await settle();
    if (tab === 'Menu') { await page.evaluate(() => document.querySelectorAll('[data-menu-family] > button[aria-expanded="false"]').forEach((b) => b.click())); st = await settle(); }
    if (key === 'super-admin') { const field = page.getByPlaceholder(tab === 'Écoles' ? 'Rechercher une école...' : /Rechercher une coordination/i).locator('visible=true').first(); if (['Écoles', 'Coordinations'].includes(tab) && await field.count()) { await field.fill(tab === 'Écoles' ? ctx.name : ctx.coordName); await page.waitForTimeout(1500); st = await settle(); } }
    return st; }
  // Jeton d'action : taper dans une recherche, choisir dans une liste ou cocher une case ; rejoué comme un bouton.
  const CHAMPS = { recherche: 'input:not([type]),input[type="text"],input[type="search"]', liste: 'select', case: 'input[type="checkbox"]' };
  const champs = () => page.evaluate((C) => { const top = [...document.querySelectorAll('[data-drawer-panel],[role="dialog"]')].filter((x) => x.getClientRects().length).at(-1) ?? document; const v = (q) => [...top.querySelectorAll(q)].filter((x) => x.getClientRects().length && !x.disabled);
    const out = []; v(C.recherche).forEach((x, i) => { const n = `${x.placeholder} ${x.getAttribute('aria-label') ?? ''}`; if (/recherch|matricule/i.test(n)) out.push(`(recherche) ${i}|${/personnel|téléphone|destinataire|membre|fonction/i.test(n) ? 'Compte' : /ressource|outil/i.test(n) ? 'a' : 'Eleveh1'}`); });
    v(C.liste).forEach((x, i) => { const n = `${x.getAttribute('aria-label') ?? ''} ${x.closest('label')?.textContent ?? ''}`, type = x.options.length <= 8 && /type|historique|affich|vue|mode|nature|motif|sort|statut|destinataire|catégorie|qui/i.test(n); [...x.options].forEach((o, k) => { if (!o.disabled && o.index !== x.selectedIndex && (type || k === 1)) out.push(`(liste) ${i}|${k}`); }); });
    if (v(C.case).length) out.push('(case) 0|'); return out; }, CHAMPS);
  async function agir(jeton) { const [, sorte, i, valeur] = jeton.match(JETON); await page.evaluate((q) => { document.querySelectorAll('[data-champ]').forEach((x) => x.removeAttribute('data-champ')); const top = [...document.querySelectorAll('[data-drawer-panel],[role="dialog"]')].filter((x) => x.getClientRects().length).at(-1) ?? document; [...top.querySelectorAll(q)].filter((x) => x.getClientRects().length && !x.disabled).forEach((x, n) => x.setAttribute('data-champ', String(n))); }, CHAMPS[sorte]);
    const f = page.locator(`[data-champ="${i}"]`).first(); if (!(await f.count())) return null; if (sorte === 'recherche') { await f.fill(valeur, { timeout: 4000 }); await page.waitForTimeout(1300); } else if (sorte === 'liste') await f.selectOption({ index: Number(valeur) }, { timeout: 4000 }); else await f.click({ timeout: 4000, force: true }); return settle(); }
  async function open() {
    await page.goto(p.accueil, { waitUntil: 'domcontentloaded', timeout: 60000 });
    // Émulateurs trop lents : l'écran « Votre session reste active » propose « Réessayer ». Trois essais au plus, puis la mesure est ratée.
    const barre = page.locator('.mobile-bottom-navigation__item').first();
    for (let essai = 0; essai < 3; essai++) { if (await barre.waitFor({ timeout: 40000 }).then(() => true, () => false)) break; await page.getByRole('button', { name: 'Réessayer', exact: true }).click({ timeout: 2000 }).catch(() => {}); }
    await barre.waitFor({ timeout: 40000 }); await base();
  }
  async function replay(tab, path, reload) { if (reload || !(await closeAll())) await open(); else if (tabsSeen.length > 1) { await toTab(tabsSeen.find((t) => t !== tab)); } let st = await toTab(tab);
    for (const label of path) { if (JETON.test(label)) { st = await agir(label).catch(() => null); if (!st) return null; continue; } let f = st.buttons.find((b) => b.label === label); for (let i = 0; !f && i < 6; i++) { await page.waitForTimeout(400); st = await settle(); f = st.buttons.find((b) => b.label === label); } if (!f) return reload ? null : replay(tab, path, true); await press(f.id); st = await settle(); } return st; }
  const same = (a, b) => a.layers.join('>') === b.layers.join('>') && a.heads === b.heads, done = new Set();
  async function explore(tab, path, start) {
    await record(tab, path, start); if (path.length >= (p.profondeur ?? 5) + (p.enPlus?.[tab] ?? 0)) return; /* enPlus : écrans rangés sous des onglets */ let st = start;
    for (const { label, genre } of start.buttons) {
      if (late()) return; const place = /^(Fiche de l'école|Actualiser|Messagerie|Notifications)$/.test(label) && !start.layers.length ? label : `${tab}|${start.layers.join('>')}|${genre}`; if (done.has(place) || !label) continue; done.add(place); if (NEVER.test(label)) { skipped.add([tab, ...path, label].join(' > ')); continue; }
      const layer = (start.layers.at(-1) ?? '').toLowerCase(), verb = label.split(' ')[0].toLowerCase();
      if (layer && (FINAL.test(label) || (/^(supprimer|archiver|désarchiver|suspendre|réactiver|retirer|remplacer|changer|réinitialiser|délier|lier|muter)$/.test(verb) && layer.includes(verb)))) { skipped.add([tab, ...path, label].join(' > ')); continue; }
      step = [tab, ...path, label].join(' > ');
      let t = st.buttons.find((b) => b.label === label);
      if (!same(st, start) || !t) { const back = await replay(tab, path).catch((e) => { notes.push(`Retour raté ${step} : ${String(e).slice(0, 90)}`); return null; }); if (!back) { notes.push(`Non rejoint : ${[tab, ...path].join(' > ')} (reste à voir : ${label})`); return; } st = back; t = st.buttons.find((b) => b.label === label); if (!t) { notes.push(`Bouton disparu : ${step}`); continue; } }
      tried.push(step); const before = st; await press(t.id); let next = await settle();
      if (next.connexion) { notes.push(`Sortie vers la connexion : ${step}`); return; }
      if (!same(before, next) || next.buttons.some((b) => !before.buttons.some((o) => o.label === b.label))) {
        if (next.layers.length >= before.layers.length) await explore(tab, [...path, label], next);
        next = await settle(12); for (let i = 0; i < 4 && next.layers.length > start.layers.length; i++) { await page.keyboard.press('Escape'); next = await settle(12); const leave = next.buttons.find((b) => b.label === 'Abandonner'); if (leave) { await press(leave.id); next = await settle(12); } }
        // « Afficher cette année » : toute l'interface passe dans l'année archivée. Une fois mesurée, on recharge pour revenir à l'année en cours ;
        // sinon la suite du parcours mesurait des écrans vides (onglet Message de la Secrétaire, 25/12/2026).
        if (/^Afficher cette année/.test(label)) { await open(); next = await settle(); }
      } st = next;
    }
    if (p.sansChamps || path.some((x) => JETON.test(x))) return; // une seule action de champ par chemin
    let au = same(st, start) ? st : await replay(tab, path).catch(() => null); if (!au) return;
    for (const jeton of await champs()) { if (late()) return; const place = `${tab}|${start.layers.join('>')}|${start.heads}|${jeton}`; if (done.has(place)) continue; done.add(place); step = [tab, ...path, jeton].join(' > ');
      const vu = await replay(tab, [...path, jeton]).catch(() => null); if (!vu) { notes.push(`Champ non rejoint : ${step}`); continue; } await explore(tab, [...path, jeton], vu); if (/Année/.test(start.layers.at(-1) ?? '')) await open(); }
  }
  try {
    await p.connexion(); await page.locator('.mobile-bottom-navigation__item').first().waitFor({ timeout: 90000 }); await base();
    tabsSeen.push(...await page.locator('.mobile-bottom-navigation__item:not([data-install-pwa])').evaluateAll((x) => x.map((e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim()).filter((l) => !/Installer/.test(l))));
    const only = (p.onglets || '').split(',').filter(Boolean), tabs = only.length ? tabsSeen.filter((t) => only.includes(t)) : tabsSeen;
    await page.waitForTimeout(1500); await page.getByRole('button', { name: 'Plus tard', exact: true }).first().click({ timeout: 4000 }).catch(() => {});
    for (const tab of tabs) { step = tab; const st = await toTab(tab); await record(tab, [], st); }
    for (const tab of [...tabs].reverse()) { if (late()) { notes.push(`Temps fini avant l'onglet ${tab}`); continue; } step = tab; await closeAll(); await explore(tab, [], await toTab(tab)); }
    // Fenêtre « Aperçu PDF » : un seul PDF fictif, fabriqué dans le navigateur, pour mesurer sa rangée de boutons.
    if (p.apercu) { step = 'Aperçu PDF'; for (const tab of tabs) { await closeAll(); await toTab(tab); const b = page.locator('main button.pdf-export-button:visible, main button:visible:text-is("PDF")').first(); if (!(await b.count()) || await b.isDisabled()) continue; await b.click({ timeout: 5000 }).catch(() => {}); const vu = await page.locator('[data-pdf-print]:not([disabled])').first().waitFor({ timeout: 60000 }).then(() => true, () => false); if (!vu) { notes.push(`Aperçu PDF non ouvert depuis ${tab}`); continue; } await page.evaluate(() => document.querySelector('.acadea-pdf-viewer')?.setAttribute('role', 'dialog')); await record(tab, ['PDF', '(aperçu PDF)'], { layers: ['Aperçu PDF'], heads: 'Aperçu PDF', buttons: [] }); await page.locator('[data-pdf-close]').first().click(); break; } }
  } catch (e) { failure = `${step} : ${p.erreur(e).slice(0, 400)}`; await page.screenshot({ path: `${OUT}/arret-${key}.png` }).catch(() => {}); }
  if (late()) notes.push(`Temps fini, arrêt à : ${step}`); save();
  return { vues: lines.length, touches: tried.length, notes: notes.length, erreur: failure };
}

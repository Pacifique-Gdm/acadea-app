import { createHash, randomBytes } from "node:crypto";
import { FeeAllocationError } from "./feeAllocationMath.js";

/** Lots 5 et 6 — sous-rubriques d'une rubrique du catalogue (décisions de l'utilisateur, 25 et 27/11/2026).
 * - Une seule répartition par rubrique, valable pour tous les frais qui l'alimentent.
 * - Montant fixe : compté PAR ÉLÈVE ET PAR FRAIS PAYÉ (une ancre), converti en pourcentage (F2, 28/11/2026).
 * - Ce qui n'est pas réparti reste dans « Non affecté (rubrique) », calculé : rubrique moins ses sous-rubriques.
 * - Les encaissements reçus avant la création restent dans « Non affecté (rubrique) » ; l'historique n'est pas réécrit. */
export const SUB_UNALLOCATED = "UNALLOCATED";
export const SUB_RUBRICS_PHRASE = "ENREGISTRER LES SOUS-RUBRIQUES";
/** Bouton « Répartir le Reste » (décision de l'utilisateur du 28/11/2026) : phrase à taper exactement. */
export const SUB_REST_PHRASE = "RÉPARTIR CE RESTE";
/** Type du mouvement daté qui fait passer l'argent de « Reste » aux sous-rubriques (total de la rubrique inchangé). */
export const SUB_REST_MOVEMENT_TYPE = "sub-rest-redistribution";
/** « Fonctions concernées » : rôles du personnel avec compte, et « service » pour le personnel sans compte. */
export const SUB_RUBRIC_FUNCTIONS = ["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "service"];
const SUB_ID = /^[a-f0-9]{16}$/;
const CATALOG_RUBRIC_ID = /^[a-f0-9]{32}$/;
const MAX_SUB_RUBRICS = 20;
const KEYS = ["id", "name", "mode", "basisPoints", "fixedMinor", "functions", "children", "modelId", "mergedFrom"];
/** Lot « Arbre complet » : lien caché avec la ligne du modèle de la coordination, et lignes regroupées du modèle (affichage). */
const MODEL_ID = /^[A-Za-z0-9_-]{8,40}$/;
function modelExtras(item) {
  if (item.modelId !== undefined && (typeof item.modelId !== "string" || !MODEL_ID.test(item.modelId))) invalid("Lien avec le modèle invalide.");
  if (item.mergedFrom !== undefined && (!Array.isArray(item.mergedFrom) || item.mergedFrom.length < 2 || item.mergedFrom.length > 20
    || item.mergedFrom.some((part) => !part || typeof part !== "object" || Array.isArray(part) || Object.keys(part).some((key) => !["name", "basisPoints"].includes(key))
      || typeof part.name !== "string" || !part.name.trim() || part.name.length > 80 || !Number.isInteger(part.basisPoints) || part.basisPoints < 1 || part.basisPoints > 10000))) invalid("Lignes regroupées invalides.");
  return { ...(item.modelId !== undefined ? { modelId: item.modelId } : {}), ...(item.mergedFrom !== undefined ? { mergedFrom: item.mergedFrom.map((part) => ({ name: part.name, basisPoints: part.basisPoints })) } : {}) };
}
const invalid = (message) => { throw new FeeAllocationError(400, "invalid-argument", message); };
const reconcile = (message) => { throw new FeeAllocationError(409, "allocation-reconciliation-required", message); };
const safe = (n) => Number.isSafeInteger(n) && n >= 0;
const nameKey = (name) => String(name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const isSubRubricId = (value) => typeof value === "string" && SUB_ID.test(value);
export const isCatalogRubricId = (value) => typeof value === "string" && CATALOG_RUBRIC_ID.test(value);

/** Vérifie et nettoie la liste ; une ligne sans identifiant reçoit un identifiant neuf (création). */
export function validateSubRubrics(input, { newId = () => randomBytes(8).toString("hex") } = {}) {
  if (!Array.isArray(input) || input.length > MAX_SUB_RUBRICS) invalid(`Une rubrique a au plus ${MAX_SUB_RUBRICS} sous-rubriques.`);
  const ids = new Set(), names = new Set();
  let basisPoints = 0;
  const list = input.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).some((key) => !KEYS.includes(key))) invalid("Sous-rubrique invalide.");
    const id = item.id === undefined ? newId() : item.id;
    if (!isSubRubricId(id) || ids.has(id)) invalid("Identifiant de sous-rubrique invalide ou en double.");
    const name = typeof item.name === "string" ? item.name.normalize("NFKC").trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 80) invalid("Le nom d'une sous-rubrique doit contenir de 1 à 80 caractères.");
    if (nameKey(name).startsWith(nameKey("Non affecté"))) invalid("« Non affecté » est réservé : choisissez un autre nom.");
    if (names.has(nameKey(name))) invalid("Deux sous-rubriques portent le même nom.");
    const functions = item.functions ?? [];
    if (!Array.isArray(functions) || functions.some((f) => !SUB_RUBRIC_FUNCTIONS.includes(f)) || new Set(functions).size !== functions.length) invalid("Fonctions concernées invalides.");
    ids.add(id); names.add(nameKey(name));
    // Modèle ECP, version 3 : sous-sous-rubriques (3e niveau) d'une sous-rubrique, seulement si elles existent.
    const children = item.children === undefined ? null : validateChildRubrics(item.children, newId);
    const own = { ...modelExtras(item), ...(children?.length ? { children } : {}) };
    if (item.mode === "percent") {
      if (!Number.isInteger(item.basisPoints) || item.basisPoints < 1 || item.basisPoints > 10000 || item.fixedMinor !== undefined) invalid("Pourcentage de sous-rubrique invalide.");
      basisPoints += item.basisPoints;
      return { id, name, mode: "percent", basisPoints: item.basisPoints, functions: [...functions], ...own };
    }
    if (item.mode !== "fixed" || !safe(item.fixedMinor) || item.fixedMinor === 0 || item.basisPoints !== undefined) invalid("Montant fixe de sous-rubrique invalide.");
    return { id, name, mode: "fixed", fixedMinor: item.fixedMinor, functions: [...functions], ...own };
  });
  if (basisPoints > 10000) invalid("Les pourcentages des sous-rubriques dépassent 100 %.");
  const allIds = list.flatMap((sub) => [sub.id, ...(sub.children ?? []).map((child) => child.id)]);
  if (new Set(allIds).size !== allIds.length) invalid("Identifiant de sous-rubrique invalide ou en double.");
  return list;
}

/** Modèle ECP, version 3 — une sous-rubrique envoyée sans « children » (écran des sous-rubriques) garde ses
 * sous-sous-rubriques enregistrées. Sans sous-sous-rubriques enregistrées, la liste est rendue telle quelle. */
export function withSavedChildren(list, input, saved) {
  if (!(saved ?? []).some((old) => old.children?.length || old.modelId || old.mergedFrom)) return list;
  return list.map((sub) => {
    const sent = (input ?? []).find((item) => item?.id === sub.id), old = saved.find((item) => item.id === sub.id);
    // Lot « Arbre complet » : une ligne enregistrée depuis l'écran garde son lien caché avec le modèle et ses lignes regroupées.
    const kept = sent && old ? { ...(sent.modelId === undefined && old.modelId ? { modelId: old.modelId } : {}), ...(sent.mergedFrom === undefined && old.mergedFrom ? { mergedFrom: old.mergedFrom } : {}) } : {};
    return sent && sent.children === undefined && old?.children?.length ? { ...sub, ...kept, children: old.children } : { ...sub, ...kept };
  });
}

/** Modèle ECP, version 3 — sous-sous-rubriques : mêmes règles qu'une sous-rubrique, sans 4e niveau. */
function validateChildRubrics(input, newId) {
  if (Array.isArray(input) && input.some((child) => child && typeof child === "object" && child.children !== undefined)) invalid("Trois niveaux au plus : une sous-sous-rubrique n'a pas de sous-rubriques.");
  return validateSubRubrics(input, { newId });
}

/** Empreinte des seuls pourcentages et montants : un changement exige la phrase et repart des paiements suivants. */
// F2 (28/11/2026, « Même règle partout ») : la marque « montant-fixe-en-pourcentage » fait repartir chaque élève du cumul
// déjà atteint : la nouvelle règle vaut pour les paiements suivants seulement ; les anciens ne sont pas réécrits.
export const subRubricAmountsKey = (subs) => hash(["montant-fixe-en-pourcentage", (subs ?? []).map((s) => [s.id, s.mode, s.basisPoints ?? null, s.fixedMinor ?? null,
  // Modèle ECP, version 3 : les sous-sous-rubriques n'entrent dans l'empreinte que si elles existent.
  ...(s.children?.length ? [s.children.map((c) => [c.id, c.mode, c.basisPoints ?? null, c.fixedMinor ?? null])] : [])])]);

/** F2 (décision du 28/11/2026, « Même règle partout ») — partage d'un montant cumulé d'une rubrique pour une ancre (un
 * élève, un frais) : chaque sous-rubrique reçoit son pourcentage ; un montant fixe est d'abord converti en pourcentage
 * (montant fixe ÷ part de la rubrique pour cet élève et ce frais, `fullMinor` ; part réduite pour un cas social).
 * Un montant fixe ne reçoit jamais plus que lui-même par élève (`carry` = déjà reçu avant le dernier changement).
 * Si montants fixes convertis et pourcentages dépassent 100 %, les montants fixes se partagent ce qui reste après les
 * pourcentages. Arrondis vers le bas ; le reste va à « Reste ». Une part ne baisse jamais quand le cumul monte. */
export function splitSubRubricCumulative(subs, amountMinor, carry = {}, fullMinor = 0) {
  const cumul = BigInt(Math.max(0, amountMinor)), full = BigInt(Math.max(0, fullMinor));
  const percent = BigInt(subs.reduce((n, sub) => n + (sub.mode === "percent" ? sub.basisPoints : 0), 0));
  const fixedTotal = BigInt(subs.reduce((n, sub) => n + (sub.mode === "fixed" ? sub.fixedMinor : 0), 0));
  const over = full === 0n || fixedTotal * 10000n > (10000n - percent) * full;
  const result = new Map();
  for (const sub of subs) {
    if (sub.mode === "percent") { result.set(sub.id, Number((cumul * BigInt(sub.basisPoints)) / 10000n)); continue; }
    const share = fixedTotal === 0n ? 0n : over ? (cumul * BigInt(sub.fixedMinor) * (10000n - percent)) / (fixedTotal * 10000n) : (cumul * BigInt(sub.fixedMinor)) / full;
    result.set(sub.id, Math.min(Number(share), Math.max(0, sub.fixedMinor - (carry[sub.id] ?? 0))));
  }
  return result;
}

/** Modèle ECP, version 3 (accord de Pacifique du 30/11/2026) — partage du cumul d'une sous-rubrique entre ses
 * sous-sous-rubriques. Groupe à 100 % (que des pourcentages, total 100 %) : le centime qui reste va à la plus grosse
 * ligne, avec la même méthode que le 1er niveau (planchers, puis la plus forte moyenne) ; une part ne baisse jamais.
 * Sinon : même règle que le 2e niveau (arrondi vers le bas, le reste va à « ↳ Reste » de la sous-rubrique). */
export function splitChildCumulative(children, amountMinor, carry = {}, fullMinor = 0) {
  const fullGroup = children.length > 0 && children.every((child) => child.mode === "percent") && children.reduce((n, child) => n + child.basisPoints, 0) === 10000;
  if (!fullGroup) return splitSubRubricCumulative(children, amountMinor, carry, fullMinor);
  const cumul = BigInt(Math.max(0, amountMinor));
  const rows = children.map((child) => ({ id: child.id, weight: BigInt(child.basisPoints), given: (cumul * BigInt(child.basisPoints)) / 10000n }));
  let left = cumul - rows.reduce((n, row) => n + row.given, 0n);
  while (left > 0n) {
    let best = rows[0];
    for (const row of rows) if (row.weight * (best.given + 1n) > best.weight * (row.given + 1n)) best = row;
    best.given += 1n; left -= 1n;
  }
  return new Map(rows.map((row) => [row.id, Number(row.given)]));
}

/** Modèle ECP, version 3 — parts des sous-sous-rubriques d'une sous-rubrique pour un encaissement (une ancre) :
 * `before`/`after` = cumul reçu par la sous-rubrique pour cet élève et ce frais ; `stored` = base gardée dans le cumul.
 * L'argent reçu avant la création des sous-sous-rubriques reste dans « ↳ Reste » ; l'historique n'est pas réécrit. */
export function childRubricDeltas(children, beforeMinor, afterMinor, stored, fullMinor = 0) {
  const key = subRubricAmountsKey(children);
  const same = stored && stored.key === key && safe(stored.baseMinor);
  const baseMinor = same ? stored.baseMinor : beforeMinor;
  const carry = cleanAmounts(same ? stored.carry : stored?.served);
  const before = splitChildCumulative(children, beforeMinor - baseMinor, carry, fullMinor), after = splitChildCumulative(children, afterMinor - baseMinor, carry, fullMinor);
  const served = { ...carry };
  for (const [id, amount] of after) served[id] = (served[id] ?? 0) + amount;
  return { deltas: children.map((child) => ({ childId: child.id, amountMinor: after.get(child.id) - before.get(child.id) })).filter((line) => line.amountMinor !== 0),
    record: { key, baseMinor, carry, served } };
}

/** Différence de partage entre deux cumuls, comptés à partir de la base (cumul atteint quand la répartition actuelle a commencé). */
export function subRubricDeltas(subs, beforeMinor, afterMinor, baseMinor = 0, carry = {}, fullMinor = 0) {
  const before = splitSubRubricCumulative(subs, beforeMinor - baseMinor, carry, fullMinor), after = splitSubRubricCumulative(subs, afterMinor - baseMinor, carry, fullMinor);
  return subs.map((sub) => ({ subRubricId: sub.id, amountMinor: after.get(sub.id) - before.get(sub.id) })).filter((line) => line.amountMinor !== 0);
}

/** Sous-rubriques appliquées à chaque tableau (1 : partie 1 ; 2 : cas sociaux, partie 1 si elles dépasseraient 100 %). */
export function subRubricsByTable(subs, socialOverrides) {
  const social = effectiveSocialSubRubrics(subs, socialOverrides);
  return { 1: subs ?? [], 2: social.reduce((n, sub) => n + (sub.mode === "percent" ? sub.basisPoints : 0), 0) > 10000 ? subs ?? [] : social };
}

/** F2 (28/11/2026) — prévu de chaque sous-rubrique, tableau par tableau, à partir des lignes du prévu de la rubrique
 * (`rows` : { table, amountMinor, studentsCount }) : un pourcentage s'applique au prévu ; un montant fixe vaut son
 * montant par élève (c'est sa conversion en pourcentage), avec la même limite à 100 % que les encaissements. */
export function subRubricPlanned(subsByTable, rows) {
  const planned = { 1: new Map(), 2: new Map() }, rubric = { 1: 0, 2: 0 }, detail = new Map();
  // Modèle ECP, version 3 : prévu des sous-sous-rubriques, gardé à part (le prévu des sous-rubriques ne change pas).
  const childPlanned = { 1: new Map(), 2: new Map() };
  const hasChildren = [1, 2].some((table) => (subsByTable[table] ?? []).some((sub) => sub.children?.length));
  for (const row of rows ?? []) {
    const table = row.table === 2 ? 2 : 1, subs = subsByTable[table] ?? [];
    const amount = Math.max(0, row.amountMinor ?? 0), count = Math.max(0, row.studentsCount ?? 0);
    rubric[table] += amount;
    const percent = BigInt(subs.reduce((n, sub) => n + (sub.mode === "percent" ? sub.basisPoints : 0), 0));
    const fixedTotal = BigInt(subs.reduce((n, sub) => n + (sub.mode === "fixed" ? sub.fixedMinor : 0), 0));
    const over = fixedTotal * BigInt(count) * 10000n > (10000n - percent) * BigInt(amount);
    for (const sub of subs) {
      const share = sub.mode === "percent" ? (BigInt(amount) * BigInt(sub.basisPoints)) / 10000n
        : over ? (BigInt(amount) * BigInt(sub.fixedMinor) * (10000n - percent)) / (fixedTotal * 10000n) : BigInt(sub.fixedMinor) * BigInt(count);
      planned[table].set(sub.id, (planned[table].get(sub.id) ?? 0) + Number(share));
      // Détail par frais et par classe : l'écran applique ses filtres (frais, classe) au prévu des sous-rubriques.
      if (!detail.has(sub.id)) detail.set(sub.id, []);
      detail.get(sub.id).push({ table, feeTypeId: String(row.feeTypeId ?? ""), classKey: String(row.classOptionKey || row.className || ""), amountMinor: Number(share) });
      if (!sub.children?.length) continue;
      for (const [childId, amountMinor] of childPlannedShares(sub.children, Number(share), count)) {
        childPlanned[table].set(childId, (childPlanned[table].get(childId) ?? 0) + amountMinor);
        if (!detail.has(childId)) detail.set(childId, []);
        detail.get(childId).push({ table, feeTypeId: String(row.feeTypeId ?? ""), classKey: String(row.classOptionKey || row.className || ""), amountMinor });
      }
    }
  }
  return { planned, rubric, detail, ...(hasChildren ? { childPlanned } : {}) };
}

/** Modèle ECP, version 3 — prévu des sous-sous-rubriques dans le prévu d'une sous-rubrique (`shareMinor`, `count` élèves) :
 * même règle que pour les sous-rubriques (pourcentage ; montant fixe par élève, limité à ce qui reste après les pourcentages) ;
 * groupe à 100 % de pourcentages : le centime qui reste va à la plus grosse ligne, comme pour les paiements. */
function childPlannedShares(children, shareMinor, count) {
  const amount = Math.max(0, shareMinor);
  if (children.every((child) => child.mode === "percent")) return splitChildCumulative(children, amount);
  const percent = BigInt(children.reduce((n, child) => n + (child.mode === "percent" ? child.basisPoints : 0), 0));
  const fixedTotal = BigInt(children.reduce((n, child) => n + (child.mode === "fixed" ? child.fixedMinor : 0), 0));
  const over = fixedTotal * BigInt(count) * 10000n > (10000n - percent) * BigInt(amount);
  return new Map(children.map((child) => [child.id, Number(child.mode === "percent" ? (BigInt(amount) * BigInt(child.basisPoints)) / 10000n
    : over ? (BigInt(amount) * BigInt(child.fixedMinor) * (10000n - percent)) / (fixedTotal * 10000n) : BigInt(child.fixedMinor) * BigInt(count))]));
}

/** Modèle ECP, version 3 (exemples validés par Pacifique le 30/11/2026) — part de chaque sous-sous-rubrique dans un montant
 * reçu par sa sous-rubrique hors paiement (part de l'ouverture, « Répartir le Reste ») : pourcentage arrondi vers le bas
 * (groupe à 100 % : centime à la plus grosse ligne) ; un montant fixe est converti en % avec le prévu (son prévu ÷ prévu de
 * la sous-rubrique). Le reste demeure dans « Reste (sous-rubrique) » ; la somme ne dépasse jamais le montant. */
export function childAmountShares(children, amountMinor, planned, subId) {
  const amount = Math.max(0, amountMinor);
  const split = children.every((child) => child.mode === "percent") ? splitChildCumulative(children, amount) : null;
  const plannedOf = (id) => (planned?.childPlanned?.[1].get(id) ?? 0) + (planned?.childPlanned?.[2].get(id) ?? 0);
  const subPlanned = (planned?.planned[1].get(subId) ?? 0) + (planned?.planned[2].get(subId) ?? 0);
  let left = amount;
  return children.map((child) => {
    const share = split ? BigInt(split.get(child.id)) : child.mode === "percent" ? (BigInt(amount) * BigInt(child.basisPoints)) / 10000n
      : subPlanned > 0 ? (BigInt(amount) * BigInt(plannedOf(child.id))) / BigInt(subPlanned) : 0n;
    const amountOut = Math.min(Number(share), left);
    left -= amountOut;
    return { childId: child.id, name: child.name, amountMinor: amountOut };
  });
}

/** F2 (28/11/2026) — part de l'ouverture de chaque sous-rubrique : ouverture de la rubrique × (prévu de la sous-rubrique
 * ÷ prévu de la rubrique), tableaux 1 et 2 ensemble. Un pourcentage garde donc son pourcentage ; un montant fixe y entre
 * converti en pourcentage. Arrondi vers le bas ; le reste reste dans « Reste ». */
export function subRubricOpeningShares(openingMinor, { planned, rubric }) {
  const total = BigInt(rubric[1] + rubric[2]), shares = {};
  if (!(openingMinor > 0) || total === 0n) return shares;
  for (const id of new Set([...planned[1].keys(), ...planned[2].keys()])) shares[id] = Number((BigInt(openingMinor) * BigInt((planned[1].get(id) ?? 0) + (planned[2].get(id) ?? 0))) / total);
  return shares;
}

/** F2 (28/11/2026) — options de la vue des soldes d'une rubrique du catalogue (`entry`) : prévu par tableau et part de
 * l'ouverture, à partir des lignes du prévu annuel. Sans prévu lisible : vue sans ces deux colonnes (comme avant). */
export function subRubricViewOptions(entry, balance, forecastRows) {
  if (!Array.isArray(forecastRows) || !Array.isArray(entry?.subRubrics) || !entry.subRubrics.length) return {};
  const plan = subRubricPlanned(subRubricsByTable(entry.subRubrics, entry.socialSubRubrics), forecastRows.filter((row) => row?.rubricId === entry.id && !row.arrearsYearName));
  const openingShares = subRubricOpeningShares(balance?.openingMinor ?? 0, plan);
  // Modèle ECP, version 3 : la part de l'ouverture d'une sous-rubrique descend à ses sous-sous-rubriques.
  for (const sub of entry.subRubrics) if (sub.children?.length && openingShares[sub.id] > 0) {
    for (const line of childAmountShares(sub.children, openingShares[sub.id], plan, sub.id)) openingShares[line.childId] = line.amountMinor;
  }
  return { planned: plan, openingShares };
}

/** Lignes du prévu À JOUR (le même que les tableaux), aussi dans une transaction. Le Caissier, le contrôle des dépenses
 * et la liste des rubriques calculent ainsi la part de l'ouverture avec le bon prévu. F2 (28/11/2026) : le prévu gardé
 * n'est repris que s'il est à jour (même contrôle que readAllocationForecast) ; sinon il est recalculé. */
export async function readKeptForecastRows(reader, db, schoolId, yearId, currency, options = {}) {
  // Import au moment de l'appel : évite une boucle d'imports au chargement (feeAllocationForecast → … → ce fichier).
  const { readFreshForecastRows } = await import("./feeAllocationForecast.js");
  return readFreshForecastRows({ reader, db, schoolId, yearId, currency, ...options });
}

/** « Répartir le Reste » : part de chaque sous-rubrique dans le disponible de « Reste ». Un pourcentage garde son
 * pourcentage ; un montant fixe est converti en % comme pour l'ouverture (son prévu ÷ prévu de la rubrique).
 * Arrondi vers le bas ; ce qui reste demeure dans « Reste ». La somme ne dépasse jamais le disponible de « Reste ». */
export function subRestShares(subs, restMinor, planned) {
  const rubric = planned ? planned.rubric[1] + planned.rubric[2] : 0;
  let left = Math.max(0, restMinor);
  return (subs ?? []).map((sub) => {
    const share = sub.mode === "percent" ? (BigInt(Math.max(0, restMinor)) * BigInt(sub.basisPoints)) / 10000n
      : rubric > 0 ? (BigInt(Math.max(0, restMinor)) * BigInt((planned.planned[1].get(sub.id) ?? 0) + (planned.planned[2].get(sub.id) ?? 0))) / BigInt(rubric) : 0n;
    const amountMinor = Math.min(Number(share), left);
    left -= amountMinor;
    // Modèle ECP, version 3 : part des sous-sous-rubriques (seulement si elles existent).
    const children = sub.children?.length ? childAmountShares(sub.children, amountMinor, planned, sub.id).filter((line) => line.amountMinor > 0) : [];
    return { subRubricId: sub.id, name: sub.name, amountMinor, ...(children.length ? { children } : {}) };
  }).filter((line) => line.amountMinor > 0);
}

/** Soldes affichés : chaque sous-rubrique, puis « Non affecté (rubrique) » = rubrique moins la somme des sous-rubriques.
 * F2 (28/11/2026) : `openingShares` = part de l'ouverture de chaque sous-rubrique (subRubricOpeningShares), comptée dans
 * son disponible ; `planned` (subRubricPlanned) = son prévu, par tableau, frais et classe. Même calcul pour les tableaux, le PDF et le Caissier. */
export function subRubricBalanceView(balance, subs, rubricName = "", { openingShares = {}, planned } = {}) {
  const rubricReceived = (balance?.openingMinor ?? 0) + (balance?.receivedMinor ?? 0);
  const rubricSpent = (balance?.spentMinor ?? 0) + (balance?.reservedMinor ?? 0);
  const rows = (subs ?? []).map((sub) => {
    const own = balance?.subBalances?.[sub.id] ?? {};
    const receivedMinor = own.receivedMinor ?? 0, spentMinor = own.spentMinor ?? 0, openingMinor = openingShares[sub.id] ?? 0;
    return { id: sub.id, name: sub.name, mode: sub.mode, ...(sub.mode === "fixed" ? { fixedMinor: sub.fixedMinor } : { basisPoints: sub.basisPoints }),
      functions: sub.functions ?? [], receivedMinor, spentMinor, availableMinor: openingMinor + receivedMinor - spentMinor,
      ...(planned || openingMinor ? { openingMinor } : {}), ...(planned ? { plannedMinor: planned.detail.get(sub.id) ?? [] } : {}),
      ...(sub.mergedFrom ? { mergedFrom: sub.mergedFrom } : {}),
      ...(sub.children?.length ? { children: childBalanceRows(sub, own, openingMinor + receivedMinor, spentMinor, { openingShares, planned }) } : {}) };
  });
  const receivedMinor = rubricReceived - rows.reduce((n, r) => n + r.receivedMinor + (r.openingMinor ?? 0), 0);
  const spentMinor = rubricSpent - rows.reduce((n, r) => n + r.spentMinor, 0);
  return [...rows, { id: SUB_UNALLOCATED, name: `Non affecté (${rubricName})`, functions: [], receivedMinor, spentMinor, availableMinor: receivedMinor - spentMinor }];
}

/** Modèle ECP, version 3 — soldes des sous-sous-rubriques, puis « Reste (sous-rubrique) » = sous-rubrique moins ses enfants. */
function childBalanceRows(sub, own, subReceivedMinor, subSpentMinor, { openingShares = {}, planned } = {}) {
  const rows = sub.children.map((child) => {
    const mine = own.children?.[child.id] ?? {};
    const receivedMinor = mine.receivedMinor ?? 0, spentMinor = mine.spentMinor ?? 0, openingMinor = openingShares[child.id] ?? 0;
    return { id: child.id, name: child.name, mode: child.mode, ...(child.mode === "fixed" ? { fixedMinor: child.fixedMinor } : { basisPoints: child.basisPoints }),
      functions: child.functions ?? [], receivedMinor, spentMinor, availableMinor: openingMinor + receivedMinor - spentMinor,
      ...(planned || openingMinor ? { openingMinor } : {}), ...(planned ? { plannedMinor: planned.detail.get(child.id) ?? [] } : {}),
      ...(child.mergedFrom ? { mergedFrom: child.mergedFrom } : {}) };
  });
  const receivedMinor = subReceivedMinor - rows.reduce((n, r) => n + r.receivedMinor + (r.openingMinor ?? 0), 0), spentMinor = subSpentMinor - rows.reduce((n, r) => n + r.spentMinor, 0);
  return [...rows, { id: SUB_UNALLOCATED, name: `Reste (${sub.name})`, functions: [], receivedMinor, spentMinor, availableMinor: receivedMinor - spentMinor }];
}

/** Encaissement : lit les sous-rubriques des rubriques touchées (lectures seulement, avant toute écriture) et renvoie
 * les parts de chaque sous-rubrique, plus la base gardée dans le cumul de l'ancre. */
export async function prepareSubRubricReceipt({ db, transaction, schoolId, schoolYearId, lines, priorLines, nextLines, fullLines, total, social = false }) {
  const byRubric = new Map();
  let movements = null;
  const subBase = { ...(total?.subBase && typeof total.subBase === "object" ? total.subBase : {}) };
  for (let index = 0; index < lines.length; index += 1) {
    const rubricId = lines[index].rubricId;
    if (!isCatalogRubricId(rubricId) || lines[index].amountMinor === 0) continue;
    const entry = (await transaction.get(db.doc(`feeAllocationRubrics/${rubricId}`))).data();
    if (!entry || entry.schoolId !== schoolId || entry.schoolYearId !== schoolYearId || !Array.isArray(entry.subRubrics) || !entry.subRubrics.length) continue;
    const partOneSubs = validateSubRubrics(entry.subRubrics, { newId: () => reconcile("Sous-rubrique enregistrée sans identifiant.") });
    // F2 : un cas social qui suit une partie 2 prend les sous-rubriques des cas sociaux (partie 1 si elles dépasseraient 100 %).
    const socialSubs = social ? effectiveSocialSubRubrics(partOneSubs, entry.socialSubRubrics) : partOneSubs;
    const subs = socialSubs.reduce((n, sub) => n + (sub.mode === "percent" ? sub.basisPoints : 0), 0) > 10000 ? partOneSubs : socialSubs;
    if (!subs.length) continue;
    const key = subRubricAmountsKey(subs);
    const before = priorLines[index].amountMinor, after = nextLines[index].amountMinor;
    const stored = subBase[rubricId];
    const same = stored && stored.key === key && safe(stored.baseMinor);
    const baseMinor = same ? stored.baseMinor : before;
    // F2 : au changement des montants, ce que chaque sous-rubrique a déjà reçu pour cet élève (`served`) devient `carry`.
    let previous = stored?.served;
    if (!same && stored && previous === undefined && typeof total?.anchorId === "string") {
      // Cumul écrit avant cette correction (sans `served`) : relu dans les mouvements déjà enregistrés de cet élève et de
      // ce frais (lecture seule, une fois par encaissement) ; rien n'est réécrit.
      movements ??= (await transaction.get(db.collection("feeAllocationMovements").where("anchorId", "==", total.anchorId))).docs.map((doc) => doc.data());
      previous = {};
      for (const movement of movements) if (movement?.schoolId === schoolId) for (const line of movement.subLines ?? []) {
        if (line?.rubricId === rubricId && isSubRubricId(line.subRubricId) && Number.isSafeInteger(line.amountMinor)) previous[line.subRubricId] = (previous[line.subRubricId] ?? 0) + line.amountMinor;
      }
    }
    const carry = cleanAmounts(same ? stored.carry : previous);
    // F2 : part de la rubrique pour cet élève et ce frais (net réduit pour un cas social) : convertit un montant fixe en %.
    const fullMinor = fullLines?.[index]?.amountMinor ?? 0;
    const deltas = subRubricDeltas(subs, before, after, baseMinor, carry, fullMinor);
    const served = { ...carry };
    for (const [id, amount] of splitSubRubricCumulative(subs, after - baseMinor, carry, fullMinor)) served[id] = (served[id] ?? 0) + amount;
    // Modèle ECP, version 3 : sous-sous-rubriques (seulement si une sous-rubrique en a ; sinon rien ne change).
    const childRecords = {};
    if (subs.some((sub) => sub.children?.length)) {
      const splitBefore = splitSubRubricCumulative(subs, before - baseMinor, carry, fullMinor), splitAfter = splitSubRubricCumulative(subs, after - baseMinor, carry, fullMinor);
      const splitFull = splitSubRubricCumulative(subs, fullMinor, {}, fullMinor);
      for (const sub of subs.filter((item) => item.children?.length)) {
        const child = childRubricDeltas(sub.children, (carry[sub.id] ?? 0) + splitBefore.get(sub.id), (carry[sub.id] ?? 0) + splitAfter.get(sub.id), stored?.children?.[sub.id], splitFull.get(sub.id));
        childRecords[sub.id] = child.record;
        if (!child.deltas.length) continue;
        const line = deltas.find((item) => item.subRubricId === sub.id);
        if (line) line.children = child.deltas; else deltas.push({ subRubricId: sub.id, amountMinor: 0, children: child.deltas });
      }
    }
    subBase[rubricId] = { key, baseMinor, carry, served, ...(Object.keys(childRecords).length ? { children: childRecords } : {}) };
    byRubric.set(rubricId, deltas);
  }
  return { byRubric, subBase };
}

const cleanAmounts = (value) => value && typeof value === "object" && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([id, n]) => isSubRubricId(id) && safe(n))) : {};

/** Nouveaux soldes des sous-rubriques d'une rubrique après un encaissement (ou sa correction). */
export function nextSubBalances(balance, deltas, { allowBelowSpent = false } = {}) {
  const next = { ...(balance?.subBalances ?? {}) };
  for (const { subRubricId, amountMinor, children } of deltas) {
    const own = next[subRubricId] ?? {};
    const receivedMinor = (own.receivedMinor ?? 0) + amountMinor, spentMinor = own.spentMinor ?? 0;
    if (!safe(receivedMinor) || (!allowBelowSpent && amountMinor < 0 && receivedMinor < spentMinor)) reconcile("Correction incompatible avec des fonds déjà dépensés dans une sous-rubrique.");
    // Modèle ECP, version 3 : les soldes des sous-sous-rubriques sont gardés et suivent l'encaissement.
    next[subRubricId] = own.children || children ? { ...own, receivedMinor, spentMinor, children: nextChildBalances(own.children, children ?? [], allowBelowSpent) } : { receivedMinor, spentMinor };
  }
  return next;
}

function nextChildBalances(current, deltas, allowBelowSpent) {
  const next = { ...(current ?? {}) };
  for (const { childId, amountMinor } of deltas) {
    const own = next[childId] ?? {};
    const receivedMinor = (own.receivedMinor ?? 0) + amountMinor, spentMinor = own.spentMinor ?? 0;
    if (!safe(receivedMinor) || (!allowBelowSpent && amountMinor < 0 && receivedMinor < spentMinor)) reconcile("Correction incompatible avec des fonds déjà dépensés dans une sous-sous-rubrique.");
    next[childId] = { receivedMinor, spentMinor };
  }
  return next;
}

/** F2 (décision du 27/11/2026) — sous-rubriques des cas sociaux (partie 2), une seule répartition par rubrique pour tous
 * les frais des cas sociaux. On ne garde que les écarts avec la partie 1 : `socialSubRubrics = { [subId]: { removed: true }
 * | { mode: "percent", basisPoints } | { mode: "fixed", fixedMinor } }`. Une sous-rubrique sans écart suit la partie 1. */
export function validateSocialSubOverrides(input, subs) {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid("Sous-rubriques des cas sociaux invalides.");
  const known = new Map((subs ?? []).map((sub) => [sub.id, sub]));
  const clean = {};
  for (const [subId, value] of Object.entries(input)) {
    if (!known.has(subId)) invalid("Sous-rubrique inconnue pour cette rubrique.");
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Sous-rubrique des cas sociaux invalide.");
    const keys = Object.keys(value);
    if (value.removed === true && keys.length === 1) { clean[subId] = { removed: true }; continue; }
    if (value.mode === "percent" && keys.length === 2 && Number.isInteger(value.basisPoints) && value.basisPoints >= 1 && value.basisPoints <= 10000) { clean[subId] = { mode: "percent", basisPoints: value.basisPoints }; continue; }
    if (value.mode === "fixed" && keys.length === 2 && safe(value.fixedMinor) && value.fixedMinor > 0) { clean[subId] = { mode: "fixed", fixedMinor: value.fixedMinor }; continue; }
    invalid("Sous-rubrique des cas sociaux invalide.");
  }
  if (socialPercentTotal(subs, clean) > 10000) invalid("Les pourcentages des sous-rubriques des cas sociaux dépassent 100 %.");
  return clean;
}

const socialPercentTotal = (subs, overrides) => effectiveSocialSubRubrics(subs, overrides).reduce((n, sub) => n + (sub.mode === "percent" ? sub.basisPoints : 0), 0);

/** Sous-rubriques appliquées aux cas sociaux : celles de la partie 1, moins les lignes retirées, avec les valeurs modifiées. */
export function effectiveSocialSubRubrics(subs, overrides) {
  const own = overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {};
  return (subs ?? []).flatMap((sub) => {
    const change = own[sub.id];
    if (!change) return [sub];
    if (change.removed === true) return [];
    return [{ id: sub.id, name: sub.name, ...(change.mode === "fixed" ? { mode: "fixed", fixedMinor: change.fixedMinor } : { mode: "percent", basisPoints: change.basisPoints }), functions: sub.functions ?? [],
      ...(sub.children?.length ? { children: sub.children } : {}) }];
  });
}

/** Après un changement de la partie 1 : écarts des sous-rubriques retirées oubliés ; refus si les cas sociaux dépasseraient 100 %. */
export function keptSocialSubOverrides(overrides, subs) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) return null;
  const kept = Object.fromEntries(Object.entries(overrides).filter(([subId]) => subs.some((sub) => sub.id === subId)));
  if (socialPercentTotal(subs, kept) > 10000) invalid("Avec ces valeurs, les sous-rubriques des cas sociaux dépasseraient 100 % : corrigez-les d'abord dans la partie 2.");
  return kept;
}

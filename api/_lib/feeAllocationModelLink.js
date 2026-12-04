import { activeCoordinationSchoolIds } from "./coordination.js";
import { modelNameKey, modelValue } from "./feeAllocationModelPlan.js";
import { readRubricCatalog, rubricCatalogId } from "./feeAllocationRubrics.js";
import { validateSubRubrics } from "./feeAllocationSubRubrics.js";

/** Lot « Arbre complet dans les écoles de la coordination » (maquettes validées par Pacifique le 2/12/2026).
 * - Lien caché : chaque rubrique, sous-rubrique et sous-sous-rubrique créée depuis le modèle garde l'identifiant de sa ligne
 *   du modèle (`modelRubricId` sur la rubrique, `modelId` sur les lignes ↳ et ↳↳). Les lignes plus anciennes sont
 *   reconnues par le nom qu'elles avaient dans la version copiée (`snapshot`), puis par le nom de la version publiée.
 * - Nom : une ligne que l'école n'a pas renommée prend le nouveau nom du modèle ; une ligne renommée par l'école garde le sien.
 * - Aucun montant ni pourcentage n'est touché ici : seuls les noms et les liens changent ; jamais de doublon. */
export const MODEL_COPY_COLLECTION = "feeAllocationModelCopies";

const byKey = (list, name) => (list ?? []).find((item) => modelNameKey(item.name) === modelNameKey(name));
const byId = (list, id) => (id ? (list ?? []).find((item) => item.id === id) : undefined);

/** Lignes de l'école ↔ lignes du modèle : 1) lien enregistré, 2) nom dans la version copiée, 3) nom dans la version publiée.
 * Une ligne du modèle ne va qu'à une seule ligne de l'école. */
function pairLines(mine, current, previous, linkOf) {
  const used = new Set(), found = new Map();
  const passes = [
    (line) => byId(current, linkOf(line)),
    (line) => { const before = byKey(previous, line.name); return before ? byId(current, before.id) : undefined; },
    (line) => byKey(current, line.name),
  ];
  for (const pass of passes) (mine ?? []).forEach((line, index) => {
    if (found.has(index)) return;
    const model = pass(line);
    if (model && !used.has(model.id)) { used.add(model.id); found.set(index, model); }
  });
  const pairs = (mine ?? []).map((line, index) => {
    const model = found.get(index);
    if (!model) return { line, model: null, name: line.name };
    const before = byId(previous, model.id);
    const renamedBySchool = before ? modelNameKey(line.name) !== modelNameKey(before.name) : modelNameKey(line.name) !== modelNameKey(model.name);
    return { line, model, name: renamedBySchool ? line.name : model.name };
  });
  // Jamais deux lignes du même nom : si le nouveau nom est déjà pris par une autre ligne, l'ancien nom est gardé.
  return pairs.map((pair) => pair.name !== pair.line.name && pairs.some((other) => other !== pair && modelNameKey(other.name) === modelNameKey(pair.name))
    ? { ...pair, name: pair.line.name } : pair);
}

/** catalog : rubriques de l'école { id, name, subRubrics, modelRubricId } ; template : version publiée ; previous : version copiée.
 * Rend les rubriques de l'école avec leur nom à jour et leur lien, et le modèle (publié et copié) écrit avec les noms de
 * l'école : le calcul « Utiliser le modèle », qui reconnaît les lignes par leur nom, retrouve ainsi chaque ligne liée. */
export function linkSchoolToModel({ catalog, template, previous = null }) {
  const rubricPairs = pairLines(catalog, template?.rubrics ?? [], previous?.rubrics ?? [], (entry) => entry.modelRubricId);
  const rubricNames = new Map(), lineNames = new Map(), links = [];
  const entries = rubricPairs.map(({ line: entry, model, name }) => {
    if (!model) return entry;
    rubricNames.set(model.id, name);
    const before = byId(previous?.rubrics, model.id), names = new Map();
    const subs = pairLines(entry.subRubrics ?? [], model.subRubrics ?? [], before?.subRubrics ?? [], (sub) => sub.modelId).map((pair) => {
      if (!pair.model) return pair.line;
      names.set(pair.model.id, pair.name);
      const beforeSub = byId(before?.subRubrics, pair.model.id);
      const children = pairLines(pair.line.children ?? [], pair.model.subRubrics ?? [], beforeSub?.subRubrics ?? [], (child) => child.modelId).map((childPair) => {
        if (!childPair.model) return childPair.line;
        names.set(childPair.model.id, childPair.name);
        return { ...childPair.line, name: childPair.name, modelId: childPair.model.id };
      });
      return { ...pair.line, name: pair.name, modelId: pair.model.id, ...(pair.line.children?.length ? { children } : {}) };
    });
    lineNames.set(model.id, names);
    links.push({ id: entry.id, model, before });
    return { ...entry, name, modelRubricId: model.id, subRubrics: subs };
  });
  const translate = (snapshot) => {
    if (!snapshot) return snapshot;
    const rubrics = (snapshot.rubrics ?? []).map((rubric) => {
      const names = lineNames.get(rubric.id) ?? new Map();
      const rename = (line) => (names.has(line.id) ? { ...line, name: names.get(line.id) } : line);
      return { ...rubric, ...(rubricNames.has(rubric.id) ? { name: rubricNames.get(rubric.id) } : {}),
        subRubrics: (rubric.subRubrics ?? []).map((sub) => ({ ...rename(sub), ...(sub.subRubrics ? { subRubrics: sub.subRubrics.map(rename) } : {}) })) };
    });
    // Cas rare (l'école a donné à une rubrique le nom d'une autre rubrique du modèle) : on garde les noms du modèle tels quels.
    return new Set(rubrics.map((rubric) => modelNameKey(rubric.name))).size === rubrics.length ? { ...snapshot, rubrics } : snapshot;
  };
  return { entries, links, template: translate(template), previous: translate(previous) };
}

/** Une ligne de l'école reçoit le lien de sa ligne du modèle (même nom, une fois traduit) et, si son pourcentage est
 * celui du modèle, la liste des lignes regroupées (affichage « regroupe : … »). */
function attach(line, model) {
  if (!model) return line;
  const { mergedFrom: _old, ...rest } = line;
  const merged = model.mergedFrom && line.mode === "percent" && line.basisPoints === model.basisPoints ? { mergedFrom: model.mergedFrom.map((part) => ({ name: part.name, basisPoints: part.basisPoints })) } : {};
  return { ...rest, modelId: model.id, ...merged };
}
export function withModelLinks(subs, modelRubric) {
  return (subs ?? []).map((sub) => {
    const model = byKey(modelRubric?.subRubrics, sub.name);
    return { ...attach(sub, model), ...(sub.children?.length ? { children: sub.children.map((child) => attach(child, byKey(model?.subRubrics, child.name))) } : {}) };
  });
}

/** Sous-rubriques et sous-sous-rubriques d'une rubrique du modèle, telles que l'école les enregistre (nouvelles lignes). */
export function modelSubRubrics(modelRubric, currency) {
  const value = (line) => { const own = modelValue(line, currency); return own?.mode === "fixed" ? { mode: "fixed", fixedMinor: own.fixedMinor } : own?.mode === "percent" ? { mode: "percent", basisPoints: own.basisPoints } : null; };
  const line = (item) => ({ name: item.name, ...value(item), functions: [], modelId: item.id,
    ...(item.mergedFrom && value(item)?.mode === "percent" ? { mergedFrom: item.mergedFrom.map((part) => ({ name: part.name, basisPoints: part.basisPoints })) } : {}) });
  return (modelRubric?.subRubrics ?? []).filter(value).map((sub) => {
    const children = (sub.subRubrics ?? []).filter(value).map(line);
    return { ...line(sub), ...(children.length ? { children } : {}) };
  });
}

/** Activation d'une école dont la copie du modèle a des sous-rubriques EN ATTENTE (cas BUMBU) : lectures seulement.
 * Les sous-rubriques du modèle copié sont préparées pour les rubriques liées qui n'en ont encore aucune. */
export async function readPendingModelSubRubrics({ db, reader, schoolId, yearId, currency, coordinationId }) {
  const copyRef = db.doc(`${MODEL_COPY_COLLECTION}/${schoolId}__${yearId}`);
  const copy = (await reader.get(copyRef)).data();
  if (!copy?.pendingSubRubrics || !copy.snapshot || !coordinationId || copy.coordinationId !== coordinationId) return null;
  const catalog = await readRubricCatalog(db, schoolId, yearId, reader);
  const link = linkSchoolToModel({ catalog: catalog.rubrics, template: copy.snapshot, previous: copy.snapshot });
  const writes = [];
  for (const { id, model } of link.links) {
    const entry = catalog.rubrics.find((item) => item.id === id);
    if (!entry || (Array.isArray(entry.subRubrics) && entry.subRubrics.length)) continue;
    const translated = link.template.rubrics.find((rubric) => rubric.id === model.id);
    const wanted = modelSubRubrics(translated, currency);
    if (!wanted.length) continue;
    // Un modèle invalide pour cette école ne bloque jamais l'activation : la rubrique reste sans sous-rubrique.
    try { writes.push({ id, subRubrics: validateSubRubrics(wanted), modelRubricId: model.id }); } catch { /* laissé en attente */ }
  }
  return { copyRef, writes, markerRef: db.doc(`feeAllocationRubricCatalogs/${rubricCatalogId(schoolId, yearId)}`) };
}

/** Écritures (après toutes les lectures de la transaction). Les montants déjà encaissés restent dans leur rubrique :
 * leur part non détaillée apparaît dans « Reste », comme pour des sous-rubriques ajoutées à la main. */
export function writePendingModelSubRubrics(transaction, db, prepared, { now, uid, revision }) {
  if (!prepared) return 0;
  for (const write of prepared.writes) transaction.update(db.doc(`feeAllocationRubrics/${write.id}`), { subRubrics: write.subRubrics, modelRubricId: write.modelRubricId, updatedAt: now, updatedBy: uid });
  transaction.update(prepared.copyRef, { pendingSubRubrics: false, updatedAt: now, updatedBy: uid });
  if (prepared.writes.length) transaction.set(prepared.markerRef, { revision }, { merge: true });
  return prepared.writes.length;
}

/** Écran de la Coordination (drawer « Répartition des frais ») : combien d'écoles ont appliqué le modèle, lesquelles pas
 * encore, et, pour les écoles affichées, les rubriques dont les sous-rubriques du modèle sont en attente et les noms qui
 * diffèrent du modèle. Aucun montant, aucun élève. */
export async function readCoordinationModelStatus({ db, coordinationId, schoolIds = [] }) {
  const template = (await db.doc(`coordinationAllocationTemplates/${coordinationId}`).get()).data();
  if (!template || !(template.version > 0) || template.coordinationId !== coordinationId) return { version: 0 };
  const ids = await activeCoordinationSchoolIds(db, coordinationId);
  const wanted = new Set(schoolIds.filter((schoolId) => ids.includes(schoolId)).slice(0, 60));
  const rows = (await Promise.all(ids.map(async (schoolId) => {
    const school = (await db.doc(`schools/${schoolId}`).get()).data();
    if (!school || school.status === "deleting") return null;
    const yearId = school.activeSchoolYearId;
    const copy = yearId ? (await db.doc(`${MODEL_COPY_COLLECTION}/${schoolId}__${yearId}`).get()).data() : null;
    const applied = !!copy && copy.coordinationId === coordinationId && copy.version > 0;
    if (!wanted.has(schoolId) || !yearId) return { schoolId, name: String(school.name ?? "École"), applied };
    const catalog = await readRubricCatalog(db, schoolId, yearId);
    const link = linkSchoolToModel({ catalog: catalog.rubrics, template, previous: applied ? copy.snapshot : null });
    const rubrics = {};
    for (const { id, model } of link.links) {
      const entry = catalog.rubrics.find((item) => item.id === id);
      const hasSubs = Array.isArray(entry?.subRubrics) && entry.subRubrics.length > 0;
      const subs = Object.fromEntries((link.entries.find((item) => item.id === id)?.subRubrics ?? []).flatMap((sub) => {
        const own = (entry?.subRubrics ?? []).find((item) => item.id === sub.id), modelSub = byId(model.subRubrics, sub.modelId);
        const childRows = (sub.children ?? []).flatMap((child) => {
          const mine = (own?.children ?? []).find((item) => item.id === child.id), modelChild = byId(modelSub?.subRubrics, child.modelId);
          return mine && modelChild && modelNameKey(mine.name) !== modelNameKey(modelChild.name) ? [[child.id, modelChild.name]] : [];
        });
        return [...(own && modelSub && modelNameKey(own.name) !== modelNameKey(modelSub.name) ? [[sub.id, modelSub.name]] : []), ...childRows];
      }));
      const info = { ...(entry && modelNameKey(entry.name) !== modelNameKey(model.name) ? { modelName: model.name } : {}),
        ...((model.subRubrics ?? []).length && !hasSubs ? { pendingSubs: true } : {}), ...(Object.keys(subs).length ? { subModelNames: subs } : {}) };
      if (Object.keys(info).length) rubrics[id] = info;
    }
    return { schoolId, name: String(school.name ?? "École"), applied, rubrics };
  }))).filter(Boolean);
  rows.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return { version: template.version, total: rows.length, applied: rows.filter((row) => row.applied).length,
    notApplied: rows.filter((row) => !row.applied).map((row) => row.name),
    schools: Object.fromEntries(rows.filter((row) => row.rubrics).map((row) => [row.schoolId, { rubrics: row.rubrics }])) };
}

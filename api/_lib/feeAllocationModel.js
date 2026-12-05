import { createHash, randomBytes } from "node:crypto";
import { FeeAllocationError, socialDraftRubrics, validateFeeAllocationRubrics } from "./feeAllocationMath.js";
import { feeAllocationConfigId, readFeeAllocationScope, readFeeAllocationYear } from "./feeAllocationPhase1.js";
import { readRubricCatalog, rubricCatalogId } from "./feeAllocationRubrics.js";
import { SUB_RUBRICS_PHRASE, keptSocialSubOverrides, subRubricAmountsKey, validateSubRubrics } from "./feeAllocationSubRubrics.js";
import { TEMPLATE_COLLECTION } from "./coordinationAllocationTemplate.js";
import { buildModelPlan, draftRubricsOfGroup, modelNameKey, proposedFeeTypeId } from "./feeAllocationModelPlan.js";
import { allocationStateId } from "./feeAllocationRuntime.js";
import { evidenceRevisionRef } from "./feeAllocationRevision.js";
import { forecastSignalId } from "./feeAllocationForecast.js";
import { toMoneyMinor } from "./money.js";
import { linkSchoolToModel, withModelLinks } from "./feeAllocationModelLink.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { confirmationMatches } from "./confirmationPhrase.js";

/** Lot 8 — « Utiliser le modèle » de la coordination, côté école (Administrateur seulement, serveur uniquement :
 * aucune règle Firestore n'ouvre ces documents au navigateur).
 * - Le modèle est copié dans les BROUILLONS des frais pas encore en service : un frais déjà réparti ne change pas, aucun
 *   ancien mouvement n'est réécrit ; tout vaut pour les paiements suivants seulement.
 * - Les sous-rubriques suivent la règle F2 : rien avant l'activation (elles sont proposées après), phrase tapée à la main
 *   pour tout changement.
 * - `feeAllocationModelCopies/{école__année}` garde la version copiée (ou ignorée) pour proposer les nouvelles. */
export const MODEL_COPY_COLLECTION = "feeAllocationModelCopies";
export const modelActions = new Set(["get-model", "apply-model", "keep-model-version"]);

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const fail = (status, code, message) => { throw new FeeAllocationError(status, code, message); };
const isAdmin = (role) => role === "school_admin" || role === "admin";
const plain = (value) => value && typeof value === "object" && !Array.isArray(value);
const CATALOG_ID = /^[a-f0-9]{32}$/;
// Modèle ECP : les catégories sont copiées seulement si le modèle en a (les anciennes copies gardent la même forme).
const snapshotOf = (template) => ({ rubrics: template.rubrics ?? [], feeTypes: template.feeTypes ?? [], defaultAllocations: template.defaultAllocations ?? [], ...(template.categories ? { categories: template.categories } : {}) });
const draftKey = (rubrics) => JSON.stringify((rubrics ?? []).map((r) => [r.id, r.mode, r.basisPoints ?? null, r.fixedMinor ?? null]).sort());

/** Modèle visible par cette école : rattachement actif à une coordination active qui a publié. Sinon `null`. */
async function readSchoolTemplate(db, get, schoolId, school) {
  const coordinationId = school.activeCoordinationId;
  if (!id(coordinationId)) return null;
  const [coordination, relation, template] = await Promise.all([
    get(db.doc(`coordinations/${coordinationId}`)), get(db.doc(`coordinationSchools/${coordinationId}__${schoolId}`)),
    get(db.doc(`${TEMPLATE_COLLECTION}/${coordinationId}`)),
  ]);
  if (coordination.data()?.status !== "active" || relation.data()?.active !== true || relation.data()?.schoolId !== schoolId) return null;
  if (!template.exists || !(template.data().version > 0) || template.data().coordinationId !== coordinationId) return null;
  return { coordinationId, coordinationName: coordination.data().name ?? "Coordination", template: template.data() };
}

/** Ce que le calcul a besoin de connaître de l'école : rubriques, frais encore modifiables et leurs brouillons. */
async function readSchoolSide(db, get, { schoolId, yearId, currency, template, copy, reader }) {
  const [catalog, feeSnapshot, configSnapshot, stateSnapshot] = await Promise.all([
    readRubricCatalog(db, schoolId, yearId, reader),
    get(db.collection("feeTypes").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId)),
    get(db.collection("feeAllocationConfigs").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId)),
    get(db.doc(`feeAllocationStates/${allocationStateId(schoolId, yearId, currency)}`)),
  ]);
  const state = stateSnapshot.data();
  const active = ["ACTIVE", "PAUSED"].includes(state?.status);
  const configs = new Map(configSnapshot.docs.map((doc) => [doc.data().feeTypeId, doc.data()]));
  const fees = [], feeData = new Map();
  let lockedCount = 0;
  for (const doc of feeSnapshot.docs) {
    const fee = doc.data(), config = configs.get(doc.id);
    if (!fee.className || (fee.currency && fee.currency !== currency)) continue;
    // Règle existante : un frais déjà réparti ne peut plus être remplacé après l'activation.
    if (active && config?.currentVersionId) { lockedCount += 1; continue; }
    let amountMinor;
    try { amountMinor = toMoneyMinor(fee.amount); } catch { continue; }
    if (!(amountMinor > 0)) continue;
    feeData.set(doc.id, { fee, config });
    fees.push({ id: doc.id, name: fee.name, label: fee.name, className: fee.className, classOptionKey: fee.classOptionKey ?? null,
      amountMinor, draftRevision: config?.draftRevision ?? 0, typeId: proposedFeeTypeId(template, fee.name, copy?.feeTypeChoices?.[doc.id], fee.className), rubrics: config?.draft?.rubrics ?? [] });
  }
  fees.sort((a, b) => a.name.localeCompare(b.name, "fr") || a.className.localeCompare(b.className, "fr") || a.id.localeCompare(b.id));
  // Anciennes écoles sans liste de rubriques : les rubriques des brouillons sont reprises avec leur identifiant (aucun doublon).
  const entries = catalog.rubrics.map((r) => ({ id: r.id, name: r.name, hidden: r.hidden === true, subRubrics: r.subRubrics ?? [], ...(r.socialSubRubrics ? { socialSubRubrics: r.socialSubRubrics } : {}) }));
  const legacy = [];
  for (const rubric of fees.flatMap((fee) => fee.rubrics)) {
    if (!CATALOG_ID.test(rubric.id) || entries.some((entry) => entry.id === rubric.id)) continue;
    entries.push({ id: rubric.id, name: rubric.name, hidden: false, subRubrics: [] });
    legacy.push({ id: rubric.id, name: rubric.name });
  }
  return { catalog, entries, legacy, fees, feeData, active, stateExists: stateSnapshot.exists, lockedCount };
}

/** Lot « Arbre complet » : lignes que la nouvelle version renomme chez l'école (affichées dans la carte du modèle). */
function renamesOf(before, after) {
  return after.flatMap((entry) => {
    const old = before.find((item) => item.id === entry.id);
    if (!old) return [];
    const subs = (entry.subRubrics ?? []).flatMap((sub) => {
      const oldSub = (old.subRubrics ?? []).find((item) => item.id === sub.id);
      const kids = (sub.children ?? []).flatMap((child) => { const oldChild = (oldSub?.children ?? []).find((item) => item.id === child.id); return oldChild && oldChild.name !== child.name ? [{ from: `↳↳ ${oldChild.name}`, to: child.name }] : []; });
      return [...(oldSub && oldSub.name !== sub.name ? [{ from: `↳ ${oldSub.name}`, to: sub.name }] : []), ...kids];
    });
    return [...(old.name !== entry.name ? [{ from: old.name, to: entry.name }] : []), ...subs];
  });
}
/** Cas BUMBU : répartition active, sous-rubriques du modèle en attente et aucune sous-rubrique encore enregistrée. */
const subsWithoutPhrase = (copy, side) => side.active && copy?.pendingSubRubrics === true && side.entries.every((entry) => !(entry.subRubrics ?? []).length);

/** Copie de cette année, seulement si elle vient de la coordination actuelle de l'école. */
const copyOf = (data, coordinationId) => data && data.coordinationId === coordinationId ? data : null;
const publicCopy = (copy) => copy && copy.version ? { version: copy.version, snapshot: copy.snapshot, dismissedVersion: copy.dismissedVersion ?? 0, pendingSubRubrics: copy.pendingSubRubrics === true,
  // Modèle ECP : catégories choisies par l'école pour les classes « À choisir » (retenues pour la prochaine fois).
  ...(copy.classCategoryChoices ? { classCategories: copy.classCategoryChoices } : {}) }
  : copy ? { version: 0, snapshot: null, dismissedVersion: copy.dismissedVersion ?? 0, pendingSubRubrics: false } : null;

export async function manageFeeAllocationModel({ db, caller, body, now = new Date().toISOString() }) {
  if (!modelActions.has(body.action)) fail(400, "invalid-argument", "Action inconnue sur le modèle.");
  if (!isAdmin(caller.role)) fail(403, "permission-denied", "Seul l'Administrateur de l'école utilise le modèle.");
  const { school, schoolId } = await readFeeAllocationScope(db, caller, caller.schoolId);
  if (body.schoolId !== undefined && body.schoolId !== schoolId) fail(403, "permission-denied", "Accès à la répartition interdit.");
  const { yearId, year, currency } = await readFeeAllocationYear(db, schoolId, school, undefined, false);
  const copyRef = db.doc(`${MODEL_COPY_COLLECTION}/${schoolId}__${yearId}`);
  const direct = (ref) => ref.get();

  if (body.action === "get-model") {
    const published = year.status === "active" ? await readSchoolTemplate(db, direct, schoolId, school) : null;
    if (!published) return { operational: false, available: false };
    const { coordinationId, coordinationName, template } = published;
    const copy = copyOf((await copyRef.get()).data(), coordinationId);
    const side = await readSchoolSide(db, direct, { schoolId, yearId, currency, template, copy });
    // Lot « Arbre complet » : le modèle est écrit avec les noms de l'école (lien caché), comme au serveur à l'enregistrement.
    const link = linkSchoolToModel({ catalog: side.entries, template, previous: copy?.snapshot ?? null });
    const renames = renamesOf(side.entries, link.entries);
    return { operational: false, available: true, schoolId, schoolYearId: yearId, currency, coordinationName,
      template: { version: template.version, name: template.name, ...snapshotOf(link.template) }, copy: publicCopy(copy ? { ...copy, snapshot: link.previous } : copy),
      active: side.active, lockedCount: side.lockedCount, catalog: link.entries.map(({ socialSubRubrics: _social, ...entry }) => entry), fees: side.fees,
      ...(renames.length ? { renames } : {}),
      // Sous-rubriques en attente ajoutées sans phrase (rubriques qui n'en ont encore aucune).
      ...(subsWithoutPhrase(copy, side) ? { subRubricsWithoutPhrase: true } : {}) };
  }

  if (!id(body.requestId) || body.requestId.length < 12) fail(400, "invalid-argument", "Clé de requête invalide.");
  if (!Number.isSafeInteger(body.version) || body.version < 1 || body.schoolYearId !== yearId) fail(409, "conflict", "Le modèle ou l'année a changé : fermez et rouvrez la répartition.");
  const allowed = ["action", "requestId", "version", "schoolYearId", "schoolId", ...(body.action === "apply-model" ? ["choices", "revisions", "confirmation"] : [])];
  if (Object.keys(body).some((key) => !allowed.includes(key))) fail(400, "invalid-argument", "Champs de répartition non autorisés.");
  const choices = { feeTypes: body.choices?.feeTypes ?? {}, takeModel: body.choices?.takeModel ?? {}, kept: body.choices?.kept ?? {}, ...(body.choices?.classCategories !== undefined ? { classCategories: body.choices.classCategories } : {}) };
  if (body.action === "apply-model" && (!plain(body.revisions) || !plain(choices.feeTypes) || !plain(choices.takeModel) || !plain(choices.kept)
    || Object.values(choices.takeModel).some((v) => typeof v !== "boolean") || Object.values(choices.feeTypes).some((v) => !id(v))
    || Object.values(choices.kept).some((v) => typeof v !== "string" || v.length > 10)
    || (choices.classCategories !== undefined && (!plain(choices.classCategories) || Object.keys(choices.classCategories).length > 200
      || Object.entries(choices.classCategories).some(([key, v]) => key.length > 200 || !id(v)))))) fail(400, "invalid-argument", "Choix invalides.");
  const fingerprint = hash(body);
  const receiptRef = db.doc(`feeAllocationRequests/model_${hash([caller.uid, schoolId, body.requestId])}`);

  return db.runTransaction(async (transaction) => {
    const get = (ref) => transaction.get(ref);
    const [schoolSnapshot, profileSnapshot, yearSnapshot, receipt] = await Promise.all([
      get(db.doc(`schools/${schoolId}`)), get(db.doc(`users/${caller.uid}`)), get(db.doc(`schoolYears/${yearId}`)), get(receiptRef),
    ]);
    const fresh = schoolSnapshot.data(), profile = profileSnapshot.data();
    if (!fresh || !profile || profile.active === false || !isAdmin(profile.role) || profile.schoolId !== schoolId) fail(403, "permission-denied", "Compte ou établissement non autorisé.");
    if (receipt.exists) {
      if (receipt.data().fingerprint !== fingerprint) fail(409, "conflict", "Cette demande a déjà un autre contenu.");
      return { operational: false, ...receipt.data().result, idempotent: true };
    }
    if (fresh.activeSchoolYearId !== yearId || yearSnapshot.data()?.status !== "active") fail(409, "conflict", "L'année active a changé.");
    const published = await readSchoolTemplate(db, get, schoolId, fresh);
    if (!published) fail(403, "permission-denied", "Aucun modèle disponible pour cette école.");
    const { coordinationId, template } = published;
    if (template.version !== body.version) fail(409, "conflict", "La coordination a publié une autre version : fermez et rouvrez la répartition.");
    const copy = copyOf((await get(copyRef)).data(), coordinationId);
    const base = { schoolId, schoolYearId: yearId, coordinationId, updatedAt: now, updatedBy: caller.uid };

    if (body.action === "keep-model-version") {
      // « Garder ma version » : rien d'autre ne change ; la carte revient à la version suivante.
      const result = { dismissedVersion: template.version };
      transaction.set(copyRef, { ...(copy ?? {}), ...base, dismissedVersion: template.version, pendingSubRubrics: false });
      transaction.create(receiptRef, { schoolId, schoolYearId: yearId, userId: caller.uid, fingerprint, result, createdAt: now });
      return { operational: false, ...result, idempotent: false };
    }

    const side = await readSchoolSide(db, get, { schoolId, yearId, currency, template, copy, reader: transaction });
    if (Object.keys(body.revisions).length !== side.fees.length || side.fees.some((fee) => body.revisions[fee.id] !== fee.draftRevision)) {
      fail(409, "conflict", "Un brouillon ou un frais a changé : fermez et rouvrez la répartition.");
    }
    const feeTypes = Object.fromEntries(side.fees.map((fee) => [fee.id, proposedFeeTypeId(template, fee.name, choices.feeTypes[fee.id] ?? fee.typeId, fee.className)]));
    // Lot « Arbre complet » : lignes liées au modèle par leur identifiant caché (puis par leur nom) ; noms à jour.
    const link = linkSchoolToModel({ catalog: side.entries, template, previous: copy?.snapshot ?? null });
    const plan = buildModelPlan({ template: link.template, previous: link.previous, catalog: link.entries, fees: side.fees, choices: { ...choices, feeTypes }, currency });
    if (plan.errors.length) fail(400, "invalid-argument", plan.errors[0]);
    const subChanges = plan.subRubrics.filter((sub) => sub.changed);
    // Sous-rubriques en attente (cas BUMBU) sur des rubriques qui n'en ont encore aucune : pas de phrase. Sinon, phrase.
    const linkedByKey = new Map(link.entries.map((entry) => [modelNameKey(entry.name), entry]));
    const needsPhrase = subChanges.some((sub) => !(copy?.pendingSubRubrics === true && !(linkedByKey.get(sub.key)?.subRubrics ?? []).length));
    if (side.active && needsPhrase && !confirmationMatches(body.confirmation, SUB_RUBRICS_PHRASE)) fail(400, "invalid-argument", `Tapez à la main « ${SUB_RUBRICS_PHRASE} » pour ajouter ou changer des sous-rubriques.`);

    // Rubriques : les existantes sont reprises par leur lien ou leur nom ; seules les manquantes sont créées (avec leur lien).
    const rubricIds = new Map(link.entries.map((entry) => [modelNameKey(entry.name), entry.id]));
    const modelRubricOf = (key) => (link.template.rubrics ?? []).find((rubric) => modelNameKey(rubric.name) === key);
    const created = plan.newRubrics.map((rubric) => {
      const rubricId = randomBytes(16).toString("hex");
      rubricIds.set(rubric.key, rubricId);
      return { id: rubricId, name: rubric.name, ...(modelRubricOf(rubric.key) ? { modelRubricId: modelRubricOf(rubric.key).id } : {}) };
    });
    const finals = new Map(!side.active ? [] : subChanges.map((sub) => [rubricIds.get(sub.key), sub.final]));
    const describe = (subs) => JSON.stringify((subs ?? []).map((sub) => [sub.id, sub.name, sub.modelId ?? null, sub.mergedFrom ?? null, (sub.children ?? []).map((child) => [child.id, child.name, child.modelId ?? null, child.mergedFrom ?? null])]));
    // Rubriques liées : sous-rubriques du calcul (s'il y en a), sinon les leurs ; nom, lien et lignes regroupées à jour.
    const subWrites = new Map(link.entries.flatMap((entry) => {
      const before = side.entries.find((item) => item.id === entry.id);
      const base = finals.get(entry.id) ?? (entry.modelRubricId ? entry.subRubrics : null);
      if (!base?.length) return [];
      const subRubrics = validateSubRubrics(withModelLinks(base, (link.template.rubrics ?? []).find((rubric) => rubric.id === entry.modelRubricId)));
      if (subRubricAmountsKey(before?.subRubrics) === subRubricAmountsKey(subRubrics) && describe(before?.subRubrics) === describe(subRubrics)) return [];
      const social = keptSocialSubOverrides(before?.socialSubRubrics, subRubrics);
      return [[entry.id, { subRubrics, ...(social ? { socialSubRubrics: social } : {}) }]];
    }));
    // Nom et lien caché des rubriques existantes (aucun montant).
    const nameWrites = new Map(link.entries.flatMap((entry) => {
      const before = side.entries.find((item) => item.id === entry.id);
      if (!before || !entry.modelRubricId) return [];
      const changes = { ...(before.name !== entry.name ? { name: entry.name } : {}), ...(before.modelRubricId !== entry.modelRubricId ? { modelRubricId: entry.modelRubricId } : {}) };
      return Object.keys(changes).length ? [[entry.id, changes]] : [];
    }));

    // Brouillons : mêmes champs que « + Ajouter » ; un frais déjà identique n'est pas réécrit.
    const configs = plan.groups.filter((group) => !group.skipped).flatMap((group) => {
      const rubrics = draftRubricsOfGroup(group, rubricIds);
      if (!rubrics.length) return [];
      return group.fees.flatMap((row) => {
        const { fee, config } = side.feeData.get(row.id);
        if (config && (config.schoolId !== schoolId || config.schoolYearId !== yearId || config.currency !== currency)) fail(409, "conflict", `Le brouillon de « ${fee.name} » ne correspond plus à ce frais.`);
        const validated = validateFeeAllocationRubrics(rubrics, row.amountMinor);
        if (config?.draft && config.draft.feeAmountMinor === row.amountMinor && draftKey(config.draft.rubrics) === draftKey(validated.rubrics)) return [];
        // Cas sociaux : les réglages propres à une rubrique sont gardés ; les nouvelles reprennent la partie des élèves normaux.
        const social = config?.draft?.socialRubrics ? socialDraftRubrics(validated.rubrics.map((rubric) => {
          const own = config.draft.socialRubrics.find((item) => item.id === rubric.id) ?? rubric;
          return { id: rubric.id, mode: own.mode, ...(own.mode === "fixed" ? { fixedMinor: own.fixedMinor } : { basisPoints: own.basisPoints }) };
        }), validated.rubrics, row.amountMinor) : null;
        const configId = feeAllocationConfigId(schoolId, yearId, row.id);
        return [{ exists: !!config, data: { id: configId, schoolId, schoolYearId: yearId, feeTypeId: row.id, className: fee.className,
          ...(fee.classOptionKey ? { classOptionKey: fee.classOptionKey } : {}), currency, draftRevision: row.draftRevision + 1,
          draft: { rubrics: validated.rubrics, ...(social ? { socialRubrics: social } : {}), feeAmountMinor: row.amountMinor, updatedAt: now, updatedBy: caller.uid },
          ...(config?.currentVersionId ? { currentVersionId: config.currentVersionId } : {}) } }];
      });
    });
    const result = { version: template.version, draftCount: configs.length, createdRubrics: created.map((r) => r.name),
      subRubricsUpdated: [...subWrites.keys()].filter((rubricId) => finals.has(rubricId)).length,
      ...([...nameWrites.values()].some((changes) => changes.name) ? { renamedRubrics: [...nameWrites.values()].filter((changes) => changes.name).length } : {}), pendingSubRubrics: !side.active && subChanges.length > 0,
      // Frais plus petits que les montants fixes du modèle : laissés à régler à la main.
      ...(plan.groups.some((group) => group.skipped) ? { skippedCount: plan.groups.filter((group) => group.skipped).reduce((total, group) => total + group.fees.length, 0) } : {}) };
    if (Buffer.byteLength(JSON.stringify(configs), "utf8") > 750_000 || configs.length > 200) fail(400, "invalid-argument", "Trop de frais à préparer en une fois.");

    // Écritures (toutes les lectures sont faites).
    const used = new Set(configs.flatMap(({ data }) => data.draft.rubrics.map((rubric) => rubric.id)));
    const writtenSubs = new Set();
    const legacyIds = new Set(side.legacy.map((rubric) => rubric.id));
    for (const rubric of [...created, ...side.legacy]) {
      const subs = subWrites.get(rubric.id), own = nameWrites.get(rubric.id) ?? {};
      if (subs) writtenSubs.add(rubric.id);
      transaction.create(db.doc(`feeAllocationRubrics/${rubric.id}`), { id: rubric.id, schoolId, schoolYearId: yearId, name: own.name ?? rubric.name, hidden: false,
        ...(rubric.modelRubricId ? { modelRubricId: rubric.modelRubricId } : {}), ...(own.modelRubricId ? { modelRubricId: own.modelRubricId } : {}), ...(subs ?? {}), createdAt: now, updatedAt: now, createdBy: caller.uid });
    }
    for (const entry of side.catalog.rubrics) {
      if (legacyIds.has(entry.id)) continue;
      const subs = writtenSubs.has(entry.id) ? null : subWrites.get(entry.id), own = nameWrites.get(entry.id), unhide = entry.hidden === true && used.has(entry.id);
      if (!subs && !own && !unhide) continue;
      transaction.update(db.doc(`feeAllocationRubrics/${entry.id}`), { ...(subs ?? {}), ...(own ?? {}), ...(unhide ? { hidden: false } : {}), updatedAt: now, updatedBy: caller.uid });
    }
    if (configs.length || created.length || subWrites.size || nameWrites.size) {
      const markerRef = db.doc(`feeAllocationRubricCatalogs/${rubricCatalogId(schoolId, yearId)}`);
      transaction.set(markerRef, { schoolId, schoolYearId: yearId, ...(side.catalog.enabled ? {} : { enabledAt: now, enabledBy: caller.uid }), revision: hash([fingerprint, now]) }, { merge: true });
      transaction.set(evidenceRevisionRef(db, schoolId, yearId), { schoolId, schoolYearId: yearId, revision: fingerprint });
      transaction.set(db.doc(`feeAllocationForecastSignals/${forecastSignalId(schoolId, yearId)}`), { schoolId, schoolYearId: yearId, revision: fingerprint });
    }
    for (const { exists, data } of configs) {
      const ref = db.doc(`feeAllocationConfigs/${data.id}`);
      if (exists) transaction.update(ref, data); else transaction.create(ref, data);
    }
    if (configs.length && !side.stateExists) transaction.create(db.doc(`feeAllocationStates/${allocationStateId(schoolId, yearId, currency)}`), { schoolId, schoolYearId: yearId, currency, status: "EN_PREPARATION", createdAt: now, updatedAt: now });
    // Modèle ECP : seuls les choix de catégorie valables (classes « À choisir » de cette école) sont retenus.
    const classCategoryChoices = Object.fromEntries((plan.classes ?? []).filter((item) => item.status === "chosen").map((item) => [item.key, item.categoryId]));
    transaction.set(copyRef, { ...base, version: template.version, snapshot: snapshotOf(template), dismissedVersion: 0, feeTypeChoices: feeTypes, pendingSubRubrics: result.pendingSubRubrics, copiedAt: now,
      ...(Object.keys(classCategoryChoices).length ? { classCategoryChoices } : {}) });
    const auditId = `audit_allocation_${hash([caller.uid, schoolId, "model", body.requestId]).slice(0, 32)}`;
    transaction.create(db.doc(`auditLogs/${auditId}`), buildServerAudit({ id: auditId, eventType: AUDIT_EVENT_TYPES.FINANCE_ALLOCATION_DRAFT_SAVED, actor: caller, schoolId, schoolYearId: yearId,
      resourceType: "feeAllocation", resourceId: copyRef.path.split("/").at(-1), metadata: { source: "coordination-model", modelVersion: template.version, targetCount: configs.length, operational: false } }));
    transaction.create(receiptRef, { schoolId, schoolYearId: yearId, userId: caller.uid, fingerprint, result, createdAt: now });
    return { operational: false, ...result, idempotent: false };
  });
}

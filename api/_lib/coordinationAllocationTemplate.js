import { activeCoordinationSchoolIds, coordinationHttpError } from "./coordination.js";
import { optionMatchKey } from "./feeAllocationModelPlan.js";

/** Lot 7 — modèle commun de répartition de la Coordination (étude du 25/11/2026, réponses de l'utilisateur).
 * - Seul le Coordinateur (coordination_admin) lit et publie le modèle de SA coordination, par le serveur uniquement :
 *   aucune règle Firestore n'ouvre ces documents au navigateur (aucune nouvelle règle de sécurité).
 * - Le modèle ne contient AUCUNE donnée d'école (ni élèves, ni paiements, ni soldes) : seulement des noms de rubriques,
 *   de sous-rubriques, de types de frais et des pourcentages.
 * - Chaque ligne est un pourcentage ou un montant fixe par élève. Un montant fixe est saisi en USD et en FC : chaque
 *   école prend celui de sa monnaie. Le reste va dans « Non affecté » (rubrique) ou « ↳ Reste » (sous-rubrique).
 *   Les anciens modèles (pourcentages seuls) restent lus tels quels.
 * - Le travail en cours est gardé en brouillon sur le serveur jusqu'à la publication (aucune école ne le voit).
 * - Chaque publication crée une version numérotée (copie figée) et une ligne d'Historique. Une école n'est jamais
 *   modifiée par le modèle : elle l'utilisera au lot 8 (« Utiliser le modèle », pré-remplissage à vérifier). */
export const TEMPLATE_COLLECTION = "coordinationAllocationTemplates";
export const TEMPLATE_LIMITS = Object.freeze({ rubrics: 30, subRubrics: 20, feeTypes: 30, categories: 20, options: 60, aliases: 10, merged: 20 });
/** Modèle ECP (30/11/2026) — sections qui peuvent avoir une catégorie. Le primaire (gratuité) n'est jamais une catégorie. */
export const CATEGORY_SECTIONS = Object.freeze(["Maternelle", "CTEB", "Secondaire"]);
const ID_PATTERN = /^[A-Za-z0-9_-]{8,40}$/;
const fail = (message, status = 400, code = "invalid-argument") => { throw coordinationHttpError(status, code, message); };
const cleanText = (value) => (typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/g, " ") : "");
export const templateNameKey = (value) => cleanText(value).toLocaleLowerCase("fr");
const isReserved = (name) => templateNameKey(name).startsWith(templateNameKey("Non affecté"));

function cleanName(value, label, max) {
  const name = cleanText(value);
  if (!name || name.length > max) fail(`${label} : de 1 à ${max} caractères.`);
  if (isReserved(name)) fail(`« Non affecté » est réservé : choisissez un autre nom (${label.toLowerCase()}).`);
  return name;
}
function cleanId(value, label) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) fail(`Identifiant invalide (${label}).`);
  return value;
}
function cleanBasisPoints(value, label) {
  if (!Number.isInteger(value) || value < 1 || value > 10000) fail(`${label} : pourcentage entre 0,01 % et 100 %.`);
  return value;
}
/** Montant fixe par élève : un montant par monnaie, en centimes. */
export const FIXED_KEYS = Object.freeze({ USD: "fixedUsdMinor", CDF: "fixedCdfMinor" });
const CURRENCY_LABEL = { USD: "USD", CDF: "FC" };
function cleanAmounts(line, label) {
  const value = {};
  for (const key of Object.values(FIXED_KEYS)) {
    if (line?.[key] === undefined || line?.[key] === null) continue;
    if (!Number.isSafeInteger(line[key]) || line[key] < 1 || line[key] > 1e13) fail(`${label} : montant fixe invalide.`);
    value[key] = line[key];
  }
  return value;
}
function cleanValue(line, label) {
  if (line?.mode !== "fixed") return { basisPoints: cleanBasisPoints(line?.basisPoints, label) };
  const value = { mode: "fixed", ...cleanAmounts(line, label) };
  if (Object.keys(value).length === 1 || line.basisPoints !== undefined) fail(`${label} : saisissez au moins un montant (USD ou FC).`);
  return value;
}
const percentSum = (lines) => lines.reduce((sum, line) => sum + (line.basisPoints ?? 0), 0);
function uniqueNames(items, label) {
  const keys = items.map((item) => templateNameKey(item.name ?? item.label));
  if (new Set(keys).size !== keys.length) fail(`Deux ${label} portent le même nom.`);
}

/** Modèle ECP — catégories du Coordinateur : nom, section, options (et leurs autres façons de les écrire).
 * Une option (ou un autre nom) ne peut être que dans une seule catégorie : sinon l'école ne saurait pas laquelle prendre. */
function cleanCategories(value) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length > TEMPLATE_LIMITS.categories) fail(`Au plus ${TEMPLATE_LIMITS.categories} catégories.`);
  const seen = new Map();
  const categories = value.map((category) => {
    const name = cleanName(category?.name, "Nom de catégorie", 120);
    if (!CATEGORY_SECTIONS.includes(category?.section)) fail(`Section invalide pour la catégorie « ${name} ».`);
    const rawOptions = category.options ?? [];
    if (!Array.isArray(rawOptions) || rawOptions.length > TEMPLATE_LIMITS.options) fail(`Au plus ${TEMPLATE_LIMITS.options} options dans « ${name} ».`);
    const options = rawOptions.map((option) => {
      const optionName = cleanName(option?.name, `Option de « ${name} »`, 80);
      const rawAliases = option.aliases ?? [];
      if (!Array.isArray(rawAliases) || rawAliases.length > TEMPLATE_LIMITS.aliases) fail(`Au plus ${TEMPLATE_LIMITS.aliases} autres noms pour « ${optionName} ».`);
      const aliases = rawAliases.map((alias) => cleanName(alias, `Autre nom de « ${optionName} »`, 80));
      for (const text of [optionName, ...aliases]) {
        const key = optionMatchKey(text);
        if (!key) fail(`Nom d'option illisible dans « ${name} ».`);
        if (seen.has(key) && seen.get(key) !== optionName) fail(`« ${text} » est déjà rangé ailleurs (« ${seen.get(key)} ») : une option ne peut être que dans une seule catégorie.`);
        seen.set(key, optionName);
      }
      return { name: optionName, aliases };
    });
    if (category.section !== "Secondaire" && options.length) fail(`« ${name} » : seules les catégories du Secondaire ont des options.`);
    return { id: cleanId(category?.id, "catégorie"), name, section: category.section, options };
  });
  uniqueNames(categories, "catégories");
  if (new Set(categories.map((c) => c.id)).size !== categories.length) fail("Identifiant en double dans les catégories.");
  for (const section of ["Maternelle", "CTEB"]) if (categories.filter((c) => c.section === section).length > 1) fail(`Une seule catégorie pour la section ${section}.`);
  return categories;
}

/** Ligne fusionnée : composition gardée pour l'affichage et « Défaire la fusion » (pourcentages seulement). */
function cleanMerged(value, line, label) {
  if (value === undefined) return {};
  if (line.mode === "fixed") fail(`${label} : seules des lignes en pourcentage se fusionnent.`);
  if (!Array.isArray(value) || value.length < 2 || value.length > TEMPLATE_LIMITS.merged) fail(`${label} : fusion invalide.`);
  const mergedFrom = value.map((part) => ({ name: cleanName(part?.name, `${label} : ligne fusionnée`, 80), basisPoints: cleanBasisPoints(part?.basisPoints, label) }));
  uniqueNames(mergedFrom, `lignes fusionnées de ${label}`);
  if (percentSum(mergedFrom) !== line.basisPoints) fail(`${label} : la fusion doit faire la somme de ses lignes.`);
  return { mergedFrom };
}

/** Sous-rubrique (niveau 2) ou sous-sous-rubrique (niveau 3) : pourcentage ou montant fixe ; fusion possible. */
function cleanSubRubric(sub, label, level) {
  const name = cleanName(sub?.name, level === 2 ? "Nom de sous-rubrique" : "Nom de sous-sous-rubrique", 80);
  const value = cleanValue(sub, label);
  const line = { id: cleanId(sub?.id, level === 2 ? "sous-rubrique" : "sous-sous-rubrique"), name, ...value, ...cleanMerged(sub?.mergedFrom, value, `« ${name} »`) };
  if (sub?.subRubrics === undefined) return line;
  if (level !== 2) fail(`« ${name} » : trois niveaux au plus.`);
  const children = cleanSubLevel(sub.subRubrics, `Sous-sous-rubrique de « ${name} »`, 3);
  uniqueNames(children, `sous-sous-rubriques de « ${name} »`);
  if (percentSum(children) > 10000) fail(`Les sous-sous-rubriques de « ${name} » dépassent 100 %.`);
  return children.length ? { ...line, subRubrics: children } : line;
}
function cleanSubLevel(raw, label, level) {
  if (!Array.isArray(raw) || raw.length > TEMPLATE_LIMITS.subRubrics) fail(`Au plus ${TEMPLATE_LIMITS.subRubrics} sous-rubriques par rubrique.`);
  return raw.map((sub) => cleanSubRubric(sub, label, level));
}

/** Une ligne d'un type de frais : pourcentage, montant fixe, montant fixe selon la catégorie, ou « Tout ce qui reste ». */
function cleanAllocation(line, label, categoryIds) {
  const rubricId = cleanId(line?.rubricId, label);
  if (line?.mode === "rest") {
    if (Object.keys(line).some((key) => !["rubricId", "mode"].includes(key))) fail(`« ${label} » : « Tout ce qui reste » ne prend pas de valeur.`);
    return { rubricId, mode: "rest" };
  }
  if (line?.mode !== "category") return { rubricId, ...cleanValue(line, label) };
  const raw = line.byCategory;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || line.basisPoints !== undefined) fail(`« ${label} » : montants par catégorie invalides.`);
  const byCategory = {};
  for (const [categoryId, amounts] of Object.entries(raw)) {
    if (!categoryIds.has(categoryId)) fail(`« ${label} » : catégorie inconnue.`);
    const value = cleanAmounts(amounts, label);
    if (Object.keys(value).length) byCategory[categoryId] = value;
  }
  if (!Object.keys(byCategory).length) fail(`« ${label} » : saisissez au moins un montant par catégorie.`);
  return { rubricId, mode: "category", byCategory };
}
function cleanAllocations(value, rubricIds, label, categoryIds = new Set()) {
  if (!Array.isArray(value)) fail(`Répartition invalide (${label}).`);
  const allocations = value.map((line) => cleanAllocation(line, label, categoryIds));
  if (allocations.some((line) => !rubricIds.has(line.rubricId))) fail(`Rubrique inconnue dans la répartition « ${label} ».`);
  if (new Set(allocations.map((line) => line.rubricId)).size !== allocations.length) fail(`Une rubrique est en double dans « ${label} ».`);
  if (allocations.filter((line) => line.mode === "rest").length > 1) fail(`« ${label} » : une seule rubrique « Tout ce qui reste ».`);
  if (percentSum(allocations) > 10000) fail(`« ${label} » dépasse 100 %.`);
  return allocations;
}

/** Valide et normalise un modèle envoyé par l'écran. Lève une erreur 400 claire en français.
 * Les anciens modèles (sans catégories, à deux niveaux) restent valables et gardent exactement la même forme. */
export function validateAllocationTemplate(input) {
  const name = cleanName(input?.name, "Nom du modèle", 80);
  const categories = cleanCategories(input?.categories);
  const categoryIds = new Set((categories ?? []).map((c) => c.id));
  if (!Array.isArray(input?.rubrics) || input.rubrics.length < 1 || input.rubrics.length > TEMPLATE_LIMITS.rubrics) fail(`Le modèle doit avoir de 1 à ${TEMPLATE_LIMITS.rubrics} rubriques.`);
  const rubrics = input.rubrics.map((rubric) => {
    const rubricName = cleanName(rubric?.name, "Nom de rubrique", 80);
    const subRubrics = cleanSubLevel(rubric?.subRubrics ?? [], `Sous-rubrique de « ${rubricName} »`, 2);
    uniqueNames(subRubrics, `sous-rubriques de « ${rubricName} »`);
    if (percentSum(subRubrics) > 10000) fail(`Les sous-rubriques de « ${rubricName} » dépassent 100 %.`);
    return { id: cleanId(rubric?.id, "rubrique"), name: rubricName, subRubrics };
  });
  uniqueNames(rubrics, "rubriques");
  const ids = [...rubrics.map((r) => r.id), ...rubrics.flatMap((r) => r.subRubrics.flatMap((s) => [s.id, ...(s.subRubrics ?? []).map((c) => c.id)])), ...categoryIds];
  if (new Set(ids).size !== ids.length) fail("Identifiant en double dans le modèle.");
  const rubricIds = new Set(rubrics.map((r) => r.id));
  const rawFeeTypes = input?.feeTypes ?? [];
  if (!Array.isArray(rawFeeTypes) || rawFeeTypes.length > TEMPLATE_LIMITS.feeTypes) fail(`Au plus ${TEMPLATE_LIMITS.feeTypes} types de frais.`);
  const feeTypes = rawFeeTypes.map((feeType) => {
    const label = cleanName(feeType?.label, "Type de frais", 60);
    return { id: cleanId(feeType?.id, "type de frais"), label, allocations: cleanAllocations(feeType?.allocations, rubricIds, label, categoryIds) };
  });
  uniqueNames(feeTypes, "types de frais");
  if (new Set(feeTypes.map((f) => f.id)).size !== feeTypes.length) fail("Identifiant en double dans les types de frais.");
  const defaultAllocations = cleanAllocations(input?.defaultAllocations ?? [], rubricIds, "Tout autre frais", categoryIds);
  return { name, ...(categories ? { categories } : {}), rubrics, feeTypes, defaultAllocations };
}

/** Toutes les lignes en montant fixe du modèle (montants par catégorie compris), pour le contrôle des monnaies. */
function fixedLines(template) {
  const subs = template.rubrics.flatMap((rubric) => rubric.subRubrics.flatMap((sub) => [sub, ...(sub.subRubrics ?? [])]));
  const allocations = [...template.feeTypes.flatMap((type) => type.allocations), ...template.defaultAllocations];
  return [...subs, ...allocations].flatMap((line) => line.mode === "fixed" ? [line] : line.mode === "category" ? Object.values(line.byCategory) : []);
}

/** Monnaies pour lesquelles au moins un montant fixe du modèle n'est pas saisi. */
export function templateMissingCurrencies(template) {
  const fixed = fixedLines(template);
  return Object.keys(FIXED_KEYS).filter((currency) => fixed.some((line) => line[FIXED_KEYS[currency]] === undefined));
}

/** Sections d'une école, lues dans sa fiche (`educationLevels`, `schoolType`) — mêmes libellés que l'application. */
const SECTION_WORDS = [["maternelle", "Maternelle"], ["primaire", "Primaire"], ["cteb", "CTEB"], ["secondaire", "Secondaire"], ["humanit", "Secondaire"]];
const plainText = (value) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("fr");
export function schoolSections(school) {
  const values = [...(Array.isArray(school?.educationLevels) ? school.educationLevels : []), school?.schoolType ?? ""].map(plainText);
  if (values.some((value) => value.includes("mixte"))) return ["Maternelle", "Primaire", "CTEB", "Secondaire"];
  return [...new Set(values.flatMap((value) => SECTION_WORDS.filter(([word]) => value.includes(word)).map(([, section]) => section)))];
}
/** Options d'une école, écrites comme dans l'application (nom affiché s'il existe). */
function schoolOptionNames(school) {
  const raw = Array.isArray(school?.schoolOptions) ? school.schoolOptions
    : school?.schoolOptions && typeof school.schoolOptions === "object" ? ["options", "values", "items"].map((key) => school.schoolOptions[key]).find(Array.isArray) ?? [] : [];
  const labels = school?.schoolOptionDisplayNames && typeof school.schoolOptionDisplayNames === "object" ? school.schoolOptionDisplayNames : {};
  return [...new Set(raw.filter((value) => typeof value === "string" && value.trim()).map((value) => cleanText(typeof labels[value] === "string" && labels[value].trim() ? labels[value] : value)))];
}

/** Ce que l'écran du Coordinateur apprend des écoles de sa coordination, sans aucune donnée d'élève ni d'argent :
 * monnaies, sections et options réelles (avec le nombre d'écoles). Mêmes lectures qu'avant (fiche de l'école et de son
 * année) : les sections et les options sont dans la fiche de l'école, déjà lue pour la monnaie. */
export async function coordinationSchoolFacts(db, coordinationId, { counts = false } = {}) {
  const used = new Set(), sections = new Set(), options = new Map(), sectionSchools = {};
  let schoolCount = 0;
  await Promise.all((await activeCoordinationSchoolIds(db, coordinationId)).map(async (schoolId) => {
    const school = (await db.doc(`schools/${schoolId}`).get()).data();
    if (!school || school.status === "deleting") return;
    const year = school.activeSchoolYearId ? (await db.doc(`schoolYears/${school.activeSchoolYearId}`).get()).data() : undefined;
    used.add(year?.currency === "CDF" || year?.currency === "USD" ? year.currency : school.currency === "CDF" ? "CDF" : "USD");
    schoolCount += 1;
    schoolSections(school).forEach((section) => { sections.add(section); sectionSchools[section] = (sectionSchools[section] ?? 0) + 1; });
    for (const name of schoolOptionNames(school)) {
      const key = optionMatchKey(name);
      if (!key) continue;
      const known = options.get(key) ?? { name, schools: 0 };
      known.schools += 1;
      options.set(key, known);
    }
  }));
  return {
    currencies: Object.keys(FIXED_KEYS).filter((currency) => used.has(currency)),
    sections: ["Maternelle", "Primaire", "CTEB", "Secondaire"].filter((section) => sections.has(section)),
    options: [...options.values()].sort((a, b) => a.name.localeCompare(b.name, "fr")),
    // Écran du Coordinateur : « Maternelle 1 (6) », « vos 19 écoles » (comptés pendant les mêmes lectures).
    ...(counts ? { schoolCount, sectionSchools: Object.fromEntries(["Maternelle", "Primaire", "CTEB", "Secondaire"].filter((section) => sectionSchools[section]).map((section) => [section, sectionSchools[section]])) } : {}),
  };
}

/** Monnaies utilisées par les écoles de la coordination (année en cours). Seules les monnaies sortent du serveur. */
export async function coordinationCurrencies(db, coordinationId) {
  return (await coordinationSchoolFacts(db, coordinationId)).currencies;
}

const draftRefOf = (db, coordinationId) => db.doc(`${TEMPLATE_COLLECTION}/${coordinationId}/drafts/current`);
const draftText = (value, max = 80) => (typeof value === "string" && value.length <= max ? value : fail("Brouillon invalide."));
const draftList = (value, max) => (Array.isArray(value) && value.length <= max ? value : fail("Brouillon invalide."));
function draftMap(value, read) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > TEMPLATE_LIMITS.rubrics) fail("Brouillon invalide.");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [cleanId(key, "brouillon"), read(item)]));
}
const draftAmounts = (value) => ({ usd: draftText(value?.usd ?? "", 20), cdf: draftText(value?.cdf ?? "", 20) });
const draftPercent = (value) => draftText(value, 20);
const draftCategory = (value) => draftMap(value, (amounts) => draftAmounts(amounts));
/** Sous-rubrique ou sous-sous-rubrique du brouillon (fusion et 3e niveau seulement s'ils existent). */
function draftSub(sub, level) {
  return { id: cleanId(sub?.id, "brouillon"), name: draftText(sub?.name), percent: draftPercent(sub?.percent),
    ...(sub.mode === "fixed" ? { mode: "fixed", ...draftAmounts(sub) } : {}),
    ...(sub.merged !== undefined ? { merged: draftList(sub.merged, TEMPLATE_LIMITS.merged).map((part) => ({ name: draftText(part?.name), percent: draftPercent(part?.percent) })) } : {}),
    ...(level === 2 && sub.children !== undefined ? { children: draftList(sub.children, TEMPLATE_LIMITS.subRubrics).map((child) => draftSub(child, 3)) } : {}) };
}
const draftRest = (value) => (value === undefined ? {} : { rest: cleanId(value, "brouillon") });

/** Brouillon : le formulaire tel qu'il est saisi, même incomplet. Seuls les champs connus sont gardés. */
export function cleanDraftForm(form) {
  return {
    name: draftText(form?.name),
    ...(form?.categories !== undefined ? { categories: draftList(form.categories, TEMPLATE_LIMITS.categories).map((category) => ({ id: cleanId(category?.id, "brouillon"), name: draftText(category?.name, 120),
      section: CATEGORY_SECTIONS.includes(category?.section) ? category.section : fail("Brouillon invalide."),
      options: draftList(category?.options ?? [], TEMPLATE_LIMITS.options).map((option) => ({ name: draftText(option?.name), aliases: draftList(option?.aliases ?? [], TEMPLATE_LIMITS.aliases).map((alias) => draftText(alias)) })) })) } : {}),
    rubrics: draftList(form?.rubrics, TEMPLATE_LIMITS.rubrics).map((rubric) => ({ id: cleanId(rubric?.id, "brouillon"), name: draftText(rubric?.name),
      subRubrics: draftList(rubric?.subRubrics, TEMPLATE_LIMITS.subRubrics).map((sub) => draftSub(sub, 2)) })),
    feeTypes: draftList(form?.feeTypes, TEMPLATE_LIMITS.feeTypes).map((type) => ({ id: cleanId(type?.id, "brouillon"), label: draftText(type?.label, 60),
      percents: draftMap(type?.percents, draftPercent), ...(type.fixed ? { fixed: draftMap(type.fixed, draftAmounts) } : {}),
      ...(type.category ? { category: draftMap(type.category, draftCategory) } : {}), ...draftRest(type.rest) })),
    defaultPercents: draftMap(form?.defaultPercents, draftPercent),
    ...(form?.defaultFixed ? { defaultFixed: draftMap(form.defaultFixed, draftAmounts) } : {}),
    ...(form?.defaultCategory ? { defaultCategory: draftMap(form.defaultCategory, draftCategory) } : {}),
    ...(form?.defaultRest !== undefined ? { defaultRest: cleanId(form.defaultRest, "brouillon") } : {}),
  };
}

/** Écrit (ou abandonne) le brouillon. `revision` évite qu'un autre onglet l'écrase sans le savoir. */
export async function saveAllocationDraft({ db, caller, input, discard = false, now = new Date().toISOString() }) {
  const form = discard ? null : cleanDraftForm(input?.form);
  if (!Number.isInteger(input?.revision) || input.revision < 0) fail("Brouillon invalide.");
  if (form && Buffer.byteLength(JSON.stringify(form), "utf8") > 300_000) fail("Brouillon trop volumineux.");
  const ref = draftRefOf(db, caller.coordinationId);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? Number(snapshot.data().revision ?? 0) : 0;
    if (current !== input.revision) fail("Le brouillon a été modifié dans un autre onglet : fermez et rouvrez cet écran.", 409, "conflict");
    const revision = current + 1;
    transaction.set(ref, { coordinationId: caller.coordinationId, form, revision, updatedAt: now, updatedBy: caller.uid });
    return { revision, updatedAt: now };
  });
}

/** Ce que l'écran du Coordinateur reçoit en plus du modèle publié. `withSchools` : l'écran (jamais les anciens appels). */
export async function readAllocationEditorState({ db, caller, withSchools = false }) {
  const [snapshot, facts] = await Promise.all([draftRefOf(db, caller.coordinationId).get(), coordinationSchoolFacts(db, caller.coordinationId, { counts: withSchools })]);
  const data = snapshot.exists ? snapshot.data() : null;
  // Modèle ECP : sections et options réelles des écoles (mêmes lectures que pour les monnaies).
  return { draft: data?.form ? { form: data.form, updatedAt: data.updatedAt } : null, draftRevision: Number(data?.revision ?? 0), currencies: facts.currencies,
    ...(withSchools ? { schools: { sections: facts.sections, options: facts.options, schoolCount: facts.schoolCount, sectionSchools: facts.sectionSchools } } : {}) };
}

export async function readAllocationTemplate({ db, caller }) {
  const snapshot = await db.doc(`${TEMPLATE_COLLECTION}/${caller.coordinationId}`).get();
  return { template: snapshot.exists ? snapshot.data() : null };
}

/** Publie une nouvelle version. `expectedVersion` évite d'écraser une version publiée entre-temps (autre onglet). */
export async function publishAllocationTemplate({ db, caller, input, now = new Date().toISOString() }) {
  const template = validateAllocationTemplate(input);
  const expectedVersion = input?.expectedVersion;
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) fail("Version attendue invalide.");
  // Montant fixe sans l'une des monnaies : refusé seulement si une école de la coordination utilise cette monnaie.
  const missing = templateMissingCurrencies(template);
  if (missing.length) {
    const used = await coordinationCurrencies(db, caller.coordinationId);
    const blocking = missing.filter((currency) => used.includes(currency));
    if (blocking.length) fail(`Montant en ${blocking.map((currency) => CURRENCY_LABEL[currency]).join(" et ")} manquant : au moins une école de la coordination utilise cette monnaie.`);
  }
  const ref = db.doc(`${TEMPLATE_COLLECTION}/${caller.coordinationId}`);
  const draftRef = draftRefOf(db, caller.coordinationId);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const draft = await transaction.get(draftRef);
    const current = snapshot.exists ? Number(snapshot.data().version ?? 0) : 0;
    if (current !== expectedVersion) fail("Le modèle a été publié entre-temps : fermez et rouvrez pour voir la dernière version.", 409, "conflict");
    const version = current + 1;
    const published = { coordinationId: caller.coordinationId, ...template, version, publishedAt: now, publishedBy: caller.uid, publishedByName: caller.profile?.name ?? "Coordinateur" };
    transaction.set(ref, published);
    // Le brouillon publié est vidé.
    let draftRevision = draft.exists ? Number(draft.data().revision ?? 0) : 0;
    if (draft.exists && draft.data().form) {
      draftRevision += 1;
      transaction.set(draftRef, { coordinationId: caller.coordinationId, form: null, revision: draftRevision, updatedAt: now, updatedBy: caller.uid });
    }
    transaction.create(db.doc(`${TEMPLATE_COLLECTION}/${caller.coordinationId}/versions/${version}`), published);
    const auditRef = db.collection("auditLogs").doc();
    transaction.create(auditRef, { id: auditRef.id, eventType: "coordination.allocation_template.published", coordinationId: caller.coordinationId, actorId: caller.uid, actorRole: caller.role,
      actorName: caller.profile?.name ?? "Coordinateur", action: `Modèle de répartition publié (version ${version})`, resourceType: "coordinationAllocationTemplate", resourceId: caller.coordinationId, metadata: { version, name: template.name }, createdAt: now });
    return { template: published, draftRevision };
  });
}

/** Lot 8 — « Utiliser le modèle » : calcul sans écriture, le même à l'écran (aperçu) et au serveur (enregistrement).
 * - Les rubriques de l'école sont gardées, sans doublon (reconnues par leur nom).
 * - Pourcentage différent : « Garder le mien » par défaut. Après une nouvelle version, une valeur que l'école n'avait pas
 *   changée suit le modèle (bouton « Appliquer à ma copie »), et reste modifiable.
 * - Une rubrique absente du modèle est « gardée » : son % se change dans une case (0 la retire du frais).
 * - « Non affecté » (rubrique) et « ↳ Reste » (sous-rubrique) complètent toujours à 100 % ; au-delà, rien ne peut être enregistré.
 * - Montant fixe par élève : l'école prend le montant de sa monnaie (`currency`). S'il manque, la ligne n'est pas reprise.
 *   Un frais plus petit que ce que le modèle demande n'est pas préparé (les autres le sont).
 * Les pourcentages sont comptés en centièmes de pour cent (10 000 = 100 %). */
export const DEFAULT_TYPE_ID = "default";
export const DEFAULT_TYPE_LABEL = "Tout autre frais";
export const modelNameKey = (name) => String(name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
/** Modèle ECP : clé pour reconnaître une option écrite autrement (accents, « et », « & », espaces, tirets). */
export const optionMatchKey = (value) => String(value ?? "").normalize("NFKC").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("fr").replace(/&/g, " ").replace(/(^|[^a-z0-9])et(?=[^a-z0-9]|$)/g, "$1 ").replace(/[^a-z0-9]/g, "");
export const formatPercent = (basisPoints) => `${(basisPoints / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
const inputText = (basisPoints) => String(basisPoints / 100).replace(".", ",");
const sum = (values) => values.reduce((total, value) => total + value, 0);
const CURRENCY_LABEL = { USD: "USD", CDF: "FC" };
const amountFormat = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Même format que l'écran (formatCurrencyMoney). */
export const formatMinor = (minor, currency) => currency === "CDF" ? `${amountFormat.format(minor / 100)} FC` : `$${amountFormat.format(minor / 100)}`;

/** Valeur d'une ligne du modèle pour une monnaie ; `null` : montant fixe non fourni dans cette monnaie. */
export function modelValue(line, currency = "USD") {
  if (line?.mode !== "fixed") return { mode: "percent", basisPoints: line.basisPoints };
  const fixedMinor = currency === "CDF" ? line.fixedCdfMinor : line.fixedUsdMinor;
  return fixedMinor === undefined ? null : { mode: "fixed", fixedMinor };
}
export const formatValue = (value, currency) => !value ? "montant non fourni" : value.mode === "fixed" ? formatMinor(value.fixedMinor, currency) : formatPercent(value.basisPoints);
const valueKey = (value) => value ? (value.mode === "fixed" ? `f${value.fixedMinor}` : `p${value.basisPoints}`) : "";
const sameValue = (a, b) => valueKey(a) === valueKey(b);
const equivalent = (fixedMinor, amountMinor) => Math.ceil((fixedMinor * 10000) / amountMinor);
/** Vrai si pourcentages et montants fixes dépassent le frais (calcul exact, sans arrondi). */
const exceeds = (values, amountMinor) => sum(values.map((value) => value.mode === "fixed" ? value.fixedMinor * 10000 : value.basisPoints * amountMinor)) > amountMinor * 10000;

/** Montants fixes du modèle sans la monnaie de l'école : une phrase par ligne. */
export function modelMissingAmounts(template, currency) {
  const names = new Map((template.rubrics ?? []).map((rubric) => [rubric.id, rubric.name]));
  const missing = [...new Set([...modelFeeTypes(template).flatMap((type) => (type.allocations ?? []).filter((line) => !modelValue(line, currency)).map((line) => names.get(line.rubricId))),
    ...(template.rubrics ?? []).flatMap((rubric) => (rubric.subRubrics ?? []).filter((sub) => !modelValue(sub, currency)).map((sub) => `↳ ${sub.name}`))])];
  return missing.length ? [`Montant en ${CURRENCY_LABEL[currency]} non fourni par la coordination pour ${missing.join(", ")} : rien n'est ajouté pour ces lignes.`] : [];
}

/** « 12,5 » → 1250 ; vide → 0 ; texte invalide → null. */
export function parsePercent(text) {
  const value = String(text ?? "").trim().replace(",", ".");
  if (!value) return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const basisPoints = Math.round(Number(value) * 100);
  return basisPoints <= 10000 ? basisPoints : null;
}

export function modelFeeTypes(template) {
  return [...(template.feeTypes ?? []).map((type) => ({ id: type.id, label: type.label, allocations: type.allocations })),
    { id: DEFAULT_TYPE_ID, label: DEFAULT_TYPE_LABEL, allocations: template.defaultAllocations ?? [] }];
}

/** Type proposé pour un frais de l'école : celui dont le nom se retrouve dans le nom du frais, sinon « Tout autre frais ». */
export function proposedFeeTypeId(template, feeName, chosen) {
  const types = modelFeeTypes(template);
  if (chosen && types.some((type) => type.id === chosen)) return chosen;
  const name = modelNameKey(feeName);
  const found = (template.feeTypes ?? []).filter((type) => name.includes(modelNameKey(type.label)))
    .sort((a, b) => b.label.length - a.label.length)[0];
  return found?.id ?? DEFAULT_TYPE_ID;
}

/** Répartition d'un type, par nom de rubrique, dans la monnaie de l'école. */
function allocationsByName(template, typeId, currency) {
  const names = new Map((template.rubrics ?? []).map((rubric) => [rubric.id, rubric.name]));
  const type = modelFeeTypes(template).find((item) => item.id === typeId) ?? modelFeeTypes(template).at(-1);
  return new Map((type.allocations ?? []).filter((line) => names.has(line.rubricId) && modelValue(line, currency))
    .map((line) => [modelNameKey(names.get(line.rubricId)), { name: names.get(line.rubricId), ...modelValue(line, currency) }]));
}

const subValue = (sub) => sub.mode === "fixed" ? { mode: "fixed", fixedMinor: sub.fixedMinor } : { mode: "percent", basisPoints: sub.basisPoints };

/** Sous-rubriques d'une rubrique : celles de l'école (gardées), plus les nouvelles du modèle. */
function planSubRubrics({ key, name, entry, modelRubric, previousRubric, choices, currency }) {
  const mine = entry?.subRubrics ?? [];
  const wanted = (modelRubric?.subRubrics ?? []).filter((sub) => modelValue(sub, currency));
  if (!mine.length && !wanted.length) return null;
  const diffs = [], rows = [], final = [];
  let changed = false;
  for (const sub of mine) {
    const model = wanted.find((item) => modelNameKey(item.name) === modelNameKey(sub.name));
    const value = model ? modelValue(model, currency) : null;
    const same = model && sameValue(subValue(sub), value);
    let next = sub, status = model ? "present" : "kept";
    if (model && !same) {
      const choiceKey = `s:${key}/${modelNameKey(sub.name)}`;
      const before = previousRubric?.subRubrics?.find((item) => modelNameKey(item.name) === modelNameKey(sub.name));
      const untouched = !!before && sameValue(subValue(sub), modelValue(before, currency));
      const take = choices.takeModel?.[choiceKey] ?? untouched;
      if (take) { next = { id: sub.id, name: sub.name, ...value, functions: sub.functions ?? [] }; changed = true; status = "taken"; }
      else status = "choose";
      diffs.push({ key: choiceKey, label: `↳ ${sub.name}`, mine: subValue(sub), model: value, take });
    }
    final.push(next);
    rows.push({ key: modelNameKey(sub.name), name: sub.name, model: value, school: subValue(next), status });
  }
  for (const sub of wanted) {
    if (mine.some((item) => modelNameKey(item.name) === modelNameKey(sub.name))) continue;
    const value = modelValue(sub, currency);
    final.push({ name: sub.name, ...value, functions: [] });
    rows.push({ key: modelNameKey(sub.name), name: sub.name, model: value, school: value, status: "new" });
    changed = true;
  }
  const percentOf = (list) => sum(list.filter((sub) => sub.mode !== "fixed").map((sub) => sub.basisPoints));
  const fixedOf = (list) => sum(list.filter((sub) => sub.mode === "fixed").map((sub) => sub.fixedMinor));
  const used = percentOf(final);
  const wantedValues = wanted.map((sub) => modelValue(sub, currency));
  const error = used > 10000 ? `Les sous-rubriques de « ${name} » feraient ${formatPercent(used)}. Réduisez d'abord les vôtres dans « Sous-rubriques »${diffs.some((d) => d.take) ? " ou choisissez « Garder le mien »" : ""}.`
    : final.length > 20 ? `« ${name} » aurait plus de 20 sous-rubriques.` : null;
  return { key, name, rubricId: entry?.id ?? null, rows, diffs, changed, final, error,
    // « ↳ Reste » = ce pourcentage de la rubrique, moins les montants fixes (convertis en % à chaque paiement).
    restModelBasisPoints: Math.max(0, 10000 - percentOf(wantedValues)), restModelFixedMinor: fixedOf(wantedValues),
    restSchoolBasisPoints: Math.max(0, 10000 - used), restSchoolFixedMinor: fixedOf(final) };
}

/** Message rouge précis quand le total dépasse 100 %. */
function overMessage(rows, totalBasisPoints) {
  const excess = totalBasisPoints - 10000;
  const box = rows.filter((row) => row.editKey && row.basisPoints >= excess).sort((a, b) => b.basisPoints - a.basisPoints)[0];
  const taken = rows.find((row) => row.status === "taken" && row.mineBasisPoints !== null && row.basisPoints - row.mineBasisPoints >= excess);
  const ways = [box ? `mettez ${formatPercent(box.basisPoints - excess)} ou moins dans la case de ${box.name}` : "",
    taken ? `choisissez « Garder le mien » pour ${taken.name}` : ""].filter(Boolean);
  const text = ways.join(", ou ") || `retirez ${formatPercent(excess)}`;
  return `Total : ${formatPercent(totalBasisPoints)}, soit ${formatPercent(excess)} de trop. ${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * template : modèle publié ; previous : version copiée auparavant (ou null) ;
 * catalog : rubriques de l'école { id, name, hidden, subRubrics } ;
 * fees : frais encore modifiables { id, name, label, amountMinor, rubrics } (rubrics = brouillon actuel) ;
 * choices : { feeTypes: {frais: type}, takeModel: {clé: vrai/faux}, kept: {clé: texte saisi} } ;
 * currency : monnaie de l'école (choisit le montant fixe).
 */
export function buildModelPlan({ template, previous = null, catalog, fees, choices = {}, currency = "USD" }) {
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const byName = new Map(catalog.map((entry) => [modelNameKey(entry.name), entry]));
  const groups = new Map();
  for (const fee of fees) {
    const typeId = proposedFeeTypeId(template, fee.label ?? fee.name, choices.feeTypes?.[fee.id] ?? fee.typeId);
    const mine = (fee.rubrics ?? []).map((rubric) => ({ ...rubric, name: byId.get(rubric.id)?.name ?? rubric.name }));
    const fixed = mine.some((rubric) => rubric.mode === "fixed");
    // Deux types aux mêmes valeurs (et mêmes brouillons) partagent un seul tableau ; un montant fixe sépare les tarifs.
    const shares = (snapshot) => snapshot ? [...allocationsByName(snapshot, typeId, currency)].map(([name, line]) => [name, valueKey(line)]).sort() : null;
    const modelFixed = [...allocationsByName(template, typeId, currency).values()].some((line) => line.mode === "fixed");
    const key = JSON.stringify([shares(template), shares(previous), mine.map((r) => [r.id, r.mode, r.basisPoints ?? null, r.fixedMinor ?? null]).sort(), fixed || modelFixed ? fee.amountMinor : null]);
    if (!groups.has(key)) groups.set(key, { key, typeIds: new Set(), typeId, mine, amountMinor: fee.amountMinor, fees: [] });
    groups.get(key).typeIds.add(typeId);
    groups.get(key).fees.push(fee);
  }
  const diffs = new Map();
  const addDiff = (key, label, mine, wanted, take) => {
    const known = diffs.get(key) ?? { key, label, values: [], modelValues: [], take };
    const text = formatValue(mine, currency), modelText = formatValue(wanted, currency);
    if (!known.values.includes(text)) known.values.push(text);
    if (!known.modelValues.includes(modelText)) known.modelValues.push(modelText);
    known.take = known.take && take;
    diffs.set(key, known);
  };
  const result = [...groups.values()].map((group) => {
    const model = allocationsByName(template, group.typeId, currency);
    const before = previous ? allocationsByName(previous, group.typeId, currency) : new Map();
    const percentOfModel = (line) => line.mode === "fixed" ? equivalent(line.fixedMinor, group.amountMinor) : line.basisPoints;
    const mine = new Map(group.mine.map((rubric) => [modelNameKey(rubric.name), rubric]));
    // Ordre du modèle, puis les rubriques que l'école garde.
    const keys = [...model.keys(), ...[...mine.keys()].filter((key) => !model.has(key))];
    const rows = keys.map((key) => {
      const wanted = model.get(key), own = mine.get(key), entry = byName.get(key);
      const name = own?.name ?? entry?.name ?? wanted.name;
      const fixedMinor = own?.mode === "fixed" ? own.fixedMinor : null;
      const mineBasisPoints = !own ? null : own.mode === "fixed" ? equivalent(own.fixedMinor, group.amountMinor) : own.basisPoints;
      const wantedBasisPoints = wanted ? percentOfModel(wanted) : null;
      const base = { key, name, rubricId: own?.id ?? entry?.id ?? null, modelBasisPoints: wantedBasisPoints, modelFixedMinor: wanted?.mode === "fixed" ? wanted.fixedMinor : null, mineBasisPoints, editKey: null, editValue: null, invalid: false, fixedMinor: null };
      const fromModel = { basisPoints: wantedBasisPoints, fixedMinor: base.modelFixedMinor };
      if (!wanted) {
        if (own.mode === "fixed") return { ...base, basisPoints: mineBasisPoints, fixedMinor, status: "kept" };
        const editKey = `${group.key}|${key}`;
        const editValue = choices.kept?.[editKey] ?? inputText(own.basisPoints);
        const typed = parsePercent(editValue);
        return { ...base, basisPoints: typed ?? 0, status: "kept", editKey, editValue, invalid: typed === null };
      }
      if (!own) return { ...base, ...fromModel, status: entry ? "present" : "new" };
      if (sameValue(subValue(own), wanted)) return { ...base, basisPoints: mineBasisPoints, fixedMinor, status: "present" };
      const choiceKey = `r:${key}`;
      const untouched = !!before.get(key) && sameValue(subValue(own), before.get(key));
      const take = choices.takeModel?.[choiceKey] ?? untouched;
      addDiff(choiceKey, name, subValue(own), wanted, take);
      return take ? { ...base, ...fromModel, status: "taken" }
        : { ...base, basisPoints: mineBasisPoints, fixedMinor, status: "choose" };
    });
    const lines = rows.map((row) => row.fixedMinor !== null ? { mode: "fixed", fixedMinor: row.fixedMinor } : { mode: "percent", basisPoints: row.basisPoints });
    const over = exceeds(lines, group.amountMinor);
    // Calcul exact : des montants fixes arrondis un à un ne doivent pas faire croire à un dépassement.
    const rounded = sum(rows.map((row) => row.basisPoints));
    const totalBasisPoints = over ? Math.max(10001, rounded) : Math.min(10000, rounded);
    const restBasisPoints = Math.max(0, 10000 - totalBasisPoints);
    const invalid = rows.find((row) => row.invalid);
    const wantedValues = [...model.values()];
    const typeLabel = modelFeeTypes(template).filter((type) => group.typeIds.has(type.id)).map((type) => type.label).join(", ");
    // Montant fixe plus grand que le frais : ce frais n'est pas préparé ; les autres le sont.
    const skipped = over && !invalid && wantedValues.some((line) => line.mode === "fixed") && exceeds(wantedValues, group.amountMinor);
    const asked = [...wantedValues.filter((line) => line.mode === "fixed").map((line) => formatMinor(line.fixedMinor, currency)),
      ...(sum(wantedValues.filter((line) => line.mode !== "fixed").map((line) => line.basisPoints)) ? [formatPercent(sum(wantedValues.filter((line) => line.mode !== "fixed").map((line) => line.basisPoints)))] : [])].join(" et ");
    const skippedText = skipped ? `${group.fees.map((fee) => fee.name).join(", ")} : le modèle demande ${asked}, plus que ce frais de ${formatMinor(group.amountMinor, currency)}. Ce frais n'est pas préparé ; réglez-le à la main avec « + Ajouter ».` : null;
    const error = invalid ? `Saisissez un pourcentage valide dans la case de ${invalid.name}.`
      : over && !skipped ? overMessage(rows, totalBasisPoints) : null;
    return { key: group.key, typeId: group.typeId, typeLabel, fees: group.fees, amountMinor: group.amountMinor, rows, error, skipped, skippedText,
      restModelBasisPoints: Math.max(0, 10000 - sum(wantedValues.map(percentOfModel))),
      restSchoolBasisPoints: restBasisPoints, totalBasisPoints: totalBasisPoints + restBasisPoints };
  });

  // Rubriques concernées par le modèle : celles des frais préparés, et celles que l'école a déjà.
  const usedKeys = new Set(result.filter((group) => !group.skipped).flatMap((group) => group.rows.filter((row) => row.modelBasisPoints !== null && row.basisPoints > 0).map((row) => row.key)));
  const newRubrics = [...usedKeys].filter((key) => !byName.has(key))
    .map((key) => ({ key, name: (template.rubrics ?? []).find((rubric) => modelNameKey(rubric.name) === key).name }));
  const subRubrics = (template.rubrics ?? []).flatMap((modelRubric) => {
    const key = modelNameKey(modelRubric.name), entry = byName.get(key);
    if (!entry && !usedKeys.has(key)) return [];
    const plan = planSubRubrics({ key, name: entry?.name ?? modelRubric.name, entry, modelRubric,
      previousRubric: previous?.rubrics?.find((rubric) => modelNameKey(rubric.name) === key), choices, currency });
    return plan ? [plan] : [];
  });
  return { groups: result, rubricDiffs: [...diffs.values()], subRubrics, newRubrics,
    errors: [...new Set([...result.map((group) => group.error), ...subRubrics.map((sub) => sub.error)].filter(Boolean))] };
}

/** Rubriques à enregistrer dans le brouillon d'un frais (les rubriques à 0 % sont retirées). */
export function draftRubricsOfGroup(group, rubricIds) {
  return group.rows.flatMap((row) => {
    const id = row.rubricId ?? rubricIds.get(row.key);
    if (row.fixedMinor !== null) return [{ id, name: row.name, mode: "fixed", fixedMinor: row.fixedMinor }];
    return row.basisPoints > 0 ? [{ id, name: row.name, mode: "percent", basisPoints: row.basisPoints }] : [];
  });
}

/** Résumé de la carte : « 3 rubriques et 1 sous-rubrique, en pourcentages, plus « Non affecté ». » */
export function modelSummary(template) {
  const rubrics = template.rubrics?.length ?? 0, subs = sum((template.rubrics ?? []).map((rubric) => rubric.subRubrics?.length ?? 0));
  const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const lines = [...modelFeeTypes(template).flatMap((type) => type.allocations ?? []), ...(template.rubrics ?? []).flatMap((rubric) => rubric.subRubrics ?? [])];
  const kind = lines.some((line) => line.mode === "fixed") ? "en pourcentages et montants fixes" : "en pourcentages";
  return `${plural(rubrics, "rubrique")}${subs ? ` et ${plural(subs, "sous-rubrique")}` : ""}, ${kind}, plus « Non affecté ».`;
}

/** Différences entre la version copiée et la version publiée, en phrases courtes. */
export function modelDifferences(previous, next, currency = "USD") {
  const text = (value) => value?.mode === "fixed" ? `${formatValue(value, currency)} par élève` : formatValue(value, currency);
  const percentOnly = (map) => [...map.values()].every((line) => line.mode !== "fixed");
  const types = [...new Map([...modelFeeTypes(next), ...modelFeeTypes(previous)].map((type) => [modelNameKey(type.label), type.label])).values()];
  const typeOf = (template, label) => modelFeeTypes(template).find((type) => modelNameKey(type.label) === modelNameKey(label));
  const lines = [], changes = [];
  for (const label of types) {
    const before = typeOf(previous, label), after = typeOf(next, label);
    if (!after) { lines.push(`Type de frais retiré : ${label}`); continue; }
    if (!before) { lines.push(`Nouveau type de frais : ${label}`); continue; }
    const a = allocationsByName(previous, before.id, currency), b = allocationsByName(next, after.id, currency), own = [];
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const was = a.get(key), now = b.get(key);
      if (sameValue(was, now)) continue;
      if (!was) own.push(`Nouvelle rubrique : ${now.name} (${text(now)})`);
      else if (!now) own.push(`${was.name} : retirée du modèle`);
      else own.push(`${now.name} : ${formatValue(was, currency)} → ${text(now)}`);
    }
    // Avec un montant fixe, « Non affecté » dépend du frais de l'élève : il n'est pas comparé.
    const restBefore = 10000 - sum([...a.values()].map((line) => line.basisPoints ?? 0)), restAfter = 10000 - sum([...b.values()].map((line) => line.basisPoints ?? 0));
    if (percentOnly(a) && percentOnly(b) && restBefore !== restAfter) own.push(`Non affecté : ${formatPercent(restBefore)} → ${formatPercent(restAfter)}`);
    changes.push({ label, own });
  }
  // Mêmes changements pour tous les types : une seule fois, sans le nom du type (comme la maquette).
  const same = new Set(changes.map((change) => JSON.stringify(change.own))).size <= 1;
  lines.push(...(same ? changes[0]?.own ?? [] : changes.flatMap((change) => change.own.map((text) => `${change.label} · ${text}`))));
  for (const rubric of next.rubrics ?? []) {
    const old = (previous.rubrics ?? []).find((item) => modelNameKey(item.name) === modelNameKey(rubric.name));
    const subs = rubric.subRubrics ?? [], before = old?.subRubrics ?? [];
    for (const sub of subs) {
      const was = before.find((item) => modelNameKey(item.name) === modelNameKey(sub.name));
      const value = modelValue(sub, currency);
      if (!was) lines.push(`Nouvelle sous-rubrique : ↳ ${sub.name} (${value?.mode === "fixed" ? `${text(value)}, dans` : `${formatValue(value, currency)} de`} ${rubric.name})`);
      else if (!sameValue(modelValue(was, currency), value)) lines.push(`↳ ${sub.name} (${rubric.name}) : ${formatValue(modelValue(was, currency), currency)} → ${text(value)}`);
    }
    for (const sub of before) if (!subs.some((item) => modelNameKey(item.name) === modelNameKey(sub.name))) lines.push(`↳ ${sub.name} (${rubric.name}) : retirée du modèle`);
  }
  return lines;
}

/** Lot 8 — « Utiliser le modèle » : calcul sans écriture, le même à l'écran (aperçu) et au serveur (enregistrement).
 * - Les rubriques de l'école sont gardées, sans doublon (reconnues par leur nom).
 * - Pourcentage différent : « Garder le mien » par défaut. Après une nouvelle version, une valeur que l'école n'avait pas
 *   changée suit le modèle (bouton « Appliquer à ma copie »), et reste modifiable.
 * - Une rubrique absente du modèle est « gardée » : son % se change dans une case (0 la retire du frais).
 * - Le « Reste » complète toujours à 100 % ; au-delà, rien ne peut être enregistré.
 * Les pourcentages sont comptés en centièmes de pour cent (10 000 = 100 %). */
export const DEFAULT_TYPE_ID = "default";
export const DEFAULT_TYPE_LABEL = "Tout autre frais";
export const modelNameKey = (name) => String(name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
export const formatPercent = (basisPoints) => `${(basisPoints / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
const inputText = (basisPoints) => String(basisPoints / 100).replace(".", ",");
const sum = (values) => values.reduce((total, value) => total + value, 0);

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

/** Répartition d'un type, par nom de rubrique. */
function allocationsByName(template, typeId) {
  const names = new Map((template.rubrics ?? []).map((rubric) => [rubric.id, rubric.name]));
  const type = modelFeeTypes(template).find((item) => item.id === typeId) ?? modelFeeTypes(template).at(-1);
  return new Map((type.allocations ?? []).filter((line) => names.has(line.rubricId))
    .map((line) => [modelNameKey(names.get(line.rubricId)), { name: names.get(line.rubricId), basisPoints: line.basisPoints }]));
}

const subValue = (sub) => sub.mode === "fixed" ? { mode: "fixed", fixedMinor: sub.fixedMinor } : { mode: "percent", basisPoints: sub.basisPoints };

/** Sous-rubriques d'une rubrique : celles de l'école (gardées), plus les nouvelles du modèle. */
function planSubRubrics({ key, name, entry, modelRubric, previousRubric, choices }) {
  const mine = entry?.subRubrics ?? [];
  const wanted = modelRubric?.subRubrics ?? [];
  if (!mine.length && !wanted.length) return null;
  const diffs = [], rows = [], final = [];
  let changed = false;
  for (const sub of mine) {
    const model = wanted.find((item) => modelNameKey(item.name) === modelNameKey(sub.name));
    const same = model && sub.mode === "percent" && sub.basisPoints === model.basisPoints;
    let next = sub, status = model ? "present" : "kept";
    if (model && !same) {
      const choiceKey = `s:${key}/${modelNameKey(sub.name)}`;
      const before = previousRubric?.subRubrics?.find((item) => modelNameKey(item.name) === modelNameKey(sub.name));
      const untouched = !!before && sub.mode === "percent" && before.basisPoints === sub.basisPoints;
      const take = choices.takeModel?.[choiceKey] ?? untouched;
      if (take) { next = { id: sub.id, name: sub.name, mode: "percent", basisPoints: model.basisPoints, functions: sub.functions ?? [] }; changed = true; status = "taken"; }
      else status = "choose";
      diffs.push({ key: choiceKey, label: `↳ ${sub.name}`, mine: subValue(sub), modelBasisPoints: model.basisPoints, take });
    }
    final.push(next);
    rows.push({ key: modelNameKey(sub.name), name: sub.name, modelBasisPoints: model?.basisPoints ?? null, school: subValue(next), status });
  }
  for (const sub of wanted) {
    if (mine.some((item) => modelNameKey(item.name) === modelNameKey(sub.name))) continue;
    final.push({ name: sub.name, mode: "percent", basisPoints: sub.basisPoints, functions: [] });
    rows.push({ key: modelNameKey(sub.name), name: sub.name, modelBasisPoints: sub.basisPoints, school: { mode: "percent", basisPoints: sub.basisPoints }, status: "new" });
    changed = true;
  }
  const used = sum(final.filter((sub) => sub.mode === "percent").map((sub) => sub.basisPoints));
  const error = used > 10000 ? `Les sous-rubriques de « ${name} » feraient ${formatPercent(used)}. Réduisez d'abord les vôtres dans « Sous-rubriques »${diffs.some((d) => d.take) ? " ou choisissez « Garder le mien »" : ""}.`
    : final.length > 20 ? `« ${name} » aurait plus de 20 sous-rubriques.` : null;
  return { key, name, rubricId: entry?.id ?? null, rows, diffs, changed, final, error,
    restModelBasisPoints: Math.max(0, 10000 - sum(wanted.map((sub) => sub.basisPoints))),
    restSchoolBasisPoints: final.some((sub) => sub.mode === "fixed") ? null : Math.max(0, 10000 - used) };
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
 * choices : { feeTypes: {frais: type}, takeModel: {clé: vrai/faux}, kept: {clé: texte saisi} }.
 */
export function buildModelPlan({ template, previous = null, catalog, fees, choices = {} }) {
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const byName = new Map(catalog.map((entry) => [modelNameKey(entry.name), entry]));
  const groups = new Map();
  for (const fee of fees) {
    const typeId = proposedFeeTypeId(template, fee.label ?? fee.name, choices.feeTypes?.[fee.id] ?? fee.typeId);
    const mine = (fee.rubrics ?? []).map((rubric) => ({ ...rubric, name: byId.get(rubric.id)?.name ?? rubric.name }));
    const fixed = mine.some((rubric) => rubric.mode === "fixed");
    // Deux types aux mêmes pourcentages (et mêmes brouillons) partagent un seul tableau.
    const shares = (snapshot) => snapshot ? [...allocationsByName(snapshot, typeId)].map(([name, line]) => [name, line.basisPoints]).sort() : null;
    const key = JSON.stringify([shares(template), shares(previous), mine.map((r) => [r.id, r.mode, r.basisPoints ?? null, r.fixedMinor ?? null]).sort(), fixed ? fee.amountMinor : null]);
    if (!groups.has(key)) groups.set(key, { key, typeIds: new Set(), typeId, mine, amountMinor: fee.amountMinor, fees: [] });
    groups.get(key).typeIds.add(typeId);
    groups.get(key).fees.push(fee);
  }
  const diffs = new Map();
  const addDiff = (key, label, mine, modelBasisPoints, take) => {
    const known = diffs.get(key) ?? { key, label, values: [], modelBasisPoints: [], take };
    const text = mine.mode === "fixed" ? `montant fixe` : formatPercent(mine.basisPoints);
    if (!known.values.includes(text)) known.values.push(text);
    if (!known.modelBasisPoints.includes(modelBasisPoints)) known.modelBasisPoints.push(modelBasisPoints);
    known.take = known.take && take;
    diffs.set(key, known);
  };
  const result = [...groups.values()].map((group) => {
    const model = allocationsByName(template, group.typeId);
    const before = previous ? allocationsByName(previous, group.typeId) : new Map();
    const mine = new Map(group.mine.map((rubric) => [modelNameKey(rubric.name), rubric]));
    // Ordre du modèle, puis les rubriques que l'école garde.
    const keys = [...model.keys(), ...[...mine.keys()].filter((key) => !model.has(key))];
    const rows = keys.map((key) => {
      const wanted = model.get(key), own = mine.get(key), entry = byName.get(key);
      const name = own?.name ?? entry?.name ?? wanted.name;
      const fixedMinor = own?.mode === "fixed" ? own.fixedMinor : null;
      const mineBasisPoints = !own ? null : own.mode === "fixed" ? Math.ceil((own.fixedMinor * 10000) / group.amountMinor) : own.basisPoints;
      const base = { key, name, rubricId: own?.id ?? entry?.id ?? null, modelBasisPoints: wanted?.basisPoints ?? null, mineBasisPoints, editKey: null, editValue: null, invalid: false, fixedMinor: null };
      if (!wanted) {
        if (own.mode === "fixed") return { ...base, basisPoints: mineBasisPoints, fixedMinor, status: "kept" };
        const editKey = `${group.key}|${key}`;
        const editValue = choices.kept?.[editKey] ?? inputText(own.basisPoints);
        const typed = parsePercent(editValue);
        return { ...base, basisPoints: typed ?? 0, status: "kept", editKey, editValue, invalid: typed === null };
      }
      if (!own) return { ...base, basisPoints: wanted.basisPoints, status: entry ? "present" : "new" };
      if (own.mode === "percent" && own.basisPoints === wanted.basisPoints) return { ...base, basisPoints: own.basisPoints, status: "present" };
      const choiceKey = `r:${key}`;
      const untouched = own.mode === "percent" && before.get(key)?.basisPoints === own.basisPoints;
      const take = choices.takeModel?.[choiceKey] ?? untouched;
      addDiff(choiceKey, name, own, wanted.basisPoints, take);
      return take ? { ...base, basisPoints: wanted.basisPoints, status: "taken" }
        : { ...base, basisPoints: mineBasisPoints, fixedMinor, status: "choose" };
    });
    const totalBasisPoints = sum(rows.map((row) => row.basisPoints));
    const restBasisPoints = Math.max(0, 10000 - totalBasisPoints);
    const invalid = rows.find((row) => row.invalid);
    const error = invalid ? `Saisissez un pourcentage valide dans la case de ${invalid.name}.`
      : totalBasisPoints > 10000 ? overMessage(rows, totalBasisPoints) : null;
    return { key: group.key, typeId: group.typeId, typeLabel: modelFeeTypes(template).filter((type) => group.typeIds.has(type.id)).map((type) => type.label).join(", "),
      fees: group.fees, rows, error,
      restModelBasisPoints: Math.max(0, 10000 - sum([...model.values()].map((line) => line.basisPoints))),
      restSchoolBasisPoints: restBasisPoints, totalBasisPoints: totalBasisPoints + restBasisPoints };
  });

  // Rubriques concernées par le modèle : celles des frais préparés, et celles que l'école a déjà.
  const usedKeys = new Set(result.flatMap((group) => group.rows.filter((row) => row.modelBasisPoints !== null && row.basisPoints > 0).map((row) => row.key)));
  const newRubrics = [...usedKeys].filter((key) => !byName.has(key))
    .map((key) => ({ key, name: (template.rubrics ?? []).find((rubric) => modelNameKey(rubric.name) === key).name }));
  const subRubrics = (template.rubrics ?? []).flatMap((modelRubric) => {
    const key = modelNameKey(modelRubric.name), entry = byName.get(key);
    if (!entry && !usedKeys.has(key)) return [];
    const plan = planSubRubrics({ key, name: entry?.name ?? modelRubric.name, entry, modelRubric,
      previousRubric: previous?.rubrics?.find((rubric) => modelNameKey(rubric.name) === key), choices });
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

/** Résumé de la carte : « 3 rubriques et 1 sous-rubrique, en pourcentages, plus le Reste. » */
export function modelSummary(template) {
  const rubrics = template.rubrics?.length ?? 0, subs = sum((template.rubrics ?? []).map((rubric) => rubric.subRubrics?.length ?? 0));
  const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
  return `${plural(rubrics, "rubrique")}${subs ? ` et ${plural(subs, "sous-rubrique")}` : ""}, en pourcentages, plus le Reste.`;
}

/** Différences entre la version copiée et la version publiée, en phrases courtes. */
export function modelDifferences(previous, next) {
  const types = [...new Map([...modelFeeTypes(next), ...modelFeeTypes(previous)].map((type) => [modelNameKey(type.label), type.label])).values()];
  const typeOf = (template, label) => modelFeeTypes(template).find((type) => modelNameKey(type.label) === modelNameKey(label));
  const lines = [], changes = [];
  for (const label of types) {
    const before = typeOf(previous, label), after = typeOf(next, label);
    if (!after) { lines.push(`Type de frais retiré : ${label}`); continue; }
    if (!before) { lines.push(`Nouveau type de frais : ${label}`); continue; }
    const a = allocationsByName(previous, before.id), b = allocationsByName(next, after.id), own = [];
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const was = a.get(key)?.basisPoints, now = b.get(key)?.basisPoints;
      if (was === now) continue;
      if (was === undefined) own.push(`Nouvelle rubrique : ${b.get(key).name} (${formatPercent(now)})`);
      else if (now === undefined) own.push(`${a.get(key).name} : retirée du modèle`);
      else own.push(`${b.get(key).name} : ${formatPercent(was)} → ${formatPercent(now)}`);
    }
    const restBefore = 10000 - sum([...a.values()].map((line) => line.basisPoints)), restAfter = 10000 - sum([...b.values()].map((line) => line.basisPoints));
    if (restBefore !== restAfter) own.push(`Reste : ${formatPercent(restBefore)} → ${formatPercent(restAfter)}`);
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
      if (!was) lines.push(`Nouvelle sous-rubrique : ↳ ${sub.name} (${formatPercent(sub.basisPoints)} de ${rubric.name})`);
      else if (was.basisPoints !== sub.basisPoints) lines.push(`↳ ${sub.name} (${rubric.name}) : ${formatPercent(was.basisPoints)} → ${formatPercent(sub.basisPoints)}`);
    }
    for (const sub of before) if (!subs.some((item) => modelNameKey(item.name) === modelNameKey(sub.name))) lines.push(`↳ ${sub.name} (${rubric.name}) : retirée du modèle`);
  }
  return lines;
}

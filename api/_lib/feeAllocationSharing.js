/** Lot « Deux onglets et partage des rubriques » (décision du propriétaire, 17/11, maquette validée le 19/11).
 *
 * - L'Administrateur partage une rubrique de l'année (« Afficher ») avec tout le personnel ou des personnes choisies,
 *   parmi les Directeurs de discipline et des études, Secrétaires et Enseignants qui ont un espace Acadéa.
 * - « Tout le personnel » vaut aussi pour le personnel ajouté plus tard (rôle et espace Acadéa).
 * - Retrait : à une personne ou à tout le personnel, pour tout le drawer ou des rubriques au choix.
 * - Le personnel ne reçoit QUE les rubriques partagées avec lui : lignes du registre réduites à ces rubriques,
 *   sans élève, sans cas social, sans autre rubrique, sans configuration. Lecture seule.
 * Un seul document par école et par année : `feeAllocationShares/{école__année}` (fermé aux applications). */
import { createHash } from "node:crypto";
import { FeeAllocationError } from "./feeAllocationMath.js";
import { readFeeAllocationScope, readFeeAllocationYear } from "./feeAllocationPhase1.js";
import { buildAllocationWorkspace, readAllocationToken } from "./feeAllocationPhase2.js";
import { readRubricCatalog } from "./feeAllocationRubrics.js";

export const sharingActions = new Set(["get-shares", "set-rubric-share", "revoke-share", "get-my-shares", "get-shared-workspace", "get-shared-revision"]);
export const SHARE_ROLES = ["discipline_director", "study_director", "secretary", "teacher", "pedagogical_advisor", "orientation_advisor"];
const fail = (status, code, message) => { throw new FeeAllocationError(status, code, message); };
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const active = (p) => p && p.active !== false && !["inactive", "disabled", "suspended", "deleted", "deleting"].includes(p.status);
const isAdmin = (role) => role === "school_admin" || role === "admin";
export const sharesId = (schoolId, yearId) => `${schoolId}__${yearId}`;
const allowed = (body, keys) => { if (Object.keys(body).some((k) => !keys.includes(k))) fail(400, "invalid-argument", "Champs de partage non autorisés."); };

const matches = (rule, uid) => rule && (rule.all === true ? !(rule.exceptUserIds ?? []).includes(uid) : (rule.userIds ?? []).includes(uid));
/** Rubriques partagées avec une personne donnée (identifiant et rôle déjà vérifiés). */
export function sharedRubricIds(shares, uid) {
  return Object.entries(shares?.rubrics ?? {}).filter(([, rule]) => matches(rule, uid)).map(([rubricId]) => rubricId).sort();
}
/** Lot « Arbre complet » : une ligne partagée seule — « rubrique:sous-rubrique » ou « rubrique:sous-rubrique:sous-sous-rubrique ». */
const LINE_KEY = /^[a-f0-9]{32}:[a-f0-9]{16}(?::[a-f0-9]{16})?$/;
export const isShareLineKey = (value) => typeof value === "string" && LINE_KEY.test(value);
export function sharedLineKeys(shares, uid) {
  return Object.entries(shares?.lines ?? {}).filter(([key, rule]) => isShareLineKey(key) && matches(rule, uid)).map(([key]) => key).sort();
}

/** Ligne partagée seule : elle devient une « rubrique » à part dans ce que reçoit la personne, avec SES seuls montants
 * (solde, mouvements, prévu) et, pour une sous-rubrique, ses sous-sous-rubriques. Rien de la rubrique ni des lignes sœurs. */
function sharedLine(workspace, key) {
  const [rubricId, subId, childId] = key.split(":");
  const balance = workspace.ledger?.balances.find((b) => b.rubricId === rubricId);
  const sub = balance?.subView?.find((line) => line.id === subId && line.id !== "UNALLOCATED");
  const line = childId ? sub?.children?.find((child) => child.id === childId && child.id !== "UNALLOCATED") : sub;
  if (!line) return null;
  const rubricName = workspace.rubricCatalog?.find((r) => r.id === rubricId)?.name ?? workspace.ledger.rubrics.find((r) => r.id === rubricId)?.name ?? "Rubrique";
  const name = `${rubricName} ↳ ${sub.name}${childId ? ` ↳↳ ${line.name}` : ""}`;
  const children = !childId && sub.children?.length ? sub.children : null;
  const amountOf = (subLine) => childId ? (subLine.children ?? []).filter((c) => c.childId === childId).reduce((n, c) => n + c.amountMinor, 0) : subLine.amountMinor;
  const own = (m) => (Array.isArray(m.subLines) ? m.subLines : []).filter((l) => l.rubricId === rubricId && l.subRubricId === subId);
  return {
    key, rubricId, name,
    rubric: { id: key, name },
    balance: { rubricId: key, currency: balance.currency, openingMinor: line.openingMinor ?? 0, receivedMinor: line.receivedMinor, spentMinor: line.spentMinor, reservedMinor: 0,
      availableMinor: line.availableMinor, ...(children ? { subView: children } : {}) },
    movement: (m) => {
      // Ouverture : la part de la ligne (calculée par le serveur), jamais celle de la rubrique.
      if (m.sourceType === "opening") return m.lines.some((l) => l.rubricId === rubricId) ? { line: { rubricId: key, amountMinor: line.openingMinor ?? 0 }, subLines: [] } : null;
      const parts = own(m);
      if (!parts.length) return null;
      const amountMinor = m.sourceType === "transfer" ? 0 : parts.reduce((n, l) => n + amountOf(l), 0);
      const subLines = children ? parts.flatMap((l) => (l.children ?? []).map((c) => ({ rubricId: key, subRubricId: c.childId, amountMinor: c.amountMinor }))) : [];
      return { line: { rubricId: key, amountMinor }, subLines };
    },
    // Prévu de la ligne, par frais et classe (calculé par le serveur pour la sous-rubrique ou la sous-sous-rubrique).
    forecast: (rows) => rows.filter((r) => r.rubricId === rubricId && !r.arrearsYearName).flatMap((r) => {
      const amountMinor = (line.plannedMinor ?? []).filter((d) => d.feeTypeId === r.feeTypeId && d.classKey === (r.classOptionKey || r.className) && d.table === (r.table ?? 1)).reduce((n, d) => n + d.amountMinor, 0);
      return amountMinor ? [{ feeTypeId: r.feeTypeId, className: r.className, classOptionKey: r.classOptionKey ?? null, table: 1, rubricId: key, rubricName: name, amountMinor,
        studentsCount: r.studentsCount, rubricShare: 0, tariffMinor: r.tariffMinor, rubricMode: null, basisPoints: null }] : [];
    }),
  };
}

/** Garde seulement ce que la personne a le droit de voir : rubriques partagées (et lignes partagées seules), sans élève ni cas social. */
export function filterWorkspaceForStaff(workspace, rubricIds, lineKeys = []) {
  const keep = new Set(rubricIds);
  // Une ligne dont la rubrique entière est déjà partagée n'est pas reprise une seconde fois.
  const lines = [...new Set(lineKeys)].filter((key) => isShareLineKey(key) && !keep.has(key.split(":")[0])).map((key) => sharedLine(workspace, key)).filter(Boolean);
  const ledger = workspace.ledger ? {
    ...workspace.ledger,
    rubrics: [...workspace.ledger.rubrics.filter((r) => keep.has(r.id)), ...lines.map((line) => line.rubric)],
    balances: [...workspace.ledger.balances.filter((b) => keep.has(b.rubricId)), ...lines.map((line) => line.balance)],
    movements: workspace.ledger.movements.map((m) => {
      const extra = lines.map((line) => line.movement(m)).filter(Boolean);
      const lineRows = [...m.lines.filter((l) => keep.has(l.rubricId)), ...extra.map((item) => item.line)];
      const subLines = [...(Array.isArray(m.subLines) ? m.subLines.filter((l) => keep.has(l.rubricId)) : []), ...extra.flatMap((item) => item.subLines)];
      return { id: m.id, sourceType: m.sourceType, type: m.type, amountMinor: lineRows.reduce((n, l) => n + l.amountMinor, 0), lines: lineRows,
        feeTypeId: m.feeTypeId ?? null, className: m.className ?? null, classOptionKey: m.classOptionKey ?? null,
        originSchoolYearId: m.originSchoolYearId, postedAt: m.postedAt,
        // F2 : parts des sous-rubriques des seules rubriques partagées.
        ...(subLines.length ? { subLines } : {}) };
    }).filter((m) => m.lines.length > 0),
  } : workspace.ledger;
  return {
    school: workspace.school, year: workspace.year, currency: workspace.currency, canConfigure: false, operational: false, pendingAllocations: 0,
    fees: workspace.fees,
    // Aucune configuration (rubriques, pourcentages, versions) : seulement ce qu'il faut pour filtrer par frais et classe.
    configs: workspace.configs.map((c) => ({ id: c.id, schoolId: c.schoolId, schoolYearId: c.schoolYearId, feeTypeId: c.feeTypeId,
      className: c.className, ...(c.classOptionKey ? { classOptionKey: c.classOptionKey } : {}), currency: c.currency, draftRevision: c.draftRevision ?? 0 })),
    // Le personnel ne voit jamais le nombre de cas sociaux.
    ...(workspace.forecast ? { forecast: { ...workspace.forecast, socialStudentCount: undefined, rows: [...workspace.forecast.rows.filter((r) => keep.has(r.rubricId))
      .map(({ socialVersionId: _s, ...row }) => ({ ...row, table: 1 })), ...lines.flatMap((line) => line.forecast(workspace.forecast.rows))] } } : {}),
    ...(workspace.rubricCatalog ? { rubricCatalog: [...workspace.rubricCatalog.filter((r) => keep.has(r.id)), ...lines.map((line) => ({ id: line.key, name: line.name, hidden: false }))] } : {}),
    ledger,
    sharedRubricIds: [...keep],
    ...(lines.length ? { sharedLineKeys: lines.map((line) => line.key) } : {}),
  };
}

async function readStaffProfile(db, caller) {
  if (!caller?.uid || !SHARE_ROLES.includes(caller.role) || !id(caller.schoolId)) fail(403, "permission-denied", "Répartition non partagée avec ce compte.");
  const [profileSnap, schoolSnap] = await Promise.all([db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${caller.schoolId}`).get()]);
  const profile = profileSnap.data(), school = schoolSnap.data();
  if (!active(profile) || profile.role !== caller.role || profile.schoolId !== caller.schoolId || !active(school) || school.status === "suspended") fail(403, "permission-denied", "Compte non autorisé.");
  return { school, schoolId: caller.schoolId };
}

async function eligibleStaff(db, schoolId) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).where("role", "in", SHARE_ROLES).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter(active)
    .map((u) => ({ id: u.id, name: String(u.name ?? [u.prenom, u.nom].filter(Boolean).join(" ") ?? "").slice(0, 120) || "Personnel", role: u.role, ...(u.role === "study_director" ? { studyFunction: typeof u.studyFunction === "string" ? u.studyFunction : "" } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export async function manageFeeAllocationSharing({ db, caller, body, now = new Date().toISOString() }) {
  if (!sharingActions.has(body.action)) fail(400, "invalid-argument", "Action de partage inconnue.");
  // ----- Personnel : ses propres rubriques, en lecture seule.
  if (["get-my-shares", "get-shared-workspace", "get-shared-revision"].includes(body.action)) {
    allowed(body, ["action", "schoolId", "ledgerPage", "ledgerFingerprint", "ledgerCursor", "fresh"]);
    const { school, schoolId } = await readStaffProfile(db, caller);
    if (body.schoolId !== undefined && body.schoolId !== schoolId) fail(403, "permission-denied", "École hors périmètre.");
    const { yearId } = await readFeeAllocationYear(db, schoolId, school, undefined, false);
    const sharesSnap = await db.doc(`feeAllocationShares/${sharesId(schoolId, yearId)}`).get();
    const rubricIds = sharedRubricIds(sharesSnap.data(), caller.uid), lineKeys = sharedLineKeys(sharesSnap.data(), caller.uid);
    // Le drawer s'affiche pour une rubrique ou une seule ligne partagée ; « rubricIds » reste la liste des rubriques entières.
    if (body.action === "get-my-shares") return { operational: false, schoolId, rubricIds, ...(lineKeys.length ? { lineKeys } : {}) };
    if (!rubricIds.length && !lineKeys.length) fail(403, "permission-denied", "Aucune rubrique n'est partagée avec ce compte.");
    if (body.action === "get-shared-revision") return readAllocationToken({ db, school, schoolId, extra: ["partage", rubricIds, ...(lineKeys.length ? [lineKeys] : []), sharesSnap.data()?.revision ?? null] });
    if (body.fresh !== undefined && body.fresh !== true) fail(400, "invalid-argument", "Option de relecture invalide.");
    const workspace = await buildAllocationWorkspace({ db, caller, school, schoolId, body, retryPending: false });
    return filterWorkspaceForStaff(workspace, rubricIds, lineKeys);
  }
  // ----- Administrateur : liste, partage et retrait.
  const { school, schoolId } = await readFeeAllocationScope(db, caller, body.schoolId ?? caller.schoolId);
  if (!isAdmin(caller.role) || caller.schoolId !== schoolId) fail(403, "permission-denied", "Seul l'Administrateur partage la répartition.");
  const { yearId } = await readFeeAllocationYear(db, schoolId, school, undefined, false);
  const ref = db.doc(`feeAllocationShares/${sharesId(schoolId, yearId)}`);
  if (body.action === "get-shares") {
    allowed(body, ["action", "schoolId"]);
    const [snap, staff] = await Promise.all([ref.get(), eligibleStaff(db, schoolId)]);
    return { operational: false, schoolId, schoolYearId: yearId, revision: snap.data()?.revision ?? null, rubrics: snap.data()?.rubrics ?? {}, ...(snap.data()?.lines ? { lines: snap.data().lines } : {}), staff };
  }
  allowed(body, ["action", "schoolId", "requestId", "expectedRevision", "rubricId", "rubricIds", "all", "userIds", "target", "line", "lineKeys", "targets"]);
  if (!id(body.requestId) || body.requestId.length < 12 || !(body.expectedRevision === null || typeof body.expectedRevision === "string")) fail(400, "invalid-argument", "Demande de partage invalide.");
  const fingerprint = hash(body);
  const receiptRef = db.doc(`feeAllocationRequests/share_${hash([caller.uid, schoolId, body.requestId])}`);
  return db.runTransaction(async (tx) => {
    const [receipt, snap, profile] = await Promise.all([tx.get(receiptRef), tx.get(ref), tx.get(db.doc(`users/${caller.uid}`))]);
    if (!active(profile.data()) || !isAdmin(profile.data()?.role) || profile.data()?.schoolId !== schoolId) fail(403, "permission-denied", "Compte non autorisé.");
    if (receipt.exists) {
      if (receipt.data().fingerprint !== fingerprint) fail(409, "conflict", "Cette demande a déjà un autre contenu.");
      return { ...receipt.data().result, idempotent: true };
    }
    const current = snap.data() ?? { schoolId, schoolYearId: yearId, rubrics: {} };
    if ((current.revision ?? null) !== body.expectedRevision) fail(409, "conflict", "Le partage a changé. Actualisez avant de recommencer.");
    const staffSnap = await tx.get(db.collection("users").where("schoolId", "==", schoolId).where("role", "in", SHARE_ROLES));
    const staffIds = new Set(staffSnap.docs.filter((d) => active(d.data())).map((d) => d.id));
    const catalog = await readRubricCatalog(db, schoolId, yearId, tx);
    const rubricExists = (rid) => catalog.rubrics.some((r) => r.id === rid);
    const rubrics = structuredClone(current.rubrics ?? {});
    const lines = structuredClone(current.lines ?? {});
    // Lot « Arbre complet » : la ligne doit exister dans les sous-rubriques (ou sous-sous-rubriques) de la rubrique.
    const lineExists = (key) => {
      if (!isShareLineKey(key)) return false;
      const [rubricId, subId, childId] = key.split(":");
      const sub = (catalog.rubrics.find((r) => r.id === rubricId)?.subRubrics ?? []).find((item) => item.id === subId);
      return !!sub && (!childId || (sub.children ?? []).some((child) => child.id === childId));
    };
    if (body.action === "set-rubric-share") {
      // Petit lot 1.53.4 : plusieurs rubriques, sous-rubriques et sous-sous-rubriques cochées à la fois (`targets`),
      // toutes vérifiées puis enregistrées dans la même transaction, avec le même choix de personnes.
      if (body.targets !== undefined && (!Array.isArray(body.targets) || !body.targets.length || body.targets.length > 300)) fail(400, "invalid-argument", "Lignes à partager invalides.");
      const targets = body.targets ?? [{ rubricId: body.rubricId, ...(body.line !== undefined ? { line: body.line } : {}) }];
      if (typeof body.all !== "boolean") fail(400, "invalid-argument", "Rubrique ou choix invalide.");
      for (const item of targets) {
        if (!item || typeof item !== "object" || !id(item.rubricId) || !rubricExists(item.rubricId)) fail(400, "invalid-argument", "Rubrique ou choix invalide.");
        if (item.line !== undefined && (!lineExists(item.line) || item.line.split(":")[0] !== item.rubricId)) fail(400, "invalid-argument", "Ligne de la rubrique invalide.");
      }
      const userIds = [...new Set(Array.isArray(body.userIds) ? body.userIds : [])];
      if (userIds.length > 500 || userIds.some((u) => !id(u) || !staffIds.has(u))) fail(400, "invalid-argument", "Choisissez seulement du personnel qui a un espace Acadéa.");
      for (const item of targets) {
        const target = item.line === undefined ? rubrics : lines, key = item.line ?? item.rubricId;
        if (body.all) target[key] = { all: true, userIds: [], exceptUserIds: [] };
        else if (userIds.length) target[key] = { all: false, userIds: [...userIds].sort(), exceptUserIds: [] };
        else delete target[key];
      }
    } else {
      // Retrait : `target` = "all" (tout le personnel) ou un identifiant ; `rubricIds` = null pour tout le drawer.
      const target = body.target;
      if (!(target === "all" || (id(target) && staffIds.has(target)))) fail(400, "invalid-argument", "Personne invalide.");
      const list = body.rubricIds === null ? Object.keys(rubrics) : Array.isArray(body.rubricIds) ? body.rubricIds : fail(400, "invalid-argument", "Rubriques invalides.");
      // Lignes partagées seules : toutes avec « tout le drawer », sinon celles choisies (aucune si non précisé).
      const lineList = body.rubricIds === null ? Object.keys(lines) : body.lineKeys === undefined ? [] : Array.isArray(body.lineKeys) && body.lineKeys.every((key) => typeof key === "string") ? body.lineKeys : fail(400, "invalid-argument", "Lignes invalides.");
      const revoke = (map, key) => {
        const rule = map[key];
        if (!rule) return;
        if (target === "all") { delete map[key]; return; }
        if (rule.all) rule.exceptUserIds = [...new Set([...(rule.exceptUserIds ?? []), target])].sort();
        else { rule.userIds = (rule.userIds ?? []).filter((u) => u !== target); if (!rule.userIds.length) delete map[key]; }
      };
      for (const rid of list) revoke(rubrics, rid);
      for (const key of lineList) revoke(lines, key);
    }
    const revision = hash([fingerprint, now]);
    const next = { schoolId, schoolYearId: yearId, rubrics, ...(Object.keys(lines).length || current.lines ? { lines } : {}), revision, updatedAt: now, updatedBy: caller.uid };
    tx.set(ref, next);
    const result = { operational: false, schoolId, schoolYearId: yearId, revision, rubrics, ...(next.lines ? { lines } : {}) };
    tx.create(receiptRef, { schoolId, schoolYearId: yearId, userId: caller.uid, fingerprint, result, createdAt: now });
    return { ...result, idempotent: false };
  });
}

import { randomUUID } from "node:crypto";
import { GradingApiError } from "./teacherGrading.js";
import { SCHOOL_SECTIONS, canManageSections, resolveSectionAuthority } from "./sectionAuthority.js";
import { SECTION_MANAGERS_COLLECTION, toAuthorityManagers } from "./sectionSettingsManagers.js";

// Heures réservées (14/12/2026) : heures fixes sans cours, pour toute l'école ou une section.
// Un seul document par école et par année, fermé au navigateur : tout passe par ce fichier.
// - Directeur des études et Préfet : chacun selon ses sections (règle unique des sections).
// - Une section ne voit ni ne change les blocages d'une autre ; ceux de toute l'école sont vus par
//   tous (ils s'appliquent à eux) mais changés seulement par un compte qui couvre toute l'école.
export const BLOCKS_COLLECTION = "timetableBlocks";
export const HOUR_BLOCK_ACTIONS = new Set(["hour-blocks-list", "hour-blocks-save", "hour-blocks-remove", "hour-blocks-placement-save"]);
// Place des heures libres (15/12/2026) : une préférence pour toute l'école, modifiable par section, dans le même document.
const PLACEMENTS = new Set(["start", "middle", "end", "auto"]);
const MAX_BLOCKS = 60;
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const VACATIONS = new Set(["morning", "afternoon"]);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const fail = (status, code, message) => { throw new GradingApiError(status, code, message); };
const validId = (value) => typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("/");

export const blocksDocumentPath = (schoolId, schoolYearId) => `${BLOCKS_COLLECTION}/${schoolId}__${schoolYearId}`;

/** Blocages d'un document, seulement s'il est bien de cette école et de cette année. */
export function storedBlocks(snapshot, schoolId, schoolYearId) {
  const data = snapshot?.exists ? snapshot.data() : undefined;
  return data?.schoolId === schoolId && data?.schoolYearId === schoolYearId && Array.isArray(data.blocks) ? data.blocks : [];
}

/** Choix enregistré, nettoyé : une valeur inconnue redevient « Laisser Acadéa choisir ». */
export function storedPlacement(snapshot, schoolId, schoolYearId) {
  const data = snapshot?.exists ? snapshot.data() : undefined;
  const raw = data?.schoolId === schoolId && data?.schoolYearId === schoolYearId ? data.freeHourPlacement : undefined;
  const sections = Object.fromEntries(Object.entries(raw?.sections && typeof raw.sections === "object" ? raw.sections : {})
    .filter(([section, value]) => SCHOOL_SECTIONS.includes(section) && PLACEMENTS.has(value)));
  return { school: PLACEMENTS.has(raw?.school) ? raw.school : "auto", sections, ...(typeof raw?.updatedAt === "string" ? { updatedAt: raw.updatedAt } : {}) };
}

/** Ce que le compte voit : le choix de l'école et celui de ses sections seulement ; et ce qu'il peut changer. */
function visiblePlacement(placement, authority, ownSections) {
  const sections = Object.fromEntries(Object.entries(placement.sections).filter(([section]) => authority.wholeSchool || ownSections.includes(section)));
  return { school: placement.school, sections, ...(placement.updatedAt ? { updatedAt: placement.updatedAt } : {}),
    canManageSchool: canManageSections(authority, []),
    manageableSections: authority.schoolSections.filter((section) => (authority.wholeSchool || ownSections.includes(section)) && canManageSections(authority, [section])) };
}

function visibleBlocks(blocks, authority, ownSections) {
  return blocks
    .filter((block) => authority.wholeSchool || !block.section || ownSections.includes(block.section))
    .map((block) => ({ ...block, canManage: canManageSections(authority, block.section ? [block.section] : []) }))
    .sort((left, right) => (left.section ?? "").localeCompare(right.section ?? "") || left.label.localeCompare(right.label, "fr"));
}

function parseBlock(input, schoolSections) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(400, "invalid-argument", "Heure réservée invalide.");
  const label = typeof input.label === "string" ? input.label.trim().replace(/\s+/g, " ") : "";
  if (!label || label.length > 60) fail(400, "invalid-argument", "Donnez un nom court à cette heure réservée (60 lettres au plus).");
  const section = input.section === undefined || input.section === null || input.section === "" ? undefined : input.section;
  if (section !== undefined && (!SCHOOL_SECTIONS.includes(section) || !schoolSections.includes(section))) fail(400, "invalid-argument", "Section inconnue dans cette école.");
  const vacation = input.vacation === undefined || input.vacation === null || input.vacation === "" ? undefined : input.vacation;
  if (vacation !== undefined && !VACATIONS.has(vacation)) fail(400, "invalid-argument", "Vacation invalide.");
  if (!Array.isArray(input.days) || !input.days.length || input.days.some((day) => !DAYS.includes(day))) fail(400, "invalid-argument", "Choisissez au moins un jour.");
  if (!Array.isArray(input.ranges) || !input.ranges.length || input.ranges.length > 20
    || input.ranges.some((range) => !TIME.test(range?.startTime ?? "") || !TIME.test(range?.endTime ?? "") || range.startTime >= range.endTime)) fail(400, "invalid-argument", "Choisissez au moins une heure.");
  const ranges = [...new Map(input.ranges.map(({ startTime, endTime }) => [`${startTime}-${endTime}`, { startTime, endTime }])).values()]
    .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
  return { label, days: DAYS.filter((day) => input.days.includes(day)), ranges, ...(section ? { section } : {}), ...(vacation ? { vacation } : {}) };
}

export async function executeTimetableBlocks({ db, caller, body }) {
  const { action, schoolId, schoolYearId } = body;
  if (!HOUR_BLOCK_ACTIONS.has(action) || ![schoolId, schoolYearId].every(validId)) fail(400, "invalid-argument", "Demande d’heures réservées invalide.");
  if (caller.role !== "study_director" || caller.schoolId !== schoolId) fail(403, "permission-denied", "Périmètre pédagogique non autorisé.");
  return db.runTransaction(async (tx) => {
    const blocksRef = db.doc(blocksDocumentPath(schoolId, schoolYearId));
    const [actorSnap, schoolSnap, yearSnap, managersSnap, blocksSnap] = await Promise.all([
      tx.get(db.doc(`users/${caller.uid}`)), tx.get(db.doc(`schools/${schoolId}`)), tx.get(db.doc(`schoolYears/${schoolYearId}`)),
      tx.get(db.doc(`${SECTION_MANAGERS_COLLECTION}/${schoolId}`)), tx.get(blocksRef),
    ]);
    const actor = actorSnap.data(), school = schoolSnap.data(), year = yearSnap.data();
    if (!actor || actor.role !== "study_director" || actor.schoolId !== schoolId || actor.active === false || actor.status === "inactive"
      || !school || ["suspended", "inactive", "deleting"].includes(school.status)
      || !year || year.schoolId !== schoolId) fail(403, "permission-denied", "Compte, école ou année scolaire indisponible.");
    const managersData = managersSnap?.exists ? managersSnap.data() : undefined;
    const profile = { ...actor, id: caller.uid, uid: caller.uid };
    const authority = resolveSectionAuthority(profile, school, { sectionSettingsManagers: toAuthorityManagers(managersData?.schoolId === schoolId ? managersData.managers : undefined) });
    // Ce que le compte VOIT suit ses sections, même si l'une d'elles est réglée par un responsable désigné.
    const ownSections = resolveSectionAuthority(profile, school).sections;
    const blocks = storedBlocks(blocksSnap, schoolId, schoolYearId), placement = storedPlacement(blocksSnap, schoolId, schoolYearId);
    const answer = (rows, place = placement) => ({ ok: true, blocks: visibleBlocks(rows, authority, ownSections), placement: visiblePlacement(place, authority, ownSections) });
    if (action === "hour-blocks-list") return answer(blocks);

    if (year.status !== "active") fail(403, "permission-denied", "L’année scolaire doit être active dans cet établissement.");
    const requireAuthority = (section, wholeSchoolMessage = "Les heures réservées de toute l’école sont changées seulement par un compte qui couvre toute l’école.") => {
      if (!canManageSections(authority, section ? [section] : [])) {
        fail(403, "permission-denied", section ? "Cette section est hors de votre périmètre." : wholeSchoolMessage);
      }
    };
    const now = new Date().toISOString();
    // Le choix déjà enregistré est réécrit tel quel quand seules les heures réservées changent.
    const storedChoice = blocksSnap?.exists && blocksSnap.data()?.schoolId === schoolId ? blocksSnap.data().freeHourPlacement : undefined;
    const write = (nextBlocks, nextPlacement) => tx.set(blocksRef, { schoolId, schoolYearId, blocks: nextBlocks, ...(nextPlacement ? { freeHourPlacement: nextPlacement } : {}), updatedAt: now, updatedBy: caller.uid });
    if (action === "hour-blocks-placement-save") {
      const section = body.section === undefined || body.section === null || body.section === "" ? undefined : body.section;
      if (section !== undefined && (!SCHOOL_SECTIONS.includes(section) || !authority.schoolSections.includes(section))) fail(400, "invalid-argument", "Section inconnue dans cette école.");
      // « school » : la section reprend le choix de l'école.
      if (!(PLACEMENTS.has(body.placement) || (section && body.placement === "school"))) fail(400, "invalid-argument", "Choix de place invalide.");
      if (section && !ownSections.includes(section) && !authority.wholeSchool) fail(403, "permission-denied", "Cette section est hors de votre périmètre.");
      requireAuthority(section, "La place des heures libres de toute l’école est réservée à un compte qui couvre toute l’école.");
      if ((placement.updatedAt ?? null) !== (body.expectedUpdatedAt ?? null)) fail(409, "schedule-conflict", "La place des heures libres a été changée entre-temps. Regardez le nouveau choix puis recommencez.");
      const sections = { ...placement.sections };
      if (section) { if (body.placement === "school") delete sections[section]; else sections[section] = body.placement; }
      const next = { school: section ? placement.school : body.placement, sections, updatedAt: now, updatedBy: caller.uid };
      write(blocks, next);
      return answer(blocks, next);
    }
    const blockId = action === "hour-blocks-remove" ? body.blockId : body.block?.id;
    const previous = blockId ? blocks.find((item) => item.id === blockId) : undefined;
    // Un blocage d'une autre section n'est jamais révélé : même réponse que s'il n'existait pas.
    if (blockId && (!previous || !visibleBlocks([previous], authority, ownSections).length)) fail(404, "not-found", "Cette heure réservée n’existe plus.");
    if (previous) {
      requireAuthority(previous.section);
      if (previous.updatedAt !== body.expectedUpdatedAt) fail(409, "schedule-conflict", "Cette heure réservée a été changée entre-temps. Regardez la nouvelle valeur puis recommencez.");
    } else if (action === "hour-blocks-remove") fail(400, "invalid-argument", "Heure réservée invalide.");

    let next = blocks.filter((item) => item.id !== previous?.id);
    if (action === "hour-blocks-save") {
      const parsed = parseBlock(body.block, authority.schoolSections);
      requireAuthority(parsed.section);
      next = [...next, { id: previous?.id ?? randomUUID(), ...parsed, updatedAt: now, updatedBy: caller.uid }];
      if (next.length > MAX_BLOCKS) fail(409, "failed-precondition", `Il y a déjà ${MAX_BLOCKS} heures réservées. Retirez-en une avant d’en ajouter.`);
    }
    write(next, storedChoice && typeof storedChoice === "object" ? storedChoice : undefined);
    return answer(next);
  }, { maxAttempts: 3 });
}

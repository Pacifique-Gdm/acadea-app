// Acadéa-Sync, étapes 4 et 5 (17/12/2026, format repris le 18/12/2026) : réception des passages du
// terminal d'empreintes, clés des terminaux et numéros simples des élèves et enseignants.
//
// Ce que le programme de l'école (Acadéa Sync) envoie, et rien d'autre :
//   en-tête  x-acadea-terminal-key : la clé du terminal (gardée sur l'appareil de l'école) ;
//   en-tête  x-acadea-sync-version (facultatif, 23/12/2026) : la version d'Acadéa Sync, par exemple « 1.4.2 » ;
//   corps    { terminalSerial, passages: [ un passage = l'objet toAcadeaJson() d'Acadéa Sync ] }.
// Jamais d'empreinte, de photo ni de nom : tout autre champ fait refuser l'envoi entier.
// Le serveur ne garde que l'empreinte numérique (sha256) de la clé, dans « biometricTerminalKeys »,
// collection fermée à tous les écrans (règle générale « tout refuser » de firestore.rules).
// L'école vient TOUJOURS de la fiche du terminal reconnu par sa clé, jamais de l'envoi.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { firstSyncOf, readAttendanceConnection, sureTime } from "./attendanceConnection.js";
import { TERMINAL_COVERAGE, coverageOf, readCoverageHeaders, recordTerminalCoverage } from "./terminalCoverage.js";
import { pickLateLimit } from "./attendanceLimits.js";
import { pauseOn, schoolPauseOn, schoolToday } from "./leaveRules.js";
import { readPauses } from "./schoolLeave.js";
import { loadPresenceContext, readPeriodsOn, staffPassageRows, studentAfterClasses, studentShift, staffPresence, terminalNotice } from "./presenceDay.js";
import { readClassHours, schoolClosedPeriods, schoolOpenBetween } from "./schoolClosed.js";
import { sendTerminalDepartures } from "./departureNotices.js";
import { runPresenceRound } from "./presenceRound.js";
import { sendLateNotices } from "./studentPresence.js";
import { getClassSection, studyClassSection } from "./timetableValidationBundle.js";
import { getSchoolSections, normalizeSchoolSection, resolveSectionAuthority, userSectionIds } from "./sectionAuthority.js";

export const TERMINAL_KEY_HEADER = "x-acadea-terminal-key";
/** Version d'Acadéa Sync (oui de Pacifique, 23/12/2026) : en-tête facultatif, ignoré par les anciens serveurs. */
export const SYNC_VERSION_HEADER = "x-acadea-sync-version";

/**
 * Version d'Acadéa Sync nettoyée : 1 à 32 caractères, lettres, chiffres, points et tirets seulement
 * (« 1.4.2 », « 2.0.0-beta.1 »). Toute autre valeur (vide, trop longue, signes, liste) → null : la version
 * n'est pas gardée, mais l'envoi des passages est accepté comme avant.
 */
export function cleanSyncVersion(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9.-]{1,32}$/.test(text) ? text : null;
}
/** Acadéa Sync ne peut pas se fier à l'horloge du terminal : passage gardé « à vérifier », sans jour ni heure proposés. */
export const CLOCK_UNRELIABLE = "clock-unreliable";
export const DEFAULT_SCHOOL_TIME_ZONE = "Africa/Kinshasa";
/** Écart d'horloge à partir duquel un passage n'est plus compté tout seul (2 minutes). */
export const CLOCK_REVIEW_SECONDS = 120;
/** Taille maximum d'un paquet : 100 passages (les 68 passages en attente passent en un seul envoi). */
export const MAX_PASSAGES_PER_SYNC = 100;
/** Au-delà de ce temps de travail, le serveur s'arrête proprement et dit quels passages n'ont pas été traités. */
export const SYNC_TIME_BUDGET_MS = 20_000;
/** Limite de demandes par terminal : 30 envois par minute. */
export const TERMINAL_RATE_LIMIT = Object.freeze({ limit: 30, windowMs: 60_000 });
/** Avant la vérification de la clé : 60 essais par minute pour un même numéro de série. */
export const SERIAL_RATE_LIMIT = Object.freeze({ limit: 60, windowMs: 60_000 });
/** Réglage du Super admin, terminal par terminal (décision de Pacifique du 17/12/2026). */
export const VERIFICATION_RULES = Object.freeze(["card_or_fingerprint", "card_and_fingerprint"]);
export const DEFAULT_VERIFICATION_RULE = "card_or_fingerprint";

const TOP_LEVEL_FIELDS = new Set(["terminalSerial", "passages"]);
const REQUIRED_PASSAGE_FIELDS = ["idempotencyKey", "terminalSerial", "employeeNo", "eventTime", "eventTimeUtc", "terminalTime", "verification", "clockDriftSeconds"];
const OPTIONAL_PASSAGE_FIELDS = ["schoolTimeZone", "terminalOffset", "eventNo", "terminalVerifyMode", "flags", "readAtUtc"];
const PASSAGE_FIELDS = new Set([...REQUIRED_PASSAGE_FIELDS, ...OPTIONAL_PASSAGE_FIELDS]);
const VERIFICATIONS = new Set(["fingerprint", "card", "card_and_fingerprint", "combination"]);
const SCHOOL_DAYS = { 1: "monday", 2: "tuesday", 3: "wednesday", 4: "thursday", 5: "friday", 6: "saturday" };
const ALL_SCHOOL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export class BiometricSyncError extends Error {
  constructor(statusCode, code, message) { super(message); this.statusCode = statusCode; this.code = code; }
}
const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
const KEY_REFUSED = "Clé du terminal refusée.";

const safeId = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
export const hashTerminalKey = (key) => createHash("sha256").update(String(key)).digest("hex");
export const generateTerminalKey = () => `acs_${randomBytes(32).toString("base64url")}`;
/** Heure exacte du passage telle que le terminal l'a gardée (« 2026-12-14T07:25:00 »), sans étiquette de fuseau. */
export const terminalWallTime = (terminalTime) => String(terminalTime).slice(0, 19);
/**
 * Identifiant du passage = terminal + numéro de la personne + heure exacte (à la seconde).
 * Pas le numéro d'événement : après une remise à zéro du terminal, ses numéros repartent de 1,
 * et un nouveau passage ne doit jamais être pris pour un ancien.
 */
export const passageId = (terminalId, personNumber, terminalTime) => `bp__${safeId(terminalId)}__${createHash("sha256").update(`${personNumber}|${terminalWallTime(terminalTime)}`).digest("hex").slice(0, 40)}`;
export const personNumberId = (schoolId, number) => `${safeId(schoolId)}__${number}`;
// « Empreinte et carte » (maquettes validées le 19/12/2026) : un petit résumé par personne, dans l'espace
// « numéros sur le terminal », écrit par le serveur seul : premier passage avec empreinte, premier avec carte,
// dernier passage. Jamais d'empreinte ni de numéro de carte : seulement des dates.
export const enrollmentId = (schoolId, personType, personId) => `${safeId(schoolId)}__person__${safeId(personType)}__${safeId(personId)}`;
const USES_FINGERPRINT = new Set(["fingerprint", "card_and_fingerprint"]);
const USES_CARD = new Set(["card", "card_and_fingerprint"]);
const earliest = (current, value) => (typeof current === "string" && current <= value ? current : value);

/** Nouveau résumé après un passage d'une personne connue (null si rien ne change). */
export function enrollmentAfterPassage(existing, { schoolId, personType, personId, personNumber, verification, occurredAt, localDate, localTime, outcome }, nowIso) {
  const base = existing && existing.kind === "enrollment" ? existing : null;
  const next = {
    kind: "enrollment", schoolId, personType, personId, terminalNumber: personNumber,
    firstFingerprintAt: base?.firstFingerprintAt ?? null, firstCardAt: base?.firstCardAt ?? null, last: base?.last ?? null,
    updatedAt: nowIso,
  };
  if (USES_FINGERPRINT.has(verification)) next.firstFingerprintAt = earliest(base?.firstFingerprintAt, occurredAt);
  if (USES_CARD.has(verification)) next.firstCardAt = earliest(base?.firstCardAt, occurredAt);
  if (outcome !== "unknown_person" && (!base?.last?.occurredAt || base.last.occurredAt <= occurredAt)) next.last = { occurredAt, localDate, localTime, outcome };
  const same = base && base.firstFingerprintAt === next.firstFingerprintAt && base.firstCardAt === next.firstCardAt
    && base.terminalNumber === next.terminalNumber && JSON.stringify(base.last ?? null) === JSON.stringify(next.last ?? null);
  return same ? null : next;
}

const attendanceId = (schoolId, schoolYearId, studentId, date) => `attendance__${[schoolId, schoolYearId, studentId, date].map(safeId).join("__")}`;
export const attendanceSettingsId = (schoolId, schoolYearId) => `attendance-settings__${[schoolId, schoolYearId].map(safeId).join("__")}`;

/** Numéro simple : chiffres seulement, 1 à 9 chiffres, sans zéro devant (« 0012 » devient « 12 »). */
export function normalizePersonNumber(value) {
  const raw = typeof value === "number" && Number.isInteger(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d{1,9}$/.test(raw)) return null;
  const number = raw.replace(/^0+(?=\d)/, "");
  return number === "0" ? null : number;
}

// Décision de Pacifique (18/12/2026) : le numéro de la personne sur le terminal = son MATRICULE Acadéa
// SANS les tirets (le terminal refuse les tirets). Élève ACD-27-0162 → « ACD270162 » ; personnel
// PER-000123 → « PER000123 ». Les matricules ne changent pas dans Acadéa : seule la porte remet les tirets.
const STUDENT_MATRICULE = /^ACD-?(\d{2})-?(\d{4,})$/;
const STAFF_MATRICULE = /^PER-?(\d{6,})$/;

/** « ACD270162 » ou « ACD-27-0162 » → { kind: "student", matricule: "ACD-27-0162", terminalNumber: "ACD270162" } ; sinon null. */
export function terminalNumberToMatricule(value) {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  let match = STUDENT_MATRICULE.exec(raw);
  if (match) return { kind: "student", matricule: `ACD-${match[1]}-${match[2]}`, terminalNumber: `ACD${match[1]}${match[2]}` };
  match = STAFF_MATRICULE.exec(raw);
  if (match) return { kind: "staff", matricule: `PER-${match[1]}`, terminalNumber: `PER${match[1]}` };
  return null;
}

/** « Numéro pour le terminal » à afficher à côté de chaque personne : le matricule sans les tirets. */
export const matriculeToTerminalNumber = (matricule) => (typeof matricule === "string" ? matricule.replace(/-/g, "").trim().toUpperCase() : "");

/**
 * Numéro qu'on peut attribuer à la main (seulement pour un numéro inconnu) : chiffres (« 0012 » → « 12 »)
 * ou lettres et chiffres, 32 au plus. Jamais une forme de matricule : celle-là est reconnue toute seule.
 */
export function normalizeAssignableNumber(value) {
  const simple = normalizePersonNumber(value);
  if (simple) return simple;
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{1,32}$/.test(raw) || /^\d+$/.test(raw) || terminalNumberToMatricule(raw)) return null;
  return raw;
}

/** Numéro tel qu'envoyé par le terminal, sous une seule forme (un passage renvoyé avec ou sans tirets reste le même). */
function terminalPersonNumber(value, index) {
  const raw = typeof value === "number" && Number.isInteger(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(raw)) throw refuse(400, "invalid-argument", `Numéro de personne invalide (passage n° ${index + 1}).`);
  const matricule = terminalNumberToMatricule(raw);
  if (matricule) return matricule.terminalNumber;
  return normalizeAssignableNumber(raw) ?? raw.toUpperCase();
}

/**
 * Trouve la personne d'un numéro, TOUJOURS dans l'école de la clé (jamais une autre école, même matricule identique) :
 *  - forme de matricule élève (ACD…) : l'élève actif de l'année active qui porte ce matricule ;
 *  - forme de matricule du personnel (PER…) : la fiche du personnel actif qui porte ce matricule
 *    (enseignant → « teacher », autre membre du personnel → « staff ») ; sans matricule = inconnu ;
 *  - autre numéro : seulement s'il a été attribué à la main (numéro inconnu attribué).
 * Plusieurs personnes pour un même matricule (ne devrait jamais arriver) : inconnu, jamais au hasard.
 */
export async function findPersonByNumber(db, schoolId, schoolYearId, number) {
  const matricule = terminalNumberToMatricule(number);
  if (matricule?.kind === "student") {
    const found = await db.collection("students").where("schoolId", "==", schoolId).where("matricule", "==", matricule.matricule).get();
    const active = found.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId && student.status === "ACTIVE" && !student.deletedAt);
    return active.length === 1 ? { type: "student", id: active[0].id, className: active[0].className, subClassId: active[0].subClassId, option: active[0].option, schoolYearId: active[0].schoolYearId, matricule: matricule.matricule } : null;
  }
  if (matricule?.kind === "staff") {
    const found = await db.collection("personnelProfiles").where("schoolId", "==", schoolId).where("matricule", "==", matricule.matricule).get();
    const active = found.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((profile) => profile.schoolId === schoolId && profile.status !== "inactive" && profile.active !== false && !profile.deletedAt);
    if (active.length !== 1) return null;
    const personId = String(active[0].personnelId ?? active[0].id);
    const userSnapshot = await db.doc(`users/${personId}`).get();
    const user = userSnapshot.exists ? userSnapshot.data() : null;
    if (user && (user.schoolId !== schoolId || user.status === "inactive" || user.active === false)) return null;
    return { type: user?.role === "teacher" ? "teacher" : "staff", id: personId, matricule: matricule.matricule };
  }
  const simple = normalizeAssignableNumber(number);
  if (!simple || simple !== number) return null;
  const mapping = await db.doc(`biometricPersonNumbers/${personNumberId(schoolId, simple)}`).get();
  const data = mapping.exists ? mapping.data() : null;
  if (!data || data.schoolId !== schoolId) return null;
  if (data.personType === "student") {
    const student = await db.doc(`students/${data.personId}`).get();
    const value = student.exists ? student.data() : null;
    if (value && value.schoolId === schoolId && value.schoolYearId === schoolYearId && value.status === "ACTIVE" && !value.deletedAt) {
      return { type: "student", id: data.personId, className: value.className, subClassId: value.subClassId, option: value.option, schoolYearId: value.schoolYearId };
    }
  } else if (data.personType === "teacher") {
    const user = await db.doc(`users/${data.personId}`).get();
    const value = user.exists ? user.data() : null;
    if (value && value.schoolId === schoolId && value.role === "teacher" && value.status !== "inactive" && value.active !== false) return { type: "teacher", id: data.personId };
  } else if (data.personType === "staff") {
    const profile = await db.doc(`personnelProfiles/${data.personId}`).get();
    const value = profile.exists ? profile.data() : null;
    if (value && value.schoolId === schoolId && value.status !== "inactive" && value.active !== false && !value.deletedAt) return { type: "staff", id: data.personId };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Contrôle du corps envoyé par Acadéa Sync. Tout le paquet est contrôlé AVANT d'écrire quoi que ce soit :
// un paquet refusé n'enregistre rien.
// ---------------------------------------------------------------------------
const OCCURRED_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const validTime = (value) => typeof value === "string" && OCCURRED_AT.test(value) && !Number.isNaN(Date.parse(value));

export function validateSyncPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw refuse(400, "invalid-argument", "Envoi invalide.");
  const extra = Object.keys(body).filter((key) => !TOP_LEVEL_FIELDS.has(key));
  if (extra.length) throw refuse(400, "forbidden-field", `Champ refusé : ${extra[0].slice(0, 40)}. L'envoi contient seulement terminalSerial et passages.`);
  const terminalSerial = typeof body.terminalSerial === "string" ? body.terminalSerial.trim() : "";
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(terminalSerial)) throw refuse(400, "missing-field", "Numéro de série du terminal manquant ou invalide (terminalSerial).");
  if (!Array.isArray(body.passages)) throw refuse(400, "missing-field", "Liste des passages manquante (passages).");
  if (body.passages.length > MAX_PASSAGES_PER_SYNC) throw refuse(413, "too-many-passages", `Paquet trop grand : ${MAX_PASSAGES_PER_SYNC} passages au plus par envoi.`);

  const passages = body.passages.map((passage, index) => {
    const where = `(passage n° ${index + 1})`;
    if (!passage || typeof passage !== "object" || Array.isArray(passage)) throw refuse(400, "invalid-argument", `Passage invalide ${where}.`);
    const extraField = Object.keys(passage).find((key) => !PASSAGE_FIELDS.has(key));
    if (extraField) throw refuse(400, "forbidden-field", `Champ refusé dans un passage : ${extraField.slice(0, 40)} ${where}. Jamais d'empreinte, de photo ni de nom.`);
    const missing = REQUIRED_PASSAGE_FIELDS.find((key) => passage[key] === undefined || passage[key] === null || passage[key] === "");
    if (missing) throw refuse(400, "missing-field", `Champ manquant : ${missing} ${where}.`);
    const idempotencyKey = typeof passage.idempotencyKey === "string" ? passage.idempotencyKey.trim() : "";
    if (!/^[A-Za-z0-9._:+-]{1,160}$/.test(idempotencyKey)) throw refuse(400, "invalid-argument", `Identifiant du passage invalide (idempotencyKey) ${where}.`);
    if (String(passage.terminalSerial).trim() !== terminalSerial) throw refuse(400, "serial-mismatch", `Le passage vient d'un autre terminal que celui de l'envoi ${where}.`);
    for (const field of ["terminalTime", "eventTime", "eventTimeUtc"]) {
      if (!validTime(passage[field])) throw refuse(400, "invalid-argument", `Heure invalide (${field}) ${where} : l'heure doit porter son fuseau, par exemple 2026-12-17T07:00:00+01:00.`);
    }
    if (passage.readAtUtc !== undefined && passage.readAtUtc !== null && !validTime(passage.readAtUtc)) throw refuse(400, "invalid-argument", `Heure de lecture invalide (readAtUtc) ${where}.`);
    if (!VERIFICATIONS.has(passage.verification)) throw refuse(400, "invalid-argument", `Vérification invalide ${where} : card, fingerprint, card_and_fingerprint ou combination.`);
    const drift = passage.clockDriftSeconds;
    // Horloge remise à zéro (1970…) : l'écart n'a plus de sens, l'envoi n'est pas refusé pour autant.
    const clockUnreliable = Array.isArray(passage.flags) && passage.flags.includes(CLOCK_UNRELIABLE);
    if (typeof drift !== "number" || !Number.isInteger(drift) || (!clockUnreliable && Math.abs(drift) > 10 * 365 * 24 * 3600)) throw refuse(400, "invalid-argument", `Écart d'horloge invalide (clockDriftSeconds) ${where}.`);
    const eventNo = passage.eventNo ?? null;
    if (eventNo !== null && !(Number.isInteger(eventNo) && eventNo >= 0)) throw refuse(400, "invalid-argument", `Numéro d'événement invalide (eventNo) ${where}.`);
    const terminalVerifyMode = passage.terminalVerifyMode ?? null;
    if (terminalVerifyMode !== null && !(typeof terminalVerifyMode === "string" && /^[A-Za-z]{1,32}$/.test(terminalVerifyMode))) throw refuse(400, "invalid-argument", `Réglage du terminal invalide (terminalVerifyMode) ${where}.`);
    const flags = passage.flags ?? [];
    if (!Array.isArray(flags) || flags.length > 5 || flags.some((flag) => typeof flag !== "string" || flag.length > 60)) throw refuse(400, "invalid-argument", `Marques invalides (flags) ${where}.`);
    if (passage.schoolTimeZone !== undefined && passage.schoolTimeZone !== null && (typeof passage.schoolTimeZone !== "string" || passage.schoolTimeZone.length > 64)) throw refuse(400, "invalid-argument", `Fuseau invalide (schoolTimeZone) ${where}.`);
    if (passage.terminalOffset !== undefined && passage.terminalOffset !== null && !(typeof passage.terminalOffset === "string" && /^(Z|[+-]\d{2}:\d{2})$/.test(passage.terminalOffset))) throw refuse(400, "invalid-argument", `Étiquette de fuseau invalide (terminalOffset) ${where}.`);
    return {
      idempotencyKey, employeeNo: terminalPersonNumber(passage.employeeNo, index), terminalTime: passage.terminalTime,
      eventTime: passage.eventTime, eventTimeUtc: new Date(passage.eventTimeUtc).toISOString(), verification: passage.verification,
      terminalVerifyMode, clockDriftSeconds: drift, eventNo, syncFlags: flags, readAtUtc: passage.readAtUtc ? new Date(passage.readAtUtc).toISOString() : null,
    };
  });
  return { terminalSerial, passages };
}

// ---------------------------------------------------------------------------
// Heure : toujours calculée côté serveur, au fuseau de l'école.
// ---------------------------------------------------------------------------
function zoneParts(instantMs, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
  }).formatToParts(new Date(instantMs)).map((part) => [part.type, part.value]));
  return parts;
}

/** Décalage du fuseau à un instant donné, en minutes (Kinshasa : +60). */
export function zoneOffsetMinutes(timeZone, instantMs) {
  const p = zoneParts(instantMs, timeZone);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(instantMs / 1000) * 1000) / 60_000);
}

export function wallTimeToInstant(wall, timeZone) {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const first = guess - zoneOffsetMinutes(timeZone, guess) * 60_000;
  return guess - zoneOffsetMinutes(timeZone, first) * 60_000;
}

export function resolveSchoolTimeZone(value) {
  if (typeof value === "string" && value.trim()) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: value.trim() }); return value.trim(); } catch { /* fuseau par défaut */ }
  }
  return DEFAULT_SCHOOL_TIME_ZONE;
}

/**
 * Lit l'heure envoyée par le terminal.
 * Fait observé : le terminal affiche la bonne heure locale mais porte l'étiquette +08:00.
 *  - étiquette = fuseau de l'école et écart < 2 min : heure prise telle quelle ;
 *  - étiquette différente et écart < 2 min : heure lue au fuseau de l'école, marquée « fuseau du terminal différent » ;
 *  - écart de 2 min ou plus : marquée « à vérifier », jamais comptée comme présence automatique.
 */
export function interpretTerminalTime({ occurredAt, clockOffsetSeconds, schoolTimeZone }) {
  const timeZone = resolveSchoolTimeZone(schoolTimeZone);
  const match = OCCURRED_AT.exec(occurredAt);
  if (!match) throw refuse(400, "invalid-argument", "Heure invalide.");
  const [, y, mo, d, h, mi, s, label] = match;
  const wall = { year: Number(y), month: Number(mo), day: Number(d), hour: Number(h), minute: Number(mi), second: Number(s) };
  const labelOffset = label === "Z" ? 0 : (label[0] === "-" ? -1 : 1) * (Number(label.slice(1, 3)) * 60 + Number(label.slice(4, 6)));
  const wallInstant = wallTimeToInstant(wall, timeZone);
  const schoolOffset = zoneOffsetMinutes(timeZone, wallInstant);
  const timeZoneMismatch = labelOffset !== schoolOffset;
  const needsReview = Math.abs(clockOffsetSeconds) >= CLOCK_REVIEW_SECONDS;
  const instantMs = timeZoneMismatch ? wallInstant : Date.parse(occurredAt);
  const local = zoneParts(instantMs, timeZone);
  const localDate = `${local.year}-${local.month}-${local.day}`;
  const localTime = `${local.hour}:${local.minute}`;
  const weekdayIndex = new Date(`${localDate}T12:00:00Z`).getUTCDay();
  // Correction proposée (tracée, jamais appliquée seule) : heure du terminal moins son écart d'horloge.
  const corrected = zoneParts(instantMs - Math.trunc(clockOffsetSeconds) * 1000, timeZone);
  return {
    correctedLocalDate: `${corrected.year}-${corrected.month}-${corrected.day}`,
    correctedLocalTime: `${corrected.hour}:${corrected.minute}`,
    occurredAtUtc: new Date(instantMs).toISOString(), localDate, localTime,
    minutes: Number(local.hour) * 60 + Number(local.minute),
    schoolDay: SCHOOL_DAYS[weekdayIndex] ?? null,
    terminalOffsetLabel: label === "Z" ? "+00:00" : label,
    timeZoneMismatch, needsReview, timeZone,
  };
}

// ---------------------------------------------------------------------------
// Règle d'heure d'arrivée existante (même ordre que src/utils/attendance.ts).
// ---------------------------------------------------------------------------
const parseTime = (value) => {
  const match = typeof value === "string" ? /^(\d{2}):(\d{2})$/.exec(value) : null;
  if (!match) return null;
  const hours = Number(match[1]); const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
};
const ordered = (days) => ALL_SCHOOL_DAYS.filter((day) => Array.isArray(days) && days.includes(day));

function schoolDaysFor(settings, section) {
  const sectionDays = section ? ordered(settings?.sectionSchoolDays?.[section]) : [];
  if (sectionDays.length) return sectionDays;
  const days = ordered(settings?.schoolDays);
  return days.length ? days : ALL_SCHOOL_DAYS;
}

/**
 * Renvoie { schoolDay: false } hors jour de cours, sinon { schoolDay: true, lateAfter: "07:30" | null }.
 * person = { className, option } pour un élève ; { sections } pour un enseignant : un jour de cours d'UNE de ses sections suffit
 * (Pacifique, 25/12/2026) ; sans section connue, et pour les autres agents : les jours de l'école.
 */
export function resolveArrivalRule(settings, person, schoolDay) {
  if (!schoolDay) return { schoolDay: false, lateAfter: null };
  const section = person?.className ? getClassSection(person.className) : null;
  const concerned = person?.sections?.length ? person.sections : [section];
  if (!concerned.some((item) => schoolDaysFor(settings, item).includes(schoolDay))) return { schoolDay: false, lateAfter: null };
  if (!settings) return { schoolDay: true, lateAfter: null };
  // Limite par classe, section, vacation, puis école ; jamais la limite du matin pour une classe de l'après-midi (H2).
  if (person?.className) return { schoolDay: true, lateAfter: pickLateLimit(settings, { className: person.className, option: person.option, section, day: schoolDay, shift: person.shift }).lateAfter };
  return { schoolDay: true, lateAfter: settings.defaultSchedule?.[schoolDay]?.lateAfter || settings.defaultSchedule?.[schoolDay]?.normalArrival || settings.defaultLateAfter || null };
}

/** Sections d'un enseignant : celles de son compte (sinon de sa fiche) et celles de ses classes attribuées. Aucune lecture si aucune section n'a ses propres jours. */
export async function teacherDaySections({ db, schoolId, schoolYearId, userId, settings }) {
  if (!Object.values(settings?.sectionSchoolDays ?? {}).some((days) => ordered(days).length)) return [];
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const [account, found] = await Promise.all([db.doc(`users/${userId}`).get(), scoped("teachers").where("userId", "==", userId).get()]);
  const cards = found.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
  const own = [account.exists ? account.data() : null, ...cards].map((item) => userSectionIds(item ?? {})).find((sections) => sections.length) ?? [];
  const lists = await Promise.all([...new Set([userId, ...cards.map((card) => card.id)])].map((teacherId) => scoped("pedagogicalAssignments").where("teacherId", "==", teacherId).get()));
  const classIds = [...new Set(lists.flatMap((list) => list.docs.map((doc) => doc.data())).filter((item) => item.active !== false && item.classId).map((item) => item.classId))];
  const classes = await Promise.all(classIds.map((id) => db.doc(`classes/${id}`).get()));
  return [...new Set([...own, ...classes.filter((item) => item.exists && item.data().schoolId === schoolId).map((item) => studyClassSection(item.data()))].filter(Boolean))];
}

/** Vacances (25/12/2026) : ni présence, ni retard, ni message aux parents. Élève : sa section ; personnel : toute l'école. */
function pausedOn(pauses, school, person, date) {
  if (person?.type !== "student") return Boolean(schoolPauseOn(pauses, getSchoolSections(school), date));
  return Boolean(pauseOn(pauses, normalizeSchoolSection(person.section) ?? (person.className ? getClassSection(person.className) : undefined), date) ?? schoolPauseOn(pauses, getSchoolSections(school), date));
}

/** Passage d'un élève après la fin de ses cours (P5, 26/12/2026) : gardé, montré « Après les cours », jamais compté. */
const AFTER_CLASSES = "after_classes";
/** Présent si l'arrivée est à l'heure limite ou avant, en retard après ; sans règle : présent, marqué « heure de retard non réglée ». */
export function arrivalStatus(minutes, lateAfter) {
  const limit = parseTime(lateAfter);
  if (limit === null) return { status: "present", ruleMissing: true };
  return { status: minutes <= limit ? "present" : "late", ruleMissing: false };
}

// ---------------------------------------------------------------------------
// Réception des passages.
// ---------------------------------------------------------------------------
function keyMatches(storedHash, key) {
  if (typeof storedHash !== "string" || storedHash.length !== 64 || typeof key !== "string" || !key) return false;
  const left = Buffer.from(storedHash, "hex");
  const right = Buffer.from(hashTerminalKey(key), "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

const LATE_NOTICE_MS = 5_000;
/** Attend ce travail, mais jamais plus longtemps que `ms`. */
function within(ms, work) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Délai dépassé.")), ms); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** Le réglage du terminal (lu par Acadéa Sync) correspond-il au réglage du Super admin ? */
function terminalModeMatchesRule(terminalVerifyMode, rule) {
  if (!terminalVerifyMode) return true;
  const mode = terminalVerifyMode.toLowerCase();
  return rule === "card_and_fingerprint" ? mode === "fpandcard" || mode === "cardandfp" : mode === "cardorfp";
}

/**
 * 30/12/2026 (Pacifique) : un passage reçu en retard se juge avec les heures de cours de SON jour, même méthode que l'écran des
 * présences (readPeriodsOn). Ancien horaire introuvable ou lecture en panne : heures actuelles, rien n'est inventé, rien n'est bloqué.
 */
async function withPastHours({ db, schoolId, schoolYearId, timeZone, hours }) {
  try { return { ...hours, periodsOn: await readPeriodsOn({ db, schoolId, yearId: schoolYearId, timeZone, ...hours }) }; }
  catch (error) { console.warn("Anciennes heures de cours illisibles : heures actuelles gardées.", error instanceof Error ? error.message : ""); return hours; }
}

/**
 * Reçoit un paquet de passages. Réponse : un résultat par passage (results), pour qu'Acadéa Sync
 * retire de sa file exactement les passages confirmés ; ceux de « notProcessed » sont à renvoyer.
 * @param {{ db: any, key: string, body: any, headers?: Record<string, unknown>, nowMs?: number, clock?: () => number, timeBudgetMs?: number, rateLimit: (input: { actorId: string, schoolId: string, action: string, limit: number, windowMs: number }) => Promise<unknown> }} input
 */
export async function receiveTerminalPassages({ db, key, body, syncVersion, headers, nowMs = Date.now(), clock = Date.now, timeBudgetMs = SYNC_TIME_BUDGET_MS, rateLimit }) {
  const startedAt = clock();
  // 1. Le terminal et sa clé d'abord : sans bonne clé, on ne dit rien du contenu.
  const serialNumber = body && typeof body === "object" && typeof body.terminalSerial === "string" ? body.terminalSerial.trim() : "";
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(serialNumber)) throw refuse(400, "missing-field", "Numéro de série du terminal manquant ou invalide (terminalSerial).");
  const serialHash = createHash("sha256").update(serialNumber).digest("hex").slice(0, 32);
  await rateLimit({ actorId: `serial:${serialHash}`, schoolId: "biometric-sync", action: "biometric.sync.serial", ...SERIAL_RATE_LIMIT });
  if (typeof key !== "string" || !key.trim()) throw refuse(401, "unauthenticated", KEY_REFUSED);

  const terminals = await db.collection("biometricTerminals").where("serialNumber", "==", serialNumber).get();
  const candidates = terminals.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  let terminal = null;
  let deviceId = PC_DEVICE_ID;
  for (const candidate of candidates) {
    // Une clé par appareil (22/12/2026) : la fiche « <terminal> » (clé d'avant) est l'appareil « PC », lue
    // telle quelle ; chaque autre appareil a sa fiche « <terminal>__<appareil> ». Toutes portent terminalId.
    const keySnapshots = await db.collection("biometricTerminalKeys").where("terminalId", "==", candidate.id).get();
    for (const keySnapshot of keySnapshots.docs) {
      const keyData = keySnapshot.data();
      const owner = keyOwnerDevice(keySnapshot.id, keyData, candidate.id);
      // La clé est liée à un terminal ET à son école : un terminal passé dans une autre école perd sa clé.
      if (owner && keyData.status === "active" && keyData.terminalId === candidate.id && keyData.schoolId === candidate.schoolId
        && keyMatches(keyData.keyHash, key.trim())) { terminal = candidate; deviceId = owner; break; }
    }
    if (terminal) break;
  }
  // Numéro de série inconnu, clé absente, fausse, révoquée ou d'une autre école : même réponse (rien à deviner).
  if (!terminal) {
    await noteKeyRefusal(db, candidates, nowMs);
    throw refuse(401, "unauthenticated", KEY_REFUSED);
  }
  if (terminal.replacedByTerminalId || terminal.status === "disabled") throw refuse(403, "terminal-disabled", "Terminal remplacé ou désactivé : passages refusés.");
  await rateLimit({ actorId: `terminal:${terminal.id}`, schoolId: String(terminal.schoolId), action: "biometric.sync", ...TERMINAL_RATE_LIMIT });

  // 2. Tout le paquet est contrôlé avant la moindre écriture.
  const payload = validateSyncPayload(body);

  const schoolId = String(terminal.schoolId ?? "");
  const schoolSnapshot = schoolId ? await db.doc(`schools/${schoolId}`).get() : null;
  const school = schoolSnapshot?.exists ? schoolSnapshot.data() : null;
  if (!school || school.status !== "active") throw refuse(403, "school-inactive", "École inactive : passages refusés.");
  const schoolYearId = typeof school.activeSchoolYearId === "string" ? school.activeSchoolYearId : "";
  const timeZone = resolveSchoolTimeZone(school.timeZone);
  // École fermée (nuits, jours sans cours, vacances de toute l'école) : Acadéa Sync ne dit plus « terminal injoignable ».
  // Lecture ou calcul en échec : « schoolClosed » est absent de la réponse, et les passages sont reçus quand même.
  const closedFailed = (error) => { console.warn("École fermée : calcul impossible, champ absent.", error instanceof Error ? error.message : ""); return null; };
  const [pauses, hours] = await Promise.all([readPauses(db, schoolId), readClassHours({ db, schoolId, schoolYearId, nowMs }).catch(closedFailed)]);
  const closedWith = (settings) => {
    if (!hours) return {};
    try { return { schoolClosed: schoolClosedPeriods({ ...hours, settings, pauses, sections: getSchoolSections(school), timeZone, nowMs }) }; } catch (error) { closedFailed(error); return {}; }
  };
  if (!schoolYearId) throw Object.assign(refuse(409, "failed-precondition", "Aucune année scolaire active pour cette école."), closedWith(undefined));
  const verificationRule = VERIFICATION_RULES.includes(terminal.verificationRule) ? terminal.verificationRule : DEFAULT_VERIFICATION_RULE;
  const settingsSnapshot = await db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, schoolYearId)}`).get();
  const settings = settingsSnapshot.exists ? settingsSnapshot.data() : undefined;

  const nowIso = new Date(nowMs).toISOString();
  const summary = { received: payload.passages.length, saved: 0, duplicates: 0, toCheck: 0, unknownPerson: 0, incomplete: 0, notSchoolDay: 0, attendanceWritten: 0 };
  const results = [];
  const notProcessed = [];
  let sawMismatch = false;
  let sawUnreliableClock = false;
  let sawSureTime = false;
  let lastDrift = null;
  const personCache = new Map();
  const sectionsCache = new Map();
  const sectionsOf = (userId) => {
    if (!sectionsCache.has(userId)) sectionsCache.set(userId, teacherDaySections({ db, schoolId, schoolYearId, userId, settings }));
    return sectionsCache.get(userId);
  };
  const seenInBatch = new Set();
  // Élèves en retard de cet envoi : leurs parents sont prévenus une fois tous les passages traités.
  const lateArrivals = [];
  // Personnes de cet envoi : un second passage peut être un départ anticipé (26/12/2026).
  const passers = [];

  const today = schoolToday(nowMs, timeZone);
  let pastHours;
  /** Heures de cours pour juger un passage : celles de son jour s'il est passé, celles en vigueur le jour même. */
  const hoursFor = (date) => !hours || date >= today ? hours : pastHours ??= withPastHours({ db, schoolId, schoolYearId, timeZone, hours });

  async function resolvePerson(number) {
    if (!personCache.has(number)) personCache.set(number, await findPersonByNumber(db, schoolId, schoolYearId, number));
    return personCache.get(number);
  }

  for (const [index, event] of payload.passages.entries()) {
    const id = passageId(terminal.id, event.employeeNo, event.terminalTime);
    if (seenInBatch.has(id)) { summary.duplicates += 1; results.push({ index, idempotencyKey: event.idempotencyKey, status: "duplicate" }); continue; }
    seenInBatch.add(id);
    // Arrêt propre avant la limite de temps : les passages restants sont à renvoyer, rien n'est perdu.
    if (clock() - startedAt > timeBudgetMs) { notProcessed.push(event.idempotencyKey); continue; }

    const clockUnreliable = event.syncFlags.includes(CLOCK_UNRELIABLE);
    if (clockUnreliable) sawUnreliableClock = true;
    else lastDrift = event.clockDriftSeconds;
    const time = interpretTerminalTime({ occurredAt: event.terminalTime, clockOffsetSeconds: clockUnreliable ? 0 : event.clockDriftSeconds, schoolTimeZone: timeZone });
    if (time.timeZoneMismatch) sawMismatch = true;
    const inFuture = Date.parse(time.occurredAtUtc) > nowMs + 5 * 60_000;
    const person = await resolvePerson(event.employeeNo);
    const flags = [];
    if (time.timeZoneMismatch) flags.push("timezone_mismatch");
    if (time.needsReview) flags.push("clock_drift");
    if (clockUnreliable) flags.push("clock_unreliable");
    if (inFuture) flags.push("future_time");
    if (sureTime({ flags })) sawSureTime = true;
    if (!terminalModeMatchesRule(event.terminalVerifyMode, verificationRule)) flags.push("terminal_mode_differs");
    // Carte ou empreinte : compte si carte, empreinte, ou les deux. Carte et empreinte : seulement les deux ensemble.
    const verificationOk = verificationRule === "card_and_fingerprint"
      ? event.verification === "card_and_fingerprint"
      : event.verification !== "combination";
    if (event.verification === "combination" && verificationRule === "card_or_fingerprint") flags.push("verification_combination");
    let outcome;
    let rule = { schoolDay: true, lateAfter: null };
    let status = null;
    if (time.needsReview || clockUnreliable || inFuture) outcome = "to_check";
    else if (!person) outcome = "unknown_person";
    else if (!verificationOk) outcome = verificationRule === "card_and_fingerprint" ? "incomplete" : "to_check";
    else {
      const dayHours = person.type === "student" ? await hoursFor(time.localDate) : null;
      rule = resolveArrivalRule(settings, person.type === "student" ? { ...person, shift: dayHours && studentShift({ schoolId, yearId: schoolYearId, ...dayHours, settings }, person, time.localDate) } : person.type === "teacher" ? { sections: await sectionsOf(person.id) } : null, pausedOn(pauses, school, person, time.localDate) ? null : time.schoolDay);
      if (!rule.schoolDay) outcome = "not_school_day";
      else {
        const computed = arrivalStatus(time.minutes, rule.lateAfter);
        status = computed.status;
        if (computed.ruleMissing) flags.push("late_rule_missing");
        outcome = status;
        // P5 : après la fin de ses cours, gardé dans l'historique seulement : ni présence, ni retard, ni message.
        if (person.type === "student" && dayHours && studentAfterClasses({ schoolId, yearId: schoolYearId, ...dayHours, settings }, person, time.localDate, time.localTime, rule.lateAfter)) { outcome = AFTER_CLASSES; status = null; }
      }
    }

    const passageRef = db.doc(`biometricPassages/${id}`);
    const passage = {
      id: passageRef.path.split("/")[1], schoolId, schoolYearId, terminalId: terminal.id, serialNumber: terminal.serialNumber,
      idempotencyKey: event.idempotencyKey, eventNo: event.eventNo, personNumber: event.employeeNo, personType: person?.type ?? null, personId: person?.id ?? null,
      // Heure qui compte : celle du passage (jamais celle de l'envoi), lue au fuseau de l'école.
      occurredAt: time.occurredAtUtc, localDate: time.localDate, localTime: time.localTime, schoolTimeZone: timeZone,
      // Traçabilité de l'heure : heure brute du terminal, son étiquette, son écart, et l'heure calculée par Acadéa Sync.
      terminalTime: event.terminalTime, terminalOffsetLabel: time.terminalOffsetLabel, clockDriftSeconds: event.clockDriftSeconds,
      syncEventTime: event.eventTime, syncEventTimeUtc: event.eventTimeUtc, syncFlags: event.syncFlags, readAtUtc: event.readAtUtc,
      ...(time.needsReview ? { correctedLocalDate: time.correctedLocalDate, correctedLocalTime: time.correctedLocalTime } : {}),
      verification: event.verification, terminalVerifyMode: event.terminalVerifyMode, verificationRule,
      outcome, lateAfter: rule.lateAfter, flags, receivedAt: nowIso,
    };

    const result = await db.runTransaction(async (transaction) => {
      const prior = await transaction.get(passageRef);
      if (prior.exists) {
        // Envoi coupé après l'enregistrement : l'avis de retard n'est peut-être pas parti (jamais deux fois, il a sa trace).
        const known = prior.data();
        return known.personType === "student" && known.outcome === "late" && known.attendanceWritten ? "duplicate+late" : "duplicate";
      }
      let attendanceRef = null;
      let attendancePrior = null;
      // Horloge douteuse : le jour n'est pas sûr, « premier passage » et « dernier passage » de la personne ne bougent pas.
      const enrollmentRef = person && !clockUnreliable ? db.doc(`biometricPersonNumbers/${enrollmentId(schoolId, person.type, person.id)}`) : null;
      const enrollmentPrior = enrollmentRef ? await transaction.get(enrollmentRef) : null;
      if (person?.type === "student" && (status === "present" || status === "late")) {
        attendanceRef = db.doc(`attendance/${attendanceId(schoolId, schoolYearId, person.id, time.localDate)}`);
        attendancePrior = await transaction.get(attendanceRef);
      }
      let attendanceWritten = false;
      let flagsOut = passage.flags;
      if (attendanceRef) {
        const existing = attendancePrior?.exists ? attendancePrior.data() : null;
        // Une présence saisie à la main n'est jamais remplacée. Un passage envoyé plus tard
        // compte à son heure réelle : il remplace seulement un passage plus tardif du même jour.
        const replace = !existing || (existing.source === "biometric" && typeof existing.recordedAt === "string" && existing.recordedAt > time.occurredAtUtc);
        if (existing && existing.source !== "biometric") flagsOut = [...flagsOut, "manual_kept"];
        if (replace) {
          transaction.set(attendanceRef, {
            id: attendanceRef.path.split("/")[1], schoolId, schoolYearId, studentId: person.id, attendanceDate: time.localDate,
            status, recordedAt: time.occurredAtUtc, recordedBy: `terminal:${terminal.id}`, source: "biometric", biometricPassageId: passage.id,
          });
          attendanceWritten = true;
        }
      }
      transaction.create(passageRef, { ...passage, flags: flagsOut, attendanceWritten });
      if (enrollmentRef) {
        const enrollment = enrollmentAfterPassage(enrollmentPrior.exists ? enrollmentPrior.data() : null, { schoolId, personType: person.type, personId: person.id, ...passage }, nowIso);
        if (enrollment) transaction.set(enrollmentRef, enrollment);
      }
      return attendanceWritten ? "saved+attendance" : "saved";
    });
    if (status === "late" && person?.type === "student" && (result === "saved+attendance" || result === "duplicate+late")) lateArrivals.push({ studentId: person.id, date: time.localDate });
    // Déjà reçu : seulement aujourd'hui, si l'envoi d'avant a été coupé juste avant le message (jamais deux fois, il a sa trace).
    if (person && !clockUnreliable && ["present", "late", "not_school_day"].includes(outcome) && (result.startsWith("saved") || time.localDate === schoolToday(nowMs, timeZone))) passers.push({ personId: person.id, personType: person.type, date: time.localDate });
    if (result === "duplicate" || result === "duplicate+late") { summary.duplicates += 1; results.push({ index, idempotencyKey: event.idempotencyKey, status: "duplicate" }); continue; }
    summary.saved += 1;
    if (result === "saved+attendance") summary.attendanceWritten += 1;
    if (outcome === "to_check") summary.toCheck += 1;
    if (outcome === "unknown_person") summary.unknownPerson += 1;
    if (outcome === "incomplete") summary.incomplete += 1;
    if (outcome === "not_school_day") summary.notSchoolDay += 1;
    results.push({ index, idempotencyKey: event.idempotencyKey, status: "saved", outcome });
  }

  const clockNeedsCheck = sawUnreliableClock || (lastDrift === null ? terminal.clockNeedsCheck === true : Math.abs(lastDrift) >= CLOCK_REVIEW_SECONDS);
  // Version d'Acadéa Sync de CET appareil, à côté de son dernier envoi ; sans version (ou version refusée), rien ne change.
  const version = cleanSyncVersion(syncVersion);
  // 24/12/2026 (Pacifique) : jour du premier envoi, pour ne compter les absences qu'à partir de là. Noté une seule fois par école.
  // 26/12/2026 : premier VRAI passage seulement. Passages douteux seuls : noté « aucun », et recherché au prochain passage à l'heure sûre.
  const firstNote = terminal.firstSync?.schoolId === schoolId && terminal.firstSync.sure === true ? terminal.firstSync : null;
  const firstSyncNoted = Boolean(firstNote && (firstNote.at || !sawSureTime));
  // 25/12/2026 : un envoi VIDE ne rend jamais l'école « connectée » et ne prouve pas que le terminal répond ; c'est l'état écrit
  // dans les en-têtes qui le dit. Sans « ok », « dernier envoi » ne bouge pas : seul le contact de l'appareil est noté.
  const withPassages = payload.passages.length > 0;
  const report = withPassages ? null : readCoverageHeaders(headers, nowMs);
  const reached = withPassages || (report?.ok === true && report.state === "ok");
  const terminalPatch = {
    ...(firstSyncNoted || !withPassages ? {} : { firstSync: { schoolId, at: await firstSyncOf(db, { ...terminal, schoolId, lastSyncAt: nowIso, ...(firstNote ? { firstSync: null } : {}) }), sure: true } }),
    updatedAt: nowIso, clockNeedsCheck, [`keyDevices.${deviceId}.lastContactAt`]: nowIso,
    // Dernier envoi de CET appareil, gardé sur la fiche du terminal (jamais sur la fiche de la clé).
    ...(reached ? { lastSyncAt: nowIso, [`keyDevices.${deviceId}.lastSyncAt`]: nowIso, lastSyncDeviceId: deviceId } : {}),
    ...(version ? { [`keyDevices.${deviceId}.syncVersion`]: version } : {}),
    ...(lastDrift === null ? {} : { lastClockOffsetSeconds: lastDrift, timeZoneMismatch: sawMismatch }),
    ...(terminal.status === "disabled" || !reached ? {} : { status: "connected" }),
  };
  await db.doc(`biometricTerminals/${terminal.id}`).update(terminalPatch);
  // « À jour jusqu'à… », état du terminal, coupures : seulement sur un envoi vide (la file d'Acadéa Sync est vidée).
  if (report?.ok) await recordTerminalCoverage({ db, terminalId: terminal.id, schoolId, report, nowIso });
  // Retard : le parent est prévenu tout de suite. Ni un échec ni une lenteur (5 secondes au plus) ne gêne la réponse au terminal.
  if (lateArrivals.length) await within(LATE_NOTICE_MS, sendLateNotices({ db, schoolId, school, schoolYearId, arrivals: lateArrivals, nowMs }))
    .catch((error) => console.error("Messages de retard non envoyés.", error instanceof Error ? error.message : error));
  // Départ anticipé : dès réception, une fois tout l'envoi enregistré ; même délai, et jamais un échec pour le terminal.
  if (passers.length) await within(LATE_NOTICE_MS, sendTerminalDepartures({ db, schoolId, school, schoolYearId, people: passers, nowMs }))
    .catch((error) => console.error("Messages de départ anticipé non envoyés.", error instanceof Error ? error.message : error));
  // Terminal en panne, ou données attendues enfin là : le tour des présences n'attend pas le programme de 10 minutes. Un problème ici
  // ne gêne jamais la réception du terminal.
  if (report?.ok) await runPresenceRound({ db, schoolId, school, nowMs })
    .catch((error) => console.error("Tour des présences non terminé.", error instanceof Error ? error.message : error));
  return { ok: true, terminalId: terminal.id, ...summary, notProcessed, results, timeZone, verificationRule, clockNeedsCheck, ...closedWith(settings), ...(report ? { statusRecorded: report.ok } : {}) };
}

// ---------------------------------------------------------------------------
// Clés des terminaux (Super admin seulement).
// ---------------------------------------------------------------------------
async function readTerminalForKey(db, terminalId) {
  if (typeof terminalId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(terminalId)) throw refuse(400, "invalid-argument", "Terminal invalide.");
  const snapshot = await db.doc(`biometricTerminals/${terminalId}`).get();
  if (!snapshot.exists) throw refuse(404, "not-found", "Terminal introuvable.");
  return { id: snapshot.id ?? terminalId, ...snapshot.data() };
}

/** Appareil « PC » : la clé d'avant (fiche biometricTerminalKeys/<terminal>), gardée telle quelle. */
export const PC_DEVICE_ID = "pc";
export const PC_DEVICE_NAME = "PC";
/** Au plus 10 appareils avec une clé valable par terminal. */
export const MAX_ACTIVE_DEVICES = 10;
export const deviceKeyDocId = (terminalId, deviceId) => `${terminalId}__${deviceId}`;

/** À quel appareil appartient une fiche de clé ? null si la fiche ne suit pas la forme attendue. */
function keyOwnerDevice(docId, keyData, terminalId) {
  if (docId === terminalId) return PC_DEVICE_ID;
  const deviceId = keyData?.deviceId;
  if (typeof deviceId !== "string" || !/^[a-f0-9]{12}$/.test(deviceId)) return null;
  return docId === deviceKeyDocId(terminalId, deviceId) ? deviceId : null;
}

/** Nom d'appareil donné par le Super admin : 1 à 40 caractères, sans caractère invisible. */
export function normalizeDeviceName(value) {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 40 || /[\u0000-\u001f\u007f]/.test(name)) throw refuse(400, "invalid-device-name", "Nom de l'appareil invalide (1 à 40 caractères).");
  return name;
}

function keyAudit(db, caller, terminal, action, nowIso) {
  const auditRef = db.collection("auditLogs").doc();
  return [auditRef, { id: auditRef.id, eventType: "biometric.terminal_key", schoolId: terminal.schoolId, actorId: caller.uid, actorRole: caller.role,
    actorName: caller.name ?? "Super Administrateur", action, resourceType: "biometricTerminal", resourceId: terminal.id, source: "server", createdAt: nowIso }];
}

/**
 * Crée (ou remplace) une clé. La clé n'est montrée qu'une fois ; seul son hash est gardé.
 * Sans nom d'appareil : la clé de l'appareil « PC » (fiche <terminal>, comme avant).
 * Avec un nom : un nouvel appareil, avec sa propre fiche <terminal>__<appareil> ; la clé du PC ne change pas.
 * Avec un appareil déjà connu (24/12/2026) : sa clé seule est remplacée ; l'ancienne est refusée dès l'envoi suivant,
 * les autres appareils continuent, son nom et son dernier envoi sont gardés.
 */
export async function issueTerminalKey({ db, caller, terminalId, deviceName, deviceId: knownDeviceId, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  const terminal = await readTerminalForKey(db, terminalId);
  if (terminal.replacedByTerminalId || terminal.status === "disabled") throw refuse(409, "terminal-disabled", "Terminal remplacé ou désactivé : aucune clé.");
  const key = generateTerminalKey();
  const nowIso = new Date(nowMs).toISOString();
  const batch = db.batch();
  if (knownDeviceId !== undefined && knownDeviceId !== null && knownDeviceId !== "" && knownDeviceId !== PC_DEVICE_ID) {
    const devices = terminal.keyDevices && typeof terminal.keyDevices === "object" ? terminal.keyDevices : {};
    const device = typeof knownDeviceId === "string" && /^[a-f0-9]{12}$/.test(knownDeviceId) && Object.hasOwn(devices, knownDeviceId) ? devices[knownDeviceId] : null;
    if (!device) throw refuse(404, "device-not-found", "Appareil introuvable pour ce terminal.");
    const name = normalizeDeviceName(device.name);
    const wasActive = device.status === "active";
    if (!wasActive) {
      // Clé annulée puis recréée : mêmes limites qu'un nouvel appareil (nom libre, au plus 10 clés valables).
      const active = Object.entries(devices).filter(([id, other]) => id !== PC_DEVICE_ID && id !== knownDeviceId && other?.status === "active");
      if (active.some(([, other]) => String(other.name ?? "").toLowerCase() === name.toLowerCase())) throw refuse(409, "device-name-taken", "Un appareil de ce terminal porte déjà ce nom.");
      if (active.length + (terminal.keyStatus === "active" ? 1 : 0) >= MAX_ACTIVE_DEVICES) throw refuse(409, "too-many-devices", `Au plus ${MAX_ACTIVE_DEVICES} appareils par terminal.`);
    }
    batch.set(db.doc(`biometricTerminalKeys/${deviceKeyDocId(terminal.id, knownDeviceId)}`), { terminalId: terminal.id, schoolId: terminal.schoolId, deviceId: knownDeviceId, deviceName: name, keyHash: hashTerminalKey(key), status: "active", issuedAt: nowIso, issuedBy: caller.uid, revokedAt: null, revokedBy: null });
    batch.update(db.doc(`biometricTerminals/${terminal.id}`), { [`keyDevices.${knownDeviceId}.status`]: "active", [`keyDevices.${knownDeviceId}.issuedAt`]: nowIso, [`keyDevices.${knownDeviceId}.revokedAt`]: null, updatedAt: nowIso, updatedBy: caller.uid });
    const [auditRef, audit] = keyAudit(db, caller, terminal, `${wasActive ? "Clé remplacée" : "Clé recréée"} pour l'appareil « ${name} »`, nowIso);
    batch.set(auditRef, audit);
    await batch.commit();
    return { terminalId: terminal.id, deviceId: knownDeviceId, deviceName: name, key, issuedAt: nowIso };
  }
  if (deviceName !== undefined && deviceName !== null && deviceName !== "") {
    const name = normalizeDeviceName(deviceName);
    const devices = terminal.keyDevices && typeof terminal.keyDevices === "object" ? terminal.keyDevices : {};
    const active = Object.entries(devices).filter(([id, device]) => id !== PC_DEVICE_ID && device?.status === "active");
    // « PC » est toujours réservé à la clé d'avant.
    const activeNames = [...active.map(([, device]) => String(device.name ?? "")), PC_DEVICE_NAME];
    if (activeNames.some((other) => other.toLowerCase() === name.toLowerCase())) throw refuse(409, "device-name-taken", "Un appareil de ce terminal porte déjà ce nom.");
    if (active.length + (terminal.keyStatus === "active" ? 1 : 0) >= MAX_ACTIVE_DEVICES) throw refuse(409, "too-many-devices", `Au plus ${MAX_ACTIVE_DEVICES} appareils par terminal.`);
    let deviceId = randomBytes(6).toString("hex");
    while (devices[deviceId]) deviceId = randomBytes(6).toString("hex");
    batch.set(db.doc(`biometricTerminalKeys/${deviceKeyDocId(terminal.id, deviceId)}`), { terminalId: terminal.id, schoolId: terminal.schoolId, deviceId, deviceName: name, keyHash: hashTerminalKey(key), status: "active", issuedAt: nowIso, issuedBy: caller.uid, revokedAt: null, revokedBy: null });
    batch.update(db.doc(`biometricTerminals/${terminal.id}`), { [`keyDevices.${deviceId}`]: { name, status: "active", issuedAt: nowIso, revokedAt: null, lastSyncAt: null }, updatedAt: nowIso, updatedBy: caller.uid });
    const [auditRef, audit] = keyAudit(db, caller, terminal, `Clé créée pour l'appareil « ${name} »`, nowIso);
    batch.set(auditRef, audit);
    await batch.commit();
    return { terminalId: terminal.id, deviceId, deviceName: name, key, issuedAt: nowIso };
  }
  batch.set(db.doc(`biometricTerminalKeys/${terminal.id}`), { terminalId: terminal.id, schoolId: terminal.schoolId, keyHash: hashTerminalKey(key), status: "active", issuedAt: nowIso, issuedBy: caller.uid, revokedAt: null, revokedBy: null });
  batch.update(db.doc(`biometricTerminals/${terminal.id}`), { keyStatus: "active", keyIssuedAt: nowIso, keyRevokedAt: null, updatedAt: nowIso, updatedBy: caller.uid });
  const [auditRef, audit] = keyAudit(db, caller, terminal, "Clé du terminal créée", nowIso);
  batch.set(auditRef, audit);
  await batch.commit();
  return { terminalId: terminal.id, key, issuedAt: nowIso };
}

/**
 * Révoque une clé : l'appareil est refusé dès l'envoi suivant ; les autres appareils continuent.
 * Sans appareil (ou « pc ») : la clé du PC, comme avant.
 */
export async function revokeTerminalKey({ db, caller, terminalId, deviceId, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  const terminal = await readTerminalForKey(db, terminalId);
  const nowIso = new Date(nowMs).toISOString();
  const batch = db.batch();
  if (deviceId !== undefined && deviceId !== null && deviceId !== "" && deviceId !== PC_DEVICE_ID) {
    const device = typeof deviceId === "string" && /^[a-f0-9]{12}$/.test(deviceId) ? terminal.keyDevices?.[deviceId] : null;
    if (!device) throw refuse(404, "device-not-found", "Appareil introuvable pour ce terminal.");
    batch.set(db.doc(`biometricTerminalKeys/${deviceKeyDocId(terminal.id, deviceId)}`), { terminalId: terminal.id, schoolId: terminal.schoolId, deviceId, status: "revoked", keyHash: null, revokedAt: nowIso, revokedBy: caller.uid }, { merge: true });
    batch.update(db.doc(`biometricTerminals/${terminal.id}`), { [`keyDevices.${deviceId}.status`]: "revoked", [`keyDevices.${deviceId}.revokedAt`]: nowIso, updatedAt: nowIso, updatedBy: caller.uid });
    const [auditRef, audit] = keyAudit(db, caller, terminal, `Clé de l'appareil « ${device.name ?? ""} » révoquée`, nowIso);
    batch.set(auditRef, audit);
    await batch.commit();
    return { terminalId: terminal.id, deviceId, keyStatus: "revoked", revokedAt: nowIso };
  }
  batch.set(db.doc(`biometricTerminalKeys/${terminal.id}`), { terminalId: terminal.id, schoolId: terminal.schoolId, status: "revoked", keyHash: null, revokedAt: nowIso, revokedBy: caller.uid }, { merge: true });
  batch.update(db.doc(`biometricTerminals/${terminal.id}`), { keyStatus: "revoked", keyRevokedAt: nowIso, updatedAt: nowIso, updatedBy: caller.uid });
  const [auditRef, audit] = keyAudit(db, caller, terminal, "Clé du terminal révoquée", nowIso);
  batch.set(auditRef, audit);
  await batch.commit();
  return { terminalId: terminal.id, keyStatus: "revoked", revokedAt: nowIso };
}

/** Réglage du Super admin, terminal par terminal : « Carte ou empreinte » (par défaut) ou « Carte et empreinte ». */
export async function setTerminalVerificationRule({ db, caller, terminalId, rule, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  if (!VERIFICATION_RULES.includes(rule)) throw refuse(400, "invalid-argument", "Réglage invalide : « Carte ou empreinte » ou « Carte et empreinte ».");
  const terminal = await readTerminalForKey(db, terminalId);
  const nowIso = new Date(nowMs).toISOString();
  const batch = db.batch();
  batch.update(db.doc(`biometricTerminals/${terminal.id}`), { verificationRule: rule, updatedAt: nowIso, updatedBy: caller.uid });
  const [auditRef, audit] = keyAudit(db, caller, terminal, rule === "card_and_fingerprint" ? "Vérification réglée sur « Carte et empreinte »" : "Vérification réglée sur « Carte ou empreinte »", nowIso);
  batch.set(auditRef, audit);
  await batch.commit();
  return { terminalId: terminal.id, verificationRule: rule };
}

/** Phrase à taper, exactement (majuscules et espaces compris), pour supprimer un terminal. */
export const DELETE_TERMINAL_CONFIRMATION = "SUPPRIMER CE TERMINAL";

/** Champs gardés dans l'entrée lisible par l'école (décision de Pacifique, 21/12/2026) : jamais les notes, ni la clé, ni un autre champ libre. */
const SCHOOL_COPY_FIELDS = ["name", "brand", "model", "serialNumber", "location"];

/**
 * Suppression complète d'un terminal (oui de Pacifique, option A, 21/12/2026) : Super admin seul,
 * phrase « SUPPRIMER CE TERMINAL » tapée exactement. Dans une seule transaction :
 *  - entrée du journal de l'école (lue par son Administrateur et sa Coordination) : identifiant du terminal,
 *    nom, marque, modèle, n° de série, lieu ; qui et quand ;
 *  - si les notes ne sont pas vides : seconde entrée « platform » (illisible par l'école et la Coordination)
 *    avec les notes seulement ;
 *  - suppression de la clé puis de la fiche.
 * Les passages (biometricPassages) et les présences (attendance) ne sont ni lus ni touchés : ils gardent
 * le numéro de série et s'affichent « Terminal supprimé (n° de série) ». Un autre terminal qui indiquait
 * « remplacé par » celui-ci n'est pas modifié : l'information est gardée et notée au journal de l'école.
 */
export async function deleteTerminal({ db, caller, terminalId, confirmation, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  if (confirmation !== DELETE_TERMINAL_CONFIRMATION) throw refuse(400, "invalid-confirmation", `Confirmation invalide. Tapez exactement : ${DELETE_TERMINAL_CONFIRMATION}`);
  if (typeof terminalId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(terminalId)) throw refuse(400, "invalid-argument", "Terminal invalide.");
  const replacing = await db.collection("biometricTerminals").where("replacedByTerminalId", "==", terminalId).get();
  const replacedTerminalIds = replacing.docs.map((doc) => doc.id);
  // Toutes les clés du terminal (PC et autres appareils) partent avec lui.
  const deviceKeys = await db.collection("biometricTerminalKeys").where("terminalId", "==", terminalId).get();
  const keyIds = [...new Set([terminalId, ...deviceKeys.docs.map((doc) => doc.id)])];
  const nowIso = new Date(nowMs).toISOString();
  const terminalRef = db.doc(`biometricTerminals/${terminalId}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(terminalRef);
    if (!snapshot.exists) throw refuse(404, "not-found", "Terminal introuvable.");
    const terminal = { id: snapshot.id ?? terminalId, ...snapshot.data() };
    const actor = { actorId: caller.uid, actorRole: caller.role, actorName: caller.name ?? "Super Administrateur", source: "server", createdAt: nowIso, resourceType: "biometricTerminal", resourceId: terminal.id };
    const schoolAuditRef = db.collection("auditLogs").doc();
    transaction.set(schoolAuditRef, {
      id: schoolAuditRef.id, eventType: "biometric.terminal_deleted", schoolId: terminal.schoolId, ...actor,
      action: `Terminal biométrique supprimé : ${terminal.name ?? ""} (${terminal.serialNumber ?? ""})`,
      deletedTerminal: { terminalId: terminal.id, ...Object.fromEntries(SCHOOL_COPY_FIELDS.map((field) => [field, typeof terminal[field] === "string" ? terminal[field] : ""])) },
      ...(replacedTerminalIds.length ? { replacedTerminalIds } : {}),
    });
    const notes = typeof terminal.notes === "string" ? terminal.notes.trim() : "";
    if (notes) {
      const notesAuditRef = db.collection("auditLogs").doc();
      transaction.set(notesAuditRef, {
        id: notesAuditRef.id, eventType: "biometric.terminal_deleted_notes", schoolId: "platform", ...actor,
        action: "Notes du terminal biométrique supprimé", terminalId: terminal.id, terminalSchoolId: terminal.schoolId ?? null, notes,
      });
    }
    for (const keyId of keyIds) transaction.delete(db.doc(`biometricTerminalKeys/${keyId}`));
    transaction.delete(terminalRef);
    return { terminalId: terminal.id, serialNumber: terminal.serialNumber ?? "", deletedAt: nowIso };
  });
}

// ---------------------------------------------------------------------------
// Étape 5 : numéros simples et passages vus par l'école.
// Décision de Pacifique (18/12/2026) : les droits dépendent de QUI a pointé.
//  - passages d'ÉLÈVES : le Directeur de discipline, pour SES sections (règle unique des sections :
//    s'il couvre toutes les sections, toute l'école ; sans section, rien) ;
//  - passages d'ENSEIGNANTS : l'Administrateur et le Secrétaire, ensemble ;
//  - numéro inconnu (personne encore) : ces trois rôles peuvent le voir, l'attribuer (chacun à son
//    type de personne) ou l'ignorer.
// Personne d'autre, jamais pour une autre école ; chaque action est tracée ; une présence saisie
// à la main n'est jamais remplacée.
// ---------------------------------------------------------------------------
const STUDENT_DESK_ROLE = "discipline_director";
const PENDING_OUTCOMES = new Set(["to_check", "unknown_person", "incomplete"]);
/** Passages encore à traiter lus au plus, par type (numéro inconnu, à vérifier, incomplet). */
const PENDING_READ_LIMIT = 300;
const TEACHER_DESK_ROLES = ["school_admin", "secretary"];
const DESK_ROLES = [STUDENT_DESK_ROLE, ...TEACHER_DESK_ROLES];
const activeAccount = (user) => user && user.status !== "inactive" && user.active !== false && user.disabled !== true;

/** Lit le compte à jour dans la base (jamais seulement le jeton) et dit sur quoi il peut agir. */
export async function resolveDeskActor(db, caller, schoolId) {
  if (!DESK_ROLES.includes(caller?.role)) throw refuse(403, "permission-denied", "Action réservée au Directeur de discipline (élèves), à l'Administrateur et au Secrétaire (enseignants).");
  if (typeof schoolId !== "string" || !schoolId || caller.schoolId !== schoolId) throw refuse(403, "permission-denied", "Action refusée pour cette école.");
  const [userSnapshot, schoolSnapshot] = await Promise.all([db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get()]);
  const user = userSnapshot.exists ? userSnapshot.data() : null;
  if (!user || user.role !== caller.role || user.schoolId !== schoolId || !activeAccount(user)) throw refuse(403, "permission-denied", "Compte non autorisé.");
  const school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
  if (!school || school.status !== "active") throw refuse(409, "failed-precondition", "École inactive.");
  const students = caller.role === STUDENT_DESK_ROLE ? resolveSectionAuthority({ ...user, role: caller.role }, school) : null;
  return {
    uid: caller.uid, role: caller.role, name: caller.name ?? user.name ?? caller.uid, school,
    teachers: TEACHER_DESK_ROLES.includes(caller.role),
    /** Faux pour un Directeur de discipline sans section : il n'agit sur rien (règle du 13/12/2026). */
    hasScope: TEACHER_DESK_ROLES.includes(caller.role) || Boolean(students && (students.wholeSchool || students.sections.length > 0)),
    /** Section d'un élève couverte par ce Directeur de discipline ? */
    coversStudent: (student) => {
      if (!students) return false;
      if (students.wholeSchool) return true;
      const section = normalizeSchoolSection(student?.className ? getClassSection(student.className) : undefined);
      return Boolean(section) && students.sections.includes(section);
    },
  };
}

const notAllowed = (what) => refuse(403, "permission-denied", what);
function assertCanActOn(actor, personType, student) {
  if ((personType === "teacher" || personType === "staff") && !actor.teachers) throw notAllowed("Les passages du personnel sont traités par l'Administrateur et le Secrétaire.");
  if (personType === "student" && !actor.coversStudent(student)) {
    throw notAllowed(actor.role === STUDENT_DESK_ROLE ? "Cet élève n'est pas dans vos sections." : "Les passages des élèves sont traités par le Directeur de discipline.");
  }
}

export function deskAudit(db, transaction, actor, schoolId, eventType, action, resourceType, resourceId, nowIso) {
  const auditRef = db.collection("auditLogs").doc();
  transaction.set(auditRef, { id: auditRef.id, eventType, schoolId, actorId: actor.uid, actorRole: actor.role, actorName: actor.name,
    action, resourceType, resourceId: String(resourceId).slice(0, 400), source: "server", createdAt: nowIso });
}

/** Attribue (ou retire si number est vide) le numéro d'un élève ou d'un enseignant. Unique dans l'école. */
export async function assignBiometricNumber({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  const personType = body?.personType;
  const personId = typeof body?.personId === "string" ? body.personId.trim() : "";
  if (!["student", "teacher", "staff"].includes(personType) || !/^[A-Za-z0-9_-]{1,160}$/.test(personId)) throw refuse(400, "invalid-argument", "Personne invalide.");
  if (personType !== "student") assertCanActOn(actor, personType);
  const removing = body?.number === null || body?.number === "";
  const number = removing ? null : normalizeAssignableNumber(body?.number);
  if (!removing && !number) {
    throw refuse(400, "invalid-argument", terminalNumberToMatricule(String(body?.number ?? ""))
      ? "Ce numéro est un matricule : il est reconnu tout seul, il ne s'attribue pas."
      : "Numéro invalide : lettres et chiffres seulement (32 au plus), sans tiret.");
  }
  const nowIso = new Date(nowMs).toISOString();
  const personRef = db.doc(personType === "student" ? `students/${personId}` : personType === "staff" ? `personnelProfiles/${personId}` : `users/${personId}`);
  const existingForPerson = await db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).where("personId", "==", personId).get();

  return db.runTransaction(async (transaction) => {
    const personSnapshot = await transaction.get(personRef);
    const person = personSnapshot.exists ? personSnapshot.data() : null;
    const valid = person && person.schoolId === schoolId && (personType === "student"
      ? person.schoolYearId === actor.school.activeSchoolYearId && !person.deletedAt
      : personType === "staff" ? person.status !== "inactive" && person.active !== false && !person.deletedAt : person.role === "teacher");
    if (!valid) throw refuse(404, "not-found", personType === "student" ? "Élève introuvable dans l'année active de l'école." : "Membre du personnel introuvable dans l'école.");
    if (personType === "student") assertCanActOn(actor, "student", person);
    const targetRef = number ? db.doc(`biometricPersonNumbers/${personNumberId(schoolId, number)}`) : null;
    const target = targetRef ? await transaction.get(targetRef) : null;
    if (target?.exists && target.data()?.personId !== personId) throw refuse(409, "number-taken", `Le numéro ${number} est déjà attribué à une autre personne de l'école.`);
    for (const doc of existingForPerson.docs) {
      if (doc.data()?.kind === "enrollment") continue; // le résumé « empreinte et carte » reste
      if (!targetRef || doc.ref.path !== targetRef.path) transaction.delete(doc.ref);
    }
    if (targetRef && !target?.exists) {
      transaction.set(targetRef, { id: targetRef.path.split("/")[1], schoolId, number, personType, personId, assignedAt: nowIso, assignedBy: caller.uid, assignedByRole: caller.role });
    }
    deskAudit(db, transaction, actor, schoolId, "biometric.person_number", number ? `Numéro de terminal ${number} attribué` : "Numéro de terminal retiré", personType, personId, nowIso);
    return { personType, personId, number };
  });
}

/**
 * Tableau du jour : chacun ne voit que les passages qu'il peut traiter (élèves de ses sections pour le
 * Directeur de discipline ; enseignants pour l'Administrateur et le Secrétaire) et les numéros inconnus.
 * Jamais la clé ni son hash.
 */
export async function readBiometricOverview({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  if (!date) throw refuse(400, "invalid-argument", "Date invalide.");
  const [numbers, passages, terminals] = await Promise.all([
    db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).get(),
    db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get(),
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get(),
  ]);
  const studentCache = new Map();
  async function visible(personType, personId) {
    if (!personType) return actor.hasScope;
    if (personType === "teacher" || personType === "staff") return actor.teachers;
    if (actor.role !== STUDENT_DESK_ROLE) return false;
    if (!studentCache.has(personId)) {
      const snapshot = await db.doc(`students/${personId}`).get();
      const student = snapshot.exists ? snapshot.data() : null;
      studentCache.set(personId, Boolean(student && student.schoolId === schoolId && actor.coversStudent(student)));
    }
    return studentCache.get(personId);
  }
  const numberRows = [];
  const enrollments = new Map();
  for (const { kind, number, personType, personId, ...rest } of numbers.docs.map((doc) => doc.data())) {
    if (kind === "enrollment") { enrollments.set(`${personType}:${personId}`, rest); continue; }
    if (await visible(personType, personId)) numberRows.push({ number, personType, personId });
  }
  // Terminal supprimé (oui de Pacifique, 21/12/2026) : le passage reste, avec le numéro de série qu'il a gardé.
  const schoolTerminalIds = new Set(terminals.docs.map((doc) => doc.id));
  const passageRow = (passage) => {
    const deletedTerminalSerial = passage.terminalId && !schoolTerminalIds.has(passage.terminalId) ? String(passage.serialNumber ?? "") : null;
    const { id, personNumber, personType, personId, localDate, localTime, occurredAt, verification, outcome, flags, lateAfter, terminalId, terminalTime, clockDriftSeconds, correctedLocalTime, resolution, countedLater } = passage;
    return { id, personNumber, personType, personId, localDate, localTime, occurredAt, verification: verification ?? null, outcome, flags: Array.isArray(flags) ? flags : [], lateAfter: lateAfter ?? null, terminalId,
      terminalTime: terminalTime ?? null, clockDriftSeconds: clockDriftSeconds ?? null, correctedLocalTime: correctedLocalTime ?? null,
      // Lot 2 (écrans) : l'heure acceptée et son résultat, pour la fiche de présence ; « compté plus tard » avec qui.
      resolution: resolution ? { action: resolution.action, byName: resolution.byName ?? null, at: resolution.at ?? null, acceptedLocalTime: resolution.acceptedLocalTime ?? null, acceptedOutcome: passage.acceptedOutcome ?? null } : null,
      countedLater: countedLater ? { byName: countedLater.byName ?? null, at: countedLater.at ?? null } : null, deletedTerminalSerial };
  };
  const passageRows = [];
  // Ordre d'arrivée exact à heure égale : les tris par heure, plus bas, le gardent.
  for (const passage of passages.docs.map((doc) => doc.data()).sort(byPassageTime)) {
    if (!(await visible(passage.personType, passage.personId))) continue;
    passageRows.push(passageRow(passage));
  }
  // Lot 2 (écrans) : passages encore à traiter des autres jours (numéro inconnu sur plusieurs jours, heure à vérifier).
  // Lecture seule ; les passages déjà traités (acceptés, ignorés, comptés) ne reviennent pas.
  const pendingRows = [];
  if (body?.withPending === true) {
    const pendingSnapshots = await Promise.all([...PENDING_OUTCOMES].map((outcome) => db.collection("biometricPassages").where("schoolId", "==", schoolId).where("outcome", "==", outcome).limit(PENDING_READ_LIMIT).get()));
    for (const passage of pendingSnapshots.flatMap((snapshot) => snapshot.docs.map((doc) => doc.data())).sort(byPassageTime)) {
      if (passage.resolution || passage.schoolId !== schoolId || !(await visible(passage.personType, passage.personId))) continue;
      pendingRows.push(passageRow(passage));
    }
  }
  const people = await listDeskPeople(db, actor, schoolId, enrollments);
  const connection = await readAttendanceConnection({ db, schoolId, timeZone: resolveSchoolTimeZone(actor.school.timeZone) });
  let teachers = [];
  // Présences manuelles du personnel (25/12/2026) : Administrateur et Secrétaire seulement, jamais d'heure d'arrivée.
  let manual = [];
  if (actor.teachers) {
    const manualSnapshot = await db.collection("staffAttendance").where("schoolId", "==", schoolId).where("date", "==", date).get();
    manual = manualSnapshot.docs.map((doc) => doc.data()).map(({ personType, personId, status, reason, recordedAt, recordedByName }) => ({ personType, personId, status, reason, recordedAt, recordedByName: recordedByName ?? null }));
    const snapshot = await db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "teacher").get();
    teachers = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((user) => user.status !== "inactive" && user.active !== false)
      .map((user) => ({ id: user.id, name: typeof user.name === "string" ? user.name : "" }));
  }
  // État de chaque membre du personnel selon les règles définitives (25/12/2026) : demandé par la Fiche de présence et l'Accueil.
  let presence = null;
  let shownPassages = passageRows;
  const staffPassages = passageRows.some((passage) => passage.personType === "teacher" || passage.personType === "staff");
  if (actor.teachers && (body?.withStates === true || staffPassages)) {
    const dayPassages = passages.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
    // Un jour d'une année passée se lit avec les classes, l'horaire et les réglages de cette année-là.
    const yearId = dayPassages.find((passage) => passage.schoolYearId)?.schoolYearId;
    const context = await loadPresenceContext({ db, schoolId, school: actor.school, staff: true, nowMs, yearId, date });
    // H5 : le personnel n'est jamais jugé avec l'heure limite des élèves. Calcul à la lecture, rien n'est réécrit dans la base.
    shownPassages = staffPassageRows(context, { date, people, passages: passageRows });
    if (body?.withStates === true) presence = { states: staffPresence(context, { date, people, passages: dayPassages, manual }), terminal: terminalNotice(context) };
  }
  return {
    ...(presence ? { presence } : {}),
    scope: actor.role === STUDENT_DESK_ROLE ? "students" : "teachers",
    connection, numbers: numberRows, teachers, people, manual, timeZone: resolveSchoolTimeZone(actor.school.timeZone),
    passages: shownPassages.sort((left, right) => String(left.occurredAt).localeCompare(String(right.occurredAt))),
    pending: pendingRows.sort((left, right) => String(left.occurredAt).localeCompare(String(right.occurredAt))),
    terminals: terminals.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .map(({ id, name, location, status, lastSyncAt, timeZoneMismatch, clockNeedsCheck, replacedByTerminalId, verificationRule }) => ({ id, name: name ?? "", location: location ?? "", status: status ?? "unconfigured", lastSyncAt: lastSyncAt ?? null, timeZoneMismatch: timeZoneMismatch === true, clockNeedsCheck: clockNeedsCheck === true, replaced: Boolean(replacedByTerminalId), verificationRule: VERIFICATION_RULES.includes(verificationRule) ? verificationRule : DEFAULT_VERIFICATION_RULE })),
  };
}

/** École connectée à un terminal ? Lecture légère pour l'écran Présence (mêmes droits que le tableau du jour). */
export async function readBiometricConnection({ db, caller, body }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  return readAttendanceConnection({ db, schoolId, timeZone: resolveSchoolTimeZone(actor.school.timeZone) });
}

// Comptes du personnel de l'école (tous sauf parents et élèves).
const STAFF_ACCOUNT_ROLES = new Set(["school_admin", "secretary", "cashier", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor", "prefect", "librarian"]);
const personName = (value) => {
  if (!value) return "";
  if (typeof value.name === "string" && value.name.trim()) return value.name.trim();
  return [value.nom ?? value.lastName, value.postnom ?? value.middleName, value.prenom ?? value.firstName].filter((part) => typeof part === "string" && part.trim()).join(" ").trim();
};
/** « F » ou « M » seulement (pour « Présente » / « Présent ») ; sinon rien. */
const genderOf = (value) => {
  const raw = value?.gender ?? value?.sexe;
  return raw === "F" || raw === "M" ? raw : null;
};
const enrollmentView = (enrollment) => ({
  fingerprintAt: enrollment?.firstFingerprintAt ?? null,
  cardAt: enrollment?.firstCardAt ?? null,
  last: enrollment?.last ? { localDate: enrollment.last.localDate ?? null, localTime: enrollment.last.localTime ?? null, outcome: enrollment.last.outcome ?? null } : null,
});

/**
 * Liste « Numéro pour le terminal » : élèves des sections du Directeur de discipline (année active),
 * ou tout le personnel pour l'Administrateur et le Secrétaire. Numéro = matricule sans tirets ;
 * sans matricule : terminalNumber null (« Sans matricule »).
 */
export async function listDeskPeople(db, actor, schoolId, enrollments) {
  const rows = [];
  if (actor.role === STUDENT_DESK_ROLE) {
    if (!actor.hasScope || !actor.school.activeSchoolYearId) return rows;
    const snapshot = await db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", actor.school.activeSchoolYearId).get();
    for (const doc of snapshot.docs) {
      const student = doc.data();
      if (student.schoolId !== schoolId || student.status !== "ACTIVE" || student.deletedAt || !actor.coversStudent(student)) continue;
      rows.push({ personType: "student", personId: doc.id, name: personName(student), gender: genderOf(student), className: student.className ?? "", option: student.option ?? null,
        terminalNumber: matriculeToTerminalNumber(student.matricule) || null, ...enrollmentView(enrollments.get(`student:${doc.id}`)) });
    }
  } else if (actor.teachers) {
    const [profiles, users] = await Promise.all([
      db.collection("personnelProfiles").where("schoolId", "==", schoolId).get(),
      db.collection("users").where("schoolId", "==", schoolId).get(),
    ]);
    const usersById = new Map(users.docs.map((doc) => [doc.id, doc.data()]));
    const seen = new Set();
    for (const doc of profiles.docs) {
      const profile = doc.data();
      const id = String(profile.personnelId ?? doc.id);
      const user = usersById.get(id);
      if (profile.schoolId !== schoolId || profile.status === "inactive" || profile.active === false || profile.deletedAt) continue;
      if (user && (user.schoolId !== schoolId || !activeAccount(user) || !STAFF_ACCOUNT_ROLES.has(user.role))) continue;
      seen.add(id);
      const personType = user?.role === "teacher" ? "teacher" : "staff";
      rows.push({ personType, personId: id, name: personName(user) || personName(profile), gender: genderOf(user) ?? genderOf(profile), role: user?.role ?? null, jobTitle: profile.jobTitle ?? null,
        terminalNumber: matriculeToTerminalNumber(profile.matricule) || null, ...enrollmentView(enrollments.get(`${personType}:${id}`)) });
    }
    for (const [id, user] of usersById) {
      if (seen.has(id) || user.schoolId !== schoolId || !activeAccount(user) || !STAFF_ACCOUNT_ROLES.has(user.role)) continue;
      const personType = user.role === "teacher" ? "teacher" : "staff";
      rows.push({ personType, personId: id, name: personName(user), gender: genderOf(user), role: user.role, jobTitle: null, terminalNumber: null, ...enrollmentView(enrollments.get(`${personType}:${id}`)) });
    }
  }
  return rows.sort((left, right) => left.name.localeCompare(right.name, "fr"));
}

/**
 * « Empreinte et carte » d'UNE personne, pour les formulaires (élève, personnel, administrateur) :
 * numéro pour le terminal + empreinte / carte enregistrées (date du premier passage) + dernier passage.
 * Élève : Administrateur, Secrétaire, ou Directeur de discipline de sa section. Personnel : Administrateur,
 * Secrétaire. Super admin : l'administrateur d'une école (et tout le personnel). Jamais une autre école.
 */
export async function readPersonEnrollment({ db, caller, body }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const personId = typeof body?.personId === "string" ? body.personId.trim() : "";
  const isStudent = body?.personType === "student";
  if (!schoolId || !/^[A-Za-z0-9_-]{1,160}$/.test(personId) || !["student", "personnel"].includes(body?.personType)) throw refuse(400, "invalid-argument", "Personne invalide.");
  if (caller?.role === "super_admin") {
    if (isStudent) throw refuse(403, "permission-denied", "Action refusée.");
  } else {
    const allowed = isStudent ? ["school_admin", "secretary", STUDENT_DESK_ROLE] : TEACHER_DESK_ROLES;
    if (!allowed.includes(caller?.role) || caller.schoolId !== schoolId) throw refuse(403, "permission-denied", "Action refusée pour cette école.");
    const userSnapshot = await db.doc(`users/${caller.uid}`).get();
    const user = userSnapshot.exists ? userSnapshot.data() : null;
    if (!user || user.role !== caller.role || user.schoolId !== schoolId || !activeAccount(user)) throw refuse(403, "permission-denied", "Compte non autorisé.");
  }
  let personType; let matricule = null;
  if (isStudent) {
    const snapshot = await db.doc(`students/${personId}`).get();
    const student = snapshot.exists ? snapshot.data() : null;
    if (!student || student.schoolId !== schoolId || student.deletedAt) throw refuse(404, "not-found", "Élève introuvable dans cette école.");
    if (caller.role === STUDENT_DESK_ROLE) {
      const actor = await resolveDeskActor(db, caller, schoolId);
      if (!actor.coversStudent(student)) throw refuse(403, "permission-denied", "Cet élève n'est pas dans vos sections.");
    }
    personType = "student"; matricule = typeof student.matricule === "string" ? student.matricule : null;
  } else {
    const [profileSnapshot, userSnapshot] = await Promise.all([db.doc(`personnelProfiles/${personId}`).get(), db.doc(`users/${personId}`).get()]);
    const profile = profileSnapshot.exists ? profileSnapshot.data() : null;
    const user = userSnapshot.exists ? userSnapshot.data() : null;
    if ((!profile || profile.schoolId !== schoolId) && (!user || user.schoolId !== schoolId)) throw refuse(404, "not-found", "Membre du personnel introuvable dans cette école.");
    if ((profile && profile.schoolId !== schoolId) || (user && user.schoolId !== schoolId)) throw refuse(404, "not-found", "Membre du personnel introuvable dans cette école.");
    personType = user?.role === "teacher" ? "teacher" : "staff";
    matricule = typeof profile?.matricule === "string" ? profile.matricule : null;
  }
  const enrollmentSnapshot = await db.doc(`biometricPersonNumbers/${enrollmentId(schoolId, personType, personId)}`).get();
  const enrollment = enrollmentSnapshot.exists ? enrollmentSnapshot.data() : null;
  return { personType, personId, matricule, terminalNumber: matriculeToTerminalNumber(matricule) || null, ...enrollmentView(enrollment?.schoolId === schoolId ? enrollment : null) };
}

// ---------------------------------------------------------------------------
// Passages à traiter : accepter l'heure corrigée, ignorer, « Les compter aussi ».
// ---------------------------------------------------------------------------
const validPassageId = (value) => typeof value === "string" && /^bp__[A-Za-z0-9_-]{1,200}$/.test(value);

/** Lit la personne d'un passage dans une transaction et vérifie le droit d'agir. */
async function checkPassagePerson(db, transaction, actor, passage) {
  if (!passage.personType) {
    // Numéro inconnu : visible et ignorable par les trois rôles (aucun nom, aucune section).
    if (!actor.hasScope) throw notAllowed("Aucune section ne vous est attribuée.");
    return null;
  }
  if (passage.personType === "teacher" || passage.personType === "staff") { assertCanActOn(actor, passage.personType); return null; }
  const snapshot = await transaction.get(db.doc(`students/${passage.personId}`));
  const student = snapshot.exists ? snapshot.data() : null;
  if (!student || student.schoolId !== passage.schoolId) throw refuse(404, "not-found", "Élève introuvable dans cette école.");
  assertCanActOn(actor, "student", student);
  return student;
}

/** Écrit (ou garde) la présence d'un élève : jamais par-dessus une saisie à la main ; la plus tôt du jour gagne. */
function writeStudentAttendance(transaction, ref, existing, record) {
  if (existing && existing.source !== "biometric") return { written: false, manualKept: true };
  if (existing && !(typeof existing.recordedAt === "string" && existing.recordedAt > record.recordedAt)) return { written: false, manualKept: false };
  transaction.set(ref, record);
  return { written: true, manualKept: false };
}

/**
 * « Accepter l'heure corrigée » : crée la présence à l'heure corrigée proposée par le serveur, avec la trace
 * (qui, quand, heure d'origine, heure acceptée). Une présence saisie à la main n'est jamais remplacée (refus).
 */
export async function acceptPassageTime({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  if (!validPassageId(body?.passageId)) throw refuse(400, "invalid-argument", "Passage invalide.");
  const timeZone = resolveSchoolTimeZone(actor.school.timeZone);
  const nowIso = new Date(nowMs).toISOString();
  const passageRef = db.doc(`biometricPassages/${body.passageId}`);

  const [pauses, stored] = await Promise.all([readPauses(db, schoolId), passageRef.get()]);
  const yearId = stored.exists ? stored.data().schoolYearId : "";
  const current = await readClassHours({ db, schoolId, schoolYearId: yearId, nowMs });
  const past = stored.exists && stored.data().schoolId === schoolId && stored.data().correctedLocalDate < schoolToday(nowMs, timeZone);
  const hours = past ? await withPastHours({ db, schoolId, schoolYearId: yearId, timeZone, hours: current }) : current;

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(passageRef);
    const passage = snapshot.exists ? snapshot.data() : null;
    // Passage absent ou d'une autre école : même réponse (rien à deviner).
    if (!passage || passage.schoolId !== schoolId) throw refuse(404, "not-found", "Passage introuvable dans cette école.");
    if (!passage.personId || !passage.personType) throw refuse(409, "unknown-person", "Numéro inconnu : attribuez d'abord le numéro à une personne.");
    const student = await checkPassagePerson(db, transaction, actor, passage);
    if (passage.resolution) throw refuse(409, "already-resolved", "Ce passage a déjà été traité.");
    if (passage.outcome !== "to_check" || !passage.correctedLocalTime || !passage.correctedLocalDate) throw refuse(409, "failed-precondition", "Ce passage n'a pas d'heure corrigée à accepter.");

    const [hour, minute] = String(passage.correctedLocalTime).split(":").map(Number);
    const [year, month, day] = String(passage.correctedLocalDate).split("-").map(Number);
    const acceptedAtUtc = new Date(wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone)).toISOString();
    const weekday = SCHOOL_DAYS[new Date(`${passage.correctedLocalDate}T12:00:00Z`).getUTCDay()] ?? null;
    if (student && student.schoolYearId !== passage.schoolYearId) throw refuse(409, "failed-precondition", "L'élève n'est plus dans l'année de ce passage.");
    const settingsSnapshot = await transaction.get(db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, passage.schoolYearId)}`));
    const settings = settingsSnapshot.exists ? settingsSnapshot.data() : undefined;
    const teacher = passage.personType === "teacher" ? { sections: await teacherDaySections({ db, schoolId, schoolYearId: passage.schoolYearId, userId: passage.personId, settings }) } : null;
    const rule = resolveArrivalRule(settings, student ? { className: student.className, option: student.option, shift: studentShift({ schoolId, yearId, ...hours, settings }, student, passage.correctedLocalDate) } : teacher, pausedOn(pauses, actor.school, { ...(student ?? {}), type: passage.personType }, passage.correctedLocalDate) ? null : weekday);
    const after = student && rule.schoolDay && studentAfterClasses({ schoolId, yearId, ...hours, settings }, student, passage.correctedLocalDate, passage.correctedLocalTime, rule.lateAfter);
    const outcome = after ? AFTER_CLASSES : rule.schoolDay ? arrivalStatus(hour * 60 + minute, rule.lateAfter).status : "not_school_day";

    let attendanceWritten = false;
    const enrollmentRef = db.doc(`biometricPersonNumbers/${enrollmentId(schoolId, passage.personType, passage.personId)}`);
    const enrollmentPrior = await transaction.get(enrollmentRef);
    if (student && (outcome === "present" || outcome === "late")) {
      const attendanceRef = db.doc(`attendance/${attendanceId(schoolId, passage.schoolYearId, passage.personId, passage.correctedLocalDate)}`);
      const existingSnapshot = await transaction.get(attendanceRef);
      const existing = existingSnapshot.exists ? existingSnapshot.data() : null;
      if (existing && existing.source !== "biometric") throw refuse(409, "manual-attendance", "Une présence a déjà été saisie à la main pour ce jour : elle n'est jamais remplacée.");
      attendanceWritten = writeStudentAttendance(transaction, attendanceRef, existing, {
        id: attendanceRef.path.split("/")[1], schoolId, schoolYearId: passage.schoolYearId, studentId: passage.personId, attendanceDate: passage.correctedLocalDate,
        status: outcome, recordedAt: acceptedAtUtc, recordedBy: `terminal:${passage.terminalId}`, source: "biometric", biometricPassageId: passage.id,
        acceptedBy: caller.uid, acceptedAt: nowIso,
      }).written;
    }
    const resolution = {
      action: "accepted", by: caller.uid, byRole: caller.role, byName: actor.name, at: nowIso,
      originalTerminalTime: passage.terminalTime ?? null, originalLocalTime: passage.localTime ?? null,
      acceptedLocalDate: passage.correctedLocalDate, acceptedLocalTime: passage.correctedLocalTime, acceptedAtUtc,
    };
    transaction.update(passageRef, { resolution, acceptedOutcome: outcome, attendanceWritten: passage.attendanceWritten === true || attendanceWritten });
    const enrollment = enrollmentAfterPassage(enrollmentPrior.exists ? enrollmentPrior.data() : null, {
      schoolId, personType: passage.personType, personId: passage.personId, personNumber: passage.personNumber, verification: passage.verification,
      occurredAt: acceptedAtUtc, localDate: passage.correctedLocalDate, localTime: passage.correctedLocalTime, outcome,
    }, nowIso);
    if (enrollment) transaction.set(enrollmentRef, enrollment);
    deskAudit(db, transaction, actor, schoolId, "biometric.passage_accepted", `Heure corrigée acceptée : ${passage.localTime ?? "?"} → ${passage.correctedLocalTime} (n° ${passage.personNumber})`, "biometricPassage", passage.id, nowIso);
    return { passageId: passage.id, outcome, attendanceWritten, resolution };
  });
}

/** « Ignorer » : le passage reste gardé (rien n'est effacé), marqué ignoré avec qui et quand. 100 au plus. */
export async function ignorePassages({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  const ids = Array.isArray(body?.passageIds) ? [...new Set(body.passageIds)] : [];
  if (!ids.length || ids.length > 100 || !ids.every(validPassageId)) throw refuse(400, "invalid-argument", "Liste de passages invalide (1 à 100).");
  const nowIso = new Date(nowMs).toISOString();
  return db.runTransaction(async (transaction) => {
    const refs = ids.map((id) => db.doc(`biometricPassages/${id}`));
    const passages = [];
    for (const ref of refs) {
      const snapshot = await transaction.get(ref);
      const passage = snapshot.exists ? snapshot.data() : null;
      if (!passage || passage.schoolId !== schoolId) throw refuse(404, "not-found", "Passage introuvable dans cette école.");
      await checkPassagePerson(db, transaction, actor, passage);
      if (passage.resolution) throw refuse(409, "already-resolved", "Un de ces passages a déjà été traité.");
      if (!PENDING_OUTCOMES.has(passage.outcome)) throw refuse(409, "failed-precondition", "Seuls les passages à traiter peuvent être ignorés.");
      passages.push(passage);
    }
    const resolution = { action: "ignored", by: caller.uid, byRole: caller.role, byName: actor.name, at: nowIso };
    refs.forEach((ref) => transaction.update(ref, { resolution }));
    deskAudit(db, transaction, actor, schoolId, "biometric.passages_ignored", `${ids.length} passage(s) ignoré(s)`, "biometricPassage", ids.join(","), nowIso);
    return { ignored: ids.length, resolution };
  });
}

/**
 * « Les compter aussi » : après l'attribution d'un numéro, compte aussi, sur action explicite, les passages
 * déjà reçus avec ce numéro (restés « numéro inconnu »). Même calcul qu'à la réception ; une présence
 * saisie à la main n'est jamais remplacée ; tracé sur chaque passage et dans l'historique.
 */
export async function countPastPassages({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId);
  const matricule = terminalNumberToMatricule(String(body?.number ?? ""));
  const number = matricule ? matricule.terminalNumber : normalizeAssignableNumber(body?.number);
  if (!number) throw refuse(400, "invalid-argument", "Numéro invalide.");
  const person = await findPersonByNumber(db, schoolId, actor.school.activeSchoolYearId, number);
  if (!person) throw refuse(409, "unknown-person", "Ce numéro n'est encore relié à personne dans l'école.");
  const mapping = { personType: person.type, personId: person.id };
  let student = null;
  if (person.type === "student") {
    const snapshot = await db.doc(`students/${person.id}`).get();
    student = snapshot.exists ? snapshot.data() : null;
    if (!student || student.schoolId !== schoolId || student.deletedAt) throw refuse(404, "not-found", "Élève introuvable dans cette école.");
    assertCanActOn(actor, "student", student);
  } else {
    assertCanActOn(actor, person.type);
  }
  const nowIso = new Date(nowMs).toISOString();
  const found = await db.collection("biometricPassages").where("schoolId", "==", schoolId).where("personNumber", "==", number).get();
  const pending = found.docs.map((doc) => doc.data()).filter((passage) => passage.outcome === "unknown_person" && !passage.resolution).slice(0, 500);
  const summary = { counted: 0, attendanceWritten: 0, manualKept: 0, skipped: 0 };
  const settingsCache = new Map(), pauses = pending.length ? await readPauses(db, schoolId) : [];
  const timeZone = resolveSchoolTimeZone(actor.school.timeZone), today = schoolToday(nowMs, timeZone), pastHours = new Map();
  /** Comme à la réception : heures du jour du passage s'il est passé, heures en vigueur le jour même. */
  const hoursFor = async (yearId, date) => {
    const current = await readClassHours({ db, schoolId, schoolYearId: yearId, nowMs });
    if (date >= today) return current;
    if (!pastHours.has(yearId)) pastHours.set(yearId, await withPastHours({ db, schoolId, schoolYearId: yearId, timeZone, hours: current }));
    return pastHours.get(yearId);
  };
  const countedLater = { by: caller.uid, byRole: caller.role, byName: actor.name, at: nowIso };

  for (const passage of pending) {
    // Un élève compte seulement dans l'année de ses passages (jamais vers une autre année).
    if (student && student.schoolYearId !== passage.schoolYearId) { summary.skipped += 1; continue; }
    if (!settingsCache.has(passage.schoolYearId)) {
      const snapshot = await db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, passage.schoolYearId)}`).get();
      settingsCache.set(passage.schoolYearId, snapshot.exists ? snapshot.data() : undefined);
    }
    const rule = passage.verificationRule === "card_and_fingerprint" ? "card_and_fingerprint" : DEFAULT_VERIFICATION_RULE;
    const verificationOk = rule === "card_and_fingerprint" ? passage.verification === "card_and_fingerprint" : passage.verification !== "combination";
    const weekday = SCHOOL_DAYS[new Date(`${passage.localDate}T12:00:00Z`).getUTCDay()] ?? null;
    const flags = Array.isArray(passage.flags) ? [...passage.flags] : [];
    let outcome; let status = null; let arrival = { schoolDay: true, lateAfter: null };
    if (!verificationOk) outcome = rule === "card_and_fingerprint" ? "incomplete" : "to_check";
    else {
      const hours = student ? await hoursFor(passage.schoolYearId, passage.localDate) : null;
      const teacher = person.type === "teacher" ? { sections: await teacherDaySections({ db, schoolId, schoolYearId: passage.schoolYearId, userId: person.id, settings: settingsCache.get(passage.schoolYearId) }) } : null;
      arrival = resolveArrivalRule(settingsCache.get(passage.schoolYearId), student ? { className: student.className, option: student.option, shift: studentShift({ schoolId, yearId: passage.schoolYearId, ...hours, settings: settingsCache.get(passage.schoolYearId) }, student, passage.localDate) } : teacher, pausedOn(pauses, actor.school, { ...(student ?? {}), type: person.type }, passage.localDate) ? null : weekday);
      if (!arrival.schoolDay) outcome = "not_school_day";
      else {
        const [h, m] = String(passage.localTime).split(":").map(Number);
        const computed = arrivalStatus(h * 60 + m, arrival.lateAfter);
        status = computed.status; outcome = status;
        if (computed.ruleMissing && !flags.includes("late_rule_missing")) flags.push("late_rule_missing");
        if (student && studentAfterClasses({ schoolId, yearId: passage.schoolYearId, ...hours, settings: settingsCache.get(passage.schoolYearId) }, student, passage.localDate, passage.localTime, arrival.lateAfter)) { outcome = AFTER_CLASSES; status = null; }
      }
    }
    const passageRef = db.doc(`biometricPassages/${passage.id}`);
    const result = await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(passageRef);
      const current = fresh.exists ? fresh.data() : null;
      if (!current || current.outcome !== "unknown_person" || current.resolution) return "skipped";
      const enrollmentRef = db.doc(`biometricPersonNumbers/${enrollmentId(schoolId, mapping.personType, mapping.personId)}`);
      const enrollmentPrior = await transaction.get(enrollmentRef);
      let written = false; let manualKept = false;
      if (student && (status === "present" || status === "late")) {
        const attendanceRef = db.doc(`attendance/${attendanceId(schoolId, passage.schoolYearId, mapping.personId, passage.localDate)}`);
        const existingSnapshot = await transaction.get(attendanceRef);
        ({ written, manualKept } = writeStudentAttendance(transaction, attendanceRef, existingSnapshot.exists ? existingSnapshot.data() : null, {
          id: attendanceRef.path.split("/")[1], schoolId, schoolYearId: passage.schoolYearId, studentId: mapping.personId, attendanceDate: passage.localDate,
          status, recordedAt: passage.occurredAt, recordedBy: `terminal:${passage.terminalId}`, source: "biometric", biometricPassageId: passage.id,
          countedLaterBy: caller.uid, countedLaterAt: nowIso,
        }));
      }
      transaction.update(passageRef, {
        personType: mapping.personType, personId: mapping.personId, outcome, lateAfter: arrival.lateAfter,
        flags: manualKept ? [...flags, "manual_kept"] : flags, attendanceWritten: written, countedLater,
      });
      const enrollment = enrollmentAfterPassage(enrollmentPrior.exists ? enrollmentPrior.data() : null,
        { schoolId, personType: mapping.personType, personId: mapping.personId, ...passage, outcome }, nowIso);
      if (enrollment) transaction.set(enrollmentRef, enrollment);
      return written ? "written" : manualKept ? "manual" : "counted";
    });
    if (result === "skipped") { summary.skipped += 1; continue; }
    summary.counted += 1;
    if (result === "written") summary.attendanceWritten += 1;
    if (result === "manual") summary.manualKept += 1;
  }
  await db.runTransaction(async (transaction) => {
    deskAudit(db, transaction, actor, schoolId, "biometric.passages_counted_later", `N° ${number} : ${summary.counted} ancien(s) passage(s) compté(s)`, mapping.personType, mapping.personId, nowIso);
  });
  return { number, personType: mapping.personType, personId: mapping.personId, ...summary };
}

// ---------------------------------------------------------------------------
// Super admin : passages et terminaux de toutes les écoles (lecture seule ; oui de Pacifique, 22/12/2026).
// Matricule seul : jamais de nom, de photo ni de donnée d'argent dans les réponses. Aucune écriture.
// ---------------------------------------------------------------------------
/** Au plus 500 passages par lecture (une date à la fois) ; au-delà, l'écran le dit et propose de choisir une école. */
export const PLATFORM_PASSAGES_LIMIT = 500;
/** La date du dernier refus de clé est notée au plus une fois toutes les 10 minutes par terminal. */
export const KEY_REFUSAL_NOTE_MS = 10 * 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * « Clé refusée » : sur la fiche du terminal dont le numéro de série a été envoyé, seulement la date du dernier
 * refus (jamais la clé envoyée). Une écriture qui échoue ne change pas la réponse (toujours « Clé du terminal refusée »).
 */
async function noteKeyRefusal(db, candidates, nowMs) {
  for (const candidate of candidates) {
    const last = Date.parse(String(candidate.lastKeyRefusedAt ?? ""));
    if (Number.isFinite(last) && nowMs - last < KEY_REFUSAL_NOTE_MS) continue;
    try { await db.doc(`biometricTerminals/${candidate.id}`).update({ lastKeyRefusedAt: new Date(nowMs).toISOString() }); } catch { /* le refus reste le même */ }
  }
}

function requirePlatformSuperAdmin(caller) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Lecture réservée au super administrateur.");
}

/** Résultat montré au Super admin : reçu, numéro inconnu ou à vérifier. */
export function platformPassageResult(outcome) {
  if (outcome === "unknown_person") return "unknown_number";
  if (outcome === "to_check" || outcome === "incomplete") return "to_check";
  return "received";
}
const platformVerification = (value) => (value === "card" || value === "fingerprint" ? value : value === "card_and_fingerprint" || value === "combination" ? "card_and_fingerprint" : null);
const safeSchoolId = (value) => (typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value.trim()) ? value.trim() : "");

async function readSchoolsById(db, schoolIds) {
  const schools = new Map();
  await Promise.all([...new Set(schoolIds)].filter(Boolean).map(async (schoolId) => {
    const snapshot = await db.doc(`schools/${schoolId}`).get();
    const school = snapshot.exists ? snapshot.data() : null;
    schools.set(schoolId, { name: typeof school?.name === "string" ? school.name : "", timeZone: resolveSchoolTimeZone(school?.timeZone) });
  }));
  return schools;
}

const textOrder = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
/** Heure du passage d'abord ; à heure égale, ordre exact d'arrivée : réception, puis numéro d'événement du terminal. */
export function byPassageTime(left, right) {
  return textOrder(String(left.occurredAt ?? ""), String(right.occurredAt ?? "")) || textOrder(String(left.receivedAt ?? ""), String(right.receivedAt ?? ""))
    || (left.terminalId === right.terminalId ? Number(left.eventNo ?? 0) - Number(right.eventNo ?? 0) : 0) || textOrder(String(left.id ?? ""), String(right.id ?? ""));
}

/** Début et fin d'une date, en heure universelle, dans tous les fuseaux des écoles (Kinshasa et Lubumbashi toujours comptés). */
function dayRange(date, timeZones) {
  const [year, month, day] = date.split("-").map(Number);
  const midnights = (shift) => [...new Set(["Africa/Kinshasa", "Africa/Lubumbashi", ...timeZones])].map((timeZone) => {
    const wall = new Date(Date.UTC(year, month - 1, day + shift));
    return wallTimeToInstant({ year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate(), hour: 0, minute: 0, second: 0 }, timeZone);
  });
  return { start: new Date(Math.min(...midnights(0))).toISOString(), end: new Date(Math.max(...midnights(1))).toISOString() };
}

/**
 * Les passages les plus récents d'une date, toutes écoles mélangées. La base les donne déjà du plus récent au plus ancien (heure
 * seule : aucun index à ajouter) ; on lit page par page jusqu'au plafond. Avant, 500 passages quelconques étaient lus, puis triés.
 */
async function newestPassagesOfDay(db, date, timeZones) {
  const { start, end } = dayRange(date, timeZones);
  const query = db.collection("biometricPassages").where("occurredAt", ">=", start).where("occurredAt", "<", end).orderBy("occurredAt", "desc");
  const found = [];
  let after = null;
  for (;;) {
    const page = (await (after ? query.startAfter(after) : query).limit(PLATFORM_PASSAGES_LIMIT + 1).get()).docs;
    found.push(...page.map((doc) => doc.data()).filter((passage) => passage.localDate === date));
    after = page.at(-1);
    // Les passages de la même seconde que le dernier gardé sont tous lus : leur ordre d'arrivée reste juste au bord de la page.
    if (page.length <= PLATFORM_PASSAGES_LIMIT || (found.length > PLATFORM_PASSAGES_LIMIT && String(after.data().occurredAt) < String(found[PLATFORM_PASSAGES_LIMIT - 1].occurredAt))) return found;
  }
}

/** « Passages des terminaux » : une date, toutes les écoles ou une seule ; tous les passages, du plus récent au plus ancien (29/12/2026). */
export async function readPlatformPassages({ db, caller, body }) {
  requirePlatformSuperAdmin(caller);
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  if (!date) throw refuse(400, "invalid-argument", "Date invalide.");
  const schoolId = safeSchoolId(body?.schoolId);
  // Une école : sa journée entière, comme sur ses propres écrans. Toutes : les plus récents d'abord, dans le fuseau de chacune.
  const docs = schoolId
    ? (await db.collection("biometricPassages").where("localDate", "==", date).where("schoolId", "==", schoolId).get()).docs.map((doc) => doc.data())
    : await newestPassagesOfDay(db, date, (await db.collection("schools").get()).docs.map((doc) => resolveSchoolTimeZone(doc.data().timeZone)));
  const kept = docs.sort((left, right) => byPassageTime(right, left)).slice(0, PLATFORM_PASSAGES_LIMIT);
  const schools = await readSchoolsById(db, kept.map((passage) => String(passage.schoolId ?? "")));
  // 23/12/2026 (demande de Pacifique) : « Terminaux et appareils » ne compte que les terminaux en service.
  // Les passages d'un terminal désactivé, remplacé ou supprimé sont comptés ici à part, pour que les deux écrans s'expliquent.
  const terminalIds = [...new Set(kept.map((passage) => String(passage.terminalId ?? "")))];
  const inService = new Map(await Promise.all(terminalIds.map(async (terminalId) => {
    if (!terminalId) return [terminalId, false];
    const snapshot = await db.doc(`biometricTerminals/${terminalId}`).get();
    const terminal = snapshot.exists ? snapshot.data() : null;
    return [terminalId, Boolean(terminal && !terminal.replacedByTerminalId && terminal.status !== "disabled")];
  })));
  const outOfServicePassages = kept.filter((passage) => !inService.get(String(passage.terminalId ?? ""))).length;
  const passages = kept.map((passage) => ({
    schoolId: String(passage.schoolId ?? ""),
    schoolName: schools.get(String(passage.schoolId ?? ""))?.name ?? "",
    number: String(passage.personNumber ?? ""),
    localDate: String(passage.localDate ?? date),
    localTime: String(passage.localTime ?? ""),
    occurredAt: String(passage.occurredAt ?? ""),
    verification: platformVerification(passage.verification),
    result: platformPassageResult(passage.outcome),
  }));
  return { date, schoolId: schoolId || null, limit: PLATFORM_PASSAGES_LIMIT, truncated: docs.length > PLATFORM_PASSAGES_LIMIT, readAt: new Date().toISOString(), outOfServicePassages, passages };
}

const toMs = (value) => {
  if (typeof value === "string") { const ms = Date.parse(value); return Number.isFinite(ms) ? ms : null; }
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && typeof value.seconds === "number") return value.seconds * 1000;
  return null;
};
const isoOrNull = (ms) => (ms === null ? null : new Date(ms).toISOString());
const localDateIn = (timeZone, nowMs) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));

/**
 * Couleur d'une ligne « Terminaux et appareils ».
 * Vert ou rouge seulement (Pacifique, 25/12/2026). Rouge : rien reçu depuis plus de 24 heures, clé ou mot de passe refusé,
 * écart d'horloge ou de fuseau, aucune clé active, rien reçu encore. closed : l'école est restée fermée depuis le dernier envoi
 * (nuit, week-end, vacances), un terminal muet est alors normal.
 */
export function terminalHealth({ lastReceivedMs, lastKeyRefusedMs, createdMs, clockNeedsCheck, timeZoneMismatch, hasKey, nowMs, closed = false, state = null }) {
  const reasons = [];
  if (lastKeyRefusedMs !== null && nowMs - lastKeyRefusedMs < 7 * DAY_MS && (lastReceivedMs === null || lastKeyRefusedMs > lastReceivedMs)) reasons.push("key_refused");
  if (closed) { /* école fermée : rien à signaler sur l'absence d'envoi */ }
  else if (lastReceivedMs !== null && nowMs - lastReceivedMs >= 7 * DAY_MS) reasons.push("nothing_7_days");
  else if (lastReceivedMs === null && createdMs !== null && nowMs - createdMs >= 7 * DAY_MS) reasons.push("nothing_7_days");
  if (!closed && lastReceivedMs !== null && nowMs - lastReceivedMs >= DAY_MS && nowMs - lastReceivedMs < 7 * DAY_MS) reasons.push("not_read_1_day");
  if (lastReceivedMs === null && !reasons.includes("nothing_7_days")) reasons.push("never_received");
  if (state === "unreachable" && reasons.includes("not_read_1_day")) reasons.push("unreachable");
  if (state === "password-refused") reasons.push("password_refused");
  if (clockNeedsCheck || state === "clock-wrong") reasons.push("clock");
  if (timeZoneMismatch) reasons.push("time_zone");
  if (!hasKey) reasons.push("no_key");
  return { status: reasons.length ? "red" : "green", reasons };
}

/** Passages d'un terminal pour un jour : total, et le détail par résultat (mêmes mots que « Passages des terminaux »). */
async function countPassagesByResult(query) {
  const docs = (await (typeof query.select === "function" ? query.select("outcome") : query).get()).docs;
  const counts = { total: docs.length, received: 0, unknown_number: 0, to_check: 0 };
  for (const doc of docs) counts[platformPassageResult(doc.data()?.outcome)] += 1;
  return counts;
}

/** L'école est-elle restée fermée depuis cet envoi ? Lu seulement pour un terminal muet depuis plus de 24 heures. */
async function closedSince(db, schoolId, fromMs, nowMs) {
  const snapshot = await db.doc(`schools/${schoolId}`).get(), school = snapshot.exists ? snapshot.data() : null;
  const schoolYearId = school?.activeSchoolYearId;
  if (!schoolYearId) return false;
  const [hours, pauses, settings] = await Promise.all([readClassHours({ db, schoolId, schoolYearId, nowMs }), readPauses(db, schoolId), db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, schoolYearId)}`).get()]);
  return !schoolOpenBetween({ ...hours, pauses, settings: settings.exists ? settings.data() : undefined, sections: getSchoolSections(school), timeZone: resolveSchoolTimeZone(school.timeZone), fromMs, toMs: nowMs });
}

/** « Terminaux et appareils » : une ligne par école et par appareil (clé active), avec sa couleur. */
export async function readPlatformTerminals({ db, caller, nowMs = Date.now() }) {
  requirePlatformSuperAdmin(caller);
  const terminals = (await db.collection("biometricTerminals").get()).docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((terminal) => !terminal.replacedByTerminalId && terminal.status !== "disabled");
  const schools = await readSchoolsById(db, terminals.map((terminal) => String(terminal.schoolId ?? "")));
  const rows = [];
  for (const terminal of terminals) {
    const schoolId = String(terminal.schoolId ?? "");
    const school = schools.get(schoolId) ?? { name: "", timeZone: DEFAULT_SCHOOL_TIME_ZONE };
    const today = localDateIn(school.timeZone, nowMs);
    const counted = await countPassagesByResult(db.collection("biometricPassages").where("terminalId", "==", terminal.id).where("localDate", "==", today));
    const passagesToday = counted.total;
    const passagesTodayByResult = { received: counted.received, unknownNumber: counted.unknown_number, toCheck: counted.to_check };
    const keyDevices = terminal.keyDevices && typeof terminal.keyDevices === "object" ? terminal.keyDevices : {};
    const devices = [];
    // Comme l'écran du terminal : avant les appareils, tous les envois venaient du PC (son dernier envoi = celui du terminal).
    const otherSent = Object.entries(keyDevices).some(([deviceId, device]) => deviceId !== PC_DEVICE_ID && device?.lastSyncAt);
    if (terminal.keyStatus === "active") devices.push({ deviceId: PC_DEVICE_ID, name: PC_DEVICE_NAME, lastSyncMs: toMs(keyDevices[PC_DEVICE_ID]?.lastSyncAt) ?? (otherSent ? null : toMs(terminal.lastSyncAt)), syncVersion: cleanSyncVersion(keyDevices[PC_DEVICE_ID]?.syncVersion) });
    for (const [deviceId, device] of Object.entries(keyDevices)) {
      if (deviceId === PC_DEVICE_ID || device?.status !== "active") continue;
      devices.push({ deviceId, name: String(device.name ?? ""), lastSyncMs: toMs(device.lastSyncAt), syncVersion: cleanSyncVersion(device.syncVersion) });
    }
    const hasKey = devices.length > 0;
    if (!hasKey) devices.push({ deviceId: null, name: "", lastSyncMs: toMs(terminal.lastSyncAt), syncVersion: null });
    const lastKeyRefusedMs = toMs(terminal.lastKeyRefusedAt);
    const coverage = await db.doc(`${TERMINAL_COVERAGE}/${terminal.id}`).get();
    const state = coverageOf(coverage.exists ? coverage.data() : null, schoolId).state;
    for (const device of devices) {
      const silent = device.lastSyncMs !== null && nowMs - device.lastSyncMs >= DAY_MS;
      const closed = silent && await closedSince(db, schoolId, device.lastSyncMs, nowMs).catch(() => false);
      const health = terminalHealth({ lastReceivedMs: device.lastSyncMs, lastKeyRefusedMs, createdMs: toMs(terminal.createdAt), clockNeedsCheck: terminal.clockNeedsCheck === true, timeZoneMismatch: terminal.timeZoneMismatch === true, hasKey, nowMs, closed, state });
      rows.push({
        schoolId, schoolName: school.name, terminalId: terminal.id, terminalName: String(terminal.name ?? ""),
        deviceId: device.deviceId, deviceName: device.name, lastReceivedAt: isoOrNull(device.lastSyncMs), passagesToday, passagesTodayByResult,
        clockOffsetSeconds: typeof terminal.lastClockOffsetSeconds === "number" ? terminal.lastClockOffsetSeconds : null,
        timeZone: school.timeZone, lastKeyRefusedAt: isoOrNull(lastKeyRefusedMs),
        // Version envoyée par Acadéa Sync (en-tête x-acadea-sync-version) ; « — » à l'écran tant qu'il n'en envoie pas.
        syncVersion: device.syncVersion, ...health,
      });
    }
  }
  const order = { red: 0, green: 1 };
  rows.sort((left, right) => order[left.status] - order[right.status] || left.schoolName.localeCompare(right.schoolName, "fr") || left.terminalName.localeCompare(right.terminalName, "fr") || left.deviceName.localeCompare(right.deviceName, "fr"));
  return { checkedAt: new Date(nowMs).toISOString(), rows };
}

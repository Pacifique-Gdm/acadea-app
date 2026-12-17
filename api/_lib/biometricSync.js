// Acadéa-Sync, étapes 4 et 5 (17/12/2026) : réception des passages du terminal d'empreintes,
// clés des terminaux et numéros simples des élèves et enseignants.
//
// Ce que le programme de l'école envoie, et rien d'autre :
//   en-tête  x-acadea-terminal-key : la clé du terminal (gardée sur le PC de l'école) ;
//   corps    { serialNumber, clockOffsetSeconds, events: [{ eventId, personNumber, occurredAt, verifyMode }] }.
// Jamais d'empreinte, de photo ni de nom : tout autre champ fait refuser l'envoi entier.
// Le serveur ne garde que l'empreinte numérique (sha256) de la clé, dans « biometricTerminalKeys »,
// collection fermée à tous les écrans (règle générale « tout refuser » de firestore.rules).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getClassSection } from "./timetableValidationBundle.js";

export const TERMINAL_KEY_HEADER = "x-acadea-terminal-key";
export const DEFAULT_SCHOOL_TIME_ZONE = "Africa/Kinshasa";
/** Écart d'horloge à partir duquel un passage n'est plus compté tout seul (2 minutes). */
export const CLOCK_REVIEW_SECONDS = 120;
export const MAX_EVENTS_PER_SYNC = 100;
/** Limite de demandes par terminal : 30 envois par minute. */
export const TERMINAL_RATE_LIMIT = Object.freeze({ limit: 30, windowMs: 60_000 });
/** Avant la vérification de la clé : 60 essais par minute pour un même numéro de série. */
export const SERIAL_RATE_LIMIT = Object.freeze({ limit: 60, windowMs: 60_000 });

const TOP_LEVEL_FIELDS = new Set(["serialNumber", "clockOffsetSeconds", "events"]);
const EVENT_FIELDS = new Set(["eventId", "personNumber", "occurredAt", "verifyMode"]);
const VERIFY_TOKENS = new Set(["fingerprint", "card", "code", "face", "palm"]);
const COUNTED_TOKENS = new Set(["fingerprint", "card"]);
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
export const passageId = (terminalId, eventId) => `bp__${safeId(terminalId)}__${createHash("sha256").update(String(eventId)).digest("hex").slice(0, 40)}`;
export const personNumberId = (schoolId, number) => `${safeId(schoolId)}__${number}`;
const attendanceId = (schoolId, schoolYearId, studentId, date) => `attendance__${[schoolId, schoolYearId, studentId, date].map(safeId).join("__")}`;
const attendanceSettingsId = (schoolId, schoolYearId) => `attendance-settings__${[schoolId, schoolYearId].map(safeId).join("__")}`;

/** Numéro simple : chiffres seulement, 1 à 9 chiffres, sans zéro devant (« 0012 » devient « 12 »). */
export function normalizePersonNumber(value) {
  const raw = typeof value === "number" && Number.isInteger(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d{1,9}$/.test(raw)) return null;
  const number = raw.replace(/^0+(?=\d)/, "");
  return number === "0" ? null : number;
}

// ---------------------------------------------------------------------------
// Contrôle du corps envoyé par le programme.
// ---------------------------------------------------------------------------
const OCCURRED_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

export function validateSyncPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw refuse(400, "invalid-argument", "Envoi invalide.");
  const extra = Object.keys(body).filter((key) => !TOP_LEVEL_FIELDS.has(key));
  if (extra.length) throw refuse(400, "forbidden-field", `Champ refusé : ${extra[0].slice(0, 40)}. Le programme envoie seulement le numéro de série, l'écart d'horloge et les passages.`);
  const serialNumber = typeof body.serialNumber === "string" ? body.serialNumber.trim() : "";
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(serialNumber)) throw refuse(400, "invalid-argument", "Numéro de série invalide.");
  const clockOffsetSeconds = body.clockOffsetSeconds;
  if (typeof clockOffsetSeconds !== "number" || !Number.isFinite(clockOffsetSeconds) || Math.abs(clockOffsetSeconds) > 7 * 24 * 3600) {
    throw refuse(400, "invalid-argument", "Écart d'horloge invalide.");
  }
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS_PER_SYNC) {
    throw refuse(400, "invalid-argument", `Liste de passages invalide (${MAX_EVENTS_PER_SYNC} au plus par envoi).`);
  }
  const events = body.events.map((event, index) => {
    if (!event || typeof event !== "object" || Array.isArray(event)) throw refuse(400, "invalid-argument", `Passage n° ${index + 1} invalide.`);
    const extraEvent = Object.keys(event).filter((key) => !EVENT_FIELDS.has(key));
    if (extraEvent.length) throw refuse(400, "forbidden-field", `Champ refusé dans un passage : ${extraEvent[0].slice(0, 40)}. Jamais d'empreinte, de photo ni de nom.`);
    const eventId = typeof event.eventId === "number" && Number.isInteger(event.eventId) && event.eventId >= 0 ? String(event.eventId)
      : typeof event.eventId === "string" && /^[A-Za-z0-9._:-]{1,80}$/.test(event.eventId) ? event.eventId : null;
    if (!eventId) throw refuse(400, "invalid-argument", `Numéro d'événement invalide (passage n° ${index + 1}).`);
    if (typeof event.occurredAt !== "string" || !OCCURRED_AT.test(event.occurredAt) || Number.isNaN(Date.parse(event.occurredAt))) {
      throw refuse(400, "invalid-argument", `Heure invalide (passage n° ${index + 1}) : l'heure doit porter son fuseau, par exemple 2026-12-17T07:42:10+01:00.`);
    }
    const tokens = typeof event.verifyMode === "string" ? event.verifyMode.trim().toLowerCase().split("+") : [];
    if (!tokens.length || tokens.some((token) => !VERIFY_TOKENS.has(token))) throw refuse(400, "invalid-argument", `Mode de vérification invalide (passage n° ${index + 1}).`);
    let personNumber = null;
    if (event.personNumber !== undefined && event.personNumber !== null && event.personNumber !== "") {
      personNumber = normalizePersonNumber(event.personNumber);
      if (!personNumber) throw refuse(400, "invalid-argument", `Numéro de personne invalide (passage n° ${index + 1}) : chiffres seulement.`);
    }
    return { eventId, personNumber, occurredAt: event.occurredAt, verifyMode: [...new Set(tokens)].sort().join("+"), counted: tokens.some((token) => COUNTED_TOKENS.has(token)) };
  });
  const seen = new Set();
  for (const event of events) {
    if (seen.has(event.eventId)) throw refuse(400, "invalid-argument", "Le même numéro d'événement apparaît deux fois dans l'envoi.");
    seen.add(event.eventId);
  }
  return { serialNumber, clockOffsetSeconds, events };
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

function wallTimeToInstant(wall, timeZone) {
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
  return {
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
 * person = { className, option } pour un élève ; null pour un enseignant (règle générale de l'école seulement).
 */
export function resolveArrivalRule(settings, person, schoolDay) {
  if (!schoolDay) return { schoolDay: false, lateAfter: null };
  const section = person?.className ? getClassSection(person.className) : null;
  if (!schoolDaysFor(settings, section).includes(schoolDay)) return { schoolDay: false, lateAfter: null };
  if (!settings) return { schoolDay: true, lateAfter: null };
  const pick = (schedule) => (schedule?.lateAfter || schedule?.normalArrival ? schedule.lateAfter ?? schedule.normalArrival : null);
  if (person?.className) {
    const classKey = person.option ? `${person.className}__${person.option}` : person.className;
    const fromClass = pick(settings.classSchedule?.[classKey]?.[schoolDay]);
    if (fromClass) return { schoolDay: true, lateAfter: fromClass };
    const fromSection = pick(settings.sectionSchedule?.[section]?.[schoolDay]);
    if (fromSection) return { schoolDay: true, lateAfter: fromSection };
  }
  const fromDefault = pick(settings.defaultSchedule?.[schoolDay]);
  if (fromDefault) return { schoolDay: true, lateAfter: fromDefault };
  if (person?.className) {
    const classKey = person.option ? `${person.className}__${person.option}` : person.className;
    if (settings.classLateAfter?.[classKey]) return { schoolDay: true, lateAfter: settings.classLateAfter[classKey] };
    if (settings.sectionLateAfter?.[section]) return { schoolDay: true, lateAfter: settings.sectionLateAfter[section] };
  }
  return { schoolDay: true, lateAfter: settings.defaultLateAfter || null };
}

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

/**
 * @param {{ db: any, key: string, body: any, nowMs?: number, rateLimit: (input: { actorId: string, schoolId: string, action: string, limit: number, windowMs: number }) => Promise<unknown> }} input
 */
export async function receiveTerminalPassages({ db, key, body, nowMs = Date.now(), rateLimit }) {
  const payload = validateSyncPayload(body);
  const serialHash = createHash("sha256").update(payload.serialNumber).digest("hex").slice(0, 32);
  await rateLimit({ actorId: `serial:${serialHash}`, schoolId: "biometric-sync", action: "biometric.sync.serial", ...SERIAL_RATE_LIMIT });
  if (typeof key !== "string" || !key.trim()) throw refuse(401, "unauthenticated", KEY_REFUSED);

  const terminals = await db.collection("biometricTerminals").where("serialNumber", "==", payload.serialNumber).get();
  const candidates = terminals.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  let terminal = null;
  for (const candidate of candidates) {
    const keySnapshot = await db.doc(`biometricTerminalKeys/${candidate.id}`).get();
    const keyData = keySnapshot.exists ? keySnapshot.data() : null;
    if (keyData && keyData.status === "active" && keyData.terminalId === candidate.id && keyMatches(keyData.keyHash, key.trim())) { terminal = candidate; break; }
  }
  // Numéro de série inconnu, clé absente, fausse ou révoquée : même réponse (rien à deviner).
  if (!terminal) throw refuse(401, "unauthenticated", KEY_REFUSED);
  if (terminal.replacedByTerminalId || terminal.status === "disabled") throw refuse(403, "terminal-disabled", "Terminal remplacé ou désactivé : passages refusés.");
  await rateLimit({ actorId: `terminal:${terminal.id}`, schoolId: String(terminal.schoolId), action: "biometric.sync", ...TERMINAL_RATE_LIMIT });

  const schoolId = String(terminal.schoolId ?? "");
  const schoolSnapshot = schoolId ? await db.doc(`schools/${schoolId}`).get() : null;
  const school = schoolSnapshot?.exists ? schoolSnapshot.data() : null;
  if (!school || school.status !== "active") throw refuse(403, "school-inactive", "École inactive : passages refusés.");
  const schoolYearId = typeof school.activeSchoolYearId === "string" ? school.activeSchoolYearId : "";
  if (!schoolYearId) throw refuse(409, "failed-precondition", "Aucune année scolaire active pour cette école.");
  const timeZone = resolveSchoolTimeZone(school.timeZone);
  const settingsSnapshot = await db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, schoolYearId)}`).get();
  const settings = settingsSnapshot.exists ? settingsSnapshot.data() : undefined;

  const nowIso = new Date(nowMs).toISOString();
  const summary = { received: payload.events.length, saved: 0, duplicates: 0, excluded: 0, toCheck: 0, unknownPerson: 0, attendanceWritten: 0 };
  let sawMismatch = false;
  const personCache = new Map();

  async function resolvePerson(number) {
    if (personCache.has(number)) return personCache.get(number);
    let person = null;
    const mapping = await db.doc(`biometricPersonNumbers/${personNumberId(schoolId, number)}`).get();
    const data = mapping.exists ? mapping.data() : null;
    if (data && data.schoolId === schoolId) {
      if (data.personType === "student") {
        const student = await db.doc(`students/${data.personId}`).get();
        const value = student.exists ? student.data() : null;
        if (value && value.schoolId === schoolId && value.schoolYearId === schoolYearId && value.status === "ACTIVE" && !value.deletedAt) {
          person = { type: "student", id: data.personId, className: value.className, option: value.option };
        }
      } else if (data.personType === "teacher") {
        const user = await db.doc(`users/${data.personId}`).get();
        const value = user.exists ? user.data() : null;
        if (value && value.schoolId === schoolId && value.role === "teacher" && value.status !== "inactive" && value.active !== false) {
          person = { type: "teacher", id: data.personId };
        }
      }
    }
    personCache.set(number, person);
    return person;
  }

  for (const event of payload.events) {
    // Seuls comptent : numéro de personne ET carte ou empreinte reconnue. Le code personnel seul est exclu.
    if (!event.personNumber || !event.counted) { summary.excluded += 1; continue; }
    const time = interpretTerminalTime({ occurredAt: event.occurredAt, clockOffsetSeconds: payload.clockOffsetSeconds, schoolTimeZone: timeZone });
    if (time.timeZoneMismatch) sawMismatch = true;
    const inFuture = Date.parse(time.occurredAtUtc) > nowMs + 5 * 60_000;
    const person = await resolvePerson(event.personNumber);
    const flags = [];
    if (time.timeZoneMismatch) flags.push("timezone_mismatch");
    if (inFuture) flags.push("future_time");
    let outcome;
    let rule = { schoolDay: true, lateAfter: null };
    let status = null;
    if (time.needsReview || inFuture) outcome = "to_check";
    else if (!person) outcome = "unknown_person";
    else {
      rule = resolveArrivalRule(settings, person.type === "student" ? person : null, time.schoolDay);
      if (!rule.schoolDay) outcome = "not_school_day";
      else {
        const computed = arrivalStatus(time.minutes, rule.lateAfter);
        status = computed.status;
        if (computed.ruleMissing) flags.push("late_rule_missing");
        outcome = status;
      }
    }

    const passageRef = db.doc(`biometricPassages/${passageId(terminal.id, event.eventId)}`);
    const passage = {
      id: passageRef.path.split("/")[1], schoolId, schoolYearId, terminalId: terminal.id, serialNumber: terminal.serialNumber,
      eventId: event.eventId, personNumber: event.personNumber, personType: person?.type ?? null, personId: person?.id ?? null,
      occurredAt: time.occurredAtUtc, terminalTime: event.occurredAt, terminalOffsetLabel: time.terminalOffsetLabel, schoolTimeZone: timeZone,
      localDate: time.localDate, localTime: time.localTime, verifyMode: event.verifyMode, clockOffsetSeconds: payload.clockOffsetSeconds,
      outcome, lateAfter: rule.lateAfter, flags, receivedAt: nowIso,
    };

    const result = await db.runTransaction(async (transaction) => {
      const prior = await transaction.get(passageRef);
      if (prior.exists) return "duplicate";
      let attendanceRef = null;
      let attendancePrior = null;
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
      return attendanceWritten ? "saved+attendance" : "saved";
    });
    if (result === "duplicate") { summary.duplicates += 1; continue; }
    summary.saved += 1;
    if (result === "saved+attendance") summary.attendanceWritten += 1;
    if (outcome === "to_check") summary.toCheck += 1;
    if (outcome === "unknown_person") summary.unknownPerson += 1;
  }

  const terminalPatch = {
    lastSyncAt: nowIso, updatedAt: nowIso, lastClockOffsetSeconds: payload.clockOffsetSeconds,
    clockNeedsCheck: Math.abs(payload.clockOffsetSeconds) >= CLOCK_REVIEW_SECONDS,
    ...(payload.events.length ? { timeZoneMismatch: sawMismatch } : {}),
    ...(terminal.status === "disabled" ? {} : { status: "connected" }),
  };
  await db.doc(`biometricTerminals/${terminal.id}`).update(terminalPatch);
  return { ok: true, terminalId: terminal.id, ...summary, timeZone, clockNeedsCheck: terminalPatch.clockNeedsCheck };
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

function keyAudit(db, caller, terminal, action, nowIso) {
  const auditRef = db.collection("auditLogs").doc();
  return [auditRef, { id: auditRef.id, eventType: "biometric.terminal_key", schoolId: terminal.schoolId, actorId: caller.uid, actorRole: caller.role,
    actorName: caller.name ?? "Super Administrateur", action, resourceType: "biometricTerminal", resourceId: terminal.id, source: "server", createdAt: nowIso }];
}

/** Crée (ou remplace) la clé d'un terminal. La clé n'est montrée qu'une fois ; seul son hash est gardé. */
export async function issueTerminalKey({ db, caller, terminalId, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  const terminal = await readTerminalForKey(db, terminalId);
  if (terminal.replacedByTerminalId || terminal.status === "disabled") throw refuse(409, "terminal-disabled", "Terminal remplacé ou désactivé : aucune clé.");
  const key = generateTerminalKey();
  const nowIso = new Date(nowMs).toISOString();
  const batch = db.batch();
  batch.set(db.doc(`biometricTerminalKeys/${terminal.id}`), { terminalId: terminal.id, schoolId: terminal.schoolId, keyHash: hashTerminalKey(key), status: "active", issuedAt: nowIso, issuedBy: caller.uid, revokedAt: null, revokedBy: null });
  batch.update(db.doc(`biometricTerminals/${terminal.id}`), { keyStatus: "active", keyIssuedAt: nowIso, keyRevokedAt: null, updatedAt: nowIso, updatedBy: caller.uid });
  const [auditRef, audit] = keyAudit(db, caller, terminal, "Clé du terminal créée", nowIso);
  batch.set(auditRef, audit);
  await batch.commit();
  return { terminalId: terminal.id, key, issuedAt: nowIso };
}

/** Révoque la clé : le terminal est refusé dès l'envoi suivant. */
export async function revokeTerminalKey({ db, caller, terminalId, nowMs = Date.now() }) {
  if (caller?.role !== "super_admin") throw refuse(403, "permission-denied", "Action réservée au super administrateur.");
  const terminal = await readTerminalForKey(db, terminalId);
  const nowIso = new Date(nowMs).toISOString();
  const batch = db.batch();
  batch.set(db.doc(`biometricTerminalKeys/${terminal.id}`), { terminalId: terminal.id, schoolId: terminal.schoolId, status: "revoked", keyHash: null, revokedAt: nowIso, revokedBy: caller.uid }, { merge: true });
  batch.update(db.doc(`biometricTerminals/${terminal.id}`), { keyStatus: "revoked", keyRevokedAt: nowIso, updatedAt: nowIso, updatedBy: caller.uid });
  const [auditRef, audit] = keyAudit(db, caller, terminal, "Clé du terminal révoquée", nowIso);
  batch.set(auditRef, audit);
  await batch.commit();
  return { terminalId: terminal.id, keyStatus: "revoked", revokedAt: nowIso };
}

// ---------------------------------------------------------------------------
// Étape 5 : numéros simples et passages vus par l'école.
// ---------------------------------------------------------------------------
function requireSchoolActor(caller, schoolId, { write }) {
  const allowed = write ? caller?.role === "school_admin" : caller?.role === "school_admin" || caller?.role === "secretary";
  if (!allowed) throw refuse(403, "permission-denied", write ? "Seul l'Administrateur attribue les numéros." : "Écran réservé à l'Administrateur et au Secrétaire.");
  if (typeof schoolId !== "string" || !schoolId || caller.schoolId !== schoolId) throw refuse(403, "permission-denied", "Action refusée pour cette école.");
}

/** Attribue (ou retire si number est vide) le numéro d'un élève ou d'un enseignant. Unique dans l'école. */
export async function assignBiometricNumber({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  requireSchoolActor(caller, schoolId, { write: true });
  const personType = body?.personType;
  const personId = typeof body?.personId === "string" ? body.personId.trim() : "";
  if (!["student", "teacher"].includes(personType) || !/^[A-Za-z0-9_-]{1,160}$/.test(personId)) throw refuse(400, "invalid-argument", "Personne invalide.");
  const removing = body?.number === null || body?.number === "";
  const number = removing ? null : normalizePersonNumber(body?.number);
  if (!removing && !number) throw refuse(400, "invalid-argument", "Le numéro doit contenir seulement des chiffres (1 à 9 chiffres, pas 0).");
  const nowIso = new Date(nowMs).toISOString();
  const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
  const school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
  if (!school || school.status !== "active") throw refuse(409, "failed-precondition", "École inactive.");
  const personRef = db.doc(personType === "student" ? `students/${personId}` : `users/${personId}`);
  const existingForPerson = await db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).where("personId", "==", personId).get();

  return db.runTransaction(async (transaction) => {
    const personSnapshot = await transaction.get(personRef);
    const person = personSnapshot.exists ? personSnapshot.data() : null;
    const valid = person && person.schoolId === schoolId && (personType === "student"
      ? person.schoolYearId === school.activeSchoolYearId && !person.deletedAt
      : person.role === "teacher");
    if (!valid) throw refuse(404, "not-found", personType === "student" ? "Élève introuvable dans l'année active de l'école." : "Enseignant introuvable dans l'école.");
    const targetRef = number ? db.doc(`biometricPersonNumbers/${personNumberId(schoolId, number)}`) : null;
    const target = targetRef ? await transaction.get(targetRef) : null;
    if (target?.exists && target.data()?.personId !== personId) throw refuse(409, "number-taken", `Le numéro ${number} est déjà attribué à une autre personne de l'école.`);
    for (const doc of existingForPerson.docs) {
      if (!targetRef || doc.ref.path !== targetRef.path) transaction.delete(doc.ref);
    }
    if (targetRef && !target?.exists) {
      transaction.set(targetRef, { id: targetRef.path.split("/")[1], schoolId, number, personType, personId, assignedAt: nowIso, assignedBy: caller.uid });
    }
    const auditRef = db.collection("auditLogs").doc();
    transaction.set(auditRef, { id: auditRef.id, eventType: "biometric.person_number", schoolId, actorId: caller.uid, actorRole: caller.role, actorName: caller.name ?? caller.uid,
      action: number ? `Numéro de terminal ${number} attribué` : "Numéro de terminal retiré", resourceType: personType, resourceId: personId, source: "server", createdAt: nowIso });
    return { personType, personId, number };
  });
}

/** Numéros de l'école, enseignants, passages d'un jour et état des terminaux (jamais la clé ni son hash). */
export async function readBiometricOverview({ db, caller, body }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  requireSchoolActor(caller, schoolId, { write: false });
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  if (!date) throw refuse(400, "invalid-argument", "Date invalide.");
  const [numbers, teachers, passages, terminals] = await Promise.all([
    db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).get(),
    db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "teacher").get(),
    db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get(),
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get(),
  ]);
  return {
    numbers: numbers.docs.map((doc) => doc.data()).map(({ number, personType, personId }) => ({ number, personType, personId })),
    teachers: teachers.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((user) => user.status !== "inactive" && user.active !== false)
      .map((user) => ({ id: user.id, name: typeof user.name === "string" ? user.name : "" })),
    passages: passages.docs.map((doc) => doc.data())
      .map(({ id, personNumber, personType, personId, localDate, localTime, occurredAt, verifyMode, outcome, flags, lateAfter, terminalId }) => ({ id, personNumber, personType, personId, localDate, localTime, occurredAt, verifyMode, outcome, flags: Array.isArray(flags) ? flags : [], lateAfter: lateAfter ?? null, terminalId }))
      .sort((left, right) => String(left.occurredAt).localeCompare(String(right.occurredAt))),
    terminals: terminals.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .map(({ id, name, location, status, lastSyncAt, timeZoneMismatch, clockNeedsCheck, replacedByTerminalId }) => ({ id, name: name ?? "", location: location ?? "", status: status ?? "unconfigured", lastSyncAt: lastSyncAt ?? null, timeZoneMismatch: timeZoneMismatch === true, clockNeedsCheck: clockNeedsCheck === true, replaced: Boolean(replacedByTerminalId) })),
  };
}

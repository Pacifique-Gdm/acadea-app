// Le terminal a-t-il tout envoyé ? (règles définitives des présences, 25/12/2026). Acadéa Sync le dit dans des en-têtes,
// seulement sur un envoi SANS passage (sa file est vide). Écrit par le serveur seulement, dans l'espace
// « biometricTerminalCoverage » (règle générale « tout refuser »), une fiche par terminal. Aucun montant, aucune présence.
import { mergeRanges } from "./presenceRules.js";

export const COMPLETE_FROM_HEADER = "x-acadea-complete-from";
export const COMPLETE_UNTIL_HEADER = "x-acadea-complete-until";
export const TERMINAL_STATE_HEADER = "x-acadea-terminal-state";
export const UNREACHABLE_HEADER = "x-acadea-unreachable-periods";
export const COVERAGE_HEADERS = Object.freeze([COMPLETE_FROM_HEADER, COMPLETE_UNTIL_HEADER, TERMINAL_STATE_HEADER, UNREACHABLE_HEADER]);
export const TERMINAL_COVERAGE = "biometricTerminalCoverage";
export const TERMINAL_STATES = Object.freeze(["ok", "password-refused", "unreachable", "clock-wrong"]);
const MAX_PERIODS_PER_SYNC = 20;
/** Périodes gardées par terminal : plus d'une année scolaire, même avec une coupure chaque jour. */
const MAX_PERIODS_KEPT = 500;
/** L'horloge du PC peut avancer un peu : la fin d'une coupure est ramenée à l'heure du serveur. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const instant = (value) => {
  const text = typeof value === "string" ? value.trim() : "";
  const ms = INSTANT.test(text) ? Date.parse(text) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/** null = aucun de ces en-têtes ; { ok: false } = mal formés, rien n'est gardé ; sinon { ok, covered, unreachable, state }. */
export function readCoverageHeaders(headers, nowMs) {
  const values = COVERAGE_HEADERS.map((name) => headers?.[name]);
  if (values.every((value) => value === undefined)) return null;
  const bad = { ok: false };
  if (values.some((value) => value !== undefined && (typeof value !== "string" || value.length > 2000))) return bad;
  const [fromText, untilText, stateText, periodsText] = values;
  let covered = null;
  if (fromText !== undefined || untilText !== undefined) {
    const from = instant(fromText);
    const to = instant(untilText);
    if (from === null || to === null || from >= to || to > nowMs) return bad;
    covered = { from, to };
  }
  const unreachable = [];
  const periods = (periodsText ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (periods.length > MAX_PERIODS_PER_SYNC) return bad;
  for (const period of periods) {
    const [start, end, more] = period.split("/");
    const from = instant(start);
    const to = instant(end);
    if (more !== undefined || from === null || to === null || from >= to || to > nowMs + CLOCK_TOLERANCE_MS) return bad;
    if (from < nowMs) unreachable.push({ from, to: Math.min(to, nowMs) });
  }
  const code = stateText?.trim() ?? "";
  return { ok: true, covered, unreachable, state: TERMINAL_STATES.includes(code) ? code : null };
}

const toMs = (ranges) => (Array.isArray(ranges) ? ranges : []).map(({ from, to }) => ({ from: Date.parse(from), to: Date.parse(to) }));
const toIso = (ranges) => mergeRanges(ranges).slice(-MAX_PERIODS_KEPT).map(({ from, to }) => ({ from: new Date(from).toISOString(), to: new Date(to).toISOString() }));

/** Ajoute ce que dit cet envoi, sans jamais combler un trou. Un terminal passé dans une autre école repart de zéro. */
export async function recordTerminalCoverage({ db, terminalId, schoolId, report, nowIso }) {
  const ref = db.doc(`${TERMINAL_COVERAGE}/${terminalId}`);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const prior = snapshot.exists && snapshot.data().schoolId === schoolId ? snapshot.data() : {};
    transaction.set(ref, {
      terminalId, schoolId, updatedAt: nowIso,
      covered: toIso([...toMs(prior.covered), ...(report.covered ? [report.covered] : [])]),
      unreachable: toIso([...toMs(prior.unreachable), ...report.unreachable]),
      state: report.state ?? prior.state ?? null, stateAt: report.state ? nowIso : prior.stateAt ?? null,
    });
  });
}

/** Une fiche lue, prête pour terminalProof : heures en millisecondes. */
export function coverageOf(data, schoolId) {
  const own = data?.schoolId === schoolId ? data : null;
  const covered = toMs(own?.covered);
  return { covered, unreachable: toMs(own?.unreachable), state: own?.state ?? null, stateAt: own?.stateAt ?? null, completeUntil: covered.length ? new Date(Math.max(...covered.map((item) => item.to))).toISOString() : null };
}

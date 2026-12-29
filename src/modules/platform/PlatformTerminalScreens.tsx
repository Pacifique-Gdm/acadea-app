// Super admin seulement (oui de Pacifique, 22/12/2026) : deux écrans du Menu, en lecture seule.
// - « Passages des terminaux » : chaque passage, école, matricule (jamais le nom), heure, carte ou empreinte, résultat ;
//   tous les passages d'une personne le même jour (le premier comme les suivants) ; filtres école et date.
// - « Terminaux et appareils » : une ligne par école et par appareil, avec une couleur (vert ou rouge).
// Tout est lu par le serveur (`provision-school-account`, rôle Super admin vérifié) ; rien n'est écrit.
// Pas de bouton « Actualiser » : la flèche ronde de l'en-tête relit l'écran ouvert.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requestPlatformPassages, requestPlatformTerminals } from "../../services/provisioning";
import { readTerminal } from "../../services/terminalRead";
import type { PlatformPassageResult, PlatformPassages, PlatformTerminalReason, PlatformTerminalRow } from "../../services/provisioning";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { LoadingSkeleton } from "../../components/ui";
import { Notice } from "../../components/ui/Notice";
import { dateHourText } from "../../utils/schoolTime.js";
import { Pill } from "../biometrics/PresenceDeskPage";
import { clockText, dayText, driftText, schoolToday, schoolZoneLabel, verificationLabel, type Tone } from "../biometrics/presenceDesk";
import { BarGroup, ButtonBar } from "../../components/ui/ButtonBar";

type SchoolChoice = { id: string; name: string };

const RESULT: Record<PlatformPassageResult, { label: string; tone: Tone }> = {
  received: { label: "Reçu", tone: "ok" },
  to_check: { label: "À vérifier", tone: "wait" },
  unknown_number: { label: "Numéro inconnu", tone: "bad" },
};

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const passagesWord = (count: number) => `${count} passage${count > 1 ? "s" : ""}`;

/** 23/12/2026 (demande de Pacifique) : même détail sur les deux écrans, « 5 reçus · 4 numéros inconnus · 1 à vérifier » (zéros omis). */
export function resultBreakdownText({ received, unknownNumber, toCheck }: { received: number; unknownNumber: number; toCheck: number }) {
  return [
    received ? `${received} reçu${received > 1 ? "s" : ""}` : "",
    unknownNumber ? `${unknownNumber} numéro${unknownNumber > 1 ? "s" : ""} inconnu${unknownNumber > 1 ? "s" : ""}` : "",
    toCheck ? `${toCheck} à vérifier` : "",
  ].filter(Boolean).join(" · ");
}

export function passagesBreakdown(rows: { result: PlatformPassageResult }[]) {
  return {
    received: rows.filter((row) => row.result === "received").length,
    unknownNumber: rows.filter((row) => row.result === "unknown_number").length,
    toCheck: rows.filter((row) => row.result === "to_check").length,
  };
}

/** « Chiffres lus le 23/12/2026 à 14 h 13 » : deux écrans ouverts à des moments différents ne montrent pas les mêmes chiffres. */
export const readAtText = (iso: string | undefined | null) => (iso ? `Chiffres lus ${dateHourText(iso, "Africa/Kinshasa")} (heure de Kinshasa). La flèche ronde de l'en-tête les relit.` : "");

/** Décalage de l'heure de l'école ce jour-là (« UTC+2 »), lu sur le passage lui-même. */
function zoneOf(row: { localDate: string; localTime: string; occurredAt: string }) {
  const minutes = Math.round((Date.parse(`${row.localDate}T${row.localTime}:00Z`) - Math.floor(Date.parse(row.occurredAt) / 60_000) * 60_000) / 60_000);
  if (!Number.isFinite(minutes)) return "";
  const rest = Math.abs(minutes) % 60;
  return `UTC${minutes < 0 ? "-" : "+"}${Math.floor(Math.abs(minutes) / 60)}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

const outOfServiceText = (count: number) => `Dont ${passagesWord(count)} d'un terminal désactivé, remplacé ou supprimé : ${count > 1 ? "ils ne sont pas comptés" : "il n'est pas compté"} dans « Terminaux et appareils ».`;

/** `initial` : données déjà lues (essais et captures) ; sans lui, l'écran lit le serveur. */
export function PlatformPassagesScreen({ schools, refreshToken, initial }: { schools: SchoolChoice[]; refreshToken: number; initial?: PlatformPassages }) {
  const [date, setDate] = useState(() => initial?.date ?? schoolToday());
  const [schoolId, setSchoolId] = useState(initial?.schoolId ?? "");
  const [data, setData] = useState<PlatformPassages | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(!initial);
  const lastRequest = useRef(0);
  const load = useCallback(async () => {
    // Seule la dernière demande compte : la réponse tardive d'un autre jour ou d'une autre école est laissée de côté.
    const request = ++lastRequest.current;
    setLoading(true);
    setError(null);
    try {
      const value = await readTerminal(() => requestPlatformPassages({ date, ...(schoolId ? { schoolId } : {}) }));
      if (request === lastRequest.current) setData(value);
    } catch (loadError) {
      if (request === lastRequest.current) setError(loadError);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, [date, schoolId]);
  useEffect(() => { if (!initial) void load(); }, [load, refreshToken, initial]);
  const sortedSchools = useMemo(() => [...schools].sort((left, right) => left.name.localeCompare(right.name, "fr")), [schools]);
  const shown = data && data.date === date && (data.schoolId ?? "") === schoolId ? data : null;
  // Kinshasa et Lubumbashi ont une heure d'écart : l'ordre suit l'heure réelle, le fuseau est alors écrit à côté de chaque heure.
  const severalZones = shown ? new Set(shown.passages.map(zoneOf).filter(Boolean)).size > 1 : false;
  const zoneMark = (row: PlatformPassages["passages"][number]) => severalZones && zoneOf(row) ? <small className="ml-1 text-xs font-normal text-slate-600">{zoneOf(row)}</small> : null;
  const schoolCount = shown ? new Set(shown.passages.map((row) => row.schoolId)).size : 0;

  return <div className="grid min-w-0 gap-3" data-platform-passages>
    <p className="note-titre">Lecture seule. Le passage le plus récent est en haut. Le matricule seul est montré, jamais le nom. Tous les passages d'une personne le même jour sont visibles, le premier comme les suivants.</p>
    <ButtonBar className="grid min-w-0 gap-3">
    <BarGroup className="grid min-w-0 grid-cols-1 gap-2" data-platform-passages-filters>
      <label className="grid min-w-0 gap-1 text-sm font-semibold text-ink">
        École
        <select className="input min-w-0" value={schoolId} onChange={(event) => setSchoolId(event.target.value)} data-platform-passages-school>
          <option value="">Toutes les écoles</option>
          {sortedSchools.map((school) => <option key={school.id} value={school.id}>{school.name || school.id}</option>)}
        </select>
      </label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold text-ink">
        Date
        <input type="date" className="input min-w-0" value={date} max={schoolToday()} onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDate(event.target.value); }} data-platform-passages-date />
      </label>
    </BarGroup>
    <BarGroup className="grid min-w-0 grid-cols-2 gap-2">
      <button type="button" className="secondary-button w-full justify-center" onClick={() => setDate(shiftDate(date, -1))}><ChevronLeft className="h-4 w-4" aria-hidden />Jour d'avant</button>
      <button type="button" className="secondary-button w-full justify-center" disabled={date >= schoolToday()} onClick={() => setDate(shiftDate(date, 1))}>Jour d'après<ChevronRight className="h-4 w-4" aria-hidden /></button>
    </BarGroup>
    </ButtonBar>
    {error ? <ErrorNotice error={error} load="Les passages des terminaux n'ont pas pu être chargés" onRetry={load} /> : null}
    {!shown && loading && !error ? <LoadingSkeleton label="Chargement des passages…" shape="cards" count={3} /> : null}
    {shown && <>
      <p className="break-words text-sm font-semibold text-ink" data-platform-passages-count>{[`${dayText(shown.date)} : ${passagesWord(shown.passages.length)}`, resultBreakdownText(passagesBreakdown(shown.passages)), schoolId ? "" : `${schoolCount} école${schoolCount > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}</p>
      {(shown.outOfServicePassages ?? 0) > 0 && <Notice tone="wait" data-platform-passages-out-of-service>{outOfServiceText(shown.outOfServicePassages ?? 0)}</Notice>}
      {shown.readAt && <p className="break-words text-xs text-slate-500" data-platform-passages-read-at>{readAtText(shown.readAt)}</p>}
      {severalZones && <p className="break-words text-xs text-slate-500" data-platform-passages-zones>Les écoles n'ont pas toutes la même heure (Kinshasa : UTC+1, Lubumbashi : UTC+2). La liste suit l'ordre réel des passages.</p>}
      {shown.truncated && <Notice tone="wait" data-platform-passages-cap>{`Plus de ${shown.limit} passages ce jour-là : seuls les ${shown.limit} plus récents sont affichés.${schoolId ? "" : " Choisissez une école pour voir les siens."}`}</Notice>}
      {shown.passages.length === 0 && <p className="text-sm text-slate-500">Aucun passage reçu ce jour-là.</p>}
      <div className="grid min-w-0 gap-2 min-[900px]:hidden" data-platform-passages-list>
        {shown.passages.map((row, index) => <div key={`${row.schoolId}-${row.occurredAt}-${row.number}-${index}`} className="flex min-w-0 items-start justify-between gap-3 rounded border border-slate-200 bg-white p-3">
          <div className="min-w-0">
            <b className="block break-all font-mono text-sm text-ink">{row.number || "—"}</b>
            <p className="break-words text-xs text-slate-600">{`${row.schoolName || row.schoolId} · ${verificationLabel(row.verification).toLowerCase()}`}</p>
          </div>
          <div className="grid shrink-0 justify-items-end gap-1"><b className="whitespace-nowrap text-sm text-ink">{clockText(row.localTime, Date.parse(row.occurredAt))}{zoneMark(row)}</b><Pill tone={RESULT[row.result].tone}>{RESULT[row.result].label}</Pill></div>
        </div>)}
      </div>
      {shown.passages.length > 0 && <ReliefTable simple className="hidden min-[900px]:block"><div className="hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-[900px]:block" data-platform-passages-table>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold text-slate-600"><tr><th className="px-3 py-2">École</th><th className="px-3 py-2">Matricule</th><th className="px-3 py-2">Heure</th><th className="px-3 py-2">Vérification</th><th className="px-3 py-2">Résultat</th></tr></thead>
          <tbody>{shown.passages.map((row, index) => <tr key={`${row.schoolId}-${row.occurredAt}-${row.number}-${index}`} className="border-t border-slate-100">
            <td className="px-3 py-2">{row.schoolName || row.schoolId}</td>
            <td className="px-3 py-2 font-mono">{row.number || "—"}</td>
            <td className="whitespace-nowrap px-3 py-2 font-semibold">{clockText(row.localTime, Date.parse(row.occurredAt))}{zoneMark(row)}</td>
            <td className="px-3 py-2">{verificationLabel(row.verification)}</td>
            <td className="px-3 py-2"><Pill tone={RESULT[row.result].tone}>{RESULT[row.result].label}</Pill></td>
          </tr>)}</tbody>
        </table>
      </div></ReliefTable>}
    </>}
  </div>;
}

const STATUS: Record<PlatformTerminalRow["status"], { label: string; tone: Tone; border: string }> = {
  red: { label: "Problème", tone: "bad", border: "border-l-red-500" },
  green: { label: "Tout va bien", tone: "ok", border: "border-l-emerald-500" },
};

export function terminalReasonText(reason: PlatformTerminalReason, row: Pick<PlatformTerminalRow, "lastKeyRefusedAt" | "timeZone">) {
  switch (reason) {
    case "key_refused": return `Clé refusée ${dateHourText(row.lastKeyRefusedAt, row.timeZone)}`;
    case "nothing_7_days": return "Rien reçu depuis 7 jours";
    case "not_read_1_day": return "Rien reçu depuis plus de 24 heures";
    case "unreachable": return "Terminal injoignable : éteint ou débranché du réseau de l'école";
    case "password_refused": return "Mot de passe du terminal refusé";
    case "never_received": return "Rien reçu encore";
    case "clock": return "Écart d'horloge à vérifier";
    case "time_zone": return "Fuseau du terminal différent de celui de l'école";
    case "no_key": return "Aucune clé active";
    default: return "";
  }
}

const lastText = (row: PlatformTerminalRow) => (row.lastReceivedAt ? dateHourText(row.lastReceivedAt, row.timeZone) : "jamais");
const deviceText = (row: PlatformTerminalRow) => `${row.terminalName || "Terminal"} · ${row.deviceName || "aucune clé"}`;
// « — » tant qu'Acadéa Sync n'envoie pas sa version.
const syncVersionText = (row: PlatformTerminalRow) => row.syncVersion || "—";
// Détail sous le total, seulement s'il apprend quelque chose (pas « 3 reçus » sous « 3 »).
const todayDetail = (row: PlatformTerminalRow) => {
  const detail = row.passagesTodayByResult;
  if (!detail || detail.received === row.passagesToday) return "";
  return resultBreakdownText(detail);
};

export function PlatformTerminalsScreen({ refreshToken, initialRows, initialCheckedAt }: { refreshToken: number; initialRows?: PlatformTerminalRow[]; initialCheckedAt?: string }) {
  const [rows, setRows] = useState<PlatformTerminalRow[] | null>(initialRows ?? null);
  const [checkedAt, setCheckedAt] = useState<string | null>(initialCheckedAt ?? null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(!initialRows);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await readTerminal(requestPlatformTerminals);
      setRows(result.rows);
      setCheckedAt(result.checkedAt ?? null);
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (!initialRows) void load(); }, [load, refreshToken, initialRows]);
  const counts = useMemo(() => ({ red: rows?.filter((row) => row.status === "red").length ?? 0, green: rows?.filter((row) => row.status === "green").length ?? 0 }), [rows]);

  return <div className="grid min-w-0 gap-3" data-platform-terminals>
    <p className="note-titre">Lecture seule. Vert : tout va bien. Rouge : rien reçu depuis plus de 24 heures, clé ou mot de passe refusé, ou écart d'horloge. Une école fermée (nuit, week-end, vacances) ne passe pas en rouge.</p>
    {error ? <ErrorNotice error={error} load="Les terminaux n'ont pas pu être chargés" onRetry={load} /> : null}
    {!rows && loading && !error ? <LoadingSkeleton label="Chargement des terminaux…" shape="cards" count={3} /> : null}
    {rows && <>
      <div className="flex min-w-0 flex-wrap gap-2" data-platform-terminals-counts>
        <Pill tone="bad">{`${counts.red} en rouge`}</Pill><Pill tone="ok">{`${counts.green} en vert`}</Pill>
      </div>
      {checkedAt && <p className="break-words text-xs text-slate-500" data-platform-terminals-read-at>{readAtText(checkedAt)}</p>}
      {rows.length === 0 && <p className="text-sm text-slate-500">Aucun terminal en service.</p>}
      <div className="grid min-w-0 gap-2 min-[1100px]:hidden" data-platform-terminals-list>
        {rows.map((row) => <div key={`${row.terminalId}-${row.deviceId ?? "aucune"}`} className={`grid min-w-0 gap-1 rounded border border-l-4 border-slate-200 bg-white p-3 ${STATUS[row.status].border}`} data-terminal-status={row.status}>
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0"><b className="block break-words text-sm text-ink">{row.schoolName || row.schoolId}</b><p className="break-words text-xs text-slate-600">{deviceText(row)}</p></div>
            <Pill tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Pill>
          </div>
          {row.reasons.length > 0 && <ul className="grid min-w-0 gap-0.5 text-xs font-semibold text-ink">{row.reasons.map((reason) => <li key={reason} className="break-words">{terminalReasonText(reason, row)}</li>)}</ul>}
          <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <dt className="text-slate-600">Dernière réception</dt><dd className="min-w-0 break-words text-right font-semibold text-ink">{lastText(row)}</dd>
            <dt className="text-slate-600">Passages aujourd'hui</dt><dd className="min-w-0 break-words text-right font-semibold text-ink">{row.passagesToday}{todayDetail(row) && <span className="block text-xs font-normal text-slate-600">{todayDetail(row)}</span>}</dd>
            <dt className="text-slate-600">Écart d'horloge</dt><dd className="text-right font-semibold text-ink">{driftText(row.clockOffsetSeconds)}</dd>
            <dt className="text-slate-600">Fuseau</dt><dd className="min-w-0 break-words text-right font-semibold text-ink">{schoolZoneLabel(row.timeZone)}</dd>
            <dt className="text-slate-600">Version de Sync</dt><dd className="text-right font-semibold text-ink">{syncVersionText(row)}</dd>
          </dl>
        </div>)}
      </div>
      {rows.length > 0 && <ReliefTable simple className="hidden min-[1100px]:block"><div className="hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-[1100px]:block" data-platform-terminals-table>
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold text-slate-600"><tr><th className="px-3 py-2">État</th><th className="px-3 py-2">École</th><th className="px-3 py-2">Appareil</th><th className="px-3 py-2">Dernière réception</th><th className="px-3 py-2">Passages aujourd'hui</th><th className="px-3 py-2">Écart d'horloge</th><th className="px-3 py-2">Fuseau</th><th className="px-3 py-2">Version de Sync</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={`${row.terminalId}-${row.deviceId ?? "aucune"}`} className="border-t border-slate-100 align-top" data-terminal-status={row.status}>
            <td className="px-3 py-2"><Pill tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Pill>{row.reasons.length > 0 && <ul className="mt-1 grid gap-0.5 text-xs text-slate-700">{row.reasons.map((reason) => <li key={reason}>{terminalReasonText(reason, row)}</li>)}</ul>}</td>
            <td className="px-3 py-2 font-semibold">{row.schoolName || row.schoolId}</td>
            <td className="px-3 py-2">{deviceText(row)}</td>
            <td className="whitespace-nowrap px-3 py-2">{lastText(row)}</td>
            <td className="px-3 py-2 text-center font-semibold">{row.passagesToday}{todayDetail(row) && <span className="block text-xs font-normal text-slate-600">{todayDetail(row)}</span>}</td>
            <td className="whitespace-nowrap px-3 py-2">{driftText(row.clockOffsetSeconds)}</td>
            <td className="px-3 py-2">{schoolZoneLabel(row.timeZone)}</td>
            <td className="whitespace-nowrap px-3 py-2">{syncVersionText(row)}</td>
          </tr>)}</tbody>
        </table>
      </div></ReliefTable>}
    </>}
  </div>;
}

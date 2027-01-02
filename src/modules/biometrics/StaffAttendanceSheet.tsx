// Lot 2 présence par empreintes : « Fiche de présence » (maquette P3 validée par Pacifique, 19/12/2026).
// Outil du Menu de l'Administrateur et du Secrétaire : TOUT le personnel de l'école (enseignants, caissier,
// secrétaire, sentinelle, personnel de service…), un état par personne et par jour, chiffres justes :
// Présents + En retard + À vérifier + Absents (+ jour sans classe) = Membres. Lecture seule, par le serveur.
import { PdfButton } from "../../components/ui/PdfButton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { Search } from "lucide-react";
import { cancelManualDepartureRequest, recordManualDepartureRequest, recordStaffManualAttendanceRequest, requestBiometricOverview, requestDepartures, type BiometricOverview } from "../../services/provisioning";
import { readTerminal, TERMINAL_READING } from "../../services/terminalRead";
import { knownAttendanceConnection, rememberAttendanceConnection } from "../../services/attendanceConnectionMemory";
import type { School } from "../../types";
import { absenceCountedOn, NOT_CONNECTED_MESSAGE } from "../../../api/_lib/attendanceConnection.js";
import { DepartureText } from "../../components/discipline/DepartureFields";
import { EarlyDeparturesList } from "../../components/discipline/EarlyDeparturesList";
import { Notice } from "../../components/ui/Notice";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { ButtonLoading, StatusLoading } from "../../components/ui/ButtonLoading";
import { dateHourText, hourText } from "../../utils/schoolTime.js";
import { renderAcadPdfPreview } from "../../utils/pdf";
import { staffAttendancePdfSection } from "../../utils/attendancePdf";
import { Card, Pill } from "./PresenceDeskPage";
import { StaffManualAttendance } from "./StaffManualAttendance";
import { buildStaffDaySheet, dayText, functionChoices, functionGroup, lastTerminalSend, matchesSearch, outcomeLabel, outcomeTone, personFunction, schoolToday, schoolZoneLabel, terminalAlertText, weekdayDayText, type DaySheetRow } from "./presenceDesk";
import { useNarrowPhone } from "../../hooks/useSmallPhone";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { FrenchDateField } from "../../components/ui/FrenchDateField";

const stateLabel = (row: DaySheetRow) => outcomeLabel(row.state, row.person.gender);
const timeLabel = (row: DaySheetRow) => row.time ? `${hourText(row.time)}${row.state === "to_check" ? "\u00a0?" : ""}` : "—";

const OriginText = ({ row }: { row: DaySheetRow }) => <small className="block break-words text-xs text-slate-600">{row.manual ? <><b className="text-blue-700">Manuelle</b> · {[row.manual.reason, row.manual.byName && `saisie par ${row.manual.byName}`].filter(Boolean).join(" · ")}</> : row.origin}</small>;

/** États du jour et départs anticipés (26/12/2026), lus ensemble. Départs illisibles : la fiche reste, avec un message. */
async function readStaffDay(schoolId: string, day: string) {
  const [value, left] = await Promise.all([readTerminal(() => requestBiometricOverview({ schoolId, date: day, withStates: true })),
    readTerminal(() => requestDepartures({ schoolId, dates: [day] })).then((answer) => ({ list: answer.departures?.[day], missed: null as unknown }), (missed: unknown) => ({ list: undefined, missed }))]);
  return { value: value.presence ? { ...value, presence: { ...value.presence, departures: left.list } } : value, missed: left.missed };
}

export function StaffAttendanceSheet({ school }: { school: School }) {
  const [date, setDate] = useState("");
  const [overview, setOverview] = useState<BiometricOverview | null>(null);
  /** Jour des états reçus : ceux d'un autre jour ne sont jamais montrés sous la date choisie (Pacifique, 26/12/2026). */
  const [overviewDay, setOverviewDay] = useState("");
  const [departuresError, setDeparturesError] = useState<unknown>(null);
  const lastRequest = useRef(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<unknown>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<unknown>(null);
  const narrow = useNarrowPhone();
  const zoneSource = school.timeZone;
  const today = schoolToday(zoneSource);
  const day = date || today;

  const load = useCallback(async () => {
    // Seule la dernière demande compte : une réponse lente d'un autre jour est laissée de côté.
    const request = ++lastRequest.current;
    setLoading(true); setLoadError(null);
    try { const { value, missed } = await readStaffDay(school.id, day); if (request !== lastRequest.current) return; setOverview(value); setOverviewDay(day); setDeparturesError(missed); if (value.connection) rememberAttendanceConnection(school.id, value.connection); }
    catch (error) { if (request === lastRequest.current) setLoadError(error); }
    finally { if (request === lastRequest.current) setLoading(false); }
  }, [school.id, day]);
  useEffect(() => { void load(); }, [load]);

  const people = useMemo(() => overview?.people ?? [], [overview]);
  const passages = useMemo(() => overview?.passages ?? [], [overview]);
  const choices = useMemo(() => functionChoices(people), [people]);
  const shownPeople = useMemo(() => people.filter((person) => (!group || functionGroup(person) === group) && matchesSearch(person, query)), [people, group, query]);
  // 24/12/2026 (Pacifique) : fiche seulement pour une école connectée à un terminal ; absences à partir du premier envoi.
  // 25/12/2026 (Pacifique) : tant que la réponse n'est pas là, le dernier état lu pour cette école ; jamais lu = inconnu.
  const remembered = useMemo(() => knownAttendanceConnection(school.id), [school.id]);
  const connection = overview ? overview.connection : remembered;
  const connected = connection?.connected === true;
  const absencesCounted = absenceCountedOn(connection, day);
  const fresh = overviewDay === day;
  const presence = fresh ? overview?.presence : undefined;
  const { rows, tiles } = useMemo(() => presence ? buildStaffDaySheet(shownPeople, passages, presence, overview?.timeZone) : { rows: [], tiles: [] }, [shownPeople, passages, presence, overview?.timeZone]);
  // Jour en cours de lecture : les noms restent, chaque état et chaque nombre du jour attendent. Pas de PDF non plus (« rows » vide).
  const previous = useMemo(() => !fresh && overview?.presence ? buildStaffDaySheet(shownPeople, passages, overview.presence, overview.timeZone) : null, [fresh, shownPeople, passages, overview]);
  const dayRows = previous ? previous.rows.map((row): DaySheetRow => ({ person: row.person, state: "waiting", time: null, verification: null, passage: null, origin: "" })) : rows;
  const dayTiles = previous ? previous.tiles.map((tile, index) => index === 0 ? tile : { ...tile, value: loadError ? "—" : "…" }) : tiles;
  const shownState = (row: DaySheetRow) => fresh ? <><Pill tone={outcomeTone(row.state)}>{stateLabel(row)}</Pill><DepartureText departures={row.departures} gender={row.person.gender} className="ml-auto mt-1 max-w-[150px] text-right sm:ml-0 sm:text-left" /></>
    : loadError ? <Pill tone="grey">—</Pill> : <StatusLoading inline label="Chargement…" className="text-xs text-slate-600" />;
  const { lastSync, nothingReceived } = lastTerminalSend(overview?.terminals ?? [], passages.length);
  const zone = schoolZoneLabel(overview?.timeZone ?? zoneSource);
  const lastSyncText = lastSync ? dateHourText(lastSync, overview?.timeZone ?? zoneSource) : "";
  const description = [`Heure de ${zone}`, lastSyncText ? `dernier envoi du terminal ${lastSyncText}` : nothingReceived ? "aucun envoi du terminal reçu" : ""].filter(Boolean).join(" · ")
    + (absencesCounted ? ". Absent = aucun passage ni présence manuelle à la fin de sa journée, quand le terminal a tout envoyé." : `. Absences comptées à partir du ${dayText(connection?.since)}, jour du premier envoi du terminal.`);

  async function saveManual(value: { status: "present" | "absent"; reason: string; personIds: string[] }) {
    setManualBusy(true); setManualError(null);
    try { await recordStaffManualAttendanceRequest({ schoolId: school.id, date: day, ...value }); setManualOpen(false); await load(); }
    catch (error) { setManualError(error); }
    finally { setManualBusy(false); }
  }

  async function saveDeparture(value: { time: string; reason: string; other: string; personIds: string[] }) {
    setManualBusy(true); setManualError(null);
    try { await recordManualDepartureRequest({ schoolId: school.id, date: day, ...value }); setManualOpen(false); await load(); }
    catch (error) { setManualError(error); }
    finally { setManualBusy(false); }
  }

  async function exportPdf() {
    setPdfBusy(true); setPdfError(null);
    try {
      await renderAcadPdfPreview({ vectorText: true,
        filename: `fiche-presence-personnel-${day}.pdf`,
        title: "Fiche de présence du personnel",
        school,
        subtitle: `${weekdayDayText(day)} · heure de ${zone}`,
        // Point C (22/12/2026) : « Numéro terminal », Arrivée, « Statut », sans « Origine », lignes visibles.
        sections: [staffAttendancePdfSection(tiles, rows)],
      });
    } catch (error) { setPdfError(error); }
    finally { setPdfBusy(false); }
  }

  // L'état d'abord : ni recherche, ni boutons, ni cartes grises tant qu'on ne sait pas si la présence par terminal est active.
  if (!connected) return <div className="grid min-w-0 gap-4" data-staff-attendance-sheet>
    {loadError ? <ErrorNotice error={loadError} load="État non lu" onRetry={load} />
      : overview || remembered ? <Notice tone="info" data-presence-non-active>{NOT_CONNECTED_MESSAGE}</Notice>
        : <div data-presence-verification><StatusLoading label={TERMINAL_READING} className="text-sm text-slate-600" /></div>}
  </div>;

  if (manualOpen && overview) return <StaffManualAttendance rows={dayRows} waiting={!fresh && !loadError} day={day} today={today} since={connection?.since} busy={manualBusy} error={manualError ?? loadError} onDay={setDate} onCancel={() => { setManualError(null); setManualOpen(false); }} onSave={(value) => void saveManual(value)} onSaveDeparture={absencesCounted ? (value) => void saveDeparture(value) : undefined} />;

  const dayField = <FrenchDateField filter boxClassName="w-full md:order-2" value={day} max={today} onChange={(value) => setDate(value || today)} aria-label="Jour" />;
  return <div className="grid min-w-0 gap-4" data-staff-attendance-sheet>
    <div className="grid min-w-0 gap-2 md:grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)_minmax(0,1fr)]">
      <label className="relative min-w-0">
        <span className="sr-only">Rechercher un membre du personnel</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input className="input w-full pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un membre du personnel…" />
      </label>
      <ButtonBar phoneOnly>
      {/* Toujours utilisable : touché pendant le chargement, il montre l'attente puis ouvre la saisie. */}
      <button type="button" className="primary-button justify-center" onClick={() => setManualOpen(true)}><ButtonLoading busy={manualOpen && loading} label="Chargement…" shortLabel="Attente…">Présence manuelle</ButtonLoading></button>
      {!narrow && dayField}
      </ButtonBar>
      {narrow && dayField}
      <select className="input w-full min-w-0 md:order-1" value={group} onChange={(event) => setGroup(event.target.value)} aria-label="Fonction">
        <option value="">Toutes les fonctions{overview ? ` (${people.length})` : ""}</option>
        {choices.map((choice) => <option key={choice.label} value={choice.label}>{choice.label} ({choice.count})</option>)}
      </select>
    </div>

    {loading && !overview && <LoadingSkeleton label="Chargement de la fiche de présence…" shape="rows" />}
    {loadError ? <ErrorNotice error={loadError} load="La fiche de présence n'a pas pu être chargée" onRetry={load} /> : null}
    <ErrorNotice error={departuresError} load="Les départs anticipés n'ont pas pu être lus" onRetry={load} />

    {overview && <>
      {overview.presence?.terminal?.alerts?.map((alert) => <Notice key={`${alert.name}-${alert.kind}`} tone="wait" data-terminal-alerte>{terminalAlertText(alert, overview.timeZone)}</Notice>)}
      <div className={`grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 ${dayTiles.length > 5 ? "lg:grid-cols-6" : "lg:grid-cols-5"}`} data-sheet-totals>
        {dayTiles.map((tile, index) => <div key={tile.label} className={`grid min-w-0 rounded border border-slate-200 bg-white p-3 text-center shadow-sm ${index === 0 || (index === dayTiles.length - 1 && index % 2 === 1) ? "col-span-2 sm:col-span-1" : ""}`}>
          <b className="text-2xl text-ink">{tile.value}</b><span className="truncate text-xs font-semibold text-slate-600">{tile.label}</span>
        </div>)}
      </div>

      {/* D5.6 (26/12/2026) : départs du personnel ce jour-là, seulement s'il y en a. */}
      <EarlyDeparturesList title="Départs anticipés du jour" items={rows.flatMap((row) => row.departures ? [{ date: day, personId: row.person.personId, name: row.person.name, gender: row.person.gender, detail: personFunction(row.person), departures: row.departures }] : [])}
        onCancel={async ({ date: left, personId }) => { await cancelManualDepartureRequest({ schoolId: school.id, date: left, personId }); await load(); }} />
      <Card title={`Liste du jour · ${weekdayDayText(day)}`} description={description}>
        {dayRows.length === 0 && <p className="text-sm text-slate-500">Aucun membre du personnel pour cette sélection.</p>}
        <div className="grid min-w-0 gap-2 min-[900px]:hidden" data-sheet-list>
          {dayRows.map((row) => <div key={`${row.person.personType}:${row.person.personId}`} className="flex min-w-0 items-start justify-between gap-3 rounded border border-slate-200 p-3">
            <div className="min-w-0"><b className="block break-words text-sm text-ink">{row.person.name}</b>
              <small className="block break-words text-xs text-slate-600">{[personFunction(row.person), row.person.terminalNumber ?? "sans matricule"].join(" · ")}</small><OriginText row={row} /></div>
            <div className="grid shrink-0 justify-items-end gap-1"><b className="whitespace-nowrap text-sm text-ink">{timeLabel(row)}</b>{shownState(row)}</div>
          </div>)}
        </div>
        {dayRows.length > 0 && <ReliefTable simple className="hidden min-[900px]:block"><div className="hidden min-w-0 overflow-x-auto rounded border border-slate-200 min-[900px]:block" data-sheet-table>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              {["Nom", "Fonction", "Numéro pour le terminal", "Arrivée", "État", "Origine"].map((title) => <th key={title} className="whitespace-nowrap px-3 py-2 font-bold">{title}</th>)}
            </tr></thead>
            <tbody>{dayRows.map((row) => <tr key={`${row.person.personType}:${row.person.personId}`} className="border-t border-slate-100">
              <td className="px-3 py-2 font-semibold text-ink">{row.person.name}</td>
              <td className="px-3 py-2">{personFunction(row.person)}</td>
              <td className="whitespace-nowrap px-3 py-2 font-mono">{row.person.terminalNumber ?? "—"}</td>
              <td className="whitespace-nowrap px-3 py-2 font-semibold">{timeLabel(row)}</td>
              <td className="px-3 py-2">{shownState(row)}</td>
              <td className="px-3 py-2"><OriginText row={row} /></td>
            </tr>)}</tbody>
          </table>
        </div></ReliefTable>}
        <ErrorNotice error={pdfError} onRetry={() => void exportPdf()} />
        {/* Demande de Pacifique : « PDF du jour » sur toute la largeur, à 320 comme sur ordinateur. */}
        <PdfButton className="pdf-export-button w-full justify-center" data-pdf-du-jour disabled={pdfBusy || rows.length === 0} onClick={() => void exportPdf()} busy={pdfBusy} busyLabel="Préparation du PDF…" />
      </Card>
    </>}
  </div>;
}

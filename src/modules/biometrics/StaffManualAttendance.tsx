// Présence manuelle du personnel (maquette acceptée par Pacifique, 25/12/2026) : Administrateur et Secrétaire.
// Jour, « Présent » ou « Absent », motif obligatoire ; jamais d'heure ni de retard ; une saisie ne change plus.
import { useState } from "react";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading, StatusLoading } from "../../components/ui/ButtonLoading";
import { BackLevel } from "../../components/ui/drawerLevel";
import { DepartureFields, FUTURE_DEPARTURE, isFutureDeparture } from "../../components/discipline/DepartureFields";
import { DEPARTURE_STATUS } from "../../components/discipline/manualAttendance";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { countLabel } from "../../utils/plural";
import { checkManualDeparture, DEPARTURE_REASONS, departuresText } from "../../../api/_lib/earlyDeparture.js";
import { outcomeLabel, personFunction, type DaySheetRow } from "./presenceDesk";
import { FrenchDateField } from "../../components/ui/FrenchDateField";

const REASONS = ["Terminal en panne", "Oubli de pointer", "Empreinte ou carte non reconnue", "Malade", "Absence non justifiée", "Autre"];

export function StaffManualAttendance({ rows, day, today, since, waiting = false, busy, error, onDay, onCancel, onSave, onSaveDeparture }: {
  rows: DaySheetRow[]; day: string; today: string; since?: string | null; busy: boolean;
  /** Les états du jour choisi ne sont pas encore lus : on attend avant d'enregistrer. */
  waiting?: boolean; error: unknown;
  onDay: (day: string) => void; onCancel: () => void; onSave: (value: { status: "present" | "absent"; reason: string; personIds: string[] }) => void;
  /** D4.2 (26/12/2026) : proposé seulement un jour où les absences comptent. */
  onSaveDeparture?: (value: { time: string; reason: string; other: string; personIds: string[] }) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [status, setStatus] = useState<"" | "present" | "absent" | typeof DEPARTURE_STATUS>("");
  const [reason, setReason] = useState("");
  const [other, setOther] = useState("");
  const [time, setTime] = useState("");
  const departing = status === DEPARTURE_STATUS && Boolean(onSaveDeparture);
  // Déjà saisie à la main, ou en congé : plus rien à choisir pour cette personne ce jour-là.
  // Un départ : seulement une personne présente, dont le départ n'est pas encore noté à la main.
  const open = departing ? rows.filter((row) => (row.state === "present" || row.state === "late" || (row.state === "info_only" && row.time)) && !row.departures?.some((item) => item.source === "manual"))
    : rows.filter((row) => !row.manual && row.state !== "on_leave");
  const chosen = checked.filter((id) => open.some((row) => row.person.personId === id));
  const text = reason === "Autre" ? other.trim() : reason;
  const future = departing && isFutureDeparture(day, today, time);
  const ready = departing ? !future && !checkManualDeparture({ time, reason, other }).error : Boolean(status && status !== DEPARTURE_STATUS && text);
  const toggle = (id: string) => setChecked(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);
  return <div className="grid min-w-0 gap-4" data-staff-manual><BackLevel close={onCancel} />
    <h2>Présence manuelle</h2>
    <p className="text-sm font-semibold text-slate-600"><b className="text-emerald-700">{countLabel(chosen.length, "personne cochée", "personnes cochées")}</b> sur {open.length}</p>
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" onClick={() => setChecked(open.map((row) => row.person.personId))}>Tout cocher</button>
      <button type="button" className="secondary-button justify-center" onClick={() => setChecked([])}>Tout décocher</button>
    </ButtonBar>
    <div className="grid min-w-0 divide-y divide-slate-200 rounded border border-slate-200">
      {rows.map((row) => { const id = row.person.personId, free = open.includes(row), on = chosen.includes(id); return <label key={id} className={`flex min-w-0 items-center justify-between gap-3 p-3 ${on ? "bg-emerald-50" : ""} ${free ? "cursor-pointer" : "text-slate-500"}`}>
        <span className="min-w-0"><b className="block break-words text-sm">{row.person.name}</b><small className="break-words text-xs text-slate-600">{[personFunction(row.person), row.manual ? `Saisie manuelle : ${outcomeLabel(row.state, row.person.gender)}` : ["present", "late", "absent", "on_leave"].includes(row.state) ? `Déjà marqué : ${outcomeLabel(row.state, row.person.gender)}` : "", departuresText(row.departures, row.person.gender)].filter(Boolean).join(" · ")}</small></span>
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={on} disabled={!free} onChange={() => toggle(id)} />
      </label>; })}
      {rows.length === 0 && <p className="p-3 text-sm text-slate-500">Aucun membre du personnel pour cette sélection.</p>}
    </div>
    <div className="grid min-w-0 items-start gap-3 md:grid-cols-3">
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Jour concerné<FrenchDateField filter className="input min-w-0" value={day} max={today} min={since ?? undefined} onChange={(value) => value && onDay(value)} />{waiting && <StatusLoading label="Chargement…" className="text-sm text-slate-600" />}</label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Statut<select className="input min-w-0" value={status} onChange={(event) => { const next = event.target.value as typeof status; if (departing || next === DEPARTURE_STATUS) { setReason(""); setOther(""); } setStatus(next); }}><option value="">Choisir</option><option value="present">Présent</option><option value="absent">Absent</option>{onSaveDeparture && <option value={DEPARTURE_STATUS}>Départ anticipé</option>}</select></label>
      <label className="grid min-w-0 gap-1 text-sm font-semibold">Motif (obligatoire)<select className="input min-w-0" value={reason} onChange={(event) => setReason(event.target.value)}><option value="">Choisir</option>{(departing ? DEPARTURE_REASONS : REASONS).map((item) => <option key={item}>{item}</option>)}</select></label>
    </div>
    {departing && <DepartureFields time={time} reason={reason} other={other} disabled={busy} onTime={setTime} onOther={setOther} />}
    {!departing && reason === "Autre" && <label className="grid min-w-0 gap-1 text-sm font-semibold">Préciser le motif<input className="input min-w-0" maxLength={120} value={other} onChange={(event) => setOther(event.target.value)} /></label>}
    <p className="text-sm text-slate-600">{departing ? "La personne reste présente : son départ avant la fin de sa journée s'ajoute. Votre nom et le moment de la saisie sont gardés. Un départ noté par erreur s'annule dans la liste des départs." : "Sans heure et sans retard. Votre nom et le moment de la saisie sont gardés. Une fois enregistrée, une présence manuelle ne change plus."}</p>
    {future && <p className="text-sm font-semibold text-red-700">{FUTURE_DEPARTURE}</p>}
    <ErrorNotice error={error} />
    <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" disabled={busy} onClick={onCancel}>Annuler</button>
      <button type="button" className="primary-button justify-center" disabled={busy || waiting || !chosen.length || !ready} onClick={() => status === DEPARTURE_STATUS ? onSaveDeparture?.({ time, reason, other, personIds: chosen }) : status && onSave({ status, reason: text, personIds: chosen })}><ButtonLoading busy={busy} label="Enregistrement…" shortLabel="Enregistrement…">Enregistrer</ButtonLoading></button>
    </ButtonBar>
  </div>;
}

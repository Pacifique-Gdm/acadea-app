// Présence manuelle exceptionnelle, une classe à la fois (23/12/2026, demande de Pacifique).
// Tiroir pleine largeur : en-tête (classe, compteur, Tout cocher / Tout décocher) et pied (Annuler | Enregistrer) fixes,
// seule la liste défile. Même règle d'enregistrement qu'avant : source « manuel », une présence par élève et par date,
// une présence déjà enregistrée n'est jamais remplacée.
import { useEffect, useMemo, useState } from "react";
import type { AttendanceRecord, AttendanceStatus, Student } from "../../types";
import { AdminDrawer } from "../ui/AdminDrawer";
import { BackLevel } from "../ui/drawerLevel";
import { ButtonLoading, StatusLoading } from "../ui/ButtonLoading";
import { ErrorNotice } from "../ui/ErrorNotice";
import { attendanceStatusLabels, weekStatusLabel } from "../../utils/attendancePdf";
import { countLabel, isPluralCount } from "../../utils/plural";
import { ABSENCE_STATUSES } from "../../../api/_lib/attendanceConnection.js";
import { MANUAL_REASONS, MANUAL_STATUSES, canSaveManual, checkedCountLabel, nextChecked, savedMessage, type ManualAttendanceInput, type ManualAttendanceSaveResult } from "./manualAttendance";
import { userFacingError } from "../../utils/userFacingError";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { ButtonBar } from "../ui/ButtonBar";
import { FrenchDateField } from "../ui/FrenchDateField";

function fullName(student: Student) {
  return [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ").trim();
}

/** Pied « Annuler | Enregistrer » : moitié-moitié, même taille de texte que partout (ButtonBar, 24/12/2026). */
const FOOT_TEXT = "px-2";

type Confirmation = { kind: "close" } | { kind: "existing"; existing: number; others: number };

export function ManualAttendanceClassDrawer({ title, students, todayKey, existingRecords, loadDate, onSave, onClose, onSaved, absenceAllowed }: {
  title: string;
  /** Élèves de la classe, déjà rangés par nom. */
  students: Student[];
  todayKey: string;
  /** Présences déjà connues, par « élève__date ». */
  existingRecords: Map<string, AttendanceRecord>;
  /** Lit au besoin les présences d'un jour plus ancien que la fenêtre déjà chargée. */
  loadDate?: (date: string) => Promise<AttendanceRecord[]>;
  onSave: (input: ManualAttendanceInput[]) => Promise<ManualAttendanceSaveResult>;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** 24/12/2026 : une absence peut-elle être notée ce jour-là ? (école connectée à un terminal, à partir du premier envoi) */
  absenceAllowed: (date: string) => boolean;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [date, setDate] = useState(todayKey);
  const [status, setStatus] = useState<AttendanceStatus>("present");
  const [reason, setReason] = useState("");
  const [loadingDate, setLoadingDate] = useState(false);
  const [loaded, setLoaded] = useState<AttendanceRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reasonMissing, setReasonMissing] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  useEffect(() => {
    if (!loadDate || !date) { setLoaded([]); return undefined; }
    let active = true;
    setLoadingDate(true);
    loadDate(date)
      .then((rows) => { if (active) setLoaded(rows); })
      .catch((loadError) => { if (active) setError(loadErrorMessage(loadError)); })
      .finally(() => { if (active) setLoadingDate(false); });
    return () => { active = false; };
  }, [date, loadDate]);

  /** Statut déjà enregistré ce jour-là pour chaque élève de la classe. */
  const alreadyMarked = useMemo(() => {
    const byId = new Map<string, AttendanceStatus>();
    const fromLoad = new Map(loaded.map((record) => [`${record.studentId}__${record.attendanceDate}`, record]));
    students.forEach((student) => {
      const record = existingRecords.get(`${student.id}__${date}`) ?? fromLoad.get(`${student.id}__${date}`);
      if (record) byId.set(student.id, record.status);
    });
    return byId;
  }, [date, existingRecords, loaded, students]);

  const canMarkAbsent = absenceAllowed(date);
  useEffect(() => { if (!canMarkAbsent && ABSENCE_STATUSES.includes(status)) setStatus("present"); }, [canMarkAbsent, status]);

  const allIds = useMemo(() => students.map((student) => student.id), [students]);
  const checkedSet = useMemo(() => new Set(checked), [checked]);
  const busy = saving || loadingDate;

  function toggle(id: string) {
    setChecked((current) => nextChecked(current, { type: "toggle", id }));
  }

  function requestClose() {
    if (saving) return;
    if (confirmation) { setConfirmation(null); return; }
    if (checked.length > 0) setConfirmation({ kind: "close" });
    else onClose();
  }

  function requestSave() {
    setError("");
    if (checked.length === 0) return;
    if (!reason) { setReasonMissing(true); return; }
    if (!date || date > todayKey) { setError("Choisissez une date qui n'est pas dans le futur."); return; }
    const existing = checked.filter((id) => alreadyMarked.has(id)).length;
    if (existing > 0) { setConfirmation({ kind: "existing", existing, others: checked.length - existing }); return; }
    void save(checked);
  }

  async function save(ids: string[]) {
    setConfirmation(null);
    if (ids.length === 0) return;
    setSaving(true);
    setError("");
    try {
      const result = await onSave(ids.map((studentId) => ({ studentId, attendanceDate: date, status, manualReason: reason })));
      if (result.created === 0 && result.failed > 0) {
        // Rien n'est passé : les cases restent cochées pour réessayer.
        setError(`${countLabel(result.failed, "présence")} ${isPluralCount(result.failed) ? "n'ont pas pu être enregistrées" : "n'a pas pu être enregistrée"}. Les élèves restent cochés : réessayez.`);
        return;
      }
      onSaved(savedMessage(result));
      onClose();
    } catch (saveError) {
      setError(`${userFacingError(saveError, "Impossible d'enregistrer la présence manuelle.")} Les élèves restent cochés : réessayez.`);
    } finally {
      setSaving(false);
    }
  }

  const toolbar = (
    <div className="grid min-w-0 gap-2 sm:flex sm:items-center sm:justify-between" data-presence-manuelle-entete>
      <p className="text-sm font-bold text-mint" aria-live="polite" data-presence-manuelle-compteur>
        {checkedCountLabel(checked.length)} <span className="font-semibold text-slate-500">sur {students.length}</span>
      </p>
      {/* Côte à côte s'ils tiennent, l'un sous l'autre sinon (texte agrandi, écran étroit) : jamais de texte coupé. */}
      <ButtonBar className="flex min-w-0 flex-wrap gap-2" data-presence-manuelle-tout>
        <button type="button" className="secondary-button min-w-0 flex-[1_1_auto] justify-center whitespace-nowrap px-3" onClick={() => setChecked((current) => nextChecked(current, { type: "all", ids: allIds }))} disabled={busy || students.length === 0 || checked.length === students.length}>Tout cocher</button>
        <button type="button" className="secondary-button min-w-0 flex-[1_1_auto] justify-center whitespace-nowrap px-3" onClick={() => setChecked((current) => nextChecked(current, { type: "none" }))} disabled={busy || checked.length === 0}>Tout décocher</button>
      </ButtonBar>
    </div>
  );

  const footer = (
    <div className="grid min-w-0 gap-2">
      <ErrorNotice error={error} />
      <ButtonBar className="grid min-w-0 grid-cols-2 gap-2" data-presence-manuelle-pied>
        <button type="button" className={`secondary-button min-w-0 justify-center whitespace-nowrap ${FOOT_TEXT}`} onClick={requestClose} disabled={saving}>Annuler</button>
        <button type="button" className={`primary-button min-w-0 justify-center whitespace-nowrap ${FOOT_TEXT}`} onClick={requestSave} disabled={!canSaveManual(checked.length, busy)} data-presence-manuelle-enregistrer>
          <ButtonLoading busy={saving} label="Enregistrement…" shortLabel="Envoi…">{"Enregistrer"}</ButtonLoading>
        </button>
      </ButtonBar>
    </div>
  );

  return (
    <AdminDrawer title={title} width="full" closeLabel="Fermer la classe" toolbar={toolbar} footer={footer} onClose={requestClose} locked={saving} asksBeforeClose>
      {students.length === 0 ? (
        <p className="rounded border border-slate-200 bg-slate-50 p-4 text-sm font-semibold text-slate-600" data-presence-manuelle-vide>
          Aucun élève dans cette classe pour l'année en cours. Choisissez une autre classe.
        </p>
      ) : (
        <ul className="grid min-w-0 divide-y divide-slate-200 overflow-hidden rounded border border-slate-200" data-presence-manuelle-liste>
          {students.map((student) => {
            const isChecked = checkedSet.has(student.id);
            const marked = alreadyMarked.get(student.id);
            return (
              <li key={student.id} className="min-w-0">
                <label className={`flex min-h-[44px] min-w-0 cursor-pointer items-center gap-3 py-1 pl-3 transition ${isChecked ? "bg-mint/10" : "bg-white"}`} data-presence-manuelle-eleve>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink" title={fullName(student)}>{fullName(student) || "Élève sans nom"}</span>
                    <span className="block truncate text-xs font-semibold text-slate-500">
                      {student.matricule || "Matricule non renseigné"}
                      {marked && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-800" data-presence-manuelle-deja>{canMarkAbsent || !ABSENCE_STATUSES.includes(marked) ? `Déjà marqué : ${weekStatusLabel(marked, student.sexe)}` : "Déjà marqué"}</span>}
                    </span>
                  </span>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center">
                    <input type="checkbox" className="h-5 w-5 accent-mint" checked={isChecked} onChange={() => toggle(student.id)} disabled={saving} aria-label={`Cocher ${fullName(student)}`} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {students.length > 0 && <>
      <div className="grid min-w-0 items-start gap-3 rounded border border-slate-200 bg-white p-3 md:grid-cols-3" data-presence-manuelle-champs>
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-600">
          Date
          <FrenchDateField filter value={date} onChange={(value) => setDate(value)} className="input min-w-0" max={todayKey} disabled={saving} />
          {/* 26/12/2026 (Pacifique) : les élèves déjà connus restent affichés pendant la lecture du jour, jamais de lignes grises. */}
          {loadingDate && <StatusLoading label="Chargement des présences du jour…" className="text-sm text-slate-600" />}
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-600">
          Statut
          <select value={status} onChange={(event) => setStatus(event.target.value as AttendanceStatus)} className="input min-w-0" disabled={saving}>
            {/* Règle définitive (25/12/2026) : « Présent » ou « Absent » seulement, jamais d'heure ni de retard à la main. */}
            {MANUAL_STATUSES.filter((value) => canMarkAbsent || !ABSENCE_STATUSES.includes(value)).map((value) => <option key={value} value={value}>{attendanceStatusLabels[value]}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-600">
          Motif
          <select value={reason} onChange={(event) => { setReason(event.target.value); setReasonMissing(false); }} className={`input min-w-0 ${reasonMissing ? "border-red-400" : ""}`} required disabled={saving} aria-invalid={reasonMissing || undefined}>
            <option value="" disabled>Choisir le motif</option>
            {MANUAL_REASONS.map((item) => <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>)}
          </select>
          {reasonMissing && <span className="text-xs font-semibold text-red-700">Choisissez le motif avant d'enregistrer.</span>}
        </label>
      </div>
      <p className="text-xs font-semibold text-slate-500">Sans heure et sans retard. Source : manuel. Aucune empreinte n'est stockée. Une seule présence par élève et par date.</p>
      </>}

      {/* Retour d'un seul niveau (règle commune, 1.96.6) : la question posée par-dessus la liste compte comme un niveau ;
          la ✕ du tiroir, Échap, le Retour du téléphone et « Annuler » la ferment elle seule, les élèves restent cochés. */}
      <BackLevel open={Boolean(confirmation)} close={() => setConfirmation(null)} />
      {confirmation && (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded bg-ink/40 p-4" data-presence-manuelle-question>
          <div role="alertdialog" aria-label={confirmation.kind === "close" ? "Abandonner la saisie ?" : "Élèves déjà marqués"} className="grid w-full max-w-sm gap-3 rounded bg-white p-4 shadow-2xl">
            {confirmation.kind === "close" ? (
              <>
                <p className="text-center font-bold text-ink">Abandonner la saisie ?</p>
                <p className="text-center text-sm text-slate-600">{checkedCountLabel(checked.length)} ne {isPluralCount(checked.length) ? "seront" : "sera"} pas {isPluralCount(checked.length) ? "enregistrés" : "enregistré"}.</p>
                <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
                  <button type="button" autoFocus className="secondary-button w-full justify-center px-2" onClick={() => setConfirmation(null)}>Continuer</button>
                  <button type="button" className="primary-button w-full justify-center px-2" onClick={() => { setConfirmation(null); onClose(); }}>Abandonner</button>
                </ButtonBar>
              </>
            ) : (
              <>
                <p className="text-center font-bold text-ink">{countLabel(confirmation.existing, "élève déjà marqué", "élèves déjà marqués")} ce jour-là</p>
                <p className="text-center text-sm text-slate-600">
                  {isPluralCount(confirmation.existing) ? "Leur présence est gardée telle quelle" : "Sa présence est gardée telle quelle"} : une seule présence par élève et par date.
                  {confirmation.others > 0 ? ` Enregistrer ${countLabel(confirmation.others, "autre élève", "autres élèves")} ?` : " Aucun autre élève coché à enregistrer."}
                </p>
                <ButtonBar className={`grid min-w-0 gap-2 ${confirmation.others > 0 ? "grid-cols-2" : ""}`}>
                  <button type="button" autoFocus className="secondary-button w-full justify-center px-2" onClick={() => setConfirmation(null)}>Retour</button>
                  {confirmation.others > 0 && (
                    <button type="button" className="primary-button w-full justify-center px-2" onClick={() => void save(checked.filter((id) => !alreadyMarked.has(id)))}>Enregistrer</button>
                  )}
                </ButtonBar>
              </>
            )}
          </div>
        </div>
      )}
    </AdminDrawer>
  );
}

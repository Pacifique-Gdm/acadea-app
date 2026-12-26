// « Vacances et congés » (oui de Pacifique, 25/12/2026) : pauses de l'école et congés du personnel.
// Administrateur et Secrétaire : mêmes droits. Autres rôles : lecture seule ; le serveur choisit ce que chacun reçoit (administratifs :
// « En congé » et les dates ; enseignant : ses propres congés ; parent : seulement les pauses de ses enfants, sans onglets).
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { deleteSchoolLeaveRequest, requestSchoolLeave, saveSchoolPauseRequest, saveStaffLeaveRequest, type LeaveStatus, type SchoolLeaveView, type SchoolPauseCard, type StaffLeaveCard } from "../../services/provisioning";
import { publicServerMessage } from "../../services/requestFailure";
import type { School } from "../../types";
import { renderAcadPdfPreview } from "../../utils/pdf";
import { datesText, frenchDay, leaveDatesText, leavePdfSection, leaveTypeText, progressText, sameDates, sectionText, STATUS_LABEL, traceText, type LeaveTab } from "./leaveView";
import { LeaveForm, PauseForm } from "./SchoolLeaveForms";

const PILL = { upcoming: "border-blue-200 bg-blue-50 text-blue-800", current: "border-emerald-200 bg-emerald-50 text-emerald-800", ended: "border-slate-200 bg-slate-100 text-slate-700" } as const;
const TABS: { key: LeaveTab; label: string }[] = [{ key: "pauses", label: "Pauses de l'école" }, { key: "leaves", label: "Congés du personnel" }];
/** Carte modifiée ou supprimée par l'autre pendant la saisie. */
const isStale = (error: unknown) => /stale-card|not-found/.test(String(error));

export function LeavePill({ state }: { state: LeaveStatus["state"] }) {
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${PILL[state]}`}>{STATUS_LABEL[state]}</span>;
}
function Progress({ status }: { status: LeaveStatus }) {
  if (status.state !== "current" || !status.total || status.total < 2) return null;
  return <div role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.day} className="h-2 overflow-hidden rounded-full bg-slate-200">
    <div className="h-full rounded-full bg-mint" style={{ width: `${status.percent}%` }} />
  </div>;
}

type CardProps = { busy: boolean; timeZone: string; onEdit?: () => void; onFixEnd?: () => void; onDelete?: () => void };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
function LeaveCard({ title, detail, status, item, busy, timeZone, onEdit, onFixEnd, onDelete, children }: CardProps & { title: string; detail: string; status: LeaveStatus; item: SchoolPauseCard | StaffLeaveCard; children: React.ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  const ended = status.state === "ended";
  const traces = ["validatedBy" in item ? traceText("Validée", item.validatedBy, item.validatedAt, timeZone) : "", traceText("Ajouté", item.createdBy, item.createdAt, timeZone), traceText("Modifié", item.updatedBy, item.updatedAt, timeZone)].filter(Boolean);
  return <article className={`grid min-w-0 content-start gap-2 rounded border border-slate-300 p-3 text-sm sm:p-4 ${ended ? "bg-slate-100 text-slate-600" : "bg-white text-ink"}`} data-leave-card={item.id} data-leave-state={status.state}>
    <div className="flex min-w-0 items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="break-words text-base font-bold">{title}</h3>{detail && <p className="break-words text-slate-600">{detail}</p>}</div>
      <LeavePill state={status.state} />
    </div>
    {children}
    <Progress status={status} />
    {confirming ? <div className="grid gap-2" data-leave-confirm><BackLevel close={() => setConfirming(false)} />
      <p className="font-semibold text-ink">Supprimer « {title} » ?</p>
      <ButtonBar className="grid grid-cols-2 gap-2">
        <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setConfirming(false)}>Annuler</button>
        <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onDelete}><ButtonLoading busy={busy} label="Suppression…" shortLabel="Suppression…">Supprimer</ButtonLoading></button>
      </ButtonBar>
    </div> : <>
      {onEdit && <ButtonBar className={`grid gap-2 ${onDelete || onFixEnd ? "grid-cols-2" : ""}`}>
        {onFixEnd && <button type="button" className="primary-button justify-center" onClick={onFixEnd}>Fixer la fin</button>}
        <button type="button" className="secondary-button justify-center" onClick={onEdit}>Modifier</button>
        {onDelete && !onFixEnd && <button type="button" className="secondary-button justify-center" onClick={() => setConfirming(true)}>Supprimer</button>}
      </ButtonBar>}
    </>}
    {/* Pacifique, 25/12/2026 (VC1) : ces lignes restent alignées à gauche, jamais justifiées. */}
    {traces.length > 0 && <p className="break-words border-t border-slate-200 pt-2 text-left text-xs text-slate-600" data-leave-trace>{traces.map((text) => <span key={text} className="block">{text}</span>)}</p>}
  </article>;
}

function DatesLines({ dates, status }: { dates: string; status: LeaveStatus }) {
  const text = capital(progressText(status));
  return <p data-texte-non className="break-words">{dates}{text && <span className={`block ${status.state === "ended" ? "" : "font-bold"}`}>{text}</span>}</p>;
}
function PauseBody({ pause }: { pause: SchoolPauseCard }) {
  const { rows } = pause.status;
  if (sameDates(rows)) return <DatesLines dates={datesText(rows[0])} status={pause.status} />;
  return <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">{rows.map((row) => <div key={row.section} className="contents">
    <dt className="font-bold">{sectionText(row.section)}</dt><dd className="min-w-0 break-words">{datesText(row)}{progressText(row.status) && ` · ${progressText(row.status)}`}</dd>
  </div>)}</dl>;
}
function LeaveBody({ leave }: { leave: StaffLeaveCard }) {
  if (leave.kind) return <><DatesLines dates={leaveDatesText(leave)} status={leave.status} /><p className="break-words text-xs font-semibold text-slate-700">Lecture seule : cette indisponibilité a été validée par le {leave.validatedBy?.function || "Directeur des études"}.</p></>;
  if (leave.to) return <DatesLines dates={leaveDatesText(leave)} status={leave.status} />;
  return <p data-texte-non className="break-words">{leaveDatesText(leave)}{leave.status.state === "current" && <> · <b>{progressText(leave.status)}</b></>}<span className="block">Fin pas encore fixée</span>{leave.status.state === "upcoming" && <b className="block">{progressText(leave.status)}</b>}</p>;
}

/** Au téléphone, les deux onglets sont à 50/50 dès 320 (maquette acceptée) : sans marge autour du texte ; sur une police trop large, la barre défile. */
const TAB_ROOM = { "--bar-room": "-0.5rem" } as CSSProperties;

type OpenForm = { tab: LeaveTab; id?: string; fixEnd?: boolean };

export function SchoolLeaveDrawer({ school, onClose }: { school: School; onClose: () => void }) {
  const [view, setView] = useState<SchoolLeaveView | null>(null);
  const [tab, setTab] = useState<LeaveTab>("pauses");
  const [form, setForm] = useState<OpenForm | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState("");
  const timeZone = school.timeZone || "Africa/Kinshasa";

  const load = useCallback(async () => {
    setLoadError(null);
    try { const next = await requestSchoolLeave(school.id); setView(next); return next; }
    catch (failure) { setLoadError(failure); return null; }
  }, [school.id]);
  useEffect(() => { void load(); }, [load]);

  const pause = form?.tab === "pauses" ? view?.pauses.find((item) => item.id === form.id) : undefined;
  const leave = form?.tab === "leaves" ? view?.leaves?.find((item) => item.id === form.id) : undefined;
  const open = (next: OpenForm | null) => { setError(null); setForm(next); };

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key); setError(null);
    try { await action(); setForm(null); await load(); }
    catch (failure) {
      setError(publicServerMessage(failure) || failure); // jamais le code technique du serveur
      // L'autre personne vient de changer cette carte : rien n'est écrasé, la carte est relue et le message reste affiché.
      if (isStale(failure)) { const next = await load(); if (form?.id && next && !(next[form.tab] ?? []).some((item) => item.id === form.id)) setForm(null); }
    } finally { setBusy(""); }
  }
  const remove = (kind: "schoolPauses" | "staffLeaves", item: { id: string; version?: number }) => void run(`delete:${item.id}`, () => deleteSchoolLeaveRequest({ schoolId: school.id, kind, id: item.id, version: item.version }));
  const exportPdf = () => run("pdf", async () => {
    if (view) await renderAcadPdfPreview({ vectorText: true, school, filename: `${tab === "pauses" ? "pauses-ecole" : "conges-personnel"}-${view.today}.pdf`, title: tab === "pauses" ? "Pauses de l'école" : "Congés du personnel", subtitle: `Au ${frenchDay(view.today)}`, sections: [leavePdfSection(view, tab)] });
  });
  const editing = (item: { id: string; canDelete?: boolean; version?: number }, kind: "schoolPauses" | "staffLeaves") => ({ busy: busy === `delete:${item.id}`, timeZone,
    ...(view?.canEdit ? { onEdit: () => open({ tab, id: item.id }), ...(item.canDelete ? { onDelete: () => remove(kind, item) } : {}) } : {}) });

  const formTitle = form && (form.tab === "pauses" ? (form.id ? "Modifier la pause" : "Ajouter une pause") : form.fixEnd ? "Fixer la fin du congé" : form.id ? "Modifier le congé" : "Ajouter un congé");
  const empty = tab === "pauses" ? "Aucune pause enregistrée." : "Aucun congé enregistré.";
  const chooseTab = (next: LeaveTab) => { setTab(next); setError(null); };
  // Sous le titre, hors de la partie qui défile. Dès 360, les onglets s'arrêtent au bord du contenu (26/12/2026) ; plus étroit,
  // ils prennent toute la largeur du tiroir, sinon les deux textes ne tiennent pas à 50/50.
  const tabs = view?.leaves && !form && <div className="-mx-4 -my-3 min-[360px]:ml-0 min-[360px]:mr-1"><ButtonBar role="tablist" aria-label="Vacances et congés" className="grid grid-cols-2 !gap-0" data-leave-tabs>
        {TABS.map((item) => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} style={TAB_ROOM} onClick={() => chooseTab(item.key)}
          className={`-mb-px min-h-11 min-w-0 border-b-[3px] px-1 py-2 text-center text-sm ${tab === item.key ? "border-ink font-bold text-ink" : "border-transparent text-slate-600"}`}>{item.label}</button>)}
      </ButtonBar></div>;
  return <AdminDrawer title={formTitle || "Vacances et congés"} width="full" onClose={onClose} closeLabel="Fermer Vacances et congés" toolbar={tabs || undefined}>
    {!view ? loadError ? <ErrorNotice error={loadError} load="Les vacances et congés n'ont pas pu être chargés" onRetry={load} /> : <LoadingSkeleton label="Chargement des vacances et congés…" shape="cards" count={3} />
      : form?.tab === "pauses" ? <PauseForm key={`${form.id}:${pause?.version}`} pause={pause} sections={view.sections ?? []} busy={busy === "save"} error={error} onCancel={() => open(null)}
        onSave={(value) => void run("save", () => saveSchoolPauseRequest({ schoolId: school.id, ...value, ...(pause ? { id: pause.id, version: pause.version } : {}) }))} />
      : form ? <LeaveForm key={`${form.id}:${leave?.version}`} leave={leave} fixEnd={form.fixEnd} view={view} busy={busy === "save"} error={error} onCancel={() => open(null)}
        onSave={(value) => void run("save", () => saveStaffLeaveRequest({ schoolId: school.id, ...value, ...(leave ? { id: leave.id, version: leave.version } : {}) }))} />
      : <div className={`grid min-w-0 gap-3 ${tabs ? "pt-2.5" : ""}`} data-school-leave>
        <ButtonBar className={`grid gap-2 ${view.canEdit ? "grid-cols-2" : ""}`}>
          {view.canEdit && <button type="button" className="primary-button justify-center" onClick={() => open({ tab })}>+ Ajouter</button>}
          <button type="button" className="secondary-button justify-center" disabled={busy === "pdf"} onClick={() => void exportPdf()}><ButtonLoading busy={busy === "pdf"} label="Préparation du PDF…" shortLabel="PDF…">PDF</ButtonLoading></button>
        </ButtonBar>
        <ErrorNotice error={error} />
        {loadError ? <ErrorNotice error={loadError} load="Les vacances et congés n'ont pas pu être rechargés" onRetry={load} /> : null}
        {(view[tab] ?? []).length === 0 && <p className="text-sm text-slate-600">{empty}</p>}
        <div className="grid min-w-0 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {tab === "pauses" ? view.pauses.map((item) => <LeaveCard key={item.id} item={item} title={item.name} status={item.status} detail={sameDates(item.ranges) ? item.ranges.map((range) => sectionText(range.section)).join(", ") : ""} {...editing(item, "schoolPauses")}><PauseBody pause={item} /></LeaveCard>)
            : view.leaves?.map((item) => <LeaveCard key={item.id} item={item} title={item.personName} status={item.status} detail={[item.personFunction, leaveTypeText(item)].filter(Boolean).join(" · ")} {...(item.kind ? { busy: false, timeZone } : editing(item, "staffLeaves"))}
              onFixEnd={view.canEdit && !item.kind && !item.to ? () => open({ tab, id: item.id, fixEnd: true }) : undefined}><LeaveBody leave={item} /></LeaveCard>)}
        </div>
      </div>}
  </AdminDrawer>;
}

export function SchoolLeaveEntry({ school, trigger }: { school: School; trigger: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  return <>{trigger(() => setOpen(true))}{open && <SchoolLeaveDrawer school={school} onClose={() => setOpen(false)} />}</>;
}

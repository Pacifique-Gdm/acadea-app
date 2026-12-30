// 15/12/2026 : « Mes fiches de visite » de l'enseignant (maquette B1 à B4 acceptée par Pacifique).
// L'enseignant voit SEULEMENT ses fiches, une fois que le Conseiller pédagogique les lui a envoyées (le serveur vérifie).
// 17/12/2026 (lot C) : la Direction peut aussi lui envoyer ses fiches ; « Créé par [nom, fonction] ».
// Il lit, télécharge le PDF et répond ; sa réponse reste corrigible (« modifiée le … à … »). Jamais les notes de suivi.
import { PdfButton } from "../../components/ui/PdfButton";
import { useEffect, useRef, useState } from "react";
import { Pencil, Send } from "lucide-react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ErrorNotice, LoadingSkeleton } from "../../components/ui";
import { formatDateAtHour } from "../../utils/roleLabels";
import type { School, SchoolYear } from "../../types";
import { markTeacherVisitRead, saveTeacherVisitReply, type ClassVisit, type TeacherVisits } from "../advisors/advisorService";
import { createdByLabel, downloadClassVisitPdf, teacherVisitStatus, visitDateLine, visitTitle } from "../advisors/visitDisplay";
import { VisitBody } from "../advisors/ClassVisitsContent";
import { Pill, TwoButtons, VisitButton, visitArticle, visitCard } from "../advisors/VisitUi";
import { ButtonLoading } from "../../components/ui";

export type TeacherVisitsData = { value?: TeacherVisits; loading: boolean; error: unknown; retry: () => void; reload: () => void };

/** Nombre rouge du Menu : fiches envoyées pas encore ouvertes. */
export const teacherVisitsBadge = (value?: TeacherVisits) => value?.unread ?? 0;

export function TeacherVisitsDrawer({ school, year, data, focusVisitId, onClose }: { school: School; year: SchoolYear; data: TeacherVisitsData; focusVisitId?: string; onClose: () => void }) {
  const scope = { schoolId: school.id, schoolYearId: year.id };
  const readOnlyYear = year.status === "archived";
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [local, setLocal] = useState<Record<string, ClassVisit>>({});
  const visits = (data.value?.visits ?? []).map((visit) => local[visit.id] ?? visit);
  const selected = visits.find((visit) => visit.id === selectedId);
  const remember = (visit: ClassVisit) => setLocal((current) => ({ ...current, [visit.id]: visit }));

  function open(visit: ClassVisit) {
    setSelectedId(visit.id); setSaveError(null);
    setDraft(visit.replySentAt || readOnlyYear ? undefined : "");
    if (!visit.teacherReadAt) {
      void markTeacherVisitRead({ ...scope, visitId: visit.id }).then(({ visit: saved }) => { remember(saved); data.reload(); }).catch(() => undefined);
    }
  }
  // Fiche touchée dans la cloche : ouverte dès qu'elle est chargée, une seule fois (« Retour » mène à la liste).
  const focusedRef = useRef<string | undefined>(undefined);
  const focusedVisit = focusVisitId ? visits.find((visit) => visit.id === focusVisitId) : undefined;
  useEffect(() => {
    if (!focusedVisit || focusedRef.current === focusedVisit.id) return;
    focusedRef.current = focusedVisit.id;
    open(focusedVisit);
  });
  const back = () => { setSelectedId(""); setDraft(undefined); setSaveError(null); };

  async function send() {
    if (!selected || draft === undefined || saving) return;
    setSaving(true); setSaveError(null);
    try {
      const { visit } = await saveTeacherVisitReply({ ...scope, visitId: selected.id, reply: draft });
      remember(visit); setDraft(undefined); data.reload();
    } catch (reason) { setSaveError(reason); } finally { setSaving(false); }
  }
  const pdf = (visit: ClassVisit) => void downloadClassVisitPdf(visit, school, year);

  return <AdminDrawer title={selected ? "Ma fiche de visite" : "Mes fiches de visite"} closeLabel={selected ? "Retour à mes fiches de visite" : "Fermer mes fiches de visite"}
    onClose={selected ? back : onClose} dirty={Boolean(draft?.trim())} locked={saving}>
    {selected ? <div className="grid min-w-0 gap-3" data-teacher-visit>
      <div className={visitCard}>
        <p className="break-words font-semibold text-ink">{visitTitle(selected)}</p>
        <p className="break-words text-xs text-slate-500">{visitDateLine(selected, false)}</p>
        <p className="break-words text-xs font-medium text-slate-600" data-visit-author>{createdByLabel(selected)}</p>
      </div>
      <VisitBody visit={selected} />
      {draft !== undefined ? <>
        <ErrorNotice error={saveError} />
        <label className="grid min-w-0 gap-1 text-left text-sm font-medium text-slate-700">Votre réponse
          <textarea className="input min-h-28" maxLength={2000} value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <p className="text-left text-xs text-slate-500">Visible par l'auteur de la fiche, la direction des études et l'administrateur. Jamais par les élèves ni les parents.</p>
        <TwoButtons><PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => pdf(selected)} /><VisitButton primary icon={Send} disabled={saving || !draft.trim()} onClick={() => void send()}><ButtonLoading busy={saving} label="Envoi de la fiche de visite…" shortLabel="Envoi…">{"Envoyer"}</ButtonLoading></VisitButton></TwoButtons>
      </> : selected.replySentAt ? <>
        <p role="status" className="rounded border border-mint/30 bg-mint/10 p-3 text-left text-sm font-semibold text-mint">Réponse envoyée le {formatDateAtHour(selected.replySentAt)}{selected.replyUpdatedAt ? `, modifiée le ${formatDateAtHour(selected.replyUpdatedAt)}` : ""}. L'auteur de la fiche et la direction des études la voient.</p>
        <div className={visitCard}><h3>Votre réponse</h3><p className="whitespace-pre-line break-words text-left text-sm text-slate-700">{selected.replyText}</p></div>
        {readOnlyYear ? <PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => pdf(selected)} />
          : <TwoButtons><PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => pdf(selected)} /><VisitButton icon={Pencil} onClick={() => { setSaveError(null); setDraft(selected.replyText ?? ""); }}>Modifier</VisitButton></TwoButtons>}
      </> : <PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => pdf(selected)} />}
    </div> : <div className="grid min-w-0 gap-3">
      <p className="note-titre">Les visites que le Conseiller pédagogique ou la Direction vous ont envoyées.</p>
      <ErrorNotice error={data.error} fallback="Fiches de visite indisponibles." onRetry={data.retry} load="Vos fiches de visite n'ont pas pu être chargées" />
      {!data.value && data.loading && <LoadingSkeleton label="Chargement des fiches…" shape="rows" />}
      {data.value && visits.length === 0 && <p className="rounded border border-slate-200 bg-white p-3 text-left text-sm text-slate-600">Aucune fiche de visite reçue.</p>}
      {visits.length > 0 && <div className="grid min-w-0 gap-3 lg:grid-cols-3">{visits.map((visit) => {
        const status = teacherVisitStatus(visit);
        const canReply = !visit.replySentAt && !readOnlyYear;
        return <article key={visit.id} className={visitArticle} data-teacher-visit-card>
          <p className="break-words font-semibold text-ink">{visitTitle(visit)}</p>
          <p className="break-words text-xs text-slate-500">{visitDateLine({ ...visit, nextVisitDate: "" }, false)}</p>
          <p className="break-words text-xs font-medium text-slate-600" data-visit-author>{createdByLabel(visit)}</p>
          <Pill tone={status.tone}>{status.label}</Pill>
          <TwoButtons bottom><PdfButton className="pdf-export-button w-full min-w-0 px-2" onClick={() => pdf(visit)} />
            <VisitButton primary={canReply} onClick={() => open(visit)}>{canReply ? "Répondre" : "Voir la fiche"}</VisitButton></TwoButtons>
        </article>;
      })}</div>}
    </div>}
  </AdminDrawer>;
}

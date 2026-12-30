import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ErrorNotice, SphereGrid } from "../../components/ui";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import { useAdvisorData, type ClassVisit, type OrientationNote } from "../advisors/advisorService";
import { CalendarX, ClipboardCheck, GraduationCap, NotebookPen, TrendingDown, UserCheck } from "lucide-react";
import { cachedPrefectDashboard, loadPrefectDashboard, prefectDashboardNeedsLoad, type PrefectDashboard } from "./prefectDashboard";

// Lot P1 : « Pilotage de mes sections », affiché seulement pour le Préfet d'études.
// Pas de bouton « Actualiser » : la flèche ronde de l'en-tête recharge (même signal que « Enfants »).
// Lot H : 2 cartes de plus (fiches de visite et notes de suivi de ses sections, mêmes lectures que les rubriques du Menu),
// pour 6 sphères en 2 lignes de 3, sur ordinateur et sur téléphone (7/12/2026), sans cadre autour.
export function PrefectDashboardSection({ uid, schoolId, schoolYearId, wholeSchool = false, onOpenClassVisits, onOpenOrientationNotes }: { uid: string; schoolId: string; schoolYearId: string; wholeSchool?: boolean; onOpenClassVisits: () => void; onOpenOrientationNotes: () => void }) {
  const headerRefresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);
  const [dashboard, setDashboard] = useState<PrefectDashboard | undefined>(() => cachedPrefectDashboard(uid, schoolId, schoolYearId));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);
  useTrackLoading(loading);
  const scope = { uid, schoolId, schoolYearId };
  const visits = useAdvisorData<{ visits: ClassVisit[] }>("class-visits-list", scope);
  const notes = useAdvisorData<{ notes: OrientationNote[] }>("orientation-notes-list", scope);

  useEffect(() => {
    const cached = cachedPrefectDashboard(uid, schoolId, schoolYearId);
    if (cached && !prefectDashboardNeedsLoad(uid, schoolId, schoolYearId, headerRefresh)) { setDashboard(cached); return undefined; }
    let active = true;
    setLoading(true);
    setError(null);
    loadPrefectDashboard(uid, schoolId, schoolYearId, { force: true, headerRefresh })
      .then((value) => { if (active) setDashboard(value); })
      .catch((reason: unknown) => { if (active) setError(reason); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [uid, schoolId, schoolYearId, headerRefresh, retry]);

  const presence = dashboard?.presence, difficulty = dashboard?.difficulty, absences = dashboard?.approvedAbsences;
  // Le serveur dit s'il couvre toute l'école ; avant sa réponse, même calcul fait par l'écran (le titre ne change pas en route).
  const title = dashboard?.wholeSchool ?? wholeSchool ? "Pilotage de l'école" : "Pilotage de mes sections";
  return <section aria-label={title} className="grid min-w-0 gap-3">
    <h2>{title}</h2>
    <ErrorNotice error={error} fallback="Tableau de pilotage indisponible." onRetry={() => setRetry((value) => value + 1)} load="Le pilotage n'a pas pu être chargé" />
    {/* 16/12/2026 (Pacifique) : petites icônes, 3 par rangée ; plus aucun petit texte sous les cartes (avant « Situation des paiements »). */}
    {(dashboard || loading) && <SphereGrid items={[
      { label: "Effectifs", value: dashboard?.enrollment.students, tone: "bleu", icon: GraduationCap },
      { label: "Présence aujourd'hui", value: dashboard && (presence?.rate === null || presence?.rate === undefined ? "—" : `${presence.rate} %`), tone: "vert", icon: UserCheck },
      { label: "Élèves en difficulté", value: dashboard && (difficulty?.slot ? difficulty.count : "—"), tone: "ambre", icon: TrendingDown },
      // Nom affiché choisi par Pacifique (7/12/2026) ; même calcul : indisponibilités d'enseignants approuvées pour aujourd'hui.
      { label: "Absences du jour", value: dashboard && (absences?.count ?? 0), tone: "corail", icon: CalendarX },
      { label: "Fiches de visite", value: visits.value?.visits.length, missing: visits.error ? "—" : undefined, tone: "turquoise", icon: ClipboardCheck, onClick: onOpenClassVisits },
      { label: "Notes de suivi (orientation)", value: notes.value?.notes.length, missing: notes.error ? "—" : undefined, tone: "rose", icon: NotebookPen, onClick: onOpenOrientationNotes },
    ]} memory={`prefet|${uid}|${schoolId}|${schoolYearId}`} />}
    {/* 29/12/2026 : à part, hors du taux ; rien ne paraît s'il n'y en a pas. */}
    {Boolean(presence?.justified) && <p className="text-sm text-slate-600" data-absences-justifiees>Absences justifiées aujourd'hui : <strong>{presence?.justified}</strong>, comptées à part.</p>}
  </section>;
}

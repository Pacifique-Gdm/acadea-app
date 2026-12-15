import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ErrorNotice, SphereGrid } from "../../components/ui";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import { useAdvisorData, type ClassVisit, type OrientationNote } from "../advisors/advisorService";
import { emptyClassesLabel } from "../../utils/operationalClasses.js";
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
    <h2 className="text-base font-bold text-ink">{title}</h2>
    <ErrorNotice error={error} fallback="Tableau de pilotage indisponible." onRetry={() => setRetry((value) => value + 1)} load="Le pilotage n'a pas pu être chargé" />
    {(dashboard || loading) && <SphereGrid items={[
      { label: "Effectifs", value: dashboard?.enrollment.students, tone: "bleu", detail: dashboard && `élèves · ${dashboard.enrollment.classes} classe${dashboard.enrollment.classes > 1 ? "s" : ""}${dashboard.enrollment.emptyClasses ? ` (${emptyClassesLabel(dashboard.enrollment.emptyClasses)})` : ""}` },
      { label: "Présence aujourd'hui", value: dashboard && (presence?.rate === null || presence?.rate === undefined ? "—" : `${presence.rate} %`), tone: "vert",
        detail: presence && presence.recorded ? `${presence.absent} absent${presence.absent > 1 ? "s" : ""} sur ${presence.recorded} élèves pointés` : "Aucune présence enregistrée aujourd'hui" },
      { label: "Élèves en difficulté", value: dashboard && (difficulty?.slot ? difficulty.count : "—"), tone: "ambre",
        detail: difficulty?.slot ? `moyenne < ${difficulty.threshold} % (${difficulty.slotLabel}) · ${difficulty.evaluated} élèves évalués` : "Aucune période complète pour le moment" },
      // Nom affiché choisi par Pacifique (7/12/2026) ; même calcul : indisponibilités d'enseignants approuvées pour aujourd'hui.
      { label: "Absences du jour", value: dashboard && (absences?.count ?? 0), tone: "corail",
        detail: absences && absences.items.length > 0
          ? absences.items.map((item) => `${item.teacherName} · ${item.requestType === "TIME_RANGE" ? `${item.startTime} – ${item.endTime}` : "journée entière"}`).join(" ; ")
          : "Indisponibilités d'enseignants approuvées pour aujourd'hui" },
      { label: "Fiches de visite", value: visits.value?.visits.length ?? (visits.error ? "—" : undefined), tone: "turquoise", detail: visits.error ? "Indisponible pour le moment" : "des conseillers pédagogiques · cette année", onClick: onOpenClassVisits },
      { label: "Notes de suivi (orientation)", value: notes.value?.notes.length ?? (notes.error ? "—" : undefined), tone: "rose", detail: notes.error ? "Indisponible pour le moment" : "des conseillers d'orientation · cette année", onClick: onOpenOrientationNotes },
    ]} />}
  </section>;
}

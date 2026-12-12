import { useEffect, useState, type ReactNode } from "react";
import { AdminDrawer } from "../ui/AdminDrawer";
import { listArchivedYears, readArchivedYear, type ArchivedYear, type ArchiveSummary } from "../../services/schoolYearArchive";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { createLoadCache } from "../../utils/loadCache";
import { auth } from "../../firebase";
import { LoadingSkeleton } from "../ui";
import { isHiddenSchoolYear } from "../../utils/schoolYears";

/** Archives gardées pendant la session : rouvrir le tiroir les affiche tout de suite. La liste
 * est relue seulement si l'année active de l'école change (une année vient d'être archivée).
 * Le résumé d'une année archivée (lecture seule) est gardé par école et par année. */
const archivedYearsCache = createLoadCache<ArchivedYear[]>();
const archiveSummaryCache = createLoadCache<ArchiveSummary>(30);
// La personne connectée fait partie de la clé : le contenu dépend de son rôle.
const viewerId = () => auth?.currentUser?.uid ?? "";
const archivedYearsKey = (schoolId: string, activeSchoolYearId?: string, viewer = viewerId()) => `${viewer}:${schoolId}:${activeSchoolYearId ?? ""}`;

/** `yearSelector` (facultatif, 12/12/2026) : liste pour changer d'année, passée seulement par le Secrétaire. */
export function SchoolYearArchiveDrawer({ schoolId, activeSchoolYearId, onClose, yearSelector }: { schoolId: string; activeSchoolYearId?: string; onClose: () => void; yearSelector?: ReactNode }) {
  const yearsKey = archivedYearsKey(schoolId, activeSchoolYearId);
  const cachedYears = archivedYearsCache.peek(yearsKey);
  const [years, setYears] = useState<ArchivedYear[]>(() => cachedYears ?? []);
  const [summary, setSummary] = useState<ArchiveSummary>();
  const [selectedYearId, setSelectedYearId] = useState("");
  const [loading, setLoading] = useState(() => !cachedYears);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const cached = archivedYearsCache.peek(yearsKey);
    if (cached) { setYears(cached); setLoading(false); return undefined; }
    let active = true;
    setLoading(true); setError("");
    // 11/12/2026 : les années « … (ne pas utiliser) » restent cachées ici aussi, comme partout (règle du 18/11/2026).
    archivedYearsCache.load(yearsKey, () => listArchivedYears(schoolId).then(({ years: result }) => result.filter((year) => !isHiddenSchoolYear(year)))).then((result) => { if (active) setYears(result); })
      .catch((cause) => { if (active) setError(userFacingError(cause, "Archives indisponibles.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [schoolId, yearsKey, retry]);
  async function openYear(yearId: string) {
    if (!years.some((year) => year.id === yearId)) return;
    setSelectedYearId(yearId);
    const cached = archiveSummaryCache.peek(`${viewerId()}:${schoolId}:${yearId}`);
    if (cached) { setSummary(cached); setError(""); return; }
    setSummary(undefined); setLoading(true); setError("");
    try { setSummary(await archiveSummaryCache.load(`${viewerId()}:${schoolId}:${yearId}`, () => readArchivedYear(schoolId, yearId))); }
    catch (cause) { setError(userFacingError(cause, "Archives indisponibles.")); }
    finally { setLoading(false); }
  }
  return <AdminDrawer title="Année scolaire" closeLabel="Fermer les années scolaires" onClose={selectedYearId ? () => { setSelectedYearId(""); setSummary(undefined); setError(""); } : onClose}>
    {yearSelector && !selectedYearId && <div className="mb-4 min-w-0" data-year-selector>{yearSelector}</div>}
    <p className="mb-4 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">Consultation seulement, aucune modification possible.</p>
    <ErrorNotice className="mb-3" error={error} onRetry={() => { if (selectedYearId) void openYear(selectedYearId); else setRetry((value) => value + 1); }} />
    {loading && <LoadingSkeleton label="Chargement des archives…" shape="rows" />}
    {!loading && !selectedYearId && !error && (years.length ? <div className="grid gap-2">{years.map((year) => <button key={year.id} type="button" className="secondary-button w-full justify-between text-left" onClick={() => void openYear(year.id)}><span>{year.name}</span><span className="text-xs">Consulter</span></button>)}</div> : <p className="rounded bg-slate-50 p-4 text-sm text-slate-600">Aucune année archivée accessible.</p>)}
    {!loading && summary && <section className="grid gap-3"><h3 className="font-bold">{summary.title} · {summary.year.name}</h3>{summary.truncated && <p className="text-sm text-amber-800">Les 100 premières opérations de chaque catégorie sont affichées.</p>}{summary.items.length ? summary.items.map((item, index) => <article key={`${item.label}-${index}`} className="rounded border bg-white p-3"><p className="font-semibold">{item.label}</p><p className="text-sm text-slate-600">{item.detail}</p></article>) : <p className="rounded bg-slate-50 p-4 text-sm text-slate-600">Aucune donnée historique autorisée pour cette année.</p>}</section>}
  </AdminDrawer>;
}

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

// Drawer « Année scolaire » uniforme (maquette validée par Pacifique le 14/12/2026) :
// une seule liste ; étiquette verte « En cours » ou grise « Archivée (lecture seule) » ; « Affichée » sur l'année regardée ;
// un bouton « Afficher cette année » par année (grisé pour l'année déjà affichée) ; phrase bleue en haut.
// Espace insécable (\u00a0) avant chaque « : » pour qu'il ne commence jamais une ligne.
export const YEAR_DRAWER_LIST_SENTENCE = "Choisissez l’année à afficher. Une année archivée se consulte en lecture seule\u00a0: aucune modification possible.";
export function yearDrawerArchiveSentence(yearName: string) {
  return `Vous consultez l’année ${yearName} en lecture seule\u00a0: aucune modification possible.`;
}

export type SchoolYearDrawerRow = { id: string; name: string; archived: boolean };

function YearTags({ row, shown }: { row: SchoolYearDrawerRow; shown: boolean }) {
  return <span className="flex flex-wrap gap-1.5" data-year-tags>
    {row.archived
      ? <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600" data-year-tag="archived">Archivée (lecture seule)</span>
      : <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800" data-year-tag="current">En cours</span>}
    {shown && <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700" data-year-tag="shown">Affichée</span>}
  </span>;
}

/** Une ligne de la liste : nom, étiquettes, bouton « Afficher cette année » (grisé pour l'année déjà affichée). */
export function SchoolYearDrawerRowCard({ row, shown, onShow }: { row: SchoolYearDrawerRow; shown: boolean; onShow: () => void }) {
  return <div className={`grid min-w-0 gap-2.5 rounded border p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${shown ? "border-blue-200 bg-blue-50" : "border-slate-200 bg-white"}`} data-year-row={row.id}>
    <div className="min-w-0">
      <p className="break-words font-bold text-ink">{row.name}</p>
      <div className="mt-1.5"><YearTags row={row} shown={shown} /></div>
    </div>
    <button type="button" className="secondary-button w-full justify-center disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto" disabled={shown} onClick={onShow}>Afficher cette année</button>
  </div>;
}

/**
 * `currentYear` : l'année affichée dans l'application (en tête de liste).
 * `switcher` (Administrateur, Secrétaire) : « Afficher cette année » change l'année de toute l'application.
 * Sinon, « Afficher cette année » ouvre le contenu archivé dans le drawer ; la croix revient à la liste.
 * `yearSelector` (facultatif, 12/12/2026) : ancienne liste pour changer d'année, passée seulement par le Secrétaire.
 * `children` : outils propres à un rôle, sous la liste.
 */
export function SchoolYearArchiveDrawer({ schoolId, activeSchoolYearId, onClose, yearSelector, currentYear, switcher, children }: {
  schoolId: string; activeSchoolYearId?: string; onClose: () => void; yearSelector?: ReactNode;
  currentYear?: { id: string; name: string; status?: string };
  switcher?: { years: SchoolYearDrawerRow[]; shownYearId: string; onShowYear: (yearId: string) => void };
  children?: ReactNode;
}) {
  const yearsKey = archivedYearsKey(schoolId, activeSchoolYearId);
  const cachedYears = archivedYearsCache.peek(yearsKey);
  const [years, setYears] = useState<ArchivedYear[]>(() => cachedYears ?? []);
  const [summary, setSummary] = useState<ArchiveSummary>();
  const [selectedYearId, setSelectedYearId] = useState("");
  const [loading, setLoading] = useState(() => !switcher && !cachedYears);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (switcher) return undefined;
    const cached = archivedYearsCache.peek(yearsKey);
    if (cached) { setYears(cached); setLoading(false); return undefined; }
    let active = true;
    setLoading(true); setError("");
    // 11/12/2026 : les années « … (ne pas utiliser) » restent cachées ici aussi, comme partout (règle du 18/11/2026).
    archivedYearsCache.load(yearsKey, () => listArchivedYears(schoolId).then(({ years: result }) => result.filter((year) => !isHiddenSchoolYear(year)))).then((result) => { if (active) setYears(result); })
      .catch((cause) => { if (active) setError(userFacingError(cause, "Archives indisponibles.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [schoolId, yearsKey, retry, switcher]);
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
  const current: SchoolYearDrawerRow | undefined = currentYear && !isHiddenSchoolYear(currentYear) ? { id: currentYear.id, name: currentYear.name, archived: currentYear.status === "archived" } : undefined;
  const rows: SchoolYearDrawerRow[] = switcher
    ? switcher.years.filter((year) => !isHiddenSchoolYear(year))
    : [...(current ? [current] : []), ...years.filter((year) => year.id !== current?.id).map((year) => ({ id: year.id, name: year.name, archived: true }))];
  const shownYearId = switcher ? switcher.shownYearId : current?.id ?? "";
  const selectedRow = rows.find((row) => row.id === selectedYearId);
  // Vue 2 (contenu archivé) : la croix habituelle revient à la liste des années.
  return <AdminDrawer title="Année scolaire" closeLabel={selectedYearId ? "Revenir à la liste des années" : "Fermer les années scolaires"} onClose={selectedYearId ? () => { setSelectedYearId(""); setSummary(undefined); setError(""); } : onClose}>
    <p className="mb-4 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900" data-year-drawer-sentence>{selectedYearId ? yearDrawerArchiveSentence(selectedRow?.name ?? summary?.year.name ?? "") : YEAR_DRAWER_LIST_SENTENCE}</p>
    {yearSelector && !selectedYearId && <div className="mb-4 min-w-0" data-year-selector>{yearSelector}</div>}
    <ErrorNotice className="mb-3" error={error} onRetry={() => { if (selectedYearId) void openYear(selectedYearId); else setRetry((value) => value + 1); }} />
    {!selectedYearId && <div className="grid min-w-0 gap-2" data-year-list>
      {rows.map((row) => <SchoolYearDrawerRowCard key={row.id} row={row} shown={row.id === shownYearId}
        onShow={() => { if (switcher) switcher.onShowYear(row.id); else if (row.archived) void openYear(row.id); }} />)}
      {loading && <LoadingSkeleton label="Chargement des archives…" shape="rows" />}
      {!loading && !error && !switcher && rows.length === (current ? 1 : 0) && <p className="rounded bg-slate-50 p-4 text-sm text-slate-600">Aucune année archivée accessible.</p>}
    </div>}
    {!selectedYearId && children}
    {selectedYearId && loading && <LoadingSkeleton label="Chargement des archives…" shape="rows" />}
    {selectedYearId && !loading && summary && <section className="grid gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="break-words font-bold">{summary.title} · {summary.year.name}</h3>{selectedRow && <YearTags row={selectedRow} shown={false} />}</div>
      {summary.truncated && <p className="text-sm text-amber-800">Les 100 premières opérations de chaque catégorie sont affichées.</p>}
      {summary.items.length ? summary.items.map((item, index) => <article key={`${item.label}-${index}`} className="rounded border border-slate-200 bg-white p-3"><p className="font-semibold">{item.label}</p><p className="text-sm text-slate-600">{item.detail}</p></article>) : <p className="rounded bg-slate-50 p-4 text-sm text-slate-600">Aucune donnée historique autorisée pour cette année.</p>}
    </section>}
  </AdminDrawer>;
}

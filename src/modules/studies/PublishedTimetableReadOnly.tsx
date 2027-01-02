import { useEffect, useRef, useState, type ReactNode } from "react";
import { PdfButton } from "../../components/ui/PdfButton";
import { useMenuToolTrigger, type MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { createPortal } from "react-dom";
import { CalendarClock } from "lucide-react";
import { AdminDrawer, LoadingSkeleton } from "../../components/ui";
import type { AppUser, School, SchoolYear } from "../../types";
import { subscribeToActivePublishedTimetable } from "./publishedTimetableService";
import type { PublishedTimetableSnapshot } from "./publishedTimetableService";
import { STUDY_DAYS, studyDayLabel } from "./studySchedule";
import { AbsenceTag, TimetableLegend, TimetableWeekGrid, type TimetableGridCell } from "./TimetableWeekGrid";
import { emptyPublishedTimetableFilters, exportPublishedTimetablePdf, filterPublishedTimetable, type PublishedTimetableFilters, type PublishedTimetableFilterType } from "./publishedTimetableView";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { createScrollLink, dragRail, paintRail, useFixedColumns } from "../../components/ui/tableScroll";


/** Dans un drawer, la barre est au pied du drawer ; dans une page (Conseiller pédagogique), elle est dessinée sous le tableau. */
function TimetableBar({ drawn, children }: { drawn: boolean; children: ReactNode }) {
  return drawn ? <ReliefTable simple>{children}</ReliefTable> : <>{children}</>;
}

export function PublishedTimetableReadOnly({ user, school, year, footerNode }: { user: AppUser; school: School; year: SchoolYear; footerNode?: HTMLDivElement | null }) {
  const storageKey = `published-timetable-filters:${school.id}:${year.id}`;
  const [filters, setFilters] = useState<PublishedTimetableFilters>(() => {
    try { return { ...emptyPublishedTimetableFilters, ...JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") }; }
    catch { return emptyPublishedTimetableFilters; }
  });
  const [value, setValue] = useState<PublishedTimetableSnapshot>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const errorRetry = useLoadRetry(Boolean(error), () => setError(""));
  const [tableWidth, setTableWidth] = useState(0);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const footerScrollRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  // Le tableau et la barre du pied : celui que l'on touche mène, l'autre suit et ne le ramène jamais en arrière.
  const [link] = useState(() => createScrollLink<HTMLDivElement>());
  const paint = () => { if (railRef.current && tableScrollRef.current) paintRail(railRef.current, tableScrollRef.current); };
  const touch = (event: { currentTarget: HTMLDivElement }) => link.touch(event.currentTarget);
  const linked = { onPointerDown: touch, onTouchStart: touch, onWheel: touch, onKeyDown: touch, onScroll: (event: { currentTarget: HTMLDivElement }) => { link.moved(event.currentTarget); paint(); } };
  useFixedColumns(() => tableScrollRef.current, footerNode !== undefined);
  const userRef = useRef(user);
  userRef.current = user;
  const view = value ? filterPublishedTimetable(value.rows, filters) : null;
  // Une classe choisie : la semaine en grille. Un ancien horaire (sans heures réservées ni libres) garde son tableau.
  const hasHours = Boolean(value?.rows.some((row) => row.kind === "blocked" || row.kind === "free"));
  const gridCells: TimetableGridCell[] = view && view.filters.type === "class" && view.filters.value ? view.rows.flatMap((row): TimetableGridCell[] => row.kind && row.startTime && row.endTime && row.dayOfWeek !== "unknown"
    ? [{ kind: row.kind, dayOfWeek: row.dayOfWeek, startTime: row.startTime, endTime: row.endTime, title: row.subjectLabel, subtitle: row.teacherDisplayName, absence: row.absence }] : []) : [];
  const showGrid = Boolean(view?.rows.length) && gridCells.length === view?.rows.length;
  const gridDays = STUDY_DAYS.filter((day) => value?.rows.some((row) => row.dayOfWeek === day));
  const updateFilters = (next: PublishedTimetableFilters) => {
    setFilters(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session storage is optional. */ }
  };

  useEffect(() => {
    setLoading(true);
    setError("");
    let unsubscribe: () => void = () => undefined;
    try {
      unsubscribe = subscribeToActivePublishedTimetable({
        user: userRef.current,
        schoolId: school.id,
        schoolYearId: year.id,
        onData: (next) => { setValue(next); setError(""); setLoading(false); },
        onError: (cause) => { setError(`Impossible d’actualiser l’horaire publié : ${userFacingError(cause, "erreur inconnue")}`); setLoading(false); },
      });
    } catch (cause) {
      setError(userFacingError(cause, "Consultation impossible."));
      setLoading(false);
    }
    return unsubscribe;
  }, [school.id, user.id, user.role, user.schoolId, year.id, errorRetry.token]);

  useEffect(() => {
    const container = tableScrollRef.current;
    if (!container || !value) return;
    const footer = footerScrollRef.current;
    const measure = () => {
      // Même course pour la barre et pour le tableau : aucune des deux n'arrive au bout avant l'autre.
      const width = container.scrollWidth - container.clientWidth + (footer?.clientWidth ?? 0);
      setTableWidth(width);
      if (footer?.lastElementChild instanceof HTMLElement) footer.lastElementChild.style.width = `${Math.max(width, 1)}px`;
      if (footer) link.align(footer, container);
      if (railRef.current) paintRail(railRef.current, container);
    };
    link.add(container); if (footer) link.add(footer);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container); if (footer) observer.observe(footer);
    const table = container.querySelector("table");
    if (table) observer.observe(table);
    return () => { observer.disconnect(); link.remove(container); if (footer) link.remove(footer); };
  }, [value, view?.rows.length, showGrid, footerNode, link]);

  return <section className="grid gap-4" aria-label="Horaire publié">
    <div><h2>Horaire publié</h2><p className="note-titre">Consultation en lecture seule pour l’année scolaire {year.name}.</p></div>
    <ErrorNotice error={error} onRetry={errorRetry.retry} load="L'horaire publié n'a pas pu être chargé" />
    {loading ? <LoadingSkeleton label="Chargement de l’horaire publié…" shape="rows" /> : !value ? <p className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-500">Aucun horaire publié pour cette année scolaire.</p> : <div className="min-w-0 rounded border border-slate-200 bg-white shadow-sm">
      <div className="grid gap-1 rounded-t border-b border-green-200 bg-green-50 p-3 text-sm text-green-800" data-current-timetable><h3>Horaire en cours</h3><p>C’est l’horaire que les classes suivent aujourd’hui.</p><div className="text-xs">Version {value.version}</div></div>
      <div className="min-w-0 border-b border-slate-200 p-2 sm:p-3" aria-label="Filtres de l’horaire publié">
        <ButtonBar className="flex min-w-0 items-stretch gap-2">
          <select className="input min-w-max flex-1 text-sm" aria-label="Type de filtre" value={view?.filters.type ?? "class"} onChange={(event) => updateFilters({ type: event.target.value as PublishedTimetableFilterType, value: "" })}><option value="class">Par classe</option><option value="teacher">Par enseignant</option><option value="day">Par jour</option></select>
          <select className="input min-w-max flex-1 text-sm" aria-label="Valeur du filtre" value={view?.filters.value ?? ""} onChange={(event) => updateFilters({ type: view?.filters.type ?? "class", value: event.target.value })}><option value="">Tous</option>{view?.choices[view.filters.type].map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
          <button type="button" className="secondary-button button-text !grow-0 min-w-0 justify-center whitespace-nowrap px-1 sm:px-3" onClick={() => updateFilters(emptyPublishedTimetableFilters)}>Réinitialiser</button>
          <PdfButton className="pdf-export-button button-text !grow-0 min-w-0 justify-center whitespace-nowrap px-1 sm:px-3" onClick={() => view && void exportPublishedTimetablePdf({ school, year, rows: view.rows, filters: view.filters })} />
        </ButtonBar>
      </div>
      {hasHours && <div className="p-2 sm:p-3"><TimetableLegend free={value?.rows.some((row) => row.kind === "free")} /></div>}
      {showGrid ? <div className="p-2 sm:p-3"><TimetableWeekGrid cells={gridCells} days={gridDays} label="Horaire publié de la classe" /></div> : <TimetableBar drawn={footerNode === undefined}><div ref={tableScrollRef} className="scrollbar-hidden w-full max-w-full overflow-x-auto" role="region" aria-label="Tableau de l’horaire publié" {...linked}>
        <table className="w-full min-w-[1024px] xl:min-w-[960px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Jour", "Période", "Classe", "Matière", "Enseignant"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead><tbody>{view?.rows.map((row, index) => <tr key={index} className={`border-t border-slate-100 ${row.kind === "blocked" ? "horaire-bloquee" : row.kind === "free" ? "horaire-libre" : ""}`}><td className="px-3 py-3">{row.dayOfWeek === "unknown" ? "Jour indisponible" : studyDayLabel(row.dayOfWeek)}</td><td className="px-3 py-3">{row.periodLabel}</td><td className="px-3 py-3">{row.classLabel}</td><td className="px-3 py-3">{row.subjectLabel}{row.kind === "blocked" && <span className="block text-xs">Heure réservée</span>}</td><td className="px-3 py-3">{row.teacherDisplayName || "—"}{row.absence && <AbsenceTag text={row.absence} />}</td></tr>)}{view?.rows.length === 0 && <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-500">Aucun cours pour ces filtres.</td></tr>}</tbody></table>
      </div></TimetableBar>}
    </div>}
    {footerNode && value && !showGrid && createPortal(<div ref={footerScrollRef} className="scrollbar-thin w-full overflow-x-scroll overflow-y-hidden" role="region" aria-label="Faire défiler le tableau horizontalement" tabIndex={0} {...linked}>
      {/* Barre dessinée par l'application, comme les autres tableaux : sur iPhone, celle du navigateur ne se voit pas. */}
      <div ref={railRef} aria-hidden="true" className="relief-barre" style={{ position: "sticky", left: 0, width: "100%" }} onPointerDown={(event) => dragRail(event, tableScrollRef.current, (left) => { link.moveAll(left); paint(); })}><div /></div>
      <div aria-hidden="true" style={{ width: Math.max(tableWidth, 1), height: 1 }} /></div>, footerNode)}
  </section>;
}

export function PublishedTimetableDrawerEntry({ user, school, year, trigger: triggerProp }: { user: AppUser; school: School; year: SchoolYear; trigger?: MenuToolTrigger }) {
  // Rendu par App dans le Menu en familles du Secrétaire : la carte vient alors du contexte du Menu.
  const trigger = useMenuToolTrigger(triggerProp);
  const [open, setOpen] = useState(false);
  const [footerNode, setFooterNode] = useState<HTMLDivElement | null>(null);

  return <>
    {trigger ? trigger(() => setOpen(true)) : <button
      type="button"
      onClick={() => setOpen(true)}
      className="flex min-w-0 items-center gap-3 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-blue-50 text-blue-700"><CalendarClock className="h-5 w-5" /></span>
      <span className="min-w-0">
        <span className="block break-words font-bold text-ink">Horaire publié</span>
        <span className="mt-1 block break-words text-sm text-slate-500">Consulter l’horaire actif en lecture seule.</span>
      </span>
    </button>}
    {open && <AdminDrawer title="Horaire publié" onClose={() => setOpen(false)} closeLabel="Fermer l’horaire publié" footer={<div ref={setFooterNode} className="min-w-0" />}>
      <PublishedTimetableReadOnly key={`${school.id}:${year.id}`} user={user} school={school} year={year} footerNode={footerNode} />
    </AdminDrawer>}
  </>;
}

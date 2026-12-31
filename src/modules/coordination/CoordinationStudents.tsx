import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { PdfButton } from "../../components/ui/PdfButton";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { useTrackLoading } from "../../components/ui/loadFailures";
import { countLabel } from "../../utils/plural";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { useEffect, useMemo, useState } from "react";
import { useReturnCount, useSilentClassRefresh } from "./coordinationTabReturn";
import { Search } from "lucide-react";
import type { AppUser, Coordination, School, SchoolClassRecord, SchoolSection, SchoolYear, Student } from "../../types";
import { SCOPE_FILTER_LABEL, SCOPE_FILTER_SELECT } from "./coordinationScopeFilters";
import { coordinationPdfInstitution } from "./coordinationPdfInstitution";
import { pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { studentClassLabel } from "../../utils/studentClassLabel";
import { StudentStatus } from "../../components/students/StudentStatus";
import { formatDateAtHour } from "../../utils/roleLabels";
import { loadCoordinationClassFilterChoices } from "../../services/coordinationService";
import { coordinationFilterChoices } from "./coordinationFilterChoices";
import { classFilterReadyForPage } from "./classFilterReadiness";
import type { CoordinationStudentStatus } from "../../utils/coordinationSupervision";
import { COORDINATION_ACTIVE_YEAR, COORDINATION_STUDENT_PAGE_SIZE, coordinationActiveYearLabel, coordinationYearChoices, loadCoordinationStudentPage, loadCoordinationStudentYears, type CoordinationStudentCursor, type CoordinationStudentFilters, type CoordinationStudentPage } from "../../services/coordinationStudentPagination";
import { CoordinationStudentRecord } from "./CoordinationStudentRecord";
import { countCoordinationStudentStatuses } from "../../services/coordinationStudentPagination";
import { studentStatusChoices, studentStatusLabel, studentStatusReserve, useStudentStatusCounts } from "../../hooks/useStudentStatusCounts";
import { LoadingSkeleton } from "../../components/ui";
import { sexLabel } from "../../utils/sexLabel";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { Matricule } from "../../components/ui/Matricule";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { reserveRef } from "../../components/ui/buttonBarScroll";

const emptyPage: CoordinationStudentPage = { students: [], fetchedDocuments: 0, queryCount: 0 };

export function CoordinationStudents({ user, coordination, schools, selectedSchoolId, onSchoolChange, manualRefreshToken, refreshToken, active = true }: { user: AppUser; coordination: Coordination; schools: School[]; selectedSchoolId: string; onSchoolChange: (schoolId: string) => void; manualRefreshToken: number; refreshToken: number; active?: boolean }) {
  const returnCount = useReturnCount(active);
  const [years, setYears] = useState<SchoolYear[]>([]);
  const [classRecords, setClassRecords] = useState<SchoolClassRecord[]>([]);
  const [classMetadataKey, setClassMetadataKey] = useState("");
  const [classMetadataError, setClassMetadataError] = useState("");
  const [yearsLoading, setYearsLoading] = useState(true);
  const [yearsError, setYearsError] = useState("");
  const [selectedYearId, setSelectedYearId] = useState<string>(COORDINATION_ACTIVE_YEAR);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CoordinationStudentStatus>("all");
  const [classKey, setClassKey] = useState("");
  const [optionKey, setOptionKey] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [selectedStudentScope, setSelectedStudentScope] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [cursors, setCursors] = useState<Array<CoordinationStudentCursor | undefined>>([undefined]);
  const [page, setPage] = useState(emptyPage);
  const [pageKey, setPageKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { token: yearsToken, retry: retryYears } = useLoadRetry(Boolean(yearsError));
  const { token: classesToken, retry: retryClasses } = useLoadRetry(Boolean(classMetadataError));
  const { token: pageToken, retry: retryPage } = useLoadRetry(Boolean(loadError));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const schoolIdsKey = schools.map((school) => school.id).sort().join("|");
  const activeYearKey = schools.map((school) => `${school.id}:${school.activeSchoolYearId ?? ""}`).sort().join("|");
  // Lot lectures 2 : années, classes, pages et comptages ne sont plus relus à chaque paiement (`refreshToken`
  // augmente aussi avec la version des données) ; ils suivent la flèche de l'en-tête (`manualRefreshToken`).
  const classContextKey = `${schoolIdsKey}:${activeYearKey}:${manualRefreshToken}`;

  useEffect(() => {
    let cancelled = false;
    setYears([]); setYearsLoading(true); setYearsError("");
    loadCoordinationStudentYears(schoolIdsKey ? schoolIdsKey.split("|") : [], user.role === "sub_coordination_admin")
      .then((nextYears) => { if (!cancelled) setYears(nextYears); })
      .catch(() => { if (!cancelled) setYearsError("Impossible de charger les années scolaires."); })
      .finally(() => { if (!cancelled) setYearsLoading(false); });
    return () => { cancelled = true; };
  }, [schoolIdsKey, activeYearKey, manualRefreshToken, user.role, yearsToken]);
  useEffect(() => {
    let cancelled = false;
    setClassRecords([]); setClassMetadataKey(""); setClassMetadataError("");
    const request = schoolIdsKey ? loadCoordinationClassFilterChoices() : Promise.resolve<SchoolClassRecord[]>([]);
    request
      .then((nextClasses) => { if (!cancelled) { setClassRecords(nextClasses); setClassMetadataKey(classContextKey); } })
      .catch(() => { if (!cancelled) setClassMetadataError("Impossible de charger les choix de classes."); });
    return () => { cancelled = true; };
  }, [classContextKey, schoolIdsKey, classesToken]);

  useSilentClassRefresh(returnCount, schoolIdsKey, setClassRecords);

  const visibleSchools = useMemo(() => schools.filter((school) => !selectedSchoolId || school.id === selectedSchoolId), [schools, selectedSchoolId]);
  const allowedSections = useMemo<SchoolSection[]>(() => user.sectionIds?.length ? user.sectionIds : user.section ? [user.section] : [], [user.section, user.sectionIds]);
  const choices = useMemo(() => coordinationFilterChoices(schools, years, classRecords, selectedSchoolId, selectedYearId, allowedSections, classKey), [schools, years, classRecords, selectedSchoolId, selectedYearId, allowedSections, classKey]);
  const classes = choices.classes;
  const classChoice = classes.find((choice) => choice.value === classKey);
  const options = choices.options.map((name) => ({ value: name, label: name, schoolId: "", name }));
  const optionChoice = options.find((choice) => choice.value === optionKey);
  const classChoicesReady = classMetadataKey === classContextKey;
  const classFilterReady = classFilterReadyForPage(classKey, optionKey, classChoicesReady, Boolean(classChoice), Boolean(optionChoice));
  const filters = useMemo<CoordinationStudentFilters>(() => ({ schools, years, selectedSchoolId, selectedYearId, filterSchoolId: classChoice?.schoolId || "", search, status, className: classChoice?.name ?? "", classBranchesBySource: classChoice?.branchesBySource, option: optionChoice?.name ?? "", allowedSections }), [allowedSections, classChoice?.name, classChoice?.schoolId, classChoice?.branchesBySource, optionChoice?.name, schools, years, selectedSchoolId, selectedYearId, search, status]);
  // Lot 19 : au retour sur l’onglet, la page n’est rechargée que pour une année passée
  // (non couverte par l’écoute en temps réel). Lot lectures 2 : l’année active suit la flèche de l’en-tête,
  // plus chaque paiement (la liste des élèves ne dépend pas des paiements).
  const pastYearReturn = selectedYearId === COORDINATION_ACTIVE_YEAR ? 0 : returnCount;
  const filterKey = JSON.stringify({ schools: schoolIdsKey, activeYearKey, years: years.map((year) => year.id).sort(), selectedSchoolId, selectedYearId, search, status, classKey, optionKey, allowedSections, refreshToken: manualRefreshToken, pastYearReturn });
  // Nombre d'élèves pour chaque choix du statut ; recalculé seulement si un AUTRE filtre change.
  const countKey = classFilterReady && !yearsLoading ? filterKey.replace(`"status":"${status}"`, '"status":""') : "";
  const statusCounts = useStudentStatusCounts(countKey, () => countKey ? countCoordinationStudentStatuses(filters) : Promise.reject(new Error("Filtres en préparation.")));
  const currentPageKey = `${filterKey}|${pageIndex}`;
  const students = pageKey === currentPageKey ? page.students : [];
  useTrackLoading(yearsLoading || loading || (!classMetadataError && !classChoicesReady));

  useEffect(() => { setPageIndex(0); setCursors([undefined]); setPage(emptyPage); setPageKey(""); setSelectedStudent(null); }, [filterKey]);
  useEffect(() => {
    if (yearsLoading || yearsError || !classFilterReady || pageIndex >= cursors.length) return;
    let cancelled = false;
    setLoading(true); setLoadError("");
    loadCoordinationStudentPage(filters, cursors[pageIndex])
      .then((value) => { if (!cancelled) { setPage(value); setPageKey(currentPageKey); } })
      .catch((cause) => { if (!cancelled) setLoadError(loadErrorMessage(cause)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classFilterReady, cursors, currentPageKey, filters, pageIndex, yearsError, yearsLoading, pageToken]);

  useEffect(() => { if (classChoicesReady && classKey && !classes.some((choice) => choice.value === classKey)) setClassKey(""); }, [classChoicesReady, classKey, classes]);
  useEffect(() => { if (classChoicesReady && optionKey && !options.some((choice) => choice.value === optionKey)) setOptionKey(""); }, [classChoicesReady, optionKey, options]);
  useEffect(() => { if (!yearsLoading && selectedYearId && selectedYearId !== COORDINATION_ACTIVE_YEAR && !coordinationYearChoices(years, visibleSchools).some((year) => year.value === selectedYearId)) setSelectedYearId(COORDINATION_ACTIVE_YEAR); }, [selectedYearId, visibleSchools, years, yearsLoading]);

  async function exportPdf() {
    const contextSchool = schools.find((school) => school.id === selectedSchoolId) ?? schools[0];
    if (!contextSchool || exporting) return;
    const schoolName = (schoolId: string) => schools.find((school) => school.id === schoolId)?.name ?? schoolId;
    setExporting(true); setExportError("");
    try {
      const exportStudents: Student[] = [];
      let cursor: CoordinationStudentCursor | undefined;
      do {
        const result = await loadCoordinationStudentPage(filters, cursor);
        exportStudents.push(...result.students);
        cursor = result.nextCursor;
      } while (cursor);
      await renderAcadPdfPreview({ vectorText: true,
        filename: `coordination-eleves-${selectedSchoolId || "toutes"}.pdf`, title: "Élèves — Coordination", school: coordinationPdfInstitution(coordination, contextSchool),
        subtitle: `École : ${selectedSchoolId ? contextSchool.name : "Toutes les écoles"} | Année : ${selectedYearId === COORDINATION_ACTIVE_YEAR ? coordinationActiveYearLabel(years, visibleSchools) : coordinationYearChoices(years, visibleSchools).find((choice) => choice.value === selectedYearId)?.label ?? "Toutes"} | Recherche : ${search || "Toutes"} | Statut : ${status === "all" ? "Tous" : status === "active" ? "Actifs" : "Archivés"} | Classe : ${classChoice?.label ?? "Toutes les classes"} | Option : ${optionChoice?.label ?? "Toutes les options"}`,
        studentCount: exportStudents.length,
        sections: [pdfSection("Élèves", pdfTable([
          { header: "Matricule", render: (student) => (student.matricule || "—"), oneLine: true },
          { header: "Élève", render: (student) => (`${student.nom} ${student.postnom} ${student.prenom}`.trim()) },
          { header: "École", render: (student) => (schoolName(student.schoolId)) },
          { header: "Classe", render: (student) => (classLabel(student)), oneLine: true },
        ], exportStudents, "Aucun élève dans le périmètre sélectionné.", { fitContent: true }))],
      });
    } catch { setExportError("Impossible d’exporter les élèves."); }
    finally { setExporting(false); }
  }

  function classLabel(student: Student) {
    return studentClassLabel(student, schools.find((school) => school.id === student.schoolId), classRecords);
  }

  // La fiche ouverte affiche des montants : comme avant, un paiement (ou la flèche) la referme, pour la relire à jour.
  const recordScope = `${filterKey}|${refreshToken}`;
  if (selectedStudent && selectedStudentScope === recordScope) return <CoordinationStudentRecord student={selectedStudent} user={user} coordination={coordination} schools={schools} years={years} onBack={() => setSelectedStudent(null)}/>;
  return <section className="grid min-w-0 gap-4">
    <div className="grid min-w-0 grid-cols-2 gap-2 rounded border border-blue-100 bg-blue-50 p-3 text-sm sm:p-4">
      <ButtonBar phoneOnly className="col-span-full">
      <label className={SCOPE_FILTER_LABEL}><span className="font-bold">École</span><select className={SCOPE_FILTER_SELECT} aria-label="Filtrer par école" data-reserve="Toutes les écoles (000)" value={selectedSchoolId} onChange={(event) => { setClassKey(""); setOptionKey(""); onSchoolChange(event.target.value); }}><option value="">{user.role === "sub_coordination_admin" ? "Toutes mes écoles" : "Toutes les écoles"} ({schools.length})</option>{schools.map((school) => <option key={school.id} value={school.id}>{schoolChoiceLabel(school, schools)}</option>)}</select></label>
      <label className={SCOPE_FILTER_LABEL}><span className="font-bold">Année scolaire</span><select className={SCOPE_FILTER_SELECT} aria-label="Année scolaire" data-reserve="0000-0000 (année active)" value={selectedYearId} onChange={(event) => { setClassKey(""); setOptionKey(""); setSelectedYearId(event.target.value); }}><option value={COORDINATION_ACTIVE_YEAR}>{coordinationActiveYearLabel(years, visibleSchools)}</option>{coordinationYearChoices(years, visibleSchools).map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}<option value="">Toutes les années</option></select></label>
      </ButtonBar>
    </div>
    <div data-section-title><h2 className="text-lg font-bold">Élèves</h2><p className="note-titre">Consultation en lecture seule · page {pageIndex + 1} · {countLabel(students.length, "élève affiché", "élèves affichés")}.</p></div>
    <div data-barre-haut className="grid w-full min-w-0 grid-cols-1 items-stretch gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.3fr)_auto]">
      <label className="flex min-w-0 items-center gap-2 rounded border border-slate-200 bg-white px-3 py-2"><Search className="h-4 w-4 shrink-0 text-slate-400"/><input className="min-w-0 flex-1 outline-none" placeholder="Rechercher" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
      <ButtonBar phoneOnly>
      <select ref={reserveRef} data-reserve={studentStatusReserve(status)} aria-label="Statut des élèves" className="input min-w-0 w-full" value={status} onChange={(event) => setStatus(event.target.value as CoordinationStudentStatus)}>{studentStatusChoices.map((choice) => <option key={choice} value={choice}>{studentStatusLabel(choice, statusCounts)}</option>)}</select>
      <select aria-label="Classe" className="input min-w-0 w-full" value={classKey} disabled={!classChoicesReady} onChange={(event) => { setClassKey(event.target.value); setOptionKey(""); }}><option value="">Toutes les classes</option>{classes.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
      <select ref={reserveRef} data-reserve="Aucune option disponible" aria-label="Option" className="input min-w-0 w-full" value={optionKey} disabled={!classChoicesReady || options.length === 0} onChange={(event) => setOptionKey(event.target.value)}><option value="">{options.length ? "Toutes les options" : "Aucune option disponible"}</option>{options.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
      <PdfButton className="pdf-export-button min-w-0 w-full lg:w-auto" disabled={!students.length || exporting} onClick={() => void exportPdf()} busy={exporting} />
      </ButtonBar>
    </div>
    {classChoicesReady && options.length === 0 && <Notice tone="info" role="status">{classKey ? "Aucune option disponible pour la classe sélectionnée." : "Aucune option disponible pour les classes accessibles."}</Notice>}
    {!classChoicesReady && !classMetadataError && <LoadingSkeleton label="Chargement des choix de classes…" shape="line" />}
    {/* 23/12/2026 (Pacifique, « Sexe obligatoire ») : plus d'alerte « élèves actifs sans sexe » : un élève a toujours un sexe. */}
    {(yearsLoading || loading || (!classMetadataError && !classFilterReady)) && <LoadingSkeleton label="Chargement des élèves…" shape="rows" />}
    <ErrorNotice error={yearsError} onRetry={retryYears} load="Les années scolaires n'ont pas pu être chargées" />
    <ErrorNotice error={classMetadataError} onRetry={retryClasses} load="Les choix de classes n'ont pas pu être chargés" />
    <ErrorNotice error={loadError} onRetry={retryPage} load="Les élèves n'ont pas pu être chargés" />
    {exportError && <Notice tone="error" role="alert">{exportError}</Notice>}
    {!yearsLoading && !loading && classFilterReady && !yearsError && !loadError && <ReliefTable simple><div className="max-w-full overflow-x-auto rounded border border-slate-200 bg-white"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Matricule</th><th className="p-3">Nom complet</th><th className="p-3">École</th><th className="p-3">Statut</th><th className="p-3">Sexe</th><th className="p-3">Classe</th></tr></thead><tbody>{students.map((student) => <tr key={student.id} className="border-t"><td className="p-3 font-semibold whitespace-nowrap"><Matricule value={student.matricule} /></td><td className="p-3"><button type="button" className="text-left font-semibold text-blue-700 hover:underline" onClick={() => { setSelectedStudent(student); setSelectedStudentScope(recordScope); }}>{student.nom} {student.postnom} {student.prenom}</button></td><td className="p-3">{schools.find((school) => school.id === student.schoolId)?.name ?? student.schoolId}</td><td className="p-3"><StudentStatus student={student} archivedAt={student.deletedAt ? formatDateAtHour(student.deletedAt) : "Date non renseignée"} /></td><td className="p-3">{sexLabel(student.sexe)}</td><td className="p-3">{classLabel(student)}</td></tr>)}</tbody></table>{students.length === 0 && <p className="p-5 text-sm text-slate-500">Aucun élève dans le périmètre sélectionné.</p>}</div></ReliefTable>}
    <nav aria-label="Pagination des élèves" className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Page {pageIndex + 1} · {COORDINATION_STUDENT_PAGE_SIZE} élèves maximum par page</span><ButtonBar className="flex gap-2"><button type="button" className="rounded border px-3 py-2 disabled:opacity-50" disabled={pageIndex === 0 || loading} onClick={() => setPageIndex((value) => value - 1)}>Précédente</button><button type="button" className="rounded border px-3 py-2 disabled:opacity-50" disabled={!page.nextCursor || pageKey !== currentPageKey || loading} onClick={() => { if (!page.nextCursor) return; setCursors((value) => [...value.slice(0, pageIndex + 1), page.nextCursor]); setPageIndex((value) => value + 1); }}>Suivante</button></ButtonBar></nav>
  </section>;
}

import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Baby, Banknote, BarChart3, BookOpen, Building2, CalendarClock, CalendarRange, ChartPie, CircleUserRound, Clock3, Fingerprint, GraduationCap, HeartPulse, KeyRound, Library, Megaphone, SunMoon, Upload, UserPlus, Users, UsersRound, Wallet } from "lucide-react";
import { ActivityHistoryContent } from "../../components/history/ActivityHistoryContent";
import { ParentsDirectoryDrawer } from "../../components/parents/ParentsDirectoryDrawer";
import { ParentFormEditor } from "../../components/parents/ParentFormEditor";
import { AgeHomogeneityDrawer, ArchivedStudentsImportDrawer } from "../../components/students/StudentAdministrativeTools";
import { AdminDrawer } from "../../components/ui";
import { LogoutButton } from "../../components/ui/LogoutButton";
import { STUDENTS_TO_PLACE_DESCRIPTION } from "../../components/students/StudentsToPlaceEntry";
import { IMPORT_STUDENTS_DESCRIPTION, IMPORT_STUDENTS_TITLE } from "../../components/students/importStudentsLabels";
import { takePendingMenuFamily } from "../../utils/menuIntent";
import { MenuFamilies, type MenuFamily, type MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { ServicePersonnelForm } from "../../components/personnel/ServicePersonnelForm";
import { OwnPayrollEntry } from "../../components/personnel/OwnPayrollEntry";
import { FEE_ALLOCATION_MENU_DESCRIPTION, FeeAllocationEntry, useFeeAllocationMenu } from "../menu/FeeAllocationDrawer";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { ValvesDrawerContent } from "../../components/valves/ValvesDrawerContent";
import { subscribeToStudentMedicalRecords } from "../../services/studentMedicalRecords";
import { deleteParentAccount } from "../../services/provisioning";
import { refreshErrorMessage } from "../../utils/refreshErrors";
import { orderSchoolYears } from "../../utils/schoolYears";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { BiometricStudentsPage } from "../biometrics/BiometricStudentsPage";
import { schoolLeaveTool } from "../leave/schoolLeaveTool";
import { staffMeetingsTool } from "../meetings/staffMeetingsTool";
import { PresenceDeskPage } from "../biometrics/PresenceDeskPage";
import { StaffAttendanceSheet } from "../biometrics/StaffAttendanceSheet";
import { SocialSupportDrawer } from "../menu/SocialSupportDrawer";
import { SecretaryMedicalRecordsDrawer, SecretaryStatisticsDrawer } from "./SecretaryMedicalTools";
import type { StudentMedicalRecord } from "./secretaryTypes";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

type SecretaryBiometricView = "menu" | "fingerprints" | "cards";

type SecretaryMenuModuleProps = {
  user: AppUser;
  data: AppData;
  yearData: Pick<AppData, "students" | "parents" | "valves" | "auditLogs" | "messages" | "feeTypes" | "payments" | "expenses" | "disciplineSanctions">;
  school: School;
  year: SchoolYear;
  onYearChange: (id: string) => void;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  createId: (prefix: string) => string;
  onLogout: () => void;
  valvesUploadsEnabled: boolean;
  maxValveDocumentBytes: number;
  initialBiometricView?: SecretaryBiometricView;
  onBiometricViewChange?: (view: SecretaryBiometricView | null) => void;
  renderPublishedTimetable?: () => ReactNode;
  /** Outil « Enfants » du personnel, dans la famille « Mon espace ». */
  renderStaffChildren?: () => ReactNode;
  /** « Élèves à placer » (année active), dans la famille « Personnes », avec son nombre (comme l'Administrateur). */
  studentsToPlaceTool?: { count: number; render: (trigger: MenuToolTrigger) => ReactNode };
  /** « Importer les élèves » (23/12/2026) : Administrateur et Secrétaire, juste après « Élèves à placer ». */
  studentsImportTool?: { render: (trigger: MenuToolTrigger) => ReactNode };
};

/**
 * Liste « Année scolaire » du Secrétaire : elle fait changer d'année dans toute l'application.
 * Depuis le 12/12/2026, elle est affichée dans le drawer « Année scolaire » (et plus dans le Menu).
 */
export function secretaryYearSelector({ data, school, year, onYearChange }: { data: Pick<AppData, "schoolYears">; school: School; year: SchoolYear; onYearChange: (id: string) => void }) {
  return <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
    Année affichée dans l’application
    <ButtonBar as="span" phoneOnly><select aria-label="Année scolaire" className="input w-full min-w-0" value={year.id} onChange={(event) => onYearChange(event.target.value)}>
      {orderSchoolYears(data.schoolYears.filter((item) => item.schoolId === school.id && (item.status === "active" || item.status === "archived")), school.activeSchoolYearId).map((item) => <option key={item.id} value={item.id}>{item.name}{item.status === "active" ? " (année active)" : ""}{item.status === "archived" ? " — Archivée (lecture seule)" : " — Active"}</option>)}
    </select></ButtonBar>
  </label>;
}

export function SecretaryMenuModule({ user, data, yearData, school, year, onYearChange, updateData, createId, onLogout, valvesUploadsEnabled, maxValveDocumentBytes, initialBiometricView, onBiometricViewChange, renderPublishedTimetable, renderStaffChildren, studentsToPlaceTool, studentsImportTool }: SecretaryMenuModuleProps) {
  const [importDrawerOpen, setImportDrawerOpen] = useState(false);
  const [ageDrawerOpen, setAgeDrawerOpen] = useState(false);
  const [statisticsDrawerOpen, setStatisticsDrawerOpen] = useState(false);
  const [medicalDrawerOpen, setMedicalDrawerOpen] = useState(false);
  const [valvesDrawerOpen, setValvesDrawerOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [parentsDrawerOpen, setParentsDrawerOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [socialSupportOpen, setSocialSupportOpen] = useState(false);
  const [archiveDrawerOpen, setArchiveDrawerOpen] = useState(false);
  const [servicePersonnelOpen, setServicePersonnelOpen] = useState(false);
  const [parentFormRequest, setParentFormRequest] = useState<{ parentId?: string; requestId: number } | null>(null);
  const [parentDeleteOpen, setParentDeleteOpen] = useState(false);
  const [parentDeleteId, setParentDeleteId] = useState("");
  const [parentDeleteConfirmation, setParentDeleteConfirmation] = useState("");
  const [parentDeleteError, setParentDeleteError] = useState("");
  const [parentDeleteBusy, setParentDeleteBusy] = useState(false);
  const [staffAttendanceOpen, setStaffAttendanceOpen] = useState(false);
  const [biometricView, setBiometricView] = useState<SecretaryBiometricView | null>(initialBiometricView ?? null);
  const [medicalRecords, setMedicalRecords] = useState<StudentMedicalRecord[]>([]);
  const [medicalError, setMedicalError] = useState("");
  const [medicalToken, setMedicalToken] = useState(0);
  const retryMedical = () => { setMedicalError(""); setMedicalToken((value) => value + 1); };
  const { ready: menuReady, visible: feeAllocationVisible } = useFeeAllocationMenu(user, true);
  // Rappel « Élèves à placer » : le Menu s'ouvre avec la famille demandée (« Personnes ») dépliée.
  const [pendingMenuFamily] = useState(() => takePendingMenuFamily());

  useEffect(() => {
    if (!statisticsDrawerOpen && !medicalDrawerOpen) return undefined;
    return subscribeToStudentMedicalRecords({ user, schoolId: school.id, schoolYearId: year.id, onData: (records) => { setMedicalRecords(records); setMedicalError(""); }, onError: (error) => setMedicalError(refreshErrorMessage(error)) });
  }, [medicalDrawerOpen, school.id, statisticsDrawerOpen, user, year.id, medicalToken]);

  useEffect(() => setBiometricView(initialBiometricView ?? null), [initialBiometricView]);

  function openBiometricView(view: SecretaryBiometricView) {
    setBiometricView(view);
    onBiometricViewChange?.(view);
  }

  function closeBiometricView() {
    setBiometricView(null);
    onBiometricViewChange?.(null);
  }

  function openParentForm(parentId?: string) { setParentsDrawerOpen(false); setParentFormRequest({ parentId, requestId: Date.now() }); }
  function openParentDelete() { setParentsDrawerOpen(false); setParentDeleteId(""); setParentDeleteConfirmation(""); setParentDeleteError(""); setParentDeleteOpen(true); }
  async function confirmParentDelete() {
    const parent = yearData.parents.find((item) => item.id === parentDeleteId && item.schoolId === school.id);
    if (!parent) { setParentDeleteError("Veuillez sélectionner un parent de cette école."); return; }
    if (parentDeleteConfirmation !== "SUPPRIMER LE PARENT") { setParentDeleteError("Veuillez saisir exactement SUPPRIMER LE PARENT."); return; }
    setParentDeleteBusy(true); setParentDeleteError("");
    try {
      await deleteParentAccount({ schoolId: school.id, parentId: parent.id, confirmation: parentDeleteConfirmation });
      updateData({ parents: data.parents.filter((item) => item.id !== parent.id), users: data.users.filter((item) => item.parentId !== parent.id && item.id !== parent.userId), students: data.students.map((student) => student.parentId === parent.id ? { ...student, parentId: undefined } : student) }, { persist: false });
      setParentDeleteOpen(false);
    } catch (error) { setParentDeleteError(userFacingError(error, "Suppression du parent impossible.")); }
    finally { setParentDeleteBusy(false); }
  }

  // Lot du Secrétaire (12/12/2026) : Menu rangé par familles, comme celui de l'Administrateur.
  // Mêmes outils, mêmes droits : seule la place change. Une phrase sous chaque outil.
  // La liste « Année scolaire » (changer d'année) est maintenant DANS le drawer « Année scolaire ».
  const families: MenuFamily[] = [
    { id: "ecole", title: "École et organisation", subtitle: "Horaire, identifiants des élèves et années scolaires.", icon: Building2, colorClass: "bg-ink", tools: [
      ...(renderPublishedTimetable ? [{ key: "publishedTimetable", title: "Horaire publié", description: "Consulter l’horaire actif en lecture seule.", icon: CalendarClock, render: () => renderPublishedTimetable() }] : []),
      { key: "biometrics", title: "Empreintes et Cartes", description: "Numéros pour le terminal et passages des enseignants et du personnel.", icon: Fingerprint, onOpen: () => openBiometricView("menu") },
      { key: "years", title: "Année scolaire", description: "Changer d’année et consulter les archives.", icon: CalendarRange, keywords: "archives annee archivee", onOpen: () => setArchiveDrawerOpen(true) },
      { key: "archivedImport", title: "Passage d'année", description: "Faire passer les élèves de l’année précédente, puis consulter ce qui a été fait.", icon: Upload, keywords: "importer eleves annee archivee redoublants passage", onOpen: () => setImportDrawerOpen(true) },
    ] },
    { id: "personnes", title: "Personnes", subtitle: "Familles, personnel, réunions et santé des élèves.", icon: UsersRound, colorClass: "bg-blue-600", tools: [
      ...(studentsToPlaceTool ? [{ key: "studentsToPlace", title: "Élèves à placer", description: STUDENTS_TO_PLACE_DESCRIPTION, icon: Users, badge: studentsToPlaceTool.count, keywords: "sous-classe option placer", render: studentsToPlaceTool.render }] : []),
      ...(studentsImportTool ? [{ key: "studentsImport", title: IMPORT_STUDENTS_TITLE, description: IMPORT_STUDENTS_DESCRIPTION, icon: Upload, keywords: "excel modele fichier importer eleves inscrire", cardProps: { "data-menu-import-eleves": "" }, render: studentsImportTool.render }] : []),
      { key: "parentsDirectory", title: "Parents / Tuteurs", description: "Annuaire interne des parents liés aux élèves.", icon: UsersRound, onOpen: () => setParentsDrawerOpen(true) },
      // Lot 2 présence (maquette P3 validée par Pacifique) : même fiche que l'Administrateur, tout le personnel.
      { key: "staffAttendance", title: "Fiche de présence", description: "Arrivées du jour de tout le personnel de l’école, passées au terminal.", icon: Fingerprint, onOpen: () => setStaffAttendanceOpen(true) },
      schoolLeaveTool(school),
      staffMeetingsTool(school),
      ...(year.status === "active" ? [{ key: "servicePersonnel", title: "Créer un personnel", description: "Ajouter un membre du personnel de l’école.", icon: UserPlus, onOpen: () => setServicePersonnelOpen(true) }] : []),
      { key: "medicalRecords", title: "Fiches médicales", description: "Création, consultation et suivi des fiches médicales des élèves.", icon: HeartPulse, onOpen: () => setMedicalDrawerOpen(true) },
    ] },
    { id: "argent", title: "Argent", subtitle: "Prises en charge et répartition des frais.", icon: Wallet, colorClass: "bg-mint", tools: [
      { key: "socialSupport", title: "Cas sociaux et prises en charge", description: "Décisions administratives et suivi financier des bénéficiaires.", icon: HeartPulse, onOpen: () => setSocialSupportOpen(true) },
      // « Répartition » seulement si une rubrique est partagée : sinon l'outil n'est pas compté.
      ...(feeAllocationVisible ? [{ key: "feeAllocation", title: "Répartition des frais", description: FEE_ALLOCATION_MENU_DESCRIPTION, icon: ChartPie, cardProps: { "aria-label": "Répartition des frais" }, render: (trigger: MenuToolTrigger) => <FeeAllocationEntry user={user} schools={[school]} trigger={trigger} /> }] : []),
    ] },
    { id: "pedagogie", title: "Pédagogie et statistiques", subtitle: "Ressources et chiffres sur les élèves.", icon: GraduationCap, colorClass: "bg-violet-600", tools: [
      { key: "library", title: "Bibliothèque", description: "Cours et ressources éducatives externes.", icon: Library, onOpen: () => setLibraryOpen(true) },
      { key: "statistics", title: "Statistiques", description: "Chiffres sur les élèves et leur santé.", icon: BarChart3, onOpen: () => setStatisticsDrawerOpen(true) },
      { key: "ageHomogeneity", title: "Tableau d’homogénéité d’âge", description: "Âges des élèves, classe par classe.", icon: BarChart3, onOpen: () => setAgeDrawerOpen(true) },
    ] },
    { id: "communication", title: "Communication et suivi", subtitle: "Ce qui est publié et ce qui a été fait.", icon: Megaphone, colorClass: "bg-coral", tools: [
      { key: "valves", title: "Valves", description: "Communiqués, palmarès, points, images et documents.", icon: BookOpen, onOpen: () => setValvesDrawerOpen(true) },
      { key: "history", title: "Historique", description: "Activités enregistrées pour ce compte.", icon: Clock3, onOpen: () => setHistoryDrawerOpen(true) },
    ] },
    { id: "moi", title: "Mon espace", subtitle: "Ce qui vous concerne personnellement.", icon: CircleUserRound, colorClass: "bg-slate-500", tools: [
      { key: "ownPayroll", title: "Salaire / Prime", description: "Mes paiements.", icon: Banknote, render: (trigger: MenuToolTrigger) => <OwnPayrollEntry user={user} school={school} trigger={trigger} /> },
      ...(renderStaffChildren ? [{ key: "staffChildren", title: "Enfants", description: "Enfants à votre charge dans cet établissement.", icon: Baby, cardProps: { "data-staff-children-entry": "" }, render: () => renderStaffChildren() }] : []),
      // Comme avant les familles : « Changer mon mot de passe », puis « Apparence » en dernier, juste avant Déconnexion.
      { key: "ownPassword", title: "Changer mon mot de passe", description: "Mot de passe actuel, puis le nouveau deux fois.", icon: KeyRound, keywords: "mot de passe password", cardProps: { "data-own-password-entry": "" }, render: (trigger: MenuToolTrigger) => <OwnPasswordEntry email={user.email} trigger={trigger} /> },
      { key: "appearance", title: "Apparence", description: "Clair, sombre ou automatique.", icon: SunMoon, keywords: "mode sombre clair theme", cardProps: { "data-appearance-entry": "" }, render: (trigger: MenuToolTrigger) => <AppearanceSettings trigger={trigger} /> },
    ] },
  ];

  return <section className="grid gap-3 min-w-0" data-secretary-menu-families>
    <div className="min-w-0">
      <h1>Menu</h1>
      <p className="note-titre">Tous vos outils, rangés par famille.</p>
    </div>
    {year.status === "archived" && <Notice tone="wait" role="status">Vous consultez une année scolaire archivée en lecture seule.</Notice>}
    {/* Bouton Déconnexion juste après la dernière famille, sans vide ; la version reste dessous. */}
    <MenuFamilies families={families.filter((family) => family.tools.length > 0)} ready={menuReady} initialOpen={pendingMenuFamily ? [pendingMenuFamily] : []} footer={
      <div className="mt-2 border-t border-slate-200 pt-4">
        <LogoutButton onClick={onLogout} />
      </div>
    } />
    <ErrorNotice error={medicalError} onRetry={retryMedical} load="Les fiches médicales n'ont pas pu être chargées" />
    <ArchivedStudentsImportDrawer open={importDrawerOpen} onClose={() => setImportDrawerOpen(false)} user={user} data={data} school={school} year={year} updateData={updateData} />
    <AgeHomogeneityDrawer open={ageDrawerOpen} onClose={() => setAgeDrawerOpen(false)} user={user} data={data} school={school} year={year} />
    <SecretaryStatisticsDrawer open={statisticsDrawerOpen} onClose={() => setStatisticsDrawerOpen(false)} students={yearData.students} records={medicalRecords} school={school} year={year} />
    <SecretaryMedicalRecordsDrawer open={medicalDrawerOpen} onClose={() => setMedicalDrawerOpen(false)} user={user} students={yearData.students} records={medicalRecords} school={school} year={year} />
    {valvesDrawerOpen && <AdminDrawer title="Valves" onClose={() => setValvesDrawerOpen(false)} closeLabel="Fermer les Valves"><ValvesDrawerContent user={user} data={data} yearData={yearData} school={school} year={year} updateData={updateData} canManage={year.status === "active" && user.role === "secretary" && user.status !== "inactive" && user.schoolId === school.id} valvesUploadsEnabled={valvesUploadsEnabled} createId={createId} maxValveDocumentBytes={maxValveDocumentBytes} /></AdminDrawer>}
    {libraryOpen && <LibraryDrawer audience="secretary" onClose={() => setLibraryOpen(false)} />}
    {parentsDrawerOpen && <AdminDrawer title="Parents / Tuteurs" onClose={() => setParentsDrawerOpen(false)} closeLabel="Fermer Parents / Tuteurs"><ParentsDirectoryDrawer parents={yearData.parents} students={yearData.students} school={school} year={year} schoolId={school.id} schoolYearId={year.id} onCreateParent={year.status === "active" ? () => openParentForm() : undefined} onEditParent={year.status === "active" ? (parent) => openParentForm(parent.id) : undefined} onDeleteParent={year.status === "active" ? openParentDelete : undefined} /></AdminDrawer>}
    {historyDrawerOpen && <AdminDrawer title="Historique" onClose={() => setHistoryDrawerOpen(false)} closeLabel="Fermer l'historique"><ActivityHistoryContent user={user} data={data} yearData={yearData} role="secretary" /></AdminDrawer>}
    {socialSupportOpen && <AdminDrawer title="Cas sociaux et prises en charge" onClose={() => setSocialSupportOpen(false)} closeLabel="Fermer les prises en charge"><SocialSupportDrawer user={user} school={school} years={data.schoolYears} data={data} readOnly={year.status === "archived"} /></AdminDrawer>}
    {archiveDrawerOpen && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} onClose={() => setArchiveDrawerOpen(false)} yearSelector={secretaryYearSelector({ data, school, year, onYearChange })} />}
    {servicePersonnelOpen && year.status === "active" && <AdminDrawer title="Créer un personnel" width="full" onClose={() => setServicePersonnelOpen(false)} closeLabel="Fermer la création de personnel"><ServicePersonnelForm schoolId={school.id}/></AdminDrawer>}
    {year.status === "active" && parentFormRequest && <AdminDrawer title={parentFormRequest.parentId ? "Modifier le parent" : "Créer un parent"} onClose={() => { setParentFormRequest(null); setParentsDrawerOpen(true); }} closeLabel="Fermer le formulaire parent"><ParentFormEditor data={data} yearData={yearData} school={school} year={year} updateData={updateData} initialParentId={parentFormRequest.parentId} requestId={parentFormRequest.requestId} createId={createId} /></AdminDrawer>}
    {year.status === "active" && parentDeleteOpen && <AdminDrawer title="Supprimer un parent" onClose={() => { if (!parentDeleteBusy) { setParentDeleteOpen(false); setParentsDrawerOpen(true); } }} closeLabel="Fermer la suppression du parent" dirty={Boolean(parentDeleteId || parentDeleteConfirmation)} locked={parentDeleteBusy}><div className="grid gap-4"><label className="grid gap-1 text-sm font-semibold">Parent<select className="input" value={parentDeleteId} disabled={parentDeleteBusy} onChange={(event) => setParentDeleteId(event.target.value)}><option value="">Sélectionner</option>{yearData.parents.filter((parent) => parent.schoolId === school.id && parent.schoolYearId === year.id).map((parent) => <option key={parent.id} value={parent.id}>{parent.fullName}</option>)}</select></label><label className="grid gap-1 text-sm font-semibold">Confirmation<input className="input" value={parentDeleteConfirmation} disabled={parentDeleteBusy} placeholder="SUPPRIMER LE PARENT" onChange={(event) => setParentDeleteConfirmation(event.target.value)} /></label><ErrorNotice error={parentDeleteError} onRetry={() => void confirmParentDelete()} /><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={parentDeleteBusy} onClick={() => setParentDeleteOpen(false)}>Annuler</button><button type="button" className="rounded bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={parentDeleteBusy || !parentDeleteId || parentDeleteConfirmation !== "SUPPRIMER LE PARENT"} onClick={() => void confirmParentDelete()}><ButtonLoading busy={parentDeleteBusy} label="Suppression du parent…" shortLabel="Suppression…">{"Supprimer"}</ButtonLoading></button></ButtonBar></div></AdminDrawer>}
    {/* Lot 2 présence (maquette P2b validée par Pacifique) : enseignants et personnel, avec l'Administrateur. */}
    {staffAttendanceOpen && <AdminDrawer title="Fiche de présence" width="full" onClose={() => setStaffAttendanceOpen(false)} closeLabel="Fermer la fiche de présence"><StaffAttendanceSheet school={school} /></AdminDrawer>}
    {biometricView && <AdminDrawer shortTitle="Empreintes et Cartes" title={biometricView === "menu" ? "Empreintes et Cartes · Enseignants et personnel" : "Empreintes et Cartes"} width="full" onClose={closeBiometricView} closeLabel="Fermer Empreintes et Cartes">
      {biometricView === "menu" ? <PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={user.role === "secretary" ? { schoolId: school.id, schoolYearId: year.id, schoolName: school.name, students: yearData.students } : undefined} /> : <BiometricStudentsPage mode={biometricView} school={school} schoolYearId={year.id} students={yearData.students} loading={false} error="" onBack={() => openBiometricView("menu")} />}
    </AdminDrawer>}
  </section>;
}

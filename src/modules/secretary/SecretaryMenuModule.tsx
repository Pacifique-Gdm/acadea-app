import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { useEffect, useState } from "react";
import { AppVersion } from "../../components/ui/AppVersion";
import type { ReactNode } from "react";
import { BarChart3, BookOpen, CalendarRange, Clock3, Fingerprint, HeartPulse, LogOut, Radio, Upload, UsersRound, Library } from "lucide-react";
import { ActivityHistoryContent } from "../../components/history/ActivityHistoryContent";
import { ParentsDirectoryDrawer } from "../../components/parents/ParentsDirectoryDrawer";
import { ParentFormEditor } from "../../components/parents/ParentFormEditor";
import { AgeHomogeneityDrawer, ArchivedStudentsImportDrawer } from "../../components/students/StudentAdministrativeTools";
import { AdminDrawer, SectionTitle } from "../../components/ui";
import { ServicePersonnelForm } from "../../components/personnel/ServicePersonnelForm";
import { OwnPayrollEntry } from "../../components/personnel/OwnPayrollEntry";
import { FeeAllocationEntry } from "../menu/FeeAllocationDrawer";
import { LibraryDrawer } from "../library/LibraryDrawer";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { ValvesDrawerContent } from "../../components/valves/ValvesDrawerContent";
import { subscribeToStudentMedicalRecords } from "../../services/studentMedicalRecords";
import { deleteParentAccount } from "../../services/provisioning";
import { refreshErrorMessage } from "../../utils/refreshErrors";
import { orderSchoolYears } from "../../utils/schoolYears";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { BiometricStudentsPage } from "../biometrics/BiometricStudentsPage";
import { SocialSupportDrawer } from "../menu/SocialSupportDrawer";
import { SecretaryMedicalRecordsDrawer, SecretaryStatisticsDrawer } from "./SecretaryMedicalTools";
import type { StudentMedicalRecord } from "./secretaryTypes";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";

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
  /** Bouton « Enfants » du personnel, 3e de la liste (après Salaire/Prime et Emploi du temps). */
  renderStaffChildren?: () => ReactNode;
  /** « Élèves à placer » en tête de liste (année active) : reçoit le style des boutons du Menu. */
  renderStudentsToPlace?: (buttonClassName: string, iconClassName: string) => ReactNode;
};

const menuButtonClass = "flex min-w-0 items-center gap-3 rounded border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:bg-blue-50/40";
const menuIconClass = "rounded bg-blue-50 p-2 text-blue-700";

export function SecretaryMenuModule({ user, data, yearData, school, year, onYearChange, updateData, createId, onLogout, valvesUploadsEnabled, maxValveDocumentBytes, initialBiometricView, onBiometricViewChange, renderPublishedTimetable, renderStaffChildren, renderStudentsToPlace }: SecretaryMenuModuleProps) {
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
  const [biometricView, setBiometricView] = useState<SecretaryBiometricView | null>(initialBiometricView ?? null);
  const [medicalRecords, setMedicalRecords] = useState<StudentMedicalRecord[]>([]);
  const [medicalError, setMedicalError] = useState("");

  useEffect(() => {
    if (!statisticsDrawerOpen && !medicalDrawerOpen) return undefined;
    return subscribeToStudentMedicalRecords({ user, schoolId: school.id, schoolYearId: year.id, onData: (records) => { setMedicalRecords(records); setMedicalError(""); }, onError: (error) => setMedicalError(refreshErrorMessage(error)) });
  }, [medicalDrawerOpen, school.id, statisticsDrawerOpen, user, year.id]);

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

  return <section className="grid gap-4"><SectionTitle title="Menu" subtitle="Fonctions administratives secondaires." />
    <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
      Année scolaire
      <select aria-label="Année scolaire" className="input w-full min-w-0" value={year.id} onChange={(event) => onYearChange(event.target.value)}>
        {orderSchoolYears(data.schoolYears.filter((item) => item.schoolId === school.id && (item.status === "active" || item.status === "archived")), school.activeSchoolYearId).map((item) => <option key={item.id} value={item.id}>{item.name}{item.status === "active" ? " (année active)" : ""}{item.status === "archived" ? " — Archivée (lecture seule)" : " — Active"}</option>)}
      </select>
    </label>
    {year.status === "archived" && <p role="status" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Vous consultez une année scolaire archivée en lecture seule.</p>}
    <div className="grid gap-3">
      {renderStudentsToPlace?.(menuButtonClass, menuIconClass)}
      <OwnPayrollEntry user={user} school={school} />
      {renderPublishedTimetable?.()}
      {renderStaffChildren?.()}
      {/* « Enfants » reste 3e : « Répartition » (seulement si une rubrique est partagée) vient après. */}
      <FeeAllocationEntry user={user} schools={[school]} />
      <button type="button" onClick={() => setValvesDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><BookOpen className="h-5 w-5" /></span><span className="font-bold text-ink">Valves</span></button>
      <button type="button" onClick={() => setLibraryOpen(true)} className={menuButtonClass}><span className={menuIconClass}><Library className="h-5 w-5" /></span><span className="font-bold text-ink">Bibliothèque</span></button>
      <button type="button" onClick={() => setMedicalDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><HeartPulse className="h-5 w-5" /></span><span className="font-bold text-ink">Fiches médicales</span></button>
      <button type="button" onClick={() => openBiometricView("menu")} className={menuButtonClass}><span className={menuIconClass}><Fingerprint className="h-5 w-5" /></span><span className="font-bold text-ink">Empreintes et Cartes</span></button>
      <button type="button" onClick={() => setParentsDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><UsersRound className="h-5 w-5" /></span><span className="font-bold text-ink">Parents / Tuteurs</span></button>
      {year.status === "active" && <button type="button" onClick={() => setServicePersonnelOpen(true)} className={menuButtonClass}><span className={menuIconClass}><UsersRound className="h-5 w-5" /></span><span className="font-bold text-ink">Créer un personnel</span></button>}
      <button type="button" onClick={() => setAgeDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><BarChart3 className="h-5 w-5" /></span><span className="font-bold text-ink">Tableau d’homogénéité d’âge</span></button>
      <button type="button" onClick={() => setStatisticsDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><BarChart3 className="h-5 w-5" /></span><span className="font-bold text-ink">Statistiques</span></button>
      <button type="button" onClick={() => setImportDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><Upload className="h-5 w-5" /></span><span className="font-bold text-ink">Importer les élèves d’une année archivée</span></button>
      <button type="button" onClick={() => setSocialSupportOpen(true)} className={menuButtonClass}><span className={menuIconClass}><HeartPulse className="h-5 w-5" /></span><span className="font-bold text-ink">Cas sociaux et prises en charge</span></button>
      <button type="button" onClick={() => setHistoryDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><Clock3 className="h-5 w-5" /></span><span className="font-bold text-ink">Historique</span></button>
      <button type="button" onClick={() => setArchiveDrawerOpen(true)} className={menuButtonClass}><span className={menuIconClass}><CalendarRange className="h-5 w-5" /></span><span className="font-bold text-ink">Année scolaire</span></button>
      <OwnPasswordEntry email={user.email} /><AppearanceSettings />
      <button onClick={onLogout} className="inline-flex w-full items-center justify-center gap-2 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100" type="button"><LogOut className="h-4 w-4" /> Déconnexion</button>
      <AppVersion />
    </div>
    {medicalError && <p className="rounded border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800">{userFacingError(medicalError, medicalError)}</p>}
    <ArchivedStudentsImportDrawer open={importDrawerOpen} onClose={() => setImportDrawerOpen(false)} user={user} data={data} school={school} year={year} updateData={updateData} />
    <AgeHomogeneityDrawer open={ageDrawerOpen} onClose={() => setAgeDrawerOpen(false)} user={user} data={data} school={school} year={year} />
    <SecretaryStatisticsDrawer open={statisticsDrawerOpen} onClose={() => setStatisticsDrawerOpen(false)} students={yearData.students} records={medicalRecords} school={school} year={year} />
    <SecretaryMedicalRecordsDrawer open={medicalDrawerOpen} onClose={() => setMedicalDrawerOpen(false)} user={user} students={yearData.students} records={medicalRecords} school={school} year={year} />
    {valvesDrawerOpen && <AdminDrawer title="Valves" onClose={() => setValvesDrawerOpen(false)} closeLabel="Fermer les Valves"><ValvesDrawerContent user={user} data={data} yearData={yearData} school={school} year={year} updateData={updateData} canManage={year.status === "active" && user.role === "secretary" && user.status !== "inactive" && user.schoolId === school.id} valvesUploadsEnabled={valvesUploadsEnabled} createId={createId} maxValveDocumentBytes={maxValveDocumentBytes} /></AdminDrawer>}
    {libraryOpen && <LibraryDrawer audience="secretary" onClose={() => setLibraryOpen(false)} />}
    {parentsDrawerOpen && <AdminDrawer title="Parents / Tuteurs" onClose={() => setParentsDrawerOpen(false)} closeLabel="Fermer Parents / Tuteurs"><ParentsDirectoryDrawer parents={yearData.parents} students={yearData.students} school={school} year={year} schoolId={school.id} schoolYearId={year.id} onCreateParent={year.status === "active" ? () => openParentForm() : undefined} onEditParent={year.status === "active" ? (parent) => openParentForm(parent.id) : undefined} onDeleteParent={year.status === "active" ? openParentDelete : undefined} /></AdminDrawer>}
    {historyDrawerOpen && <AdminDrawer title="Historique" onClose={() => setHistoryDrawerOpen(false)} closeLabel="Fermer l'historique"><ActivityHistoryContent user={user} data={data} yearData={yearData} role="secretary" /></AdminDrawer>}
    {socialSupportOpen && <AdminDrawer title="Cas sociaux et prises en charge" onClose={() => setSocialSupportOpen(false)} closeLabel="Fermer les prises en charge"><SocialSupportDrawer user={user} school={school} years={data.schoolYears} data={data} readOnly={year.status === "archived"} /></AdminDrawer>}
    {archiveDrawerOpen && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} onClose={() => setArchiveDrawerOpen(false)} />}
    {servicePersonnelOpen && year.status === "active" && <AdminDrawer title="Créer un personnel" onClose={() => setServicePersonnelOpen(false)} closeLabel="Fermer la création de personnel"><ServicePersonnelForm schoolId={school.id}/></AdminDrawer>}
    {year.status === "active" && parentFormRequest && <AdminDrawer title={parentFormRequest.parentId ? "Modifier le parent" : "Créer un parent"} onClose={() => { setParentFormRequest(null); setParentsDrawerOpen(true); }} closeLabel="Fermer le formulaire parent"><ParentFormEditor data={data} yearData={yearData} school={school} year={year} updateData={updateData} initialParentId={parentFormRequest.parentId} requestId={parentFormRequest.requestId} createId={createId} /></AdminDrawer>}
    {year.status === "active" && parentDeleteOpen && <AdminDrawer title="Supprimer un parent" onClose={() => { if (!parentDeleteBusy) { setParentDeleteOpen(false); setParentsDrawerOpen(true); } }} closeLabel="Fermer la suppression du parent" dirty={Boolean(parentDeleteId || parentDeleteConfirmation)} locked={parentDeleteBusy}><div className="grid gap-4"><label className="grid gap-1 text-sm font-semibold">Parent<select className="input" value={parentDeleteId} disabled={parentDeleteBusy} onChange={(event) => setParentDeleteId(event.target.value)}><option value="">Sélectionner</option>{yearData.parents.filter((parent) => parent.schoolId === school.id && parent.schoolYearId === year.id).map((parent) => <option key={parent.id} value={parent.id}>{parent.fullName}</option>)}</select></label><label className="grid gap-1 text-sm font-semibold">Confirmation<input className="input" value={parentDeleteConfirmation} disabled={parentDeleteBusy} placeholder="SUPPRIMER LE PARENT" onChange={(event) => setParentDeleteConfirmation(event.target.value)} /></label><ErrorNotice error={parentDeleteError} onRetry={() => void confirmParentDelete()} /><div className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={parentDeleteBusy} onClick={() => setParentDeleteOpen(false)}>Annuler</button><button type="button" className="rounded bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={parentDeleteBusy || !parentDeleteId || parentDeleteConfirmation !== "SUPPRIMER LE PARENT"} onClick={() => void confirmParentDelete()}>{parentDeleteBusy ? "Suppression…" : "Supprimer"}</button></div></div></AdminDrawer>}
    {biometricView && <AdminDrawer title="Empreintes et Cartes" onClose={closeBiometricView} closeLabel="Fermer Empreintes et Cartes">
      {biometricView === "menu" ? <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => openBiometricView("fingerprints")} className="secondary-button justify-center"><Fingerprint className="h-4 w-4" /> Empreintes</button>
        <button type="button" onClick={() => openBiometricView("cards")} className="secondary-button justify-center"><Radio className="h-4 w-4" /> Cartes</button>
      </div> : <BiometricStudentsPage mode={biometricView} students={yearData.students} loading={false} error="" onBack={() => openBiometricView("menu")} />}
    </AdminDrawer>}
  </section>;
}

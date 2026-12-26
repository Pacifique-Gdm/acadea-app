import { schoolLeaveTool } from "../leave/schoolLeaveTool";
import { PresenceDeskPage } from "../biometrics/PresenceDeskPage";
import { StaffAttendanceSheet } from "../biometrics/StaffAttendanceSheet";
import { StaffSchedulePage } from "../biometrics/StaffSchedulePage";
import { countLabel } from "../../utils/plural";
import { AppearanceSettings } from "../../components/ui/AppearanceSettings";
import { MenuFamilies, type MenuFamily, type MenuTool, type MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { PublishedTimetableDrawerEntry } from "../studies/PublishedTimetableReadOnly";
import { canReadPublishedTimetable } from "../studies/publishedTimetableService";
import { Baby, Building2, CalendarClock, ChartPie, CircleUserRound, GraduationCap, KeyRound, Megaphone, SunMoon, Users, Wallet } from "lucide-react";
import { MENU_OPEN_EVENT, takePendingMenuFamily, takePendingStaffSheet } from "../../utils/menuIntent";
import { STUDENTS_TO_PLACE_DESCRIPTION } from "../../components/students/StudentsToPlaceEntry";
import { IMPORT_STUDENTS_DESCRIPTION, IMPORT_STUDENTS_TITLE } from "../../components/students/importStudentsLabels";
import { OwnPasswordEntry } from "../../components/account/OwnPasswordEntry";
import { SocialSupportDrawer } from "./SocialSupportDrawer";
import { schoolYearOpeningDecision } from "../../../api/_lib/schoolYearOpening.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { Fragment, type ReactNode } from "react";
import { ArchivedStudentsImportDrawer } from "../../components/students/ArchivedStudentsImportDrawer";
import { Banknote, Upload, BarChart3, BookOpen, CalendarRange, CheckCircle2, Clock3, Fingerprint, HeartPulse, Plus, Settings, Trash2, UserRound, UsersRound, X, Library } from "lucide-react";
import { AdminDrawer, Field, ImageUploadField, LogoutButton, MoneyInput, MultiSelectDropdown, PasswordField, PersonNameFields, autoLoginEmail, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload } from "../../components/ui";
import { ParentsDirectoryDrawer } from "../../components/parents/ParentsDirectoryDrawer";
import { ValvesDrawerContent } from "../../components/valves/ValvesDrawerContent";
import { canUseFirestoreData } from "../../services/firestoreData";
import { deleteFeeType } from "../../services/feeTypesRepository";
import { FeeArrearsCarrySwitch } from "./FeeArrearsCarry";
import { FeeArrearsTag } from "./FeeArrearsTag";
import { addFeeKind as persistFeeKind, FeeTypeSaveError, saveFeeTypes, type FeeKindAddRequest, type FeeTypeSaveRequest } from "../../services/feeTypeMutations";
import { deleteParentAccount, provisionSchoolUser, requestSchoolOptionDeletion } from "../../services/provisioning";
import { STUDY_FUNCTION_LABELS, type StudyFunction } from "../../utils/studyFunction";
import { schoolYearStatusLabel } from "../../utils/schoolYearStatusLabel";
import { ClassVisitsContent } from "../advisors/ClassVisitsContent";
import { OrientationNotesContent } from "../advisors/OrientationNotesContent";
import { subscribeToStudentMedicalRecords } from "../../services/studentMedicalRecords";
import { loadErrorMessage, refreshErrorMessage } from "../../utils/refreshErrors";
import { buildFeeTargetChoices, feeTargetClassName } from "../../utils/feeTargets";
import { feeTypeBusinessKey } from "../../utils/feeTypeIdentity";
import { SECTIONS_REQUIRED_MESSAGE, isSectionRole, sectionsMissing } from "../../utils/sectionRoles";
import { getSchoolEducationLevels, getSchoolSections, schoolSectionLabels, toggleSchoolEducationLevel } from "../../utils/schoolConfig";
import { normalizeProvisioningPhone, schoolAccountEmailDomain } from "../../utils/schoolAccountCredentials";
import { temporaryPasswordAfterPhoneChange } from "../../utils/temporaryPassword";
import { ERROR_MESSAGE_DURATION_MS, SUCCESS_MESSAGE_DURATION_MS, useAutoDismissMessage } from "../../hooks/useAutoDismissMessage";
import { subscribeToSchoolTeacherAccounts } from "../../services/teacherAccounts";
import { persistSchoolEducationLevel, persistSchoolOption, persistSchoolSettings } from "../../services/schoolOptionsRepository";
import { isSchoolSectionConfirmation, SCHOOL_SECTION_CONFIRMATIONS, type SchoolSectionAction } from "../../utils/schoolSectionConfirmation";
import { canonicalSchoolOption, isSchoolOptionAddConfirmation, isSchoolOptionDeleteConfirmation, normalizeSchoolOptions, schoolOptionDisplayName, SCHOOL_OPTION_ADD_CONFIRMATION, SCHOOL_OPTION_DELETE_CONFIRMATION } from "../../utils/schoolOptions";
import { isArchivedStudent } from "../../utils/studentUtils";
import { formatStudentClassName } from "../../utils/studentClasses";
import { defaultFeeAmount, formatCurrencyMoney, resolveSchoolYearCurrency, schoolCurrencySymbol } from "../../utils/currency";
import { toMoneyMinor } from "../../utils/money";
import { FEE_ONLY_INCREASE_MESSAGE, FEE_PAID_CLASS_MESSAGE } from "../../utils/feeIncreaseOnly";
import { isLowerFeeAmount } from "../../utils/feeAmountIncrease";
import type { AppData, AppUser, FeeKind, FeeType, ParentProfile, School, SchoolSection, SchoolYear, Student, ValvePublication } from "../../types";
import { groupFeeTypes } from "./feeTypeGroups";
import { SecretaryMedicalRecordsDrawer } from "../secretary/SecretaryMedicalTools";
import { PersonnelDrawerContent } from "./PersonnelDrawerContent";
import { ServicePersonnelForm } from "../../components/personnel/ServicePersonnelForm";
import { OwnPayrollEntry } from "../../components/personnel/OwnPayrollEntry";
import { FEE_ALLOCATION_MENU_DESCRIPTION, FeeAllocationEntry, useFeeAllocationVisible } from "./FeeAllocationDrawer";
import { RoleMenuFamilies, myOwnSpaceFamily, roleFamily, schoolFeeAllocationTool } from "./RoleMenuFamilies";
import { SchoolYearArchiveDrawer } from "../../components/archive/SchoolYearArchiveDrawer";
import { LibraryDrawer } from "../library/LibraryDrawer";
import type { StudentMedicalRecord } from "../secretary/secretaryTypes";
import { useSchoolLogo } from "../../hooks/useSchoolLogo";
import { userFacingError } from "../../utils/userFacingError";
import { noChildrenMessage } from "../../utils/parentsDirectory";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { historyDay } from "../../utils/auditLabels";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

type SchoolUserProvisionRole = "cashier" | "discipline_director" | "study_director" | "secretary" | "teacher" | "pedagogical_advisor" | "orientation_advisor";

type MenuYearData = {
  students: Student[];
  parents: ParentProfile[];
  feeTypes: FeeType[];
  valves: ValvePublication[];
};

type MenuModuleProps = {
  user: AppUser;
  data: AppData;
  yearData: MenuYearData;
  school: School;
  years: SchoolYear[];
  selectedYear: SchoolYear;
  onYearChange: (id: string) => void;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  onLogout: () => void;
  valvesUploadsEnabled: boolean;
  onCreateParentFromDirectory: () => void;
  onEditParentFromDirectory: (parent: ParentProfile) => void;
  createId: (prefix: string) => string;
  nextSchoolYearDefaults: (year: SchoolYear) => { name: string; startsAt: string; endsAt: string };
  schoolEducationLevelChoices: string[];
  feeTargetHasOption: (target: string) => boolean;
  formatFeeTargetLabel: (fee: Pick<FeeType, "className" | "classOptionKey">) => string;
  renderFinancialReport: () => ReactNode;
  renderActivityHistory: (role: "admin" | "cashier") => ReactNode;
  /** Bouton « Enfants » du personnel (administrateur), 3e de la liste du Menu. */
  renderStaffChildren?: () => ReactNode;
  maxValveDocumentBytes: number;
  /** Anciennes listes Empreintes / Cartes (adresses /admin/empreintes et /admin/cartes) ; le Menu montre maintenant le lot 2 présence. */
  onOpenBiometrics?: (mode: "fingerprints" | "cards") => void;
  initialBiometricsOpen?: boolean;
  /** Outil « Élèves à placer » (Administrateur de l'école, année active) : nombre et carte avec son tiroir. */
  studentsToPlaceTool?: { count: number; render: (trigger: MenuToolTrigger) => ReactNode };
  /** « Importer les élèves » (23/12/2026) : Administrateur et Secrétaire, juste après « Élèves à placer ». */
  studentsImportTool?: { render: (trigger: MenuToolTrigger) => ReactNode };
};

const schoolUserProvisionLabels: Record<SchoolUserProvisionRole, string> = {
  cashier: "Caissier",
  discipline_director: "Directeur de discipline",
  study_director: "Directeur des études",
  secretary: "Secrétaire",
  teacher: "Enseignant",
  pedagogical_advisor: "Conseiller pédagogique",
  orientation_advisor: "Conseiller d'orientation",
};

export function MenuModule({
  user,
  data,
  yearData,
  school,
  years,
  selectedYear,
  onYearChange,
  updateData,
  onLogout,
  valvesUploadsEnabled,
  onCreateParentFromDirectory,
  onEditParentFromDirectory,
  createId,
  nextSchoolYearDefaults,
  schoolEducationLevelChoices,
  feeTargetHasOption,
  formatFeeTargetLabel,
  renderFinancialReport,
  renderActivityHistory,
  renderStaffChildren,
  maxValveDocumentBytes,
  initialBiometricsOpen = false,
  studentsToPlaceTool,
  studentsImportTool,
}: MenuModuleProps) {
  // Famille demandée par le rappel de l'Accueil (« Élèves à placer » → famille « Personnes » dépliée).
  const [pendingMenuFamily] = useState(() => takePendingMenuFamily());
  type MenuSection = "orientationNotes" | "classVisits" | "socialSupport" | "school" | "years" | "accounts" | "personnel" | "fees" | "financial" | "valves" | "library" | "parentsDirectory" | "history" | "biometrics" | "staffAttendance" | "staffSchedule" | "medicalRecords";
  const [schoolForm, setSchoolForm] = useState(school);
  // Logo rangé à part : null = logo inchangé (il n'est pas réécrit).
  const [schoolLogoDraft, setSchoolLogoDraft] = useState<string | null>(null);
  const currentSchoolLogo = useSchoolLogo(school);
  const [cashierArchiveOpen, setCashierArchiveOpen] = useState(false);
  // Passage d'année (1.74.0, étape 4) : l'Administrateur le fait avec le Secrétaire.
  const [yearPassageOpen, setYearPassageOpen] = useState(false);
  const [schoolSaveStatus, setSchoolSaveStatus] = useState<"success" | "error" | "">("");
  const [schoolSaveMessage, setSchoolSaveMessage] = useState("");
  const [schoolSaving, setSchoolSaving] = useState(false);
  const [schoolSectionPending, setSchoolSectionPending] = useState<{ level: string; action: SchoolSectionAction; wasChecked: boolean } | null>(null);
  const [schoolSectionConfirmation, setSchoolSectionConfirmation] = useState("");
  const [schoolSectionError, setSchoolSectionError] = useState("");
  const [schoolSectionSaving, setSchoolSectionSaving] = useState(false);
  const schoolSectionSavingRef = useRef(false);
  const [schoolUserRole, setSchoolUserRole] = useState<SchoolUserProvisionRole>("cashier");
  const [schoolUserSections, setSchoolUserSections] = useState<SchoolSection[]>([]);
  // 13/12/2026 (décision de Pacifique) : au moins une section pour tout rôle à sections (conseillers compris).
  // (nom historique « advisorNeedsSection » : couvre maintenant tous les rôles à sections)
  const advisorNeedsSection = sectionsMissing(isSectionRole(schoolUserRole), schoolUserSections);
  const [schoolUserStudyFunction, setSchoolUserStudyFunction] = useState<StudyFunction | "">("");
  // 01/12/2026 (maquette validée par Pacifique) : fonction obligatoire à la création seulement ; aucun droit ne change.
  const studyFunctionMissing = schoolUserRole === "study_director" && !schoolUserStudyFunction;
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; le nom enregistré reste « Nom Post-nom Prénom ».
  const [schoolUserNameDraft, setSchoolUserNameDraft] = useState(emptyPersonName);
  const cashierName = personNameOf(schoolUserNameDraft);
  const [cashierPhone, setCashierPhone] = useState("");
  const [cashierEmail, setCashierEmail] = useState("");
  const [cashierPassword, setCashierPassword] = useState("");
  const [schoolUserPasswordManuallyEdited, setSchoolUserPasswordManuallyEdited] = useState(false);
  const [schoolUserEmailManuallyEdited, setSchoolUserEmailManuallyEdited] = useState(false);
  const [schoolUserSubmitting, setSchoolUserSubmitting] = useState(false);
  const [cashierError, setCashierError] = useState("");
  const [cashierSuccess, setCashierSuccess] = useState("");
  const [showCashierPassword, setShowCashierPassword] = useState(false);
  const [feeName, setFeeName] = useState<FeeKind>("");
  const [feeClassNames, setFeeClassNames] = useState<string[]>([]);
  const [feeAmountDraft, setFeeAmount] = useState<string | null>(null);
  const [editingFeeId, setEditingFeeId] = useState("");
  const [feeSaveError, setFeeSaveError] = useState("");
  const [feePendingConfirmation, setFeePendingConfirmation] = useState(false);
  const feeSaveRequestRef = useRef<FeeTypeSaveRequest | null>(null);
  const [feeSubmitting, setFeeSubmitting] = useState(false);
  const [showNewFeeForm, setShowNewFeeForm] = useState(false);
  const [newFeeName, setNewFeeName] = useState("");
  const [customFeeKindChoices, setCustomFeeKindChoices] = useState<FeeKind[]>([]);
  const [newFeeError, setNewFeeError] = useState("");
  const [newFeeSaving, setNewFeeSaving] = useState(false);
  const [newFeePending, setNewFeePending] = useState(false);
  const newFeeSavingRef = useRef(false);
  const newFeeRequestRef = useRef<FeeKindAddRequest | null>(null);
  const [schoolOptionDraft, setSchoolOptionDraft] = useState("");
  const [schoolOptionAddPending, setSchoolOptionAddPending] = useState(false);
  const [schoolOptionAddConfirmation, setSchoolOptionAddConfirmation] = useState("");
  const [schoolOptionDeleteTarget, setSchoolOptionDeleteTarget] = useState<string | null>(null);
  const [schoolOptionDeleteConfirmation, setSchoolOptionDeleteConfirmation] = useState("");
  const [schoolOptionDeleteError, setSchoolOptionDeleteError] = useState("");
  const [schoolOptionDeleting, setSchoolOptionDeleting] = useState(false);
  const [schoolOptionAdding, setSchoolOptionAdding] = useState(false);
  const [feeDeleteTarget, setFeeDeleteTarget] = useState<FeeType | null>(null);
  const [feeDeleteConfirmation, setFeeDeleteConfirmation] = useState("");
  const [feeDeleteSaving, setFeeDeleteSaving] = useState(false);
  const [feeAddPending, setFeeAddPending] = useState(false);
  const [feeAddConfirmation, setFeeAddConfirmation] = useState("");
  const [feeEditPending, setFeeEditPending] = useState(false);
  const [feeEditConfirmation, setFeeEditConfirmation] = useState("");
  const closeFeeEditDialog = () => { if (!feeSubmitting) { setFeeEditPending(false); setFeeEditConfirmation(""); } };
  const closeFeeAddDialog = () => { if (!feeSubmitting) { setFeeAddPending(false); setFeeAddConfirmation(""); } };
  const askCloseFeeDelete = usePhoneBack(Boolean(feeDeleteTarget), closeFeeDeleteDialog, "fenetre", () => !feeDeleteSaving && Boolean(feeDeleteConfirmation));
  const askCloseFeeEdit = usePhoneBack(feeEditPending, closeFeeEditDialog, "fenetre", () => !feeSubmitting && Boolean(feeEditConfirmation));
  const askCloseFeeAdd = usePhoneBack(feeAddPending, closeFeeAddDialog, "fenetre", () => !feeSubmitting && Boolean(feeAddConfirmation));
  const [activeMenuSection, setActiveMenuSection] = useState<MenuSection | null>(initialBiometricsOpen ? "biometrics" : null);
  // « Voir les départs » d'un message (26/12/2026) : la Fiche de présence s'ouvre, que le Menu soit déjà affiché ou non.
  useEffect(() => {
    const openSheet = () => { if (takePendingStaffSheet()) setActiveMenuSection("staffAttendance"); };
    openSheet();
    window.addEventListener(MENU_OPEN_EVENT, openSheet);
    return () => window.removeEventListener(MENU_OPEN_EVENT, openSheet);
  }, []);
  const [createPersonnelOpen, setCreatePersonnelOpen] = useState(false);
  const [personnelCreationKind, setPersonnelCreationKind] = useState<"account" | "service">("account");
  const [newYearOpen, setNewYearOpen] = useState(false);
  const [newYearForm, setNewYearForm] = useState(() => nextSchoolYearDefaults(selectedYear));
  const [newYearConfirmation, setNewYearConfirmation] = useState("");
  const [newYearError, setNewYearError] = useState("");
  const [yearAction, setYearAction] = useState<{ type: "activate" | "archive"; yearId: string } | null>(null);
  const [yearActionConfirmation, setYearActionConfirmation] = useState("");
  const [yearActionError, setYearActionError] = useState("");
  const [parentDeleteOpen, setParentDeleteOpen] = useState(false);
  const [parentDeleteId, setParentDeleteId] = useState("");
  const [parentDeleteConfirmation, setParentDeleteConfirmation] = useState("");
  const [parentDeleteError, setParentDeleteError] = useState("");
  const [parentDeleteSaving, setParentDeleteSaving] = useState(false);
  const [medicalRecords, setMedicalRecords] = useState<StudentMedicalRecord[]>([]);
  const [medicalRecordsError, setMedicalRecordsError] = useState("");
  const [medicalRecordsOpen, setMedicalRecordsOpen] = useState(false);
  const [teacherAccountUsers, setTeacherAccountUsers] = useState<AppUser[]>([]);
  const [teacherAccountsLoaded, setTeacherAccountsLoaded] = useState(false);
  const [teacherAccountsError, setTeacherAccountsError] = useState("");
  const isArchivedContext = selectedYear.status === "archived";
  const canReadAdmin = user.role === "school_admin";
  const canAdmin = canReadAdmin && !isArchivedContext;
  const canViewSocialSupport = canReadAdmin || user.role === "cashier";
  const feeAllocationVisible = useFeeAllocationVisible(user);
  const yearManagementLocked = Boolean(school.activeCoordinationId);
  const canManageYears = canAdmin && !yearManagementLocked;
  const menuSections = [
    { id: "socialSupport", title: "Cas sociaux et prises en charge", description: "Décisions administratives et suivi financier des bénéficiaires.", icon: HeartPulse },
    { id: "valves", title: "Valves", description: "Communiqués, palmarès, points, images et documents.", icon: BookOpen },
    { id: "library", title: "Bibliothèque", description: "Cours et ressources éducatives externes.", icon: Library },
    { id: "medicalRecords", title: "Fiches médicales", description: "Création, consultation et suivi des fiches médicales des élèves.", icon: HeartPulse },
    { id: "parentsDirectory", title: "Parents / Tuteurs", description: "Annuaire interne des parents liés aux élèves.", icon: UsersRound },
    { id: "fees", title: "Types de frais", description: "Montants et catégories de frais scolaires.", icon: Banknote },
    { id: "financial", title: "Rapport financier", description: "Synthèse et exports des rapports financiers.", icon: BarChart3 },
    { id: "personnel", title: "Personnels", description: "Personnel actif, archivage et réactivation des comptes internes.", icon: UsersRound },
    // Lot 10 : fiches de visite des conseillers pédagogiques, en lecture seule pour l'administrateur.
    { id: "classVisits", title: "Fiches de visite", description: "Visites de classe des conseillers pédagogiques (lecture seule).", icon: BookOpen },
    // Lot 11 : notes de suivi confidentielles des conseillers d'orientation, en lecture seule.
    { id: "orientationNotes", title: "Notes de suivi (orientation)", description: "Notes confidentielles des conseillers d'orientation (lecture seule).", icon: BookOpen },
    { id: "biometrics", title: "Empreintes et Cartes", description: "Numéros pour le terminal et passages des enseignants et du personnel.", icon: Fingerprint },
    { id: "staffAttendance", title: "Fiche de présence", description: "Arrivées du jour de tout le personnel de l’école, passées au terminal.", icon: Fingerprint },
    { id: "staffSchedule", title: "Horaires du personnel", description: "Jours et heures de travail par fonction, avec des horaires spéciaux par personne.", icon: CalendarClock },
    { id: "years", title: "Années scolaires", description: "Année active, années archivées et contexte global.", icon: BookOpen },
    { id: "school", title: "Paramètres école", description: "Logo, coordonnées et informations de l'établissement.", icon: Settings },
    { id: "history", title: "Historique", description: canReadAdmin ? "Activités de tous les utilisateurs de l’école : élèves, paiements, dépenses, corrections…" : "Activités et messages enregistrés pour ce compte.", icon: Clock3 },
  ] satisfies { id: MenuSection; title: string; description: string; icon: typeof Settings }[];
  const persistedCustomFeeKindChoices = selectedYear.customFeeKindChoices ?? [];
  const feeKindChoices = Array.from(new Set([...yearData.feeTypes.map((fee) => fee.name), ...persistedCustomFeeKindChoices, ...customFeeKindChoices]));
  const feeCurrency = resolveSchoolYearCurrency(selectedYear, school);
  const feeAmount = feeAmountDraft ?? defaultFeeAmount(feeCurrency);
  const feeCurrencySymbol = schoolCurrencySymbol({ currency: feeCurrency });
  const editingFee = editingFeeId ? data.feeTypes.find((fee) => fee.id === editingFeeId) : undefined;
  const editingFeePaid = Boolean(editingFee && data.payments.some((payment) => payment.feeTypeId === editingFee.id));
  const newFeeFormRef = useRef<HTMLDivElement>(null);
  const feeEditorRef = useRef<HTMLDivElement>(null);
  const feeNameSelectRef = useRef<HTMLSelectElement>(null);
  const feeSubmittingRef = useRef(false);
  const schoolFormEducationLevels = getSchoolEducationLevels(school).filter((level) => level !== "Mixte");
  const schoolSectionChoices = getSchoolSections(school);
  const schoolFormOptions = normalizeSchoolOptions(schoolForm.schoolOptions);
  const feeClassChoices = buildFeeTargetChoices(yearData.students, feeClassNames);
  const feeGroups = groupFeeTypes(yearData.feeTypes, school, selectedYear.id);
  const parentDeleteTarget = yearData.parents.find((parent) => parent.id === parentDeleteId && parent.schoolId === school.id);
  const generatedSchoolUserEmail = useMemo(
    // Adresse : Prénom + Nom (sinon Post-nom + Nom) @ sigle de l'école ; chiffre ajouté si elle existe déjà.
    () => autoLoginEmail(schoolUserNameDraft, schoolAccountEmailDomain(school), [...data.users, ...teacherAccountUsers, ...data.parents].map((item) => item.email ?? "")),
    [data.parents, data.users, school, schoolUserNameDraft, teacherAccountUsers],
  );
  const parentDeleteChildren = parentDeleteTarget
    ? yearData.students.filter((student) => student.parentId === parentDeleteTarget.id || parentDeleteTarget.studentIds.includes(student.id))
    : [];

  useEffect(() => {
    if (!canAdmin) return undefined;
    setTeacherAccountsLoaded(false);
    setTeacherAccountsError("");
    return subscribeToSchoolTeacherAccounts({
      user,
      schoolId: school.id,
      onData: (users) => { setTeacherAccountUsers(users); setTeacherAccountsLoaded(true); setTeacherAccountsError(""); },
      onError: () => { setTeacherAccountsLoaded(false); setTeacherAccountsError("Impossible de vérifier les comptes Enseignant existants."); },
    });
  }, [canAdmin, school.id, user]);

  useEffect(() => {
    if (!medicalRecordsOpen || !canReadAdmin) return undefined;
    return subscribeToStudentMedicalRecords({
      user,
      schoolId: school.id,
      schoolYearId: selectedYear.id,
      onData: (records) => { setMedicalRecords(records); setMedicalRecordsError(""); },
      onError: (error) => setMedicalRecordsError(refreshErrorMessage(error)),
    });
  }, [canReadAdmin, medicalRecordsOpen, school.id, selectedYear.id, user]);

  useEffect(() => {
    if (schoolUserEmailManuallyEdited) return;
    setCashierEmail(generatedSchoolUserEmail);
  }, [generatedSchoolUserEmail, schoolUserEmailManuallyEdited]);

  useEffect(() => {
    if (!showNewFeeForm) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (newFeeFormRef.current?.contains(target)) return;
      setShowNewFeeForm(false);
      setNewFeeError("");
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [showNewFeeForm]);

  useAutoDismissMessage(schoolSaveMessage, () => { setSchoolSaveStatus(""); setSchoolSaveMessage(""); }, schoolSaveStatus === "error" ? ERROR_MESSAGE_DURATION_MS : SUCCESS_MESSAGE_DURATION_MS);
  useAutoDismissMessage(cashierError, () => setCashierError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(cashierSuccess, () => setCashierSuccess(""), SUCCESS_MESSAGE_DURATION_MS);
  useAutoDismissMessage(newFeeError, () => setNewFeeError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(newYearError, () => setNewYearError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(yearActionError, () => setYearActionError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(parentDeleteError, () => setParentDeleteError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(medicalRecordsError, () => setMedicalRecordsError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(teacherAccountsError, () => setTeacherAccountsError(""), ERROR_MESSAGE_DURATION_MS);

  function clearMenuMessages() {
    setSchoolSaveStatus(""); setSchoolSaveMessage(""); setCashierError(""); setCashierSuccess("");
    setNewFeeError(""); setNewYearError(""); setYearActionError(""); setParentDeleteError("");
    setMedicalRecordsError(""); setTeacherAccountsError("");
  }

  function closeActiveMenuSection() {
    if (schoolSectionSavingRef.current) return;
    if (feeSubmittingRef.current || newFeeSavingRef.current || newFeeRequestRef.current) return;
    setFeeEditPending(false);
    setFeeEditConfirmation("");
    closeSchoolSectionConfirmation();
    setActiveMenuSection(null);
    setCreatePersonnelOpen(false);
    clearMenuMessages();
  }

  function openParentDeleteDrawer() {
    setParentDeleteOpen(true);
    setParentDeleteId("");
    setParentDeleteConfirmation("");
    setParentDeleteError("");
  }

  function closeParentDeleteDrawer() {
    if (parentDeleteSaving) return;
    setParentDeleteOpen(false);
    setParentDeleteId("");
    setParentDeleteConfirmation("");
    setParentDeleteError("");
  }

  async function confirmDeleteParent() {
    setParentDeleteError("");
    if (!parentDeleteTarget) {
      setParentDeleteError("Veuillez sélectionner un parent à supprimer.");
      return;
    }
    if (parentDeleteTarget.schoolId !== school.id) {
      setParentDeleteError("Suppression refusée : ce parent n'appartient pas à cette école.");
      return;
    }
    if (parentDeleteConfirmation !== "SUPPRIMER LE PARENT") {
      setParentDeleteError("Veuillez saisir exactement SUPPRIMER LE PARENT pour confirmer.");
      return;
    }

    setParentDeleteSaving(true);
    try {
      const result = await deleteParentAccount({
        schoolId: school.id,
        parentId: parentDeleteTarget.id,
        confirmation: parentDeleteConfirmation,
      });
      updateData(
        {
          parents: data.parents.filter((parent) => parent.id !== parentDeleteTarget.id),
          users: data.users.filter((item) => item.parentId !== parentDeleteTarget.id && item.id !== parentDeleteTarget.userId),
          students: data.students.map((student) => (student.parentId === parentDeleteTarget.id ? { ...student, parentId: undefined } : student)),
        },
        { persist: false },
      );
      setSchoolSaveStatus(result.status === "partial" ? "error" : "success");
      setSchoolSaveMessage(
        result.status === "partial"
          ? "Parent supprimé, mais le compte de connexion n'a pas pu être supprimé. Vérifiez le compte concerné."
          : "Parent supprimé avec succès.",
      );
      setParentDeleteOpen(false);
      setParentDeleteId("");
      setParentDeleteConfirmation("");
      setParentDeleteError("");
    } catch (error) {
      setParentDeleteError(userFacingError(error, "Suppression du parent impossible. Veuillez réessayer."));
    } finally {
      setParentDeleteSaving(false);
    }
  }

  async function saveSchool() {
    if (schoolSaving) return;
    setSchoolSaving(true);
    setSchoolSaveStatus("");
    setSchoolSaveMessage("");
    const nextMotto = schoolForm.motto?.trim();
    const existingMotto = school.motto?.trim();
    const desiredSchool = { ...schoolForm, motto: nextMotto || existingMotto || "", schoolOptions: normalizeSchoolOptions(schoolForm.schoolOptions) };
    const logoChange = schoolLogoDraft !== null && schoolLogoDraft !== currentSchoolLogo ? { logoUrl: schoolLogoDraft, updatedBy: user.id } : undefined;
    try {
      const savedSchool = canUseFirestoreData()
        ? await persistSchoolSettings(school, school.schoolOptions, desiredSchool, logoChange)
        : logoChange ? { ...desiredSchool, logoUrl: logoChange.logoUrl } : desiredSchool;
      setSchoolLogoDraft(null);
      const nextSchools = data.schools.map((item) => (item.id === school.id ? savedSchool : item));
      updateData({ schools: nextSchools }, { persist: false });
      setSchoolForm(savedSchool);
      setSchoolSaveStatus("success");
      setSchoolSaveMessage("Paramètres de l'école enregistrés avec succès.");
      setActiveMenuSection(null);
    } catch (error) {
      console.warn("Enregistrement des paramètres école impossible.", error);
      setSchoolSaveStatus("error");
      setSchoolSaveMessage("Impossible d'enregistrer les paramètres de l'école. Veuillez réessayer.");
    } finally {
      setSchoolSaving(false);
    }
  }

  function activateYear(yearId: string) {
    if (yearManagementLocked) return;
    updateData({
      schools: data.schools.map((item) => (item.id === school.id ? { ...item, activeSchoolYearId: yearId } : item)),
      schoolYears: data.schoolYears.map((year) =>
        year.schoolId === school.id ? { ...year, status: year.id === yearId ? "active" : year.status === "active" ? "draft" : year.status } : year,
      ),
    });
    onYearChange(yearId);
    setSchoolForm({ ...schoolForm, activeSchoolYearId: yearId });
  }

  function archiveYear(yearId: string) {
    if (yearManagementLocked) return;
    updateData({ schoolYears: data.schoolYears.map((year) => (year.id === yearId ? { ...year, status: "archived" } : year)) });
  }

  function openYearAction(type: "activate" | "archive", yearId: string) {
    if (yearManagementLocked) return;
    setYearActionConfirmation("");
    setYearActionError("");

    if (type === "archive") {
      const targetYear = years.find((year) => year.id === yearId);
      const activeYearsCount = years.filter((year) => year.status === "active").length;

      if (years.length === 1) {
        setYearActionError("Impossible d’archiver l’unique année scolaire de l’école.");
        return;
      }

      if (targetYear?.status === "active" && activeYearsCount <= 1) {
        setYearActionError("Impossible d’archiver la dernière année scolaire active.");
        return;
      }
    }

    setYearAction({ type, yearId });
  }

  function closeYearAction() {
    setYearAction(null);
    setYearActionConfirmation("");
    setYearActionError("");
  }

  function confirmYearAction() {
    if (!yearAction || yearManagementLocked) return;

    const expectedConfirmation = yearAction.type === "archive" ? "ARCHIVER ÉCOLE" : "ACTIVER ÉCOLE";
    if (!confirmationMatches(yearActionConfirmation, expectedConfirmation)) return;

    if (yearAction.type === "archive") {
      const targetYear = years.find((year) => year.id === yearAction.yearId);
      const activeYearsCount = years.filter((year) => year.status === "active").length;

      if (years.length === 1) {
        setYearActionError("Impossible d’archiver l’unique année scolaire de l’école.");
        return;
      }

      if (targetYear?.status === "active" && activeYearsCount <= 1) {
        setYearActionError("Impossible d’archiver la dernière année scolaire active.");
        return;
      }

      archiveYear(yearAction.yearId);
    } else {
      activateYear(yearAction.yearId);
    }

    closeYearAction();
  }

  function openNewYearForm() {
    if (yearManagementLocked) return;
    const defaults = nextSchoolYearDefaults(years.find((year) => year.status === "active") ?? selectedYear);
    setNewYearForm(defaults);
    setNewYearConfirmation("");
    setNewYearError("");
    setNewYearOpen(true);
  }

  function createNewSchoolYear() {
    if (yearManagementLocked) return;
    setNewYearError("");
    if (!confirmationMatches(newYearConfirmation, "CRÉER UNE NOUVELLE ANNÉE")) {
      setNewYearError("Veuillez saisir exactement CRÉER UNE NOUVELLE ANNÉE pour confirmer.");
      return;
    }
    // Lot 15 : seulement le nom ; les dates en sont calculées ; année en avance, passée ou existante refusée.
    const decision = schoolYearOpeningDecision(newYearForm.name, { existingNames: years.map((year) => year.name) });
    if (!decision.ok) {
      setNewYearError(loadErrorMessage(decision));
      return;
    }

    const newYearId = createId("year");
    const nextUsers = data.users.map((item) => {
      if (item.schoolId !== school.id) return item;
      return {
        ...item,
        activeSchoolYearId: newYearId,
      };
    });
    const nextYear: SchoolYear = {
      id: newYearId,
      schoolId: school.id,
      name: decision.name,
      startsAt: decision.startsAt,
      endsAt: decision.endsAt,
      status: "active",
      currency: school.currency === "CDF" ? "CDF" : "USD",
    };

    updateData({
      schools: data.schools.map((item) => (item.id === school.id ? { ...item, activeSchoolYearId: newYearId } : item)),
      schoolYears: [
        ...data.schoolYears.map((year) =>
          year.schoolId === school.id && year.status === "active" ? { ...year, status: "archived" as const } : year,
        ),
        nextYear,
      ],
      users: nextUsers,
    });
    onYearChange(newYearId);
    setSchoolForm({ ...schoolForm, activeSchoolYearId: newYearId });
    setNewYearOpen(false);
  }

  async function saveSchoolUser() {
    if (advisorNeedsSection) { setCashierError(SECTIONS_REQUIRED_MESSAGE); return; }
    if (studyFunctionMissing) { setCashierError("La fonction est obligatoire pour la Direction des études."); return; }
    if (schoolUserSubmitting) return;
    setCashierError("");
    setCashierSuccess("");
    const normalizedPhone = normalizeProvisioningPhone(cashierPhone);
    const nameProblem = personNameDraftProblem(schoolUserNameDraft);
    if (nameProblem) { setCashierError(nameProblem); return; }
    if (!cashierEmail.trim() || !normalizedPhone) {
      setCashierError("Téléphone et e-mail sont requis.");
      return;
    }
    if (!cashierPassword) return;

    const existingUser = data.users.find((item) => item.email.toLowerCase() === cashierEmail.toLowerCase());
    if (existingUser) {
      setCashierError("Un compte existe deja avec cet e-mail.");
      return;
    }
    setSchoolUserSubmitting(true);
    let provisionedUser: AppUser | undefined;
    try {
      provisionedUser = await provisionSchoolUser({
        role: schoolUserRole,
        schoolId: school.id,
        schoolYearId: selectedYear.id,
        name: cashierName,
        ...personNamePayload(schoolUserNameDraft),
        autoEmail: !schoolUserEmailManuallyEdited,
        email: cashierEmail.trim(),
        password: cashierPassword,
        phone: normalizedPhone,
        section: schoolUserSections[0],
        sectionIds: schoolUserSections,
        ...(schoolUserRole === "study_director" ? { studyFunction: schoolUserStudyFunction } : {}),
      });
    } catch (error) {
      setCashierError(error instanceof Error ? `Création du compte de connexion impossible : ${userFacingError(error, "erreur inconnue")}` : "Création du compte de connexion impossible.");
      return;
    } finally {
      setSchoolUserSubmitting(false);
    }
    // The provisioning API has already created the user and its audit record.
    // A second conditional client create would report ALREADY_EXISTS despite success.
    updateData({ users: [...data.users, provisionedUser] }, { persist: false });
    setSchoolUserNameDraft(emptyPersonName());
    setCashierPhone("");
    setCashierEmail("");
    setCashierPassword("");
    setSchoolUserPasswordManuallyEdited(false);
    setSchoolUserEmailManuallyEdited(false);
    setShowCashierPassword(false);
    setSchoolUserRole("cashier");
    setSchoolUserSections([]);
    setSchoolUserStudyFunction("");
    setCashierSuccess(`Compte ${schoolUserProvisionLabels[schoolUserRole].toLowerCase()} créé avec succès. Adresse de connexion : ${provisionedUser.email}. Il peut maintenant se connecter avec son e-mail et son mot de passe.`);
    window.setTimeout(() => setCreatePersonnelOpen(false), 2000);
  }

  async function saveFee(confirmation = "") {
    if (feeSubmittingRef.current) return;
    setFeeSaveError("");
    let request = feeSaveRequestRef.current;
    if (!request) {
      if (!feeName || feeClassNames.length === 0 || !feeAmount) return;
      const amount = Number(feeAmount);
      let amountMinor: number;
      try { amountMinor = toMoneyMinor(amount); } catch { amountMinor = 0; }
      if (amountMinor <= 0) {
        setFeeSaveError("Le montant du type de frais doit être positif avec deux décimales au maximum.");
        return;
      }
      const selectedClasses = Array.from(new Set(feeClassNames));
      // Lot « Frais jamais baissés » : refus avant la confirmation, mêmes phrases que le serveur.
      // Sans paiement connu, la baisse part au serveur, qui revérifie qu'aucun paiement n'existe.
      const editedFee = editingFee;
      if (editedFee && editingFeePaid && isLowerFeeAmount(editedFee.amount, amount)) { setFeeSaveError(FEE_ONLY_INCREASE_MESSAGE); return; }
      if (editedFee && editingFeePaid && selectedClasses[0] !== (editedFee.classOptionKey ?? editedFee.className)) {
        setFeeSaveError(FEE_PAID_CLASS_MESSAGE);
        return;
      }
      const existingFeeKeys = new Set(data.feeTypes
        .filter((fee) => fee.schoolId === school.id && fee.schoolYearId === selectedYear.id && fee.id !== editingFeeId)
        .map(feeTypeBusinessKey));
      const duplicateTarget = selectedClasses.find((target) => existingFeeKeys.has(feeTypeBusinessKey({
        schoolId: school.id, schoolYearId: selectedYear.id, name: feeName,
        className: feeTargetClassName(target), ...(feeTargetHasOption(target) ? { classOptionKey: target } : {}),
      })));
      if (duplicateTarget) { setFeeSaveError("Ce type de frais existe déjà pour cette classe."); return; }
      if (!editingFeeId && confirmation !== "AJOUTER CE FRAIS") { setFeeAddConfirmation(""); setFeeAddPending(true); return; }
      if (editingFeeId && confirmation !== "MODIFIER CE FRAIS") { setFeeEditConfirmation(""); setFeeEditPending(true); return; }
      request = { schoolYearId: selectedYear.id, requestId: createId("fee-request"),
        ...(editingFeeId ? { editingFeeId } : {}),
        fees: selectedClasses.map((target, index) => ({
          id: editingFeeId && index === 0 ? editingFeeId : createId("fee"),
          name: feeName, className: feeTargetClassName(target), amount,
          ...(feeTargetHasOption(target) ? { classOptionKey: target } : {}),
        })),
      };
      feeSaveRequestRef.current = request;
    }
    feeSubmittingRef.current = true;
    setFeeSubmitting(true);
    try {
      const { fees: feesToSave, audit: feeAuditLog } = await saveFeeTypes(request);
      updateData({
        feeTypes: [...new Map([...data.feeTypes, ...feesToSave].map((item) => [item.id, item])).values()],
        auditLogs: [feeAuditLog, ...data.auditLogs.filter((item) => item.id !== feeAuditLog.id)],
      }, { persist: false });
      feeSaveRequestRef.current = null;
      setFeePendingConfirmation(false);
      setEditingFeeId("");
      setFeeName("");
      setFeeClassNames([]);
      setFeeAmount(null);
      setFeeAddPending(false);
      setFeeAddConfirmation("");
      setFeeEditPending(false);
      setFeeEditConfirmation("");
    } catch (error) {
      const confirmed = error instanceof FeeTypeSaveError && error.confirmed;
      if (confirmed) feeSaveRequestRef.current = null;
      setFeePendingConfirmation(!confirmed);
      setFeeAddPending(false);
      setFeeEditPending(false);
      setFeeSaveError(confirmed && error instanceof Error ? userFacingError(error, "Enregistrement impossible.")
        : "Confirmation serveur indisponible. Ne recréez pas ce frais : vérifiez cette même demande dès que la connexion revient.");
    } finally {
      feeSubmittingRef.current = false;
      setFeeSubmitting(false);
    }
  }

  function editFee(fee: FeeType) {
    if (feePendingConfirmation || newFeePending || newFeeSaving) return;
    setFeeEditPending(false);
    setFeeEditConfirmation("");
    setFeeAddPending(false);
    setFeeAddConfirmation("");
    setEditingFeeId(fee.id);
    setFeeName(fee.name);
    const feeTarget = fee.classOptionKey ?? fee.className;
    setFeeClassNames(feeTarget ? [feeTarget] : []);
    setFeeAmount(String(fee.amount));
    setShowNewFeeForm(false);
    setNewFeeError("");
    setFeeSaveError("");
    window.requestAnimationFrame(() => {
      feeEditorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      feeNameSelectRef.current?.focus({ preventScroll: true });
    });
  }

  function toggleFeeClass(className: string) {
    setFeeClassNames((current) =>
      current.includes(className) ? current.filter((item) => item !== className) : [...current, className],
    );
  }

  function deleteFee(fee: FeeType) {
    setFeeDeleteTarget(fee);
    setFeeDeleteConfirmation("");
  }

  function closeFeeDeleteDialog() {
    if (feeDeleteSaving) return;
    setFeeDeleteTarget(null);
    setFeeDeleteConfirmation("");
  }

  function cancelFeeEdit() {
    if (feeSubmittingRef.current || newFeeSavingRef.current || newFeeRequestRef.current) return;
    setEditingFeeId("");
    setFeeName("");
    setFeeClassNames([]);
    setFeeAmount(null);
    setFeeSaveError("");
    setFeeEditPending(false);
    setFeeEditConfirmation("");
    setFeeAddPending(false);
    setFeeAddConfirmation("");
    setShowNewFeeForm(false);
    setNewFeeName("");
    setNewFeeError("");
  }

  async function confirmDeleteFee() {
    if (!feeDeleteTarget || feeDeleteConfirmation !== "SUPPRIMER LE FRAIS") return;
    const fee = feeDeleteTarget;
    if (data.payments.some((payment) => payment.feeTypeId === fee.id)) {
      setFeeSaveError("Ce type de frais ne peut pas être supprimé car des paiements historiques y sont liés.");
      closeFeeDeleteDialog();
      return;
    }
    setFeeDeleteSaving(true);
    setFeeSaveError("");
    try {
      // Le serveur refuse un frais déjà payé et écrit lui-même le journal d'audit.
      const { audit: feeAuditLog } = await deleteFeeType(user, fee);
      updateData({
        feeTypes: data.feeTypes.filter((item) => item.id !== fee.id),
        auditLogs: [feeAuditLog, ...data.auditLogs],
      }, { persist: false });
      setFeeDeleteTarget(null);
      setFeeDeleteConfirmation("");
    } catch (error) {
      setFeeSaveError(userFacingError(error, "Suppression du type de frais impossible."));
    } finally {
      setFeeDeleteSaving(false);
    }
  }

  async function addFeeKind() {
    if (newFeeSavingRef.current || !canAdmin) return;
    const trimmed = newFeeName.trim();
    if (!trimmed) return;
    const normalized = trimmed.toLowerCase();
    const feeKindExists = [...yearData.feeTypes.map((fee) => fee.name), ...persistedCustomFeeKindChoices, ...customFeeKindChoices]
      .some((kind) => kind.trim().toLowerCase() === normalized);
    if (feeKindExists && !newFeeRequestRef.current) {
      setNewFeeError("Ce type de frais existe déjà.");
      return;
    }
    const request = newFeeRequestRef.current ?? { schoolYearId: selectedYear.id, requestId: createId("fee-kind-request"), name: trimmed };
    newFeeRequestRef.current = request;
    newFeeSavingRef.current = true;
    setNewFeeSaving(true);
    setNewFeeError("");
    try {
      const result = await persistFeeKind(request);
      updateData({ schoolYears: data.schoolYears.map(year => year.id === request.schoolYearId ? { ...year, customFeeKindChoices: result.customFeeKindChoices } : year) }, { persist: false });
      setCustomFeeKindChoices(result.customFeeKindChoices);
      setFeeName(result.name);
      newFeeRequestRef.current = null;
      setNewFeePending(false);
      setNewFeeName("");
      setShowNewFeeForm(false);
    } catch (error) {
      const confirmed = error instanceof FeeTypeSaveError && error.confirmed;
      if (confirmed) newFeeRequestRef.current = null;
      setNewFeePending(!confirmed);
      setNewFeeError(confirmed && error instanceof Error ? userFacingError(error, "Enregistrement impossible.") : "Confirmation serveur indisponible. Vérifiez cette même demande : ne recréez pas le libellé.");
    } finally {
      newFeeSavingRef.current = false;
      setNewFeeSaving(false);
    }
  }

  function closeSchoolSectionConfirmation() {
    setSchoolSectionPending(null);
    setSchoolSectionConfirmation("");
    setSchoolSectionError("");
  }

  function requestSchoolSectionChange(level: string) {
    if (!canAdmin || schoolSectionSavingRef.current || schoolSaving) return;
    const wasChecked = schoolFormEducationLevels.includes(level);
    setSchoolSectionPending({ level, wasChecked, action: wasChecked ? "uncheck" : "check" });
    setSchoolSectionConfirmation("");
    setSchoolSectionError("");
  }

  async function confirmSchoolSectionChange() {
    const pending = schoolSectionPending;
    if (!canAdmin || !pending || schoolSectionSavingRef.current || !isSchoolSectionConfirmation(pending.action, schoolSectionConfirmation)) return;
    schoolSectionSavingRef.current = true;
    setSchoolSectionSaving(true);
    setSchoolSectionError("");
    try {
      const savedSchool = canUseFirestoreData()
        ? await persistSchoolEducationLevel(school.id, pending.level, pending.wasChecked)
        : (() => {
            const educationLevels = toggleSchoolEducationLevel(schoolFormEducationLevels, pending.level);
            return { ...school, educationLevels, schoolType: educationLevels.length === 1 ? educationLevels[0] as School["schoolType"] : "Mixte" as const };
          })();
      updateData({ schools: data.schools.map((item) => item.id === school.id ? savedSchool : item) }, { persist: false });
      setSchoolForm((current) => ({ ...current, educationLevels: savedSchool.educationLevels, schoolType: savedSchool.schoolType }));
      closeSchoolSectionConfirmation();
      setSchoolSaveStatus("success");
      setSchoolSaveMessage(`Section « ${pending.level} » ${pending.action === "check" ? "cochée" : "décochée"} avec succès.`);
    } catch (error) {
      setSchoolSectionError(userFacingError(error, "Impossible de modifier cette section. Veuillez réessayer."));
    } finally {
      schoolSectionSavingRef.current = false;
      setSchoolSectionSaving(false);
    }
  }

  async function addSchoolFormOption() {
    if (schoolOptionAdding || !schoolOptionAddPending || !isSchoolOptionAddConfirmation(schoolOptionAddConfirmation)) return;
    const trimmed = canonicalSchoolOption(schoolOptionDraft);
    if (!trimmed) return;
    setSchoolOptionAdding(true);
    setSchoolSaveStatus("");
    setSchoolSaveMessage("");
    try {
      const persisted = canUseFirestoreData()
        ? await persistSchoolOption(school.id, trimmed)
        : { option: trimmed, schoolOptions: normalizeSchoolOptions([...normalizeSchoolOptions(schoolForm.schoolOptions), trimmed]) };
      const savedSchool = { ...schoolForm, schoolOptions: persisted.schoolOptions };
      updateData({ schools: data.schools.map((item) => (item.id === school.id ? { ...item, schoolOptions: persisted.schoolOptions } : item)) }, { persist: false });
      setSchoolForm(savedSchool);
      setSchoolOptionDraft("");
      setSchoolOptionAddPending(false);
      setSchoolOptionAddConfirmation("");
      setSchoolSaveStatus("success");
      setSchoolSaveMessage(`Option « ${persisted.option} » enregistrée dans l'école.`);
    } catch (error) {
      setSchoolSaveStatus("error");
      setSchoolSaveMessage(userFacingError(error, "Impossible d'enregistrer cette option scolaire."));
    } finally {
      setSchoolOptionAdding(false);
    }
  }

  function requestSchoolOptionRemoval(option: string) {
    setSchoolOptionDeleteTarget(option);
    setSchoolOptionDeleteConfirmation("");
    setSchoolOptionDeleteError("");
  }

  function closeSchoolOptionRemoval() {
    setSchoolOptionDeleteTarget(null);
    setSchoolOptionDeleteConfirmation("");
    setSchoolOptionDeleteError("");
  }

  async function confirmSchoolOptionRemoval() {
    const option = schoolOptionDeleteTarget;
    if (!option || !isSchoolOptionDeleteConfirmation(schoolOptionDeleteConfirmation)) return;
    const optionKey = canonicalSchoolOption(option).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
    // Même message à l'écran et au serveur ; un élève archivé ne bloque pas.
    if (data.students.some((student) => !isArchivedStudent(student) && canonicalSchoolOption(student.option ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr") === optionKey)) {
      setSchoolOptionDeleteError("Cette option est encore utilisée par des élèves. Placez d'abord ses élèves dans une autre classe.");
      return;
    }
    setSchoolOptionDeleting(true);
    setSchoolOptionDeleteError("");
    try {
      // Retrait par le serveur seulement : la règle de la base refuse le retrait par écriture directe.
      const desiredSchool = { ...schoolForm, schoolOptions: normalizeSchoolOptions(schoolForm.schoolOptions).filter((item) => item !== option) };
      const savedSchool = canUseFirestoreData()
        ? { ...school, schoolOptions: (await requestSchoolOptionDeletion({ schoolId: school.id, option, confirmation: schoolOptionDeleteConfirmation })).schoolOptions }
        : desiredSchool;
      updateData({ schools: data.schools.map((item) => (item.id === school.id ? savedSchool : item)) }, { persist: false });
      setSchoolForm(savedSchool);
      closeSchoolOptionRemoval();
      setSchoolSaveStatus("success");
      setSchoolSaveMessage("Option supprimée de l'école.");
    } catch (error) {
      setSchoolOptionDeleteError(userFacingError(error, "Suppression de l'option impossible."));
    } finally {
      setSchoolOptionDeleting(false);
    }
  }

  function renderMenuSectionForm(sectionId: MenuSection) {
    // 15/12/2026 (décision de Pacifique) : l'Administrateur lit, télécharge le PDF et supprime ; année archivée : lecture et PDF.
    if (sectionId === "orientationNotes" && canReadAdmin) return <OrientationNotesContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: selectedYear.id }} canWrite={false} canDelete readOnlyYear={isArchivedContext} pdf={{ school, year: selectedYear }} />;
    if (sectionId === "classVisits" && canReadAdmin) return <ClassVisitsContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: selectedYear.id }} canWrite={false} canDelete readOnlyYear={isArchivedContext} pdf={{ school, year: selectedYear }} />;
    if (sectionId === "socialSupport" && canViewSocialSupport) return <SocialSupportDrawer user={user} school={school} years={years} data={data} readOnly={isArchivedContext} />;
    // Lot 2 présence (maquette P2b validée par Pacifique) : enseignants et personnel, avec le Secrétaire.
    // 22/12/2026 : onglet « Préparer le terminal » (Administrateur seulement ici ; le Secrétaire l'a dans son menu).
    if (sectionId === "biometrics" && canReadAdmin) return <PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={{ schoolId: school.id, schoolYearId: selectedYear.id, schoolName: school.name, students: yearData.students }} />;
    // Lot 2 présence (maquette P3) : fiche de présence de TOUT le personnel de l'école.
    if (sectionId === "staffAttendance" && canReadAdmin) return <StaffAttendanceSheet school={school} />;
    // 25/12/2026 (maquette acceptée par Pacifique) : réglé par l'Administrateur seulement.
    if (sectionId === "staffSchedule" && canReadAdmin) return <StaffSchedulePage schoolId={school.id} />;
    if (sectionId === "school") {
      return (
        <div className="grid min-w-0 gap-4">
          <ImageUploadField label="Logo de l'école" value={schoolLogoDraft ?? currentSchoolLogo} onChange={(value) => setSchoolLogoDraft(value)} maxWidth={600} maxBytes={200 * 1024} disabled={!canAdmin} />
          <Field label="Nom de l'école" value={schoolForm.name} onChange={(value) => setSchoolForm({ ...schoolForm, name: value })} disabled={!canAdmin} />
          <Field label="Devise" value={schoolForm.motto ?? ""} onChange={(value) => setSchoolForm({ ...schoolForm, motto: value })} disabled={!canAdmin} />
          <Field label="Adresse" value={schoolForm.address} onChange={(value) => setSchoolForm({ ...schoolForm, address: value })} disabled={!canAdmin} />
          <Field label="Téléphone" value={schoolForm.phone} onChange={(value) => setSchoolForm({ ...schoolForm, phone: value })} disabled={!canAdmin} />
          <Field label="E-mail" value={schoolForm.email} onChange={(value) => setSchoolForm({ ...schoolForm, email: value })} disabled={!canAdmin} />
          <fieldset className="grid gap-2 rounded border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold text-slate-700">Sections actuelles de l'école</legend>
            <div className="flex flex-wrap gap-2">
              {schoolEducationLevelChoices.map((level) => (
                <label key={level} className="inline-flex items-center gap-2 rounded bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={schoolFormEducationLevels.includes(level)}
                    onChange={() => requestSchoolSectionChange(level)}
                    disabled={!canAdmin || schoolSectionSaving || schoolSaving || (schoolFormEducationLevels.length === 1 && schoolFormEducationLevels.includes(level))}
                    className="h-4 w-4 accent-ink disabled:opacity-50"
                  />
                  {level}
                </label>
              ))}
            </div>
            {schoolSectionPending && (
              <div role="group" aria-labelledby="school-section-confirmation-title" className="grid min-w-0 max-w-full gap-3 rounded border border-amber-200 bg-amber-50 p-3">
                <p id="school-section-confirmation-title" className="break-words text-sm font-semibold text-amber-950">
                  Pour {schoolSectionPending.action === "check" ? "cocher" : "décocher"} la section «&nbsp;{schoolSectionPending.level}&nbsp;», saisissez exactement&nbsp;: {SCHOOL_SECTION_CONFIRMATIONS[schoolSectionPending.action]}
                </p>
                <input aria-label="Phrase de confirmation de la section" value={schoolSectionConfirmation} onChange={(event) => setSchoolSectionConfirmation(event.target.value)} className="input min-w-0 w-full max-w-full" autoComplete="off" disabled={schoolSectionSaving} />
                <ErrorNotice error={schoolSectionError} onRetry={() => void confirmSchoolSectionChange()} />
                <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
                  <button type="button" className="secondary-button min-w-0 w-full justify-center" onClick={closeSchoolSectionConfirmation} disabled={schoolSectionSaving}>Annuler</button>
                  <button type="button" className="primary-button min-w-0 w-full justify-center disabled:cursor-not-allowed disabled:opacity-60" onClick={() => void confirmSchoolSectionChange()} disabled={!isSchoolSectionConfirmation(schoolSectionPending.action, schoolSectionConfirmation) || schoolSectionSaving}>
                    <ButtonLoading busy={schoolSectionSaving} label="Enregistrement des sections…" shortLabel="Enregistrement…">{"Confirmer"}</ButtonLoading>
                  </button>
                </ButtonBar>
              </div>
            )}
          </fieldset>
          <fieldset className="grid gap-2 rounded border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold text-slate-700">Options actuelles de l'école</legend>
            <div className="flex flex-wrap gap-2">
              {schoolFormOptions.length === 0 && <p className="text-sm text-slate-500">Aucune option configurée.</p>}
              {schoolFormOptions.map((option) => (
                <Fragment key={option}>
                  <span className="inline-flex min-w-0 items-center gap-2 rounded bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                    <span className="min-w-0 break-words">{schoolOptionDisplayName(school, option)}</span>
                    {canAdmin && (
                      <button onClick={() => requestSchoolOptionRemoval(option)} type="button" className="shrink-0 text-red-600 hover:text-red-700" aria-label={`Retirer l'option ${option}`}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                  {schoolOptionDeleteTarget === option && (
                    <div role="dialog" aria-modal="true" aria-labelledby={`school-option-delete-title-${option}`} className="basis-full grid min-w-0 gap-3 rounded border border-red-200 bg-red-50 p-4">
                      <div className="min-w-0">
                        <h3 id={`school-option-delete-title-${option}`} className="break-words font-bold text-red-900">Supprimer l’option {schoolOptionDeleteTarget}</h3>
                        <p className="mt-1 break-words text-sm text-red-800">Cette action supprimera cette option de l’école. Pour confirmer, saisissez exactement&nbsp;: {SCHOOL_OPTION_DELETE_CONFIRMATION}</p>
                      </div>
                      <input aria-label="Confirmation de suppression de l’option" value={schoolOptionDeleteConfirmation} onChange={(event) => setSchoolOptionDeleteConfirmation(event.target.value)} className="input min-w-0 w-full" autoComplete="off" />
                      <ErrorNotice error={schoolOptionDeleteError} onRetry={() => void confirmSchoolOptionRemoval()} retryOnlyIfUseful />
                      <ButtonBar className="grid w-full grid-cols-2 gap-2">
                        <button type="button" className="secondary-button min-w-0 w-full justify-center" onClick={closeSchoolOptionRemoval} disabled={schoolOptionDeleting}>Annuler</button>
                        <button type="button" className="primary-button min-w-0 w-full justify-center disabled:cursor-not-allowed disabled:opacity-60" onClick={() => void confirmSchoolOptionRemoval()} disabled={!isSchoolOptionDeleteConfirmation(schoolOptionDeleteConfirmation) || schoolOptionDeleting}>Supprimer</button>
                      </ButtonBar>
                    </div>
                  )}
                </Fragment>
              ))}
            </div>
            {canAdmin && (
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <input value={schoolOptionDraft} onChange={(event) => { setSchoolOptionDraft(event.target.value); setSchoolOptionAddPending(false); setSchoolOptionAddConfirmation(""); }} className="input" placeholder="Nouvelle option" />
                <button onClick={() => { if (canonicalSchoolOption(schoolOptionDraft)) { setSchoolOptionAddPending(true); setSchoolOptionAddConfirmation(""); } }} type="button" className="secondary-button justify-center" disabled={schoolOptionAdding}>
                  <Plus className="h-4 w-4" /> Ajouter
                </button>
                {schoolOptionAddPending && <div role="group" aria-label="Confirmer l'ajout de l'option scolaire" className="grid min-w-0 gap-2 rounded border border-amber-200 bg-amber-50 p-3 sm:col-span-2">
                  <p className="text-sm font-semibold text-amber-900">Pour ajouter «&nbsp;{canonicalSchoolOption(schoolOptionDraft)}&nbsp;», saisissez exactement : {SCHOOL_OPTION_ADD_CONFIRMATION}</p>
                  <input aria-label="Phrase de confirmation de l'ajout de l'option" value={schoolOptionAddConfirmation} onChange={(event) => setSchoolOptionAddConfirmation(event.target.value)} className="input min-w-0 w-full" autoComplete="off" disabled={schoolOptionAdding} />
                  <ButtonBar className="grid grid-cols-2 gap-2">
                    <button type="button" className="secondary-button justify-center" onClick={() => { setSchoolOptionAddPending(false); setSchoolOptionAddConfirmation(""); }} disabled={schoolOptionAdding}>Annuler</button>
                    <button type="button" className="primary-button justify-center" onClick={() => void addSchoolFormOption()} disabled={schoolOptionAdding || !isSchoolOptionAddConfirmation(schoolOptionAddConfirmation)}>Confirmer l'ajout</button>
                  </ButtonBar>
                </div>}
              </div>
            )}
            <p className="text-xs font-medium text-slate-500">Les options configurées ici alimentent les élèves, filtres et listes de l'école.</p>
          </fieldset>
          <p className="rounded bg-slate-50 p-3 text-sm font-semibold text-slate-600">Année scolaire : {selectedYear.name}</p>
          {schoolSaveStatus === "error" && <Notice tone="error">{schoolSaveMessage}</Notice>}
          {canAdmin && (
            <button onClick={saveSchool} disabled={schoolSaving || schoolSectionSaving || Boolean(schoolSectionPending)} className="primary-button disabled:cursor-not-allowed disabled:opacity-60" type="button">
              <Settings className="h-4 w-4" />
              <ButtonLoading busy={schoolSaving} label="Enregistrement de l'école…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading>
            </button>
          )}
        </div>
      );
    }

    if (sectionId === "years") {
      return (
        <div className="grid min-w-0 gap-4">
          {yearManagementLocked && (
            <Notice tone="info">
              La gestion des années scolaires est assurée par votre Coordination. La consultation reste disponible.
            </Notice>
          )}
          {isArchivedContext && (
            <Notice tone="wait">
              Vous consultez une année scolaire archivée en lecture seule. Revenez à l'année active pour créer ou modifier des données.
            </Notice>
          )}
          {canManageYears && (
            <div className="flex justify-end">
              <button onClick={openNewYearForm} type="button" className="primary-button shadow-sm">
                <Plus className="h-4 w-4" /> Nouvelle année
              </button>
            </div>
          )}
          {yearActionError && !yearAction && <ErrorNotice error={yearActionError} />}
          {newYearOpen && canManageYears && (
            <div className="grid min-w-0 gap-3 rounded border border-amber-200 bg-amber-50 p-4">
              <div className="min-w-0">
                <p className="font-bold text-ink">Créer une nouvelle année scolaire</p>
                <p className="mt-1 text-sm text-amber-800">
                  Cette opération crée une nouvelle année scolaire active et archive automatiquement l'année active précédente. Les données historiques restent consultables dans leur dossier d'archives.
                </p>
              </div>
              <ErrorNotice error={newYearError} onRetry={() => void createNewSchoolYear()} />
              <Field label="Nom de la nouvelle année" value={newYearForm.name} onChange={(value) => setNewYearForm({ ...newYearForm, name: value })} />
              <p className="text-xs text-slate-500">Seulement le nom, par exemple 2026-2027. L'année suivante peut être ouverte à partir du 1er juillet.</p>
              <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
                Confirmation obligatoire
                <input value={newYearConfirmation} onChange={(event) => setNewYearConfirmation(event.target.value)} className="input" placeholder="CRÉER UNE NOUVELLE ANNÉE" />
              </label>
              <ButtonBar className="flex flex-wrap gap-2">
                <button onClick={createNewSchoolYear} type="button" className="primary-button">
                  <CheckCircle2 className="h-4 w-4" /> Créer l'année
                </button>
                <button onClick={() => setNewYearOpen(false)} type="button" className="secondary-button">
                  Annuler
                </button>
              </ButtonBar>
            </div>
          )}
          <div className="space-y-2">
            {years.map((year) => (
              <div key={year.id} className={`flex min-w-0 flex-col gap-2 rounded border p-3 sm:flex-row sm:items-center sm:justify-between ${year.id === selectedYear.id ? "border-blue-200 bg-blue-50" : "border-slate-100 bg-white"}`}>
                <button onClick={() => onYearChange(year.id)} className="min-w-0 text-left" type="button">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">{year.name}</p>
                    {year.id === selectedYear.id && <span className="rounded bg-blue-100 px-2 py-1 text-xs font-semibold text-blue-700">Contexte actuel</span>}
                    <p className={`rounded px-2 py-1 text-xs font-semibold ${year.status === "active" ? "bg-mint/10 text-mint" : "bg-slate-100 text-slate-500"}`}>{schoolYearStatusLabel(year.status)}</p>
                  </div>
                  <p className="text-xs text-slate-500">{historyDay(year.startsAt)} au {historyDay(year.endsAt)}</p>
                </button>
                {canManageYears && (
                  <ButtonBar className="flex flex-wrap gap-2">
                    <button onClick={() => openYearAction("activate", year.id)} className="rounded bg-mint px-3 py-2 text-xs font-semibold text-white" type="button">Activer</button>
                    {year.status !== "archived" && <button onClick={() => openYearAction("archive", year.id)} className="rounded bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700" type="button">Archiver</button>}
                  </ButtonBar>
                )}
              </div>
            ))}
          </div>
          {yearAction && (
            <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
              <div className="min-w-0">
                <p className="font-bold text-ink">{yearAction.type === "archive" ? "Confirmer l'archivage" : "Confirmer l'activation"}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {yearAction.type === "archive"
                    ? "Cette action archive l'année scolaire sélectionnée. Les données restent conservées et consultables."
                    : "Cette action définit l'année scolaire sélectionnée comme année active de l'école."}
                </p>
              </div>
              <ErrorNotice error={yearActionError} />
              <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
                Confirmation obligatoire
                <input
                  value={yearActionConfirmation}
                  onChange={(event) => setYearActionConfirmation(event.target.value)}
                  className="input"
                  placeholder={yearAction.type === "archive" ? "ARCHIVER ÉCOLE" : "ACTIVER ÉCOLE"}
                />
              </label>
              <ButtonBar className="flex flex-wrap gap-2">
                <button
                  onClick={confirmYearAction}
                  disabled={!confirmationMatches(yearActionConfirmation, (yearAction.type === "archive" ? "ARCHIVER ÉCOLE" : "ACTIVER ÉCOLE"))}
                  className="primary-button disabled:cursor-not-allowed disabled:opacity-50"
                  type="button"
                >
                  <CheckCircle2 className="h-4 w-4" /> Confirmer
                </button>
                <button onClick={closeYearAction} type="button" className="secondary-button">
                  Annuler
                </button>
              </ButtonBar>
            </div>
          )}
        </div>
      );
    }

    if (sectionId === "personnel" && canReadAdmin) {
      return <PersonnelDrawerContent user={user} school={school} readOnly={isArchivedContext} onCreatePersonnel={canAdmin ? () => { clearMenuMessages(); setCreatePersonnelOpen(true); } : undefined} />;
    }

    if (sectionId === "accounts" && canAdmin) {
      return (
        <div className="grid min-w-0 gap-4">
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">Type de personnel
            <select className="input" value={personnelCreationKind} onChange={(event) => setPersonnelCreationKind(event.target.value as "account" | "service")}>
              <option value="account">Personnel avec compte Acadéa</option>
              <option value="service">Autre personnel (sans compte)</option>
            </select>
          </label>
          {personnelCreationKind === "service" ? <ServicePersonnelForm schoolId={school.id} /> : <>
          <ErrorNotice error={cashierError} onRetry={() => void saveSchoolUser()} />
          {schoolUserRole === "teacher" && teacherAccountsError && <ErrorNotice error={teacherAccountsError} />}
          {cashierSuccess && <Notice tone="info" role="status" aria-live="polite">{cashierSuccess}</Notice>}
          <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            Type d'utilisateur
            <select value={schoolUserRole} onChange={(event) => { setSchoolUserRole(event.target.value as SchoolUserProvisionRole); setSchoolUserEmailManuallyEdited(false); }} className="input">
              <option value="cashier">Caissier</option>
              <option value="discipline_director">Directeur de discipline</option>
              <option value="study_director">Direction des études</option>
              <option value="secretary">Secrétaire</option>
              <option value="teacher">Enseignant</option>
              <option value="pedagogical_advisor">Conseiller pédagogique</option>
              <option value="orientation_advisor">Conseiller d'orientation</option>
            </select>
          </label>
          {schoolUserRole === "study_director" && <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
            Fonction *
            <select aria-label="Fonction" value={schoolUserStudyFunction} onChange={(event) => setSchoolUserStudyFunction(event.target.value as StudyFunction | "")} className="input">
              <option value="">Choisir la fonction</option>
              {Object.entries(STUDY_FUNCTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>}
          <MultiSelectDropdown label="Sections" required={isSectionRole(schoolUserRole)} options={schoolSectionChoices.map((section) => ({ value: section, label: schoolSectionLabels[section] }))} values={schoolUserSections} onChange={(values) => setSchoolUserSections(values as SchoolSection[])} placeholder={schoolSectionChoices.length ? "Non renseignée" : "Aucune section disponible"} />
          <PersonNameFields value={schoolUserNameDraft} onChange={setSchoolUserNameDraft} />
          <Field label="Téléphone" value={cashierPhone} onChange={(value) => {
            setCashierPhone(value);
            setCashierPassword(temporaryPasswordAfterPhoneChange({ nextPhone: value, currentPassword: cashierPassword, manuallyEdited: schoolUserPasswordManuallyEdited }));
          }} />
          <Field label="E-mail" value={cashierEmail} onChange={(value) => { setCashierEmail(value); setSchoolUserEmailManuallyEdited(true); }} />
          <PasswordField
            label="Mot de passe temporaire"
            value={cashierPassword}
            onChange={(value) => { setCashierPassword(value); setSchoolUserPasswordManuallyEdited(true); }}
            visible={showCashierPassword}
            onToggle={() => setShowCashierPassword(!showCashierPassword)}
          />
          {studyFunctionMissing && <Notice tone="wait" data-testid="study-function-missing">À compléter : Fonction</Notice>}
          <button onClick={saveSchoolUser} disabled={schoolUserSubmitting || advisorNeedsSection || studyFunctionMissing || (schoolUserRole === "teacher" && !teacherAccountsLoaded) || Boolean(personNameDraftProblem(schoolUserNameDraft)) || !cashierEmail.trim() || !cashierPhone.trim() || !cashierPassword} className="primary-button disabled:opacity-50" type="button">
            <UserRound className="h-4 w-4" /> <ButtonLoading busy={schoolUserSubmitting} label="Création du personnel…" shortLabel="Création…">{"Créer le personnel"}</ButtonLoading>
          </button>
          </>}
        </div>
      );
    }

    if (sectionId === "fees" && canReadAdmin) {
      const feeRow = (fee: FeeType) => (
        <div key={fee.id} data-fee-id={fee.id} className="flex min-w-0 flex-col gap-3 rounded bg-slate-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0 break-words font-semibold text-ink">{fee.name} - {formatFeeTargetLabel(fee)}</span>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            <strong className="whitespace-nowrap">{formatCurrencyMoney(fee.amount, feeCurrency)}</strong>
            <FeeArrearsTag fee={fee} />
            <ButtonBar phoneOnly className="basis-full">
            <button onClick={() => editFee(fee)} disabled={newFeePending || newFeeSaving} type="button" className="whitespace-nowrap rounded bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">Modifier</button>
            <button onClick={() => deleteFee(fee)} disabled={newFeePending || newFeeSaving} type="button" className="whitespace-nowrap rounded bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">Supprimer</button>
            </ButtonBar>
          </div>
        </div>
      );
      return (
        <fieldset disabled={!canAdmin} className="grid min-w-0 gap-4">
          <ErrorNotice error={feeSaveError} />
          {feePendingConfirmation && <Notice tone="wait" role="status">Confirmation en attente. Le bouton ci-dessous vérifie la même demande, sans créer un nouveau frais.</Notice>}
          <div ref={feeEditorRef} className="grid min-w-0 scroll-mt-4 gap-2" data-testid="fee-editor">
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">Frais
            <select
              ref={feeNameSelectRef}
              aria-label="Frais"
              value={feeName}
              disabled={feePendingConfirmation}
              onChange={(event) => {
                if (event.target.value === "__add_fee__") {
                  setShowNewFeeForm(true);
                  return;
                }
                setFeeName(event.target.value);
              }}
              className="input"
            >
              <option value="">Sélectionnez un frais</option>
              {feeKindChoices.map((kind) => (
                <option key={kind} value={kind}>{kind}</option>
              ))}
              <option value="__add_fee__">Ajouter un frais</option>
            </select>
            </label>
            <fieldset className="max-h-40 min-w-0 overflow-y-auto rounded border border-slate-200 bg-white p-2 text-sm text-slate-700 scrollbar-thin">
              <legend className="mb-1 px-1 text-xs font-semibold text-slate-500">Classes concernées</legend>
              <div className="grid gap-1">
                {feeClassChoices.map((choice) => (
                  <label key={choice.value} className="flex min-w-0 items-center gap-2 rounded px-2 py-1 hover:bg-slate-50">
                    <input type="checkbox" checked={feeClassNames.includes(choice.value)} onChange={() => toggleFeeClass(choice.value)} disabled={feePendingConfirmation} className="h-4 w-4 shrink-0 accent-[#1E3A8A]" />
                    <span className="min-w-0 break-words">{choice.label}</span>
                  </label>
                ))}
                {feeClassChoices.length === 0 && (
                  <p className="rounded bg-slate-50 p-2 text-xs text-slate-500">Aucune classe n'est disponible pour cette école.</p>
                )}
              </div>
            </fieldset>
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
              Montant ({feeCurrencySymbol})
              <span className="relative min-w-0">
              <MoneyInput value={feeAmount} onChange={setFeeAmount} disabled={feePendingConfirmation} className="input min-w-0 w-full pr-12" ariaLabel={`Montant (${feeCurrencySymbol})`} />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-semibold text-slate-500" aria-hidden="true">{feeCurrencySymbol}</span>
              </span>
              {editingFee && <span className="text-xs font-normal text-slate-500" data-testid="fee-current-amount">Montant actuel : {formatCurrencyMoney(editingFee.amount, feeCurrency)}{editingFeePaid ? " ; frais déjà payé : il peut seulement être augmenté." : " ; dès le premier paiement reçu, il pourra seulement être augmenté."}</span>}
            </label>
            <FeeArrearsCarrySwitch fee={editingFee} feeLabel={editingFee ? `${editingFee.name} - ${formatFeeTargetLabel(editingFee)}` : ""} schoolYearId={selectedYear.id} canEdit={canAdmin && !feePendingConfirmation}
              onChanged={(feeTypeId, carryArrears) => updateData({ feeTypes: data.feeTypes.map((item) => item.id === feeTypeId ? { ...item, carryArrears } : item) }, { persist: false })} />
            <ButtonBar className={editingFeeId ? "grid min-w-0 grid-cols-2 gap-2" : "grid min-w-0"} data-testid="fee-editor-actions">
              {editingFeeId && <button onClick={cancelFeeEdit} disabled={feeSubmitting || feePendingConfirmation} className="secondary-button w-full min-w-0 justify-center disabled:opacity-50" type="button">Annuler</button>}
              <button onClick={() => void saveFee()} disabled={(feeClassNames.length === 0 && !feePendingConfirmation) || feeSubmitting} className="primary-button w-full min-w-0 justify-center disabled:opacity-50" type="button"><ButtonLoading busy={feeSubmitting} label="Enregistrement du frais…" shortLabel="Enregistrement…">{feePendingConfirmation ? "Vérifier l'enregistrement" : "Enregistrer"}</ButtonLoading></button>
            </ButtonBar>
          </div>
          {showNewFeeForm && (
            <div ref={newFeeFormRef} className="rounded border border-slate-100 bg-slate-50 p-3">
              <p className="mb-2 text-sm font-semibold text-ink">Nouveau frais</p>
              <ErrorNotice error={newFeeError} onRetry={() => void addFeeKind()} />
              <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <input
                  value={newFeeName}
                  disabled={newFeeSaving || newFeePending}
                  maxLength={120}
                  onChange={(event) => {
                    setNewFeeName(event.target.value);
                    setNewFeeError("");
                  }}
                  className="input"
                  placeholder="Nom du frais"
                />
                <button onClick={() => void addFeeKind()} disabled={newFeeSaving || !newFeeName.trim()} type="button" className="primary-button w-full justify-center sm:w-auto disabled:opacity-50">
                  <Plus className="h-4 w-4" /> <ButtonLoading busy={newFeeSaving} label="Ajout du frais…" shortLabel="Ajout…">{newFeePending ? "Vérifier l'ajout" : "Ajouter le frais"}</ButtonLoading>
                </button>
              </ButtonBar>
            </div>
          )}
          <div className="min-w-0 space-y-4" data-testid="fee-groups">
            {feeGroups.groups.length === 0 && feeGroups.legacy.length === 0 && (
              <p className="rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Aucun type de frais n'a encore été ajouté pour cet établissement.</p>
            )}
            {feeGroups.groups.map((group) => <section key={group.section} className="min-w-0 space-y-3">
              <h3 className="font-bold text-ink">{schoolSectionLabels[group.section]}</h3>
              {group.classes.map((parent) => <section key={parent.name} className="min-w-0 space-y-2">
                <h4 className="text-sm font-semibold text-slate-600">{parent.name}</h4>
                {parent.fees.map(feeRow)}
              </section>)}
            </section>)}
            {feeGroups.legacy.length > 0 && <section className="min-w-0 space-y-2"><h3 className="font-bold text-ink">Toutes les classes / références historiques</h3>{feeGroups.legacy.map(feeRow)}</section>}
          </div>
          {feeEditPending && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="fee-edit-title">
              <section className="w-full max-w-md rounded border border-slate-200 bg-white p-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <h2 id="fee-edit-title" className="break-words text-lg font-bold text-ink">Modifier le type de frais</h2>
                  <button onClick={askCloseFeeEdit} disabled={feeSubmitting} type="button" className="rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50" aria-label="Annuler la confirmation de modification du frais"><X className="h-4 w-4" /></button>
                </div>
                <div className="mt-4 grid gap-3">
                  <Notice tone="wait">Pour confirmer la modification, saisissez exactement : MODIFIER CE FRAIS</Notice>
                  <label className="grid gap-1 text-sm font-semibold text-slate-700">Phrase de confirmation<input value={feeEditConfirmation} onChange={(event) => setFeeEditConfirmation(event.target.value)} className="input" placeholder="MODIFIER CE FRAIS" /></label>
                  {feeEditConfirmation && feeEditConfirmation !== "MODIFIER CE FRAIS" && <Notice tone="error" role="alert">Phrase incorrecte. Veuillez saisir exactement : MODIFIER CE FRAIS</Notice>}
                  <ButtonBar className="grid grid-cols-2 gap-2">
                    <button onClick={askCloseFeeEdit} disabled={feeSubmitting} type="button" className="secondary-button min-w-0 justify-center disabled:opacity-50">Annuler</button>
                    <button onClick={() => void saveFee(feeEditConfirmation)} disabled={feeSubmitting || feeEditConfirmation !== "MODIFIER CE FRAIS"} type="button" className="primary-button min-w-0 justify-center disabled:opacity-50"><ButtonLoading busy={feeSubmitting} label="Enregistrement du frais…" shortLabel="Enregistrement…">{"Confirmer la modification"}</ButtonLoading></button>
                  </ButtonBar>
                </div>
              </section>
            </div>
          )}
          {feeDeleteTarget && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="fee-delete-title">
              <section className="w-full max-w-md rounded border border-slate-200 bg-white p-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="min-w-0">
                    <h2 id="fee-delete-title" className="break-words text-lg font-bold text-ink">Supprimer le frais</h2>
                    <p className="mt-1 break-words text-sm text-slate-500">
                      {feeDeleteTarget.name} - {formatFeeTargetLabel(feeDeleteTarget)}
                    </p>
                  </div>
                   <button onClick={askCloseFeeDelete} disabled={feeDeleteSaving} type="button" className="rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50" aria-label="Annuler la suppression du frais">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 grid gap-3">
                  <Notice tone="wait">
                    Pour confirmer la suppression, saisissez exactement : SUPPRIMER LE FRAIS
                  </Notice>
                  <label className="grid gap-1 text-sm font-semibold text-slate-700">
                    Phrase de confirmation
                    <input
                      value={feeDeleteConfirmation}
                      onChange={(event) => setFeeDeleteConfirmation(event.target.value)}
                      className="input"
                      placeholder="SUPPRIMER LE FRAIS"
                    />
                  </label>
                  {feeDeleteConfirmation && feeDeleteConfirmation !== "SUPPRIMER LE FRAIS" && (
                    <Notice tone="error">
                      Phrase incorrecte. Veuillez saisir exactement : SUPPRIMER LE FRAIS
                    </Notice>
                  )}
                  <ButtonBar className="grid gap-2 sm:grid-cols-2">
                     <button onClick={askCloseFeeDelete} disabled={feeDeleteSaving} type="button" className="secondary-button justify-center disabled:opacity-50">
                      Annuler
                    </button>
                    <button
                       onClick={() => void confirmDeleteFee()}
                       disabled={feeDeleteSaving || feeDeleteConfirmation !== "SUPPRIMER LE FRAIS"}
                      type="button"
                      className="inline-flex items-center justify-center gap-2 rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                       <Trash2 className="h-4 w-4" /> <ButtonLoading busy={feeDeleteSaving} label="Suppression du frais…" shortLabel="Suppression…">{"Supprimer"}</ButtonLoading>
                    </button>
                  </ButtonBar>
                </div>
              </section>
            </div>
           )}
          {feeAddPending && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="fee-add-title">
              <section className="w-full max-w-md rounded border border-slate-200 bg-white p-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <h2 id="fee-add-title" className="break-words text-lg font-bold text-ink">Ajouter le type de frais</h2>
                  <button onClick={askCloseFeeAdd} disabled={feeSubmitting} type="button" className="rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50" aria-label="Annuler l'ajout du frais"><X className="h-4 w-4" /></button>
                </div>
                <div className="mt-4 grid gap-3">
                  <Notice tone="wait">Pour confirmer l'ajout, saisissez exactement : AJOUTER CE FRAIS</Notice>
                  <label className="grid gap-1 text-sm font-semibold text-slate-700">Phrase de confirmation<input value={feeAddConfirmation} onChange={(event) => setFeeAddConfirmation(event.target.value)} className="input" placeholder="AJOUTER CE FRAIS" /></label>
                  {feeAddConfirmation && feeAddConfirmation !== "AJOUTER CE FRAIS" && <Notice tone="error" role="alert">Phrase incorrecte. Veuillez saisir exactement : AJOUTER CE FRAIS</Notice>}
                  <ButtonBar className="grid gap-2 sm:grid-cols-2">
                    <button onClick={askCloseFeeAdd} disabled={feeSubmitting} type="button" className="secondary-button justify-center disabled:opacity-50">Annuler</button>
                    <button onClick={() => void saveFee(feeAddConfirmation)} disabled={feeSubmitting || feeAddConfirmation !== "AJOUTER CE FRAIS"} type="button" className="primary-button justify-center disabled:opacity-50"><ButtonLoading busy={feeSubmitting} label="Ajout du frais…" shortLabel="Ajout…">{"Confirmer l'ajout"}</ButtonLoading></button>
                  </ButtonBar>
                </div>
              </section>
            </div>
          )}
        </fieldset>
      );
    }

    if (sectionId === "financial") {
      return (
        <div className="grid min-w-0 gap-4">
          {renderFinancialReport()}
        </div>
      );
    }

    if (sectionId === "valves" && (canReadAdmin || user.role === "cashier")) {
      return (
        <ValvesDrawerContent
          user={user}
          data={data}
          yearData={yearData}
          school={school}
          year={selectedYear}
          updateData={updateData}
          canManage={canAdmin}
          valvesUploadsEnabled={valvesUploadsEnabled}
          createId={createId}
          maxValveDocumentBytes={maxValveDocumentBytes}
        />
      );
    }

    if (sectionId === "parentsDirectory" && canReadAdmin) {
      return (
        <ParentsDirectoryDrawer
          parents={yearData.parents}
          students={yearData.students}
          school={school}
          year={selectedYear}
          schoolId={school.id}
          schoolYearId={selectedYear.id}
          onCreateParent={canAdmin ? onCreateParentFromDirectory : undefined}
          onEditParent={canAdmin ? onEditParentFromDirectory : undefined}
          onDeleteParent={canAdmin ? openParentDeleteDrawer : undefined}
        />
      );
    }

    if (sectionId === "history") {
      return renderActivityHistory(user.role === "cashier" ? "cashier" : "admin");
    }

    return null;
  }

  const visibleMenuSections = menuSections.filter((section) => (section.id !== "socialSupport" || canViewSocialSupport) && (canReadAdmin || user.role === "cashier" && (section.id === "valves" || section.id === "history" || section.id === "library" || section.id === "socialSupport")));
  const activeMenuSectionConfig = visibleMenuSections.find((section) => section.id === activeMenuSection);

  function openMenuSection(sectionId: MenuSection) {
    clearMenuMessages(); if (sectionId === "medicalRecords") setMedicalRecordsOpen(true);
    else {
      if (sectionId === "school") { setSchoolForm({ ...school, schoolOptions: normalizeSchoolOptions(school.schoolOptions) }); setSchoolLogoDraft(null); closeSchoolSectionConfirmation(); }
      setActiveMenuSection(sectionId);
    }
  }

  const schoolSaveNotice = schoolSaveStatus && (
        <Notice tone={schoolSaveStatus === "success" ? "info" : "error"} role={schoolSaveStatus === "success" ? "status" : "alert"} aria-live={schoolSaveStatus === "success" ? "polite" : "assertive"}>
          {schoolSaveMessage}
        </Notice>
  );

  const menuDrawers = (
    <>
      {cashierArchiveOpen && <SchoolYearArchiveDrawer schoolId={school.id} activeSchoolYearId={school.activeSchoolYearId} currentYear={selectedYear} onClose={() => setCashierArchiveOpen(false)} />}
      {activeMenuSection === "library" && <LibraryDrawer audience={user.role === "cashier" ? "cashier" : "school_admin"} onClose={closeActiveMenuSection} />}
      {activeMenuSection && activeMenuSection !== "library" && activeMenuSectionConfig && !createPersonnelOpen && (
        <AdminDrawer title={activeMenuSection === "biometrics" ? "Empreintes et Cartes · Enseignants et personnel" : activeMenuSectionConfig.title} shortTitle={activeMenuSection === "biometrics" ? "Empreintes et Cartes" : undefined} width={activeMenuSection === "biometrics" || activeMenuSection === "staffAttendance" ? "full" : undefined} onClose={closeActiveMenuSection} closeLabel={`Fermer ${activeMenuSectionConfig.title}`}>
          {renderMenuSectionForm(activeMenuSection)}
        </AdminDrawer>
      )}
      {createPersonnelOpen && activeMenuSection === "personnel" && canAdmin && (
        <AdminDrawer title="Créer un personnel" width="full" onClose={() => { if (!schoolUserSubmitting) setCreatePersonnelOpen(false); }} closeLabel="Fermer la création de personnel">
          {renderMenuSectionForm("accounts")}
        </AdminDrawer>
      )}
      {medicalRecordsError && medicalRecordsOpen && <ErrorNotice error={medicalRecordsError} load="Les fiches médicales n'ont pas pu être chargées" />}
      <SecretaryMedicalRecordsDrawer open={medicalRecordsOpen} onClose={() => { setMedicalRecordsOpen(false); setMedicalRecordsError(""); }} user={user} students={yearData.students} records={medicalRecords} school={school} year={selectedYear} />
      {parentDeleteOpen && (
        <AdminDrawer title="Supprimer un parent" onClose={closeParentDeleteDrawer} closeLabel="Annuler la suppression du parent" dirty={Boolean(parentDeleteId || parentDeleteConfirmation)} locked={parentDeleteSaving}>
          <div className="grid min-w-0 gap-4">
            <Notice tone="error">
              Cette action supprime le compte parent et détache ses élèves sans supprimer les élèves ni leurs données scolaires.
            </Notice>
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
              Parent à supprimer
              <select
                value={parentDeleteId}
                onChange={(event) => {
                  setParentDeleteId(event.target.value);
                  setParentDeleteConfirmation("");
                  setParentDeleteError("");
                }}
                className="input"
              >
                <option value="">Sélectionner un parent</option>
                {yearData.parents
                  .filter((parent) => parent.schoolId === school.id)
                  .map((parent) => (
                    <option key={parent.id} value={parent.id}>
                      {parent.fullName} - {parent.phone || parent.email}
                    </option>
                  ))}
              </select>
            </label>
            {parentDeleteTarget && (
              <div className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3 text-sm">
                <div>
                  <p className="font-bold text-ink">{parentDeleteTarget.fullName}</p>
                  <p className="break-words text-slate-500">{parentDeleteTarget.phone || "Téléphone non renseigné"} | {parentDeleteTarget.email || "E-mail non renseigné"}</p>
                  <p className="break-words text-slate-500">Compte utilisateur : {parentDeleteTarget.userId || "Non renseigné"}</p>
                </div>
                <div className="rounded bg-slate-50 p-3">
                  <p className="font-semibold text-slate-700">{countLabel(parentDeleteChildren.length, "enfant lié", "enfants liés")}</p>
                  <p className="mt-1 break-words text-slate-500">
                    {parentDeleteChildren.length
                      ? parentDeleteChildren.map((student) => `${student.nom} ${student.prenom} (${formatStudentClassName(student)})`).join(", ")
                      : noChildrenMessage(parentDeleteTarget)}
                  </p>
                </div>
              </div>
            )}
            <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
              Confirmation obligatoire
              <input
                value={parentDeleteConfirmation}
                onChange={(event) => {
                  setParentDeleteConfirmation(event.target.value);
                  setParentDeleteError("");
                }}
                className="input"
                placeholder="SUPPRIMER LE PARENT"
              />
            </label>
            <ErrorNotice error={parentDeleteError} onRetry={() => void confirmDeleteParent()} />
            <ButtonBar className="grid gap-2 sm:grid-cols-2">
              <button onClick={closeParentDeleteDrawer} type="button" className="secondary-button justify-center" disabled={parentDeleteSaving}>
                Annuler
              </button>
              <button
                onClick={confirmDeleteParent}
                type="button"
                disabled={!parentDeleteTarget || parentDeleteConfirmation !== "SUPPRIMER LE PARENT" || parentDeleteSaving}
                className="inline-flex items-center justify-center gap-2 rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" /> <ButtonLoading busy={parentDeleteSaving} label="Suppression du parent…" shortLabel="Suppression…">{"Supprimer"}</ButtonLoading>
              </button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}
    </>
  );

  // Menu de l'Administrateur d'école rangé par familles (maquette verticale validée par Pacifique le 9/12/2026).
  // Mêmes outils, mêmes noms, mêmes droits : seule la place change. Les autres rôles gardent leur Menu.
  if (canReadAdmin) {
    const sectionTool = (id: MenuSection): MenuTool[] => {
      const section = visibleMenuSections.find((item) => item.id === id);
      return section ? [{ key: section.id, title: section.title, description: section.description, icon: section.icon, onOpen: () => openMenuSection(section.id) }] : [];
    };
    const yearPassageYear = years.find((item) => item.id === school.activeSchoolYearId && item.status === "active");
    const adminMenuFamilies: MenuFamily[] = [
      { id: "ecole", title: "École et organisation", subtitle: "Réglages de l'établissement, année et horaire.", icon: Building2, colorClass: "bg-ink", tools: [
        ...(canReadPublishedTimetable(user) ? [{ key: "publishedTimetable", title: "Horaire publié", description: "Consulter l’horaire actif en lecture seule.", icon: CalendarClock, render: (trigger: MenuToolTrigger) => <PublishedTimetableDrawerEntry user={user} school={school} year={selectedYear} trigger={trigger} /> }] : []),
        ...sectionTool("biometrics"),
        { key: "years", title: "Année scolaire", description: "Année active et archives scolaires.", icon: CalendarRange, onOpen: () => setActiveMenuSection("years") },
        ...(yearPassageYear ? [{ key: "yearPassage", title: "Passage d'année", description: "Faire passer les élèves de l’année précédente, avec le Secrétaire.", icon: Upload, keywords: "importer eleves annee archivee redoublants passage",
          render: (trigger: MenuToolTrigger) => <>{trigger(() => setYearPassageOpen(true))}
            <ArchivedStudentsImportDrawer open={yearPassageOpen} onClose={() => setYearPassageOpen(false)} user={user} data={data} school={school} year={yearPassageYear} updateData={updateData} /></> }] : []),
        ...sectionTool("school"),
      ] },
      { id: "personnes", title: "Personnes", subtitle: "Personnel, familles et santé des élèves.", icon: UsersRound, colorClass: "bg-blue-600", tools: [
        ...(studentsToPlaceTool ? [{ key: "studentsToPlace", title: "Élèves à placer", description: STUDENTS_TO_PLACE_DESCRIPTION, icon: Users, badge: studentsToPlaceTool.count, keywords: "sous-classe option placer", render: studentsToPlaceTool.render }] : []),
        ...(studentsImportTool ? [{ key: "studentsImport", title: IMPORT_STUDENTS_TITLE, description: IMPORT_STUDENTS_DESCRIPTION, icon: Upload, keywords: "excel modele fichier importer eleves inscrire", cardProps: { "data-menu-import-eleves": "" }, render: studentsImportTool.render }] : []),
        ...sectionTool("personnel"),
        ...sectionTool("staffAttendance"),
        ...sectionTool("staffSchedule"),
        schoolLeaveTool(school),
        ...sectionTool("parentsDirectory"),
        ...sectionTool("medicalRecords"),
      ] },
      { id: "argent", title: "Argent", subtitle: "Frais, répartition, rapports et prises en charge.", icon: Wallet, colorClass: "bg-mint", tools: [
        ...sectionTool("socialSupport"),
        ...sectionTool("financial"),
        ...sectionTool("fees"),
        { key: "feeAllocation", title: "Répartition des frais", description: FEE_ALLOCATION_MENU_DESCRIPTION, icon: ChartPie, cardProps: { "aria-label": "Répartition des frais" }, render: (trigger: MenuToolTrigger) => <FeeAllocationEntry user={user} schools={[school]} trigger={trigger} /> },
      ] },
      { id: "pedagogie", title: "Pédagogie", subtitle: "Suivi des conseillers et ressources.", icon: GraduationCap, colorClass: "bg-violet-600", tools: [
        ...sectionTool("classVisits"),
        ...sectionTool("orientationNotes"),
        ...sectionTool("library"),
      ] },
      { id: "communication", title: "Communication et suivi", subtitle: "Ce qui est publié et ce qui a été fait.", icon: Megaphone, colorClass: "bg-coral", tools: [
        ...sectionTool("valves"),
        ...sectionTool("history"),
      ] },
      { id: "moi", title: "Mon espace", subtitle: "Ce qui vous concerne personnellement.", icon: CircleUserRound, colorClass: "bg-slate-500", tools: [
        ...(user.schoolId === school.id ? [{ key: "ownPayroll", title: "Salaire / Prime", description: "Mes paiements.", icon: Banknote, render: (trigger: MenuToolTrigger) => <OwnPayrollEntry user={user} school={school} trigger={trigger} /> }] : []),
        ...(renderStaffChildren ? [{ key: "staffChildren", title: "Enfants", description: "Enfants à votre charge dans cet établissement.", icon: Baby, cardProps: { "data-staff-children-entry": "" }, render: () => renderStaffChildren() }] : []),
        { key: "appearance", title: "Apparence", description: "Clair, sombre ou automatique.", icon: SunMoon, keywords: "mode sombre clair theme", cardProps: { "data-appearance-entry": "" }, render: (trigger: MenuToolTrigger) => <AppearanceSettings trigger={trigger} /> },
        { key: "ownPassword", title: "Changer mon mot de passe", description: "Mot de passe actuel, puis le nouveau deux fois.", icon: KeyRound, keywords: "mot de passe password", cardProps: { "data-own-password-entry": "" }, render: (trigger: MenuToolTrigger) => <OwnPasswordEntry email={user.email} trigger={trigger} /> },
      ] },
    ];
    return (
      <section className="grid min-w-0 gap-3" data-admin-menu-families>
        {/* Petit lot 10/12/2026 : titre de la maquette verticale (« Menu » + phrase) remis en haut. */}
        <div className="min-w-0" data-admin-menu-title>
          <h1 className="break-words text-xl font-bold leading-tight text-ink lg:text-[22px]">Menu</h1>
          <p className="mt-0.5 break-words text-[13px] text-slate-500">Tous vos outils, rangés par famille.</p>
        </div>
        {schoolSaveNotice}
        {/* 11/12/2026 (Pacifique) : Déconnexion juste après la dernière famille, sans vide ; la version reste dessous. */}
        <MenuFamilies families={adminMenuFamilies.filter((family) => family.tools.length > 0)} footer={
          <div className="mt-2 border-t border-slate-200 pt-4">
            <LogoutButton onClick={onLogout} />
          </div>
        } initialOpen={pendingMenuFamily ? [pendingMenuFamily] : []} />
        {menuDrawers}
      </section>
    );
  }

  // 14/12/2026 : Menu du Caissier en familles, comme l'Administrateur. Mêmes outils, mêmes droits : seule la place change.
  const cashierSectionTool = (id: MenuSection): MenuTool[] => {
    const section = visibleMenuSections.find((item) => item.id === id);
    return section ? [{ key: section.id, title: section.title, description: section.description, icon: section.icon, onOpen: () => openMenuSection(section.id) }] : [];
  };
  return (
    <RoleMenuFamilies role={user.role} onLogout={onLogout} notices={schoolSaveNotice} families={[
      roleFamily("ecole", "Horaire et années scolaires.", [
        ...(canReadPublishedTimetable(user) ? [{ key: "publishedTimetable", title: "Horaire publié", description: "Consulter l’horaire actif en lecture seule.", icon: CalendarClock, render: (trigger: MenuToolTrigger) => <PublishedTimetableDrawerEntry user={user} school={school} year={selectedYear} trigger={trigger} /> }] : []),
        ...(user.role === "cashier" ? [schoolLeaveTool(school)] : []),
        { key: "years", title: "Année scolaire", description: user.role === "cashier" ? "Archives financières en lecture seule." : "Année active et archives scolaires.", icon: CalendarRange, keywords: "archives annee archivee", onOpen: () => user.role === "cashier" ? setCashierArchiveOpen(true) : setActiveMenuSection("years") },
      ]),
      roleFamily("argent", "Prises en charge et répartition des frais.", [
        ...cashierSectionTool("socialSupport"),
        ...schoolFeeAllocationTool(user, school, feeAllocationVisible),
      ]),
      roleFamily("pedagogie", "Ressources éducatives.", cashierSectionTool("library")),
      roleFamily("communication", "Ce qui est publié et ce qui a été fait.", [
        ...cashierSectionTool("valves"),
        ...cashierSectionTool("history"),
      ]),
      myOwnSpaceFamily({ user, school }),
    ]}>
      {menuDrawers}
    </RoleMenuFamilies>
  );
}

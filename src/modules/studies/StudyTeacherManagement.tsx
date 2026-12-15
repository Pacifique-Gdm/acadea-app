import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { useEffect, useMemo, useState } from "react";
import { UserRound } from "lucide-react";
import { Field, MultiSelectDropdown, PasswordField, PersonNameFields, autoLoginEmail, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload } from "../../components/ui";
import { useAutoDismissMessage, ERROR_MESSAGE_DURATION_MS, SUCCESS_MESSAGE_DURATION_MS } from "../../hooks/useAutoDismissMessage";
import { provisionSchoolUser } from "../../services/provisioning";
import { subscribeToSchoolTeacherAccounts } from "../../services/teacherAccounts";
import { useTeacherReadScope } from "../../hooks/useTeacherReadScope";
import type { AppData, AppUser, School, SchoolSection, SchoolYear } from "../../types";
import { isValidProvisioningPhone, normalizeProvisioningPhone, schoolAccountEmailDomain } from "../../utils/schoolAccountCredentials";
import { schoolSectionLabels } from "../../utils/schoolConfig";
import { SectionsShortcut } from "../../components/personnel/SectionsShortcut";
import { SECTIONS_REQUIRED_MESSAGE, sectionsMissing } from "../../utils/sectionRoles";
import { sectionsAvailableToUser } from "../../utils/userSections";
import { temporaryPasswordAfterPhoneChange } from "../../utils/temporaryPassword";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";

export function StudyTeacherCreateContent({ user, school, year, appData, updateData }: {
  user: AppUser;
  school: School;
  year: SchoolYear;
  appData: AppData;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
}) {
  const [teacherAccounts, setTeacherAccounts] = useState<AppUser[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; le nom enregistré reste « Nom Post-nom Prénom ».
  const [nameDraft, setNameDraft] = useState(emptyPersonName);
  const name = personNameOf(nameDraft);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sectionIds, setSectionIds] = useState<SchoolSection[]>([]);
  const [emailEdited, setEmailEdited] = useState(false);
  const [passwordEdited, setPasswordEdited] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [success, setSuccess] = useState("");
  useDrawerLevel({ dirty: Boolean(name || phone || sectionIds.length || emailEdited || passwordEdited), locked: busy });
  // Lot 2 : le directeur ne choisit que parmi SES sections (le serveur le vérifie aussi).
  const schoolSections = sectionsAvailableToUser(user, school);
  const generatedEmail = useMemo(
    () => autoLoginEmail(nameDraft, schoolAccountEmailDomain(school), [...appData.users, ...teacherAccounts, ...appData.parents].map((item) => item.email ?? "")),
    [appData.parents, appData.users, nameDraft, school, teacherAccounts],
  );

  useAutoDismissMessage(error, () => setError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(success, () => setSuccess(""), SUCCESS_MESSAGE_DURATION_MS);
  // 14/12/2026 : seulement les enseignants des sections du compte (toutes les sections = toute l'école).
  const teacherScope = useTeacherReadScope(user, school);
  useEffect(() => subscribeToSchoolTeacherAccounts({
    user,
    schoolId: school.id,
    teacherScope,
    onData: (items) => { setTeacherAccounts(items); setAccountsLoaded(true); },
    onError: (cause) => { setAccountsLoaded(true); setErrorLoad(loadErrorMessage(cause)); },
  }), [school.id, user, errorLoadRetry.token, teacherScope]);
  useEffect(() => {
    if (!emailEdited) setEmail(generatedEmail);
  }, [emailEdited, generatedEmail]);

  async function submit() {
    const normalizedPhone = normalizeProvisioningPhone(phone);
    setError("");
    setSuccess("");
    const nameProblem = personNameDraftProblem(nameDraft);
    if (nameProblem) { setError(nameProblem); return; }
    if (sectionsMissing(true, sectionIds)) { setError(SECTIONS_REQUIRED_MESSAGE); return; }
    if (!email.trim() || !normalizedPhone) {
      setError("Téléphone et e-mail sont requis.");
      return;
    }
    if (!isValidProvisioningPhone(normalizedPhone)) {
      setError("Le numéro de téléphone n’est pas valide.");
      return;
    }
    if (password.length < 6) {
      setError("Le mot de passe temporaire doit contenir au moins 6 caractères.");
      return;
    }
    if ([...appData.users, ...teacherAccounts].some((item) => item.email.trim().toLowerCase() === email.trim().toLowerCase())) {
      setError("Un compte existe déjà avec cet e-mail.");
      return;
    }
    setBusy(true);
    try {
      const created = await provisionSchoolUser({
        role: "teacher",
        schoolId: school.id,
        schoolYearId: year.id,
        name,
        ...personNamePayload(nameDraft),
        autoEmail: !emailEdited,
        email: email.trim(),
        password,
        phone: normalizedPhone,
        section: sectionIds[0],
        sectionIds,
      });
      updateData({ users: [...appData.users.filter((item) => item.id !== created.id), created] }, { persist: false });
      setTeacherAccounts((current) => [...current.filter((item) => item.id !== created.id), created]);
      setNameDraft(emptyPersonName());
      setPhone("");
      setPassword("");
      setSectionIds([]);
      setEmailEdited(false);
      setPasswordEdited(false);
      setPasswordVisible(false);
      setSuccess(`Compte enseignant créé avec succès. Adresse de connexion : ${created.email}.`);
    } catch (caught) {
      setError(userFacingError(caught, "Création du compte enseignant impossible."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid min-w-0 gap-4">
    <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les enseignants n'ont pas pu être chargés" /><ErrorNotice error={error} />
    {success && <Notice tone="info" role="status" aria-live="polite">{success}</Notice>}
    <Field label="Type d’utilisateur" value="Enseignant" onChange={() => undefined} disabled />
    <MultiSelectDropdown label="Sections" options={schoolSections.map((section) => ({ value: section, label: schoolSectionLabels[section] }))} values={sectionIds} onChange={(values) => setSectionIds(values as SchoolSection[])} placeholder={schoolSections.length ? "Non renseignée" : "Aucune section disponible"} />
    <SectionsShortcut sections={schoolSections} values={sectionIds} onChange={setSectionIds} required />
    <PersonNameFields value={nameDraft} onChange={setNameDraft} />
    <Field label="Téléphone" value={phone} onChange={(value) => {
      setPhone(value);
      setPassword(temporaryPasswordAfterPhoneChange({ nextPhone: value, currentPassword: password, manuallyEdited: passwordEdited }));
    }} />
    <Field label="E-mail" value={email} onChange={(value) => { setEmail(value); setEmailEdited(true); }} />
    <PasswordField label="Mot de passe temporaire" value={password} onChange={(value) => { setPassword(value); setPasswordEdited(true); }} visible={passwordVisible} onToggle={() => setPasswordVisible((current) => !current)} />
    <button type="button" className="primary-button justify-center disabled:opacity-50" disabled={busy || !accountsLoaded || sectionIds.length === 0 || Boolean(personNameDraftProblem(nameDraft)) || !email.trim() || !phone.trim() || !password} onClick={() => void submit()}>
      <UserRound className="h-4 w-4" /> {busy ? "Création…" : "Créer l’enseignant"}
    </button>
  </div>;
}

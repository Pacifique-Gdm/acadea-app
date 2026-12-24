import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Archive, ArchiveRestore, ChevronDown, Pencil, Printer } from "lucide-react";
import { AdminDrawer, Field, MultiSelectDropdown, LoadingSkeleton, PersonNameFields, personNameDraftEditProblem, oldNameInOneBox, OLD_NAME_MESSAGE } from "../../components/ui";
import {
  archivePersonnel, changeServicePersonnelStatus, isArchivedPersonnel, isServicePersonnel, personnelDisplayName, personnelIdentity, personnelRoleLabels,
  personnelMatricule, reactivatePersonnel, subscribeToPersonnelProfile, subscribeToSchoolPersonnel, subscribeToServicePersonnel, updatePersonnel, updateServicePersonnel,
} from "../../services/personnel";
import type { PersonnelRecord } from "../../services/personnel";
import { deletePersonnelPhoto, uploadPersonnelPhoto } from "../../services/personnelPhotoStorage";
import type { AppUser, PersonnelProfile, Role, School, SchoolSection, ServicePersonnel } from "../../types";
import { useAutoDismissMessage, ERROR_MESSAGE_DURATION_MS, SUCCESS_MESSAGE_DURATION_MS } from "../../hooks/useAutoDismissMessage";
import { useDismissibleDropdown } from "../../hooks/useDismissibleDropdown";
import { isValidProvisioningPhone } from "../../utils/schoolAccountCredentials";
import { getSchoolSections, schoolSectionLabels } from "../../utils/schoolConfig";
import { SECTIONS_REQUIRED_MESSAGE, isSectionRole, sectionsMissing } from "../../utils/sectionRoles";
import { userSectionIds } from "../../utils/userSections";
import { personnelInSectionScope } from "./personnelSectionScope";
import { useTeacherReadScope } from "../../hooks/useTeacherReadScope";
import { printPersonnelListPdf, printPersonnelProfilePdf } from "../../utils/personnelPdf";
import { PersonnelProfileReadOnly } from "../../components/personnel/PersonnelProfileReadOnly";
import { TerminalEnrollmentPanel } from "../../components/biometrics/TerminalEnrollmentPanel";
import { PersonnelPaymentHistory } from "../../components/personnel/PersonnelPaymentHistory";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { studyFunctionLabel } from "../../utils/studyFunction";
import { personFunctionLabel } from "../../utils/roleLabels";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading, FileChooserButton, FrenchDateField, FRENCH_DATE_ERROR } from "../../components/ui";
import { TerminalNumberLine } from "../../components/personnel/TerminalNumberLine";
import { SexToVerifyMark, SexToVerifyNotice } from "../../components/ui/SexToVerifyMark";
import { matriculeMatches, searchText } from "../../utils/terminalNumber";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

/** 23/12/2026 (« Sexe obligatoire ») : marque « sexe à vérifier » sur le compte, la fiche sans compte ou la fiche administrative. */
const hasSexToVerify = (item: { sexToVerify?: boolean } | undefined, profile?: { sexToVerify?: boolean } | null) => item?.sexToVerify === true || profile?.sexToVerify === true;

const REACTIVATION_ADMIN_ONLY_MESSAGE = "Ce compte n'a aucune section : seul l'administrateur de l'école peut lui donner une section et le réactiver.";

type ProfileForm = Partial<Omit<PersonnelProfile, "id" | "schoolId" | "personnelId" | "matricule" | "createdAt" | "createdBy" | "updatedAt" | "updatedBy">>;

const dateShown = (value: unknown) => {
  if (!value) return "Non renseigné";
  const timestamp = value as { toDate?: () => Date; toMillis?: () => number };
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : typeof timestamp.toMillis === "function" ? new Date(timestamp.toMillis()) : new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? "Non renseigné" : date.toLocaleDateString("fr-FR");
};

function EditSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-slate-50 p-3 sm:p-4"><h3 className="font-bold text-ink">{title}</h3>{children}</section>;
}

function NativeField({ label, type = "text", value, onChange, readOnly = false }: { label: string; type?: string; value: string; onChange?: (value: string) => void; readOnly?: boolean }) {
  // Lecture seule (petit lot 1.86.2) : texte qui passe à la ligne entre les mots, jamais coupé à 320 px
  // (une case de saisie ne peut pas passer à la ligne : « Attribué automatiquement à l'enregistrement » était coupé).
  if (readOnly) return <div className="grid min-w-0 gap-1 text-sm font-semibold"><span>{label}</span><span role="textbox" aria-readonly="true" aria-label={label} className="input block min-w-0 whitespace-normal break-words font-normal" data-readonly-field>{value}</span></div>;
  return <label className="grid min-w-0 gap-1 text-sm font-semibold">{label}<input className="input min-w-0" type={type} value={value} onChange={(event) => onChange?.(event.target.value)} /></label>;
}

/** Recherche dans la liste du personnel : nom, téléphone, e-mail ou matricule (avec ou sans tirets). */
export function personnelMatchesSearch(item: { name: string; phone?: string; email?: string; matricule?: string }, search: string) {
  const wanted = searchText(search);
  if (!wanted) return true;
  return searchText(`${item.name} ${item.phone ?? ""} ${item.email ?? ""}`).includes(wanted) || matriculeMatches(search, item.matricule);
}

export function PersonnelDrawerContent({ user, school, readOnly = false, allowedRoles, onCreatePersonnel, createButtonLabel = "Créer un personnel" }: { user: AppUser; school: School; readOnly?: boolean; allowedRoles?: readonly Role[]; onCreatePersonnel?: () => void; createButtonLabel?: string }) {
  const [personnel, setPersonnel] = useState<AppUser[]>([]);
  const [servicePersonnel, setServicePersonnel] = useState<ServicePersonnel[]>([]);
  const [matricules, setMatricules] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"active" | "archived">("active");
  const [selected, setSelected] = useState<PersonnelRecord>();
  const [payrollOpen, setPayrollOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<"archive" | "reactivate">();
  const [statusConfirmation, setStatusConfirmation] = useState("");
  const [reactivationSections, setReactivationSections] = useState<SchoolSection[]>([]);
  const [actionsOpen, setActionsOpen] = useState(false), [statusOpen, setStatusOpen] = useState(false);
  const onPhone = usePhone();
  const statusDropdownRef = useDismissibleDropdown(() => setStatusOpen(false));
  const actionsDropdownRef = useDismissibleDropdown<HTMLButtonElement>(() => setActionsOpen(false));
  const [phone, setPhone] = useState(""), [email, setEmail] = useState("");
  const [sections, setSections] = useState<SchoolSection[]>([]);
  const [profile, setProfile] = useState<PersonnelProfile>();
  const [profileReady, setProfileReady] = useState(false);
  const [profileForm, setProfileForm] = useState<ProfileForm>({});
  // Sexe à l'ouverture : une ancienne valeur (« Autre ») est gardée telle quelle si on n'y touche pas.
  const [initialGender, setInitialGender] = useState("");
  // 23/12/2026 (« Sexe obligatoire ») : fiche sans sexe ou « sexe à vérifier » : la liste reste vide (« à vérifier ») ;
  // la fiche s'enregistre sans sexe inventé tant que l'école ne l'a pas choisi (sections, téléphone, photo…).
  const [sexPending, setSexPending] = useState(false);
  const [photoFile, setPhotoFile] = useState<File>();
  // Dates tapées « jj/mm/aaaa » (19/12/2026) : une date incomplète bloque l’enregistrement.
  const [datesInvalid, setDatesInvalid] = useState<{ birthDate?: boolean; engagementDate?: boolean }>({});
  const [loading, setLoading] = useState(true), [serviceLoading, setServiceLoading] = useState(user.role === "school_admin"), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [success, setSuccess] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const schoolSections = getSchoolSections(school);
  const sectionOptions = schoolSections.map((section) => ({ value: section, label: schoolSectionLabels[section] }));
  // 13/12/2026 (décision de Pacifique) : un compte d'un rôle à sections garde au moins une section.
  const selectedNeedsSections = Boolean(selected && !isServicePersonnel(selected) && isSectionRole(selected.role));
  // 14/12/2026 (oui de Pacifique) : réactiver un compte d'un rôle à sections qui n'a aucune section = choisir sa section.
  const reactivationNeedsSections = confirming === "reactivate" && selectedNeedsSections && Boolean(selected && !isServicePersonnel(selected) && userSectionIds(selected).length === 0);
  const reactivationBlocked = reactivationNeedsSections && (user.role !== "school_admin" || reactivationSections.length === 0);

  useAutoDismissMessage(error, () => setError(""), ERROR_MESSAGE_DURATION_MS);
  useAutoDismissMessage(success, () => setSuccess(""), SUCCESS_MESSAGE_DURATION_MS);

  // 14/12/2026 : Directeur ou Préfet : enseignants lus seulement dans ses sections (toutes = toute l'école).
  const teacherScope = useTeacherReadScope(user, school);
  useEffect(() => subscribeToSchoolPersonnel({
    user, schoolId: school.id, teacherScope,
    onData: (items) => { setPersonnel(items); setSelected((current) => current && !isServicePersonnel(current) ? items.find((item) => item.id === current.id) : current); setLoading(false); setErrorLoad(""); },
    onError: (cause) => { setLoading(false); setErrorLoad(loadErrorMessage(cause)); },
  }), [school.id, user, errorLoadRetry.token, teacherScope]);
  useEffect(() => subscribeToServicePersonnel({
    user, schoolId: school.id, onMatricules: setMatricules,
    onData: (items) => { setServicePersonnel(items); setSelected((current) => current && isServicePersonnel(current) ? items.find((item) => item.id === current.id) : current); setServiceLoading(false); },
    onError: (cause) => { setServiceLoading(false); setErrorLoad(loadErrorMessage(cause)); },
  }), [school.id, user, errorLoadRetry.token]);
  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) {
      setProfile(undefined);
      setProfileReady(false);
      return undefined;
    }
    setProfileReady(false);
    return subscribeToPersonnelProfile({
      user,
      schoolId: school.id,
      personnelId: selectedId,
      onData: (nextProfile) => { setProfile(nextProfile); setProfileReady(true); },
      onError: (cause) => { setProfileReady(true); setErrorLoad(loadErrorMessage(cause)); },
    });
  }, [school.id, selectedId, user, errorLoadRetry.token]);

  // 14/12/2026 (oui de Pacifique) : Directeurs et Préfet ne voient que les enseignants de leurs sections.
  // 19/12/2026 : chaque personne porte son matricule (compte ou fiche) ; la recherche le retrouve avec ou sans tirets.
  const visible = useMemo(() => ([...personnel, ...servicePersonnel] as PersonnelRecord[])
    .filter((item) => !allowedRoles || !isServicePersonnel(item) && allowedRoles.includes(item.role))
    .filter((item) => personnelInSectionScope(user, school, item))
    .filter((item) => view === "archived" ? isArchivedPersonnel(item) : !isArchivedPersonnel(item))
    .map((item) => { const matricule = personnelMatricule(item, matricules); return (matricule ? { ...item, matricule } : item) as PersonnelRecord; })
    .filter((item) => personnelMatchesSearch(item, search))
    .sort((left, right) => left.name.localeCompare(right.name, "fr")), [allowedRoles, matricules, personnel, school, search, servicePersonnel, user, view]);

  // 23/12/2026 (Pacifique, « Sexe obligatoire ») : personnes non archivées dont le sexe a été mis « Masculin » par défaut.
  const toVerifyList = useMemo(() => ([...personnel, ...servicePersonnel] as PersonnelRecord[])
    .filter((item) => !allowedRoles || !isServicePersonnel(item) && allowedRoles.includes(item.role))
    .filter((item) => personnelInSectionScope(user, school, item) && !isArchivedPersonnel(item) && hasSexToVerify(item))
    .sort((left, right) => left.name.localeCompare(right.name, "fr")), [allowedRoles, personnel, school, servicePersonnel, user]);

  function clearFeedback() { setError(""); setSuccess(""); }
  function closeSelected() { if (busy) return; setSelected(undefined); setEditing(false); setPayrollOpen(false); setConfirming(undefined); setStatusConfirmation(""); clearFeedback(); }
  function closeEdit() { if (busy) return; setEditing(false); setPhotoFile(undefined); setError(""); }
  function openEdit(item: PersonnelRecord) {
    if (readOnly) return;
    const identity = personnelIdentity(item, profile);
    setSelected(item);
    setPhone(item.phone ?? "");
    setEmail(isServicePersonnel(item) ? "" : item.email);
    setSections(isServicePersonnel(item) ? item.sectionIds ?? [] : userSectionIds(item));
    const gender = profile?.gender ?? (item as { gender?: string }).gender;
    setInitialGender(gender ?? "");
    // 23/12/2026 (Pacifique, « Sexe obligatoire ») : fiche sans sexe ou « sexe à vérifier » : la liste du sexe reste vide
    // jusqu'au choix (plus de Masculin mis en silence, qui remplace pour le personnel la décision du 11/12).
    const toVerify = hasSexToVerify(item, profile) || !gender;
    setSexPending(toVerify);
    setProfileForm({ ...profile, ...identity, gender: (toVerify ? undefined : gender) as PersonnelProfile["gender"], jobTitle: profile?.jobTitle ?? (isServicePersonnel(item) ? item.jobTitle : personFunctionLabel(item)) });
    setPhotoFile(undefined); setDatesInvalid({});
    clearFeedback();
    setEditing(true);
  }

  async function saveEdit() {
    if (readOnly) return;
    if (!selected || busy) return;
    const displayName = personnelDisplayName({ lastName: profileForm.lastName ?? "", middleName: profileForm.middleName ?? "", firstName: profileForm.firstName ?? "" });
    const nameProblem = personNameDraftEditProblem({ lastName: profileForm.lastName ?? "", middleName: profileForm.middleName ?? "", firstName: profileForm.firstName ?? "", gender: profileForm.gender || (sexPending ? "M" : "") }, personnelIdentity(selected, profile), initialGender);
    if (nameProblem) return setError(nameProblem);
    if (!displayName || !isValidProvisioningPhone(phone) || !isServicePersonnel(selected) && !email.trim()) return setError("Nom, téléphone valide et e-mail sont requis pour les comptes Acadéa.");
    if (sectionsMissing(selectedNeedsSections, sections)) return setError(SECTIONS_REQUIRED_MESSAGE);
    if (datesInvalid.birthDate || datesInvalid.engagementDate) return setError(FRENCH_DATE_ERROR);
    setBusy(true); setError("");
    let uploaded: { photoPath?: string; photoUrl?: string } = {};
    try {
      uploaded = photoFile ? await uploadPersonnelPhoto({ schoolId: school.id, personnelId: selected.id, file: photoFile }) : {};
      if (isServicePersonnel(selected)) await updateServicePersonnel({ schoolId: school.id, personnelId: selected.id, name: displayName, phone: phone.trim(), sectionIds: sections, profile: { ...profileForm, ...uploaded } });
      else await updatePersonnel({ schoolId: school.id, personnelId: selected.id, name: displayName, phone: phone.trim(), email: email.trim(), section: sections[0] ?? null, sectionIds: sections, profile: { ...profileForm, ...uploaded } });
      if (uploaded.photoPath && profile?.photoPath !== uploaded.photoPath) await deletePersonnelPhoto(profile?.photoPath);
      setEditing(false); setSuccess("Personnel modifié avec succès.");
    } catch (cause) {
      if (uploaded.photoPath) await deletePersonnelPhoto(uploaded.photoPath);
      setError(userFacingError(cause, "Modification impossible."));
    } finally { setBusy(false); }
  }

  async function changeStatus() {
    if (readOnly) return;
    if (!selected || !confirming || busy) return;
    const expectedConfirmation = confirming === "archive" ? "ARCHIVER PERSONNEL" : "DÉSARCHIVER PERSONNEL";
    if (!confirmationMatches(statusConfirmation, expectedConfirmation)) return;
    if (reactivationBlocked) return setError(user.role === "school_admin" ? SECTIONS_REQUIRED_MESSAGE : REACTIVATION_ADMIN_ONLY_MESSAGE);
    setBusy(true); setError("");
    try {
      if (isServicePersonnel(selected)) await changeServicePersonnelStatus({ schoolId: school.id, personnelId: selected.id, archive: confirming === "archive" });
      else if (confirming === "archive") await archivePersonnel({ schoolId: school.id, personnelId: selected.id }); else await reactivatePersonnel({ schoolId: school.id, personnelId: selected.id, ...(reactivationNeedsSections ? { sectionIds: reactivationSections } : {}) });
      setConfirming(undefined); setStatusConfirmation(""); setSelected(undefined); setSuccess(confirming === "archive" ? "Personnel archivé avec succès." : "Personnel réactivé avec succès.");
    } catch (cause) { setError(userFacingError(cause, "Changement de statut impossible.")); }
    finally { setBusy(false); }
  }

  // Téléphone (24/12/2026) : la liste s'ouvre sous la barre de boutons, qui défile et la couperait.
  const statusList = statusOpen && <div role="listbox" aria-label="Filtrer les personnels" className="absolute left-0 right-0 top-full z-50 mt-1 grid rounded border border-slate-200 bg-white p-1 shadow-lg"><button role="option" aria-selected={view === "active"} type="button" className="min-h-10 rounded px-3 text-left hover:bg-slate-50" onClick={() => { setView("active"); setStatusOpen(false); }}>Actifs</button><button role="option" aria-selected={view === "archived"} type="button" className="min-h-10 rounded px-3 text-left hover:bg-slate-50" onClick={() => { setView("archived"); setStatusOpen(false); }}>Archivés</button></div>;
  return <div className="grid gap-4">
    <div ref={onPhone ? statusDropdownRef : undefined} className="relative min-w-0"><ButtonBar className={`grid min-w-0 ${onCreatePersonnel ? "grid-cols-3" : "grid-cols-2"} gap-2`}>{onCreatePersonnel && <button type="button" className="secondary-button min-w-0 w-full justify-center break-words px-1 text-center text-xs sm:px-3 sm:text-sm" onClick={onCreatePersonnel} >{createButtonLabel}</button>}<div ref={onPhone ? undefined : statusDropdownRef} className="relative min-w-0"><button type="button" className="secondary-button min-w-0 w-full justify-center break-words px-1 text-center text-xs sm:px-3 sm:text-sm" aria-haspopup="listbox" aria-expanded={statusOpen} onClick={() => setStatusOpen((current) => !current)}>Statut : {view === "active" ? "Actifs" : "Archivés"} <ChevronDown className="h-4 w-4 shrink-0"/></button>{!onPhone && statusList}</div><button type="button" className="primary-button min-w-0 w-full justify-center break-words px-1 text-center text-xs sm:px-3 sm:text-sm" disabled={loading || serviceLoading || visible.length === 0} onClick={() => void printPersonnelListPdf(school, visible, view)}><Printer className="h-4 w-4 shrink-0"/> Imprimer</button></ButtonBar>{onPhone && statusList}</div>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Rechercher<input className="input min-w-0" type="search" value={search} placeholder="Nom, téléphone ou matricule (PER-000006 ou PER000006)" onChange={(event) => setSearch(event.target.value)} /></label>
    <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Le personnel n'a pas pu être chargé" /><ErrorNotice error={error} />{success && <Notice tone="info" role="status" aria-live="polite">{success}</Notice>}
    {!loading && !serviceLoading && <SexToVerifyNotice kind="personnel" items={toVerifyList.map((item) => ({ id: item.id, label: item.name }))} onOpen={readOnly ? undefined : (id) => { const found = toVerifyList.find((item) => item.id === id); if (found) setSelected(found); }} />}
    {loading || serviceLoading ? <LoadingSkeleton label="Chargement des personnels…" shape="rows" /> : <div className="grid gap-2">{visible.map((item) => <article key={item.id} className="grid gap-2 rounded border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div className="min-w-0"><button type="button" className="break-words text-left font-semibold text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-blue-600" onClick={() => { setSelected(item); setProfile(undefined); clearFeedback(); }}>{item.name}</button><p className="text-sm text-slate-600">{isServicePersonnel(item) ? item.jobTitle : studyFunctionLabel(item) ?? personnelRoleLabels[item.role as keyof typeof personnelRoleLabels]}</p><p className="break-all text-xs text-slate-500">{item.phone || "Non renseigné"}{!isServicePersonnel(item) && ` · ${item.email}`}</p><TerminalNumberLine matricule={item.matricule} /></div><span className={`w-fit rounded-full px-2 py-1 text-xs font-semibold ${isArchivedPersonnel(item) ? "bg-slate-200 text-slate-700" : "bg-green-100 text-green-800"}`}>{isArchivedPersonnel(item) ? "Archivé" : "Actif"}</span></article>)}{visible.length === 0 && <p className="rounded bg-slate-50 p-6 text-sm text-slate-500">{search.trim() ? "Aucun personnel ne correspond à cette recherche." : `Aucun personnel ${view === "active" ? "actif" : "archivé"}.`}</p>}</div>}

    {selected && <AdminDrawer title={`Personnel — ${selected.name}`} closeLabel="Fermer la fiche Personnel" onClose={closeSelected}>
      {/* Administrateur, sur ordinateur : les 3 boutons sur une seule ligne (data-drawer-line, styles.css). */}
      <div className="space-y-3" data-drawer-line={user.role === "school_admin" ? "" : undefined}>
      <div className="grid grid-cols-2 gap-2" data-drawer-line-group><div className="relative min-w-0" data-line="button-wide"><button ref={actionsDropdownRef} type="button" className="secondary-button w-full justify-center" aria-haspopup="menu" aria-expanded={actionsOpen} disabled={readOnly || busy || !profileReady || !isServicePersonnel(selected) && selected.role === "school_admin"} onClick={() => setActionsOpen((current) => !current)}>Actions <ChevronDown className="h-4 w-4"/></button>{!readOnly && actionsOpen && (isServicePersonnel(selected) || selected.role !== "school_admin") && <div role="menu" className="absolute left-0 right-0 top-full z-50 mt-1 grid rounded border border-slate-200 bg-white p-1 shadow-lg"><button role="menuitem" type="button" className="flex min-h-10 items-center gap-2 rounded px-3 text-left text-sm hover:bg-slate-50" onClick={() => { setActionsOpen(false); openEdit(selected); }}><Pencil className="h-4 w-4"/> Modifier</button>{isArchivedPersonnel(selected) ? <button role="menuitem" type="button" className="flex min-h-10 items-center gap-2 rounded px-3 text-left text-sm hover:bg-slate-50" onClick={() => { setActionsOpen(false); setStatusConfirmation(""); setReactivationSections([]); setConfirming("reactivate"); }}><ArchiveRestore className="h-4 w-4"/> Réactiver</button> : <button role="menuitem" type="button" className="flex min-h-10 items-center gap-2 rounded px-3 text-left text-sm text-red-700 hover:bg-red-50" onClick={() => { setActionsOpen(false); setStatusConfirmation(""); setConfirming("archive"); }}><Archive className="h-4 w-4"/> Archiver</button>}</div>}</div><button type="button" className="primary-button w-full justify-center" data-line="button-wide" disabled={busy || !profileReady} onClick={() => void printPersonnelProfilePdf(school, selected, profile)}><Printer className="h-4 w-4"/> Imprimer</button></div>
      {user.role === "school_admin" && <button type="button" className="secondary-button mt-2 w-full justify-center" data-line="button-wide" onClick={() => setPayrollOpen(true)}>Paiements du personnel — justificatifs</button>}
      </div>
      {!profileReady && <LoadingSkeleton label="Chargement de la fiche administrative…" shape="rows" count={3} />}
      {hasSexToVerify(selected, profile) && <SexToVerifyMark who="personnel" />}
      {profileReady && (
        <PersonnelProfileReadOnly personnel={selected} profile={profile}/>
      )}
    </AdminDrawer>}
    {payrollOpen && selected && user.role === "school_admin" && <PersonnelPaymentHistory beneficiaryId={selected.id} school={school} onClose={() => setPayrollOpen(false)} />}

    {!readOnly && editing && selected && <AdminDrawer title="Modifier le personnel" width="full" closeLabel="Fermer la modification" onClose={closeEdit}>
      <div className="grid min-w-0 gap-4">
        <EditSection title="1. IDENTIFICATION">
          {profile?.photoUrl && <img src={profile.photoUrl} alt={`Photo actuelle de ${selected.name}`} className="mx-auto h-32 w-28 rounded border object-contain"/>}
          <div className="grid min-w-0 gap-1 text-sm font-semibold"><span>Photo</span><FileChooserButton aria-label="Photo" buttonLabel={profile?.photoUrl || photoFile ? "Choisir une autre photo" : "Choisir une photo"} chosenLabel={photoFile?.name} emptyLabel="Aucune photo choisie" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0])}/></div>
          <NativeField label="Matricule (automatique — lecture seule)" value={profile?.matricule || "Attribué automatiquement à l’enregistrement"} readOnly/>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2"><div className="col-span-full min-w-0"><PersonNameFields value={{ lastName: profileForm.lastName ?? "", middleName: profileForm.middleName ?? "", firstName: profileForm.firstName ?? "", gender: profileForm.gender ?? "" }} onChange={(next) => setProfileForm((current) => ({ ...current, lastName: next.lastName, middleName: next.middleName, firstName: next.firstName, gender: (next.gender || undefined) as PersonnelProfile["gender"] }))}/>{oldNameInOneBox({ lastName: profileForm.lastName ?? "", middleName: profileForm.middleName ?? "", firstName: profileForm.firstName ?? "", gender: "" }, personnelIdentity(selected, profile)) && <div className="mt-2"><Notice tone="info">{OLD_NAME_MESSAGE}</Notice></div>}{sexPending && !profileForm.gender && <div className="mt-2"><SexToVerifyMark who="personnel" inForm /></div>}</div><FrenchDateField label="Date de naissance" autoComplete="bday" value={profileForm.birthDate ?? ""} onValidityChange={(valid) => setDatesInvalid((current) => ({ ...current, birthDate: !valid }))} onChange={(birthDate) => setProfileForm((current) => ({ ...current, birthDate }))}/><Field label="Lieu de naissance" value={profileForm.birthPlace ?? ""} onChange={(birthPlace) => setProfileForm((current) => ({ ...current, birthPlace }))}/></div>
        </EditSection>
        <EditSection title="2. COORDONNÉES"><div className="grid min-w-0 gap-3 sm:grid-cols-2"><Field label="Téléphone" value={phone} onChange={setPhone}/>{!isServicePersonnel(selected) && <Field label="E-mail" value={email} onChange={setEmail}/>}<div className="sm:col-span-2"><Field label="Adresse" value={profileForm.address ?? ""} onChange={(address) => setProfileForm((current) => ({ ...current, address }))}/></div></div></EditSection>
        <EditSection title="3. SITUATION PROFESSIONNELLE"><div className="grid min-w-0 gap-3 sm:grid-cols-2"><Field label="Fonction" value={profileForm.jobTitle ?? ""} onChange={(jobTitle) => setProfileForm((current) => ({ ...current, jobTitle }))}/><FrenchDateField label="Date d’engagement" value={profileForm.engagementDate ?? ""} onValidityChange={(valid) => setDatesInvalid((current) => ({ ...current, engagementDate: !valid }))} onChange={(engagementDate) => setProfileForm((current) => ({ ...current, engagementDate }))}/><Field label="Type de contrat" value={profileForm.contractType ?? ""} onChange={(contractType) => setProfileForm((current) => ({ ...current, contractType }))}/><NativeField label="Statut" value={isArchivedPersonnel(selected) ? "Archivé" : "Actif"} readOnly/></div><MultiSelectDropdown label="Sections" options={sectionOptions} values={sections} onChange={(values) => setSections(values as SchoolSection[])} placeholder={schoolSections.length ? "Non renseignée" : "Aucune section disponible"} disabled={user.role === "study_director"} required={selectedNeedsSections} /></EditSection>
        <EditSection title="4. FORMATION ET QUALIFICATIONS"><div className="grid min-w-0 gap-3 sm:grid-cols-2"><Field label="Niveau d’études" value={profileForm.educationLevel ?? ""} onChange={(educationLevel) => setProfileForm((current) => ({ ...current, educationLevel }))}/><Field label="Diplôme" value={profileForm.diploma ?? ""} onChange={(diploma) => setProfileForm((current) => ({ ...current, diploma }))}/><Field label="Spécialité" value={profileForm.specialty ?? ""} onChange={(specialty) => setProfileForm((current) => ({ ...current, specialty }))}/><Field label="Établissement de formation" value={profileForm.trainingInstitution ?? ""} onChange={(trainingInstitution) => setProfileForm((current) => ({ ...current, trainingInstitution }))}/><NativeField label="Année d’obtention" type="number" value={profileForm.graduationYear?.toString() ?? ""} onChange={(graduationYear) => setProfileForm((current) => ({ ...current, graduationYear: graduationYear ? Number(graduationYear) : undefined }))}/></div></EditSection>
        <EditSection title="5. INFORMATIONS COMPLÉMENTAIRES"><div className="grid min-w-0 gap-3 sm:grid-cols-2"><Field label="Personne à contacter" value={profileForm.emergencyContactName ?? ""} onChange={(emergencyContactName) => setProfileForm((current) => ({ ...current, emergencyContactName }))}/><Field label="Lien avec la personne" value={profileForm.emergencyContactRelationship ?? ""} onChange={(emergencyContactRelationship) => setProfileForm((current) => ({ ...current, emergencyContactRelationship }))}/><Field label="Téléphone de la personne à contacter" value={profileForm.emergencyContactPhone ?? ""} onChange={(emergencyContactPhone) => setProfileForm((current) => ({ ...current, emergencyContactPhone }))}/></div></EditSection>
        <EditSection title="6. OBSERVATIONS"><label className="grid min-w-0 gap-1 text-sm font-semibold">Observations<textarea className="input min-h-32 min-w-0 resize-y" value={profileForm.observations ?? ""} onChange={(event) => setProfileForm((current) => ({ ...current, observations: event.target.value }))}/></label></EditSection>
        <EditSection title="7. INFORMATIONS SYSTÈME — LECTURE SEULE"><NativeField label="Date d’établissement de la fiche" value={dateShown(selected.createdAt)} readOnly/></EditSection>
        {/* Maquette E4 (19/12/2026) : « Empreinte et carte » sous la fiche ; le numéro est le matricule sans tirets. */}
        <TerminalEnrollmentPanel schoolId={school.id} personType="personnel" personId={selected.id} />
        <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Le personnel n'a pas pu être chargé" /><ErrorNotice error={error} />
        <div className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={closeEdit}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void saveEdit()}><ButtonLoading busy={busy} label="Enregistrement de la fiche du personnel…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button></div>
      </div>
    </AdminDrawer>}

    {!readOnly && confirming && selected && (() => { const expectedConfirmation = confirming === "archive" ? "ARCHIVER PERSONNEL" : "DÉSARCHIVER PERSONNEL"; return <AdminDrawer title={confirming === "archive" ? "Archiver ce personnel\u00a0?" : "Désarchiver ce personnel\u00a0?"} closeLabel="Fermer la confirmation" onClose={() => { if (!busy) { setConfirming(undefined); setStatusConfirmation(""); } }}><p>{isServicePersonnel(selected) ? "La fiche administrative restera consultable dans les archives ; aucun compte Acadéa n'est concerné." : confirming === "archive" ? "Ce compte ne pourra plus accéder à Acadéa, mais son historique sera conservé." : "Ce compte pourra de nouveau accéder à Acadéa avec ses identifiants existants."}</p>{reactivationNeedsSections && (user.role === "school_admin" ? <div className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3" data-reactivation-sections><p className="text-sm font-semibold text-ink">Ce compte n'a aucune section. Choisissez sa section avant de le réactiver.</p><MultiSelectDropdown label="Sections" required options={sectionOptions} values={reactivationSections} onChange={(values) => setReactivationSections(values as SchoolSection[])} placeholder={schoolSections.length ? "Choisir une section" : "Aucune section disponible"} disabled={busy} /></div> : <Notice tone="wait" role="status">{REACTIVATION_ADMIN_ONLY_MESSAGE}</Notice>)}<Notice tone="wait">Saisissez exactement : {expectedConfirmation}</Notice><label className="grid gap-1 text-sm font-semibold">Confirmation<input className="input" value={statusConfirmation} disabled={busy} autoComplete="off" placeholder={expectedConfirmation} onChange={(event) => setStatusConfirmation(event.target.value)}/></label><div className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => { setConfirming(undefined); setStatusConfirmation(""); }}>Annuler</button><fieldset className="contents" disabled={reactivationBlocked}><button type="button" className={confirming === "archive" ? "rounded bg-red-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" : "primary-button justify-center"} disabled={busy || !confirmationMatches(statusConfirmation, expectedConfirmation)} onClick={() => void changeStatus()}><ButtonLoading busy={busy} label={confirming === "archive" ? "Archivage du personnel…" : "Désarchivage du personnel…"} shortLabel={confirming === "archive" ? "Archivage…" : "Désarchivage…"}>{confirming === "archive" ? "Archiver" : "Désarchiver"}</ButtonLoading></button></fieldset></div></AdminDrawer>; })()}
  </div>;
}

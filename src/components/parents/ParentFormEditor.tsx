import { countLabel } from "../../utils/plural";
import { useBackLevel, useDrawerLevel } from "../ui/drawerLevel";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Link2, X } from "lucide-react";
import { Field, FormPanel, PasswordField, PersonNameFields, autoLoginEmail, emptyPersonName, personNameDraftFrom, personNameDraftProblem, personNameOf, personNamePayload, type PersonNameDraft } from "../ui";
import { provisionParent, unlinkParentFromStudent, updateParentAccount } from "../../services/provisioning";
import { temporaryPasswordAfterPhoneChange } from "../../utils/temporaryPassword";
import { emptyParent, parentEmailDomain } from "../../utils/parents";
import { applyParentUnlinkResult, isExactParentStudentUnlinkConfirmation, PARENT_STUDENT_UNLINK_CONFIRMATION } from "../../utils/parentStudentLink";
import { schoolOptionDisplayName } from "../../utils/schoolOptions";
import type { AppData, AppUser, ParentProfile, School, SchoolYear, Student } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { Matricule } from "../ui/Matricule";
import { ButtonBar } from "../ui/ButtonBar";

type ParentFormYearData = {
  parents: ParentProfile[];
  students: Student[];
};

export function ParentFormEditor({
  data,
  yearData,
  school,
  year,
  updateData,
  initialParentId,
  requestId,
  createId,
}: {
  data: AppData;
  yearData: ParentFormYearData;
  school: School;
  year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
  initialParentId?: string;
  requestId: number;
  createId: (prefix: string) => string;
}) {
  const [form, setForm] = useState<ParentProfile>(() => emptyParent(school.id, year.id));
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; « fullName » reste « Nom Post-nom Prénom ».
  const [nameDraft, setNameDraft] = useState<PersonNameDraft>(emptyPersonName);
  const [initialGender, setInitialGender] = useState("");
  const [password, setPassword] = useState("");
  const [parentError, setParentError] = useState("");
  const [parentSuccess, setParentSuccess] = useState("");
  const [showParentPassword, setShowParentPassword] = useState(false);
  const [emailManuallyEdited, setEmailManuallyEdited] = useState(false);
  const [passwordManuallyEdited, setPasswordManuallyEdited] = useState(false);
  const [studentLinkSearch, setStudentLinkSearch] = useState("");
  const [studentSelectorOpen, setStudentSelectorOpen] = useState(false);
  const [studentUnlinkTarget, setStudentUnlinkTarget] = useState<string | null>(null);
  const [studentUnlinkConfirmation, setStudentUnlinkConfirmation] = useState("");
  const [studentUnlinkError, setStudentUnlinkError] = useState("");
  const [studentUnlinkBusy, setStudentUnlinkBusy] = useState(false);
  const [studentSectionFilter, setStudentSectionFilter] = useState("");
  const [studentClassFilter, setStudentClassFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const initializedRequestIdRef = useRef<number | null>(null);
  // Adresse : Prénom + Nom (sinon Post-nom + Nom) @ sigle de l'école ; chiffre ajouté si elle existe déjà.
  const generatedParentEmail = useMemo(() => autoLoginEmail(nameDraft, parentEmailDomain(school), [...data.users, ...data.parents].map((item) => item.email ?? "")), [data.parents, data.users, nameDraft, school]);
  function changeName(next: PersonNameDraft) {
    setNameDraft(next);
    setForm((current) => ({ ...current, fullName: personNameOf(next), gender: next.gender }));
  }
  const studentsById = useMemo(() => new Map(yearData.students.map((student) => [student.id, student])), [yearData.students]);
  const selectedLinkedStudents = useMemo(
    () => form.studentIds.map((studentId) => studentsById.get(studentId)).filter((student): student is Student => Boolean(student)),
    [form.studentIds, studentsById],
  );
  const sortedLinkStudents = useMemo(
    () =>
      yearData.students
        .filter((student) => student.schoolId === school.id && student.schoolYearId === year.id && (!student.status || student.status === "ACTIVE"))
        .sort((first, second) =>
        `${first.nom} ${first.postnom} ${first.prenom}`.replace(/\s+/g, " ").trim().localeCompare(`${second.nom} ${second.postnom} ${second.prenom}`.replace(/\s+/g, " ").trim(), "fr"),
      ),
    [school.id, year.id, yearData.students],
  );
  const studentSections = useMemo(
    () => Array.from(new Set(sortedLinkStudents.map((student) => student.section).filter((section): section is NonNullable<Student["section"]> => Boolean(section)))).sort(),
    [sortedLinkStudents],
  );
  const studentClasses = useMemo(
    () => Array.from(new Set(sortedLinkStudents.filter((student) => !studentSectionFilter || student.section === studentSectionFilter).map((student) => student.className))).sort(),
    [sortedLinkStudents, studentSectionFilter],
  );
  const normalizedStudentLinkSearch = studentLinkSearch.trim().toLocaleLowerCase("fr");
  const studentLinkSearchResults = useMemo(() => {
    return sortedLinkStudents.filter((student) => {
      const classLabel = student.option?.trim() ? `${student.className} ${schoolOptionDisplayName(school, student.option)}` : student.className;
      const haystack = [
        student.nom,
        student.postnom,
        student.prenom,
        `${student.nom} ${student.postnom} ${student.prenom}`.replace(/\s+/g, " ").trim(),
        student.matricule,
        classLabel,
      ]
        .join(" ")
        .toLocaleLowerCase("fr");
      return (!normalizedStudentLinkSearch || haystack.includes(normalizedStudentLinkSearch)) &&
        (!studentSectionFilter || student.section === studentSectionFilter) &&
        (!studentClassFilter || student.className === studentClassFilter);
    });
  }, [normalizedStudentLinkSearch, sortedLinkStudents, studentClassFilter, studentSectionFilter, school]);

  const savedParent = form.id.startsWith("new") ? undefined : yearData.parents.find((item) => item.id === form.id);
  const entered = (value: Partial<ParentProfile>) => JSON.stringify([value.fullName ?? "", value.gender ?? "", value.phone ?? "", value.address ?? "", [...(value.studentIds ?? [])].sort(), savedParent ? value.email ?? "" : ""]);
  useDrawerLevel({
    dirty: entered(form) !== entered(savedParent ?? {}) || (!savedParent && (emailManuallyEdited || passwordManuallyEdited)),
    locked: saving || studentUnlinkBusy,
  });
  // Liste des élèves à lier, puis confirmation de déliaison : chacune est un niveau ; ✕, Retour et Annuler la ferment seule.
  const closeStudentSelector = useBackLevel(studentSelectorOpen, () => setStudentSelectorOpen(false));
  const cancelStudentUnlink = useBackLevel(Boolean(studentUnlinkTarget), () => closeStudentUnlink());

  useEffect(() => {
    if (initializedRequestIdRef.current === requestId) return;
    initializedRequestIdRef.current = requestId;
    const parent = initialParentId ? yearData.parents.find((item) => item.id === initialParentId) : undefined;
    setForm(parent ?? { ...emptyParent(school.id, year.id), email: "" });
    setNameDraft(personNameDraftFrom(parent));
    setInitialGender(parent?.gender ?? "");
    setPassword("");
    setParentError("");
    setParentSuccess("");
    setShowParentPassword(false);
    setEmailManuallyEdited(false);
    setPasswordManuallyEdited(false);
    setStudentLinkSearch("");
    setStudentSelectorOpen(false);
    setStudentUnlinkTarget(null);
    setStudentUnlinkConfirmation("");
    setStudentUnlinkError("");
    setStudentUnlinkBusy(false);
    setStudentSectionFilter("");
    setStudentClassFilter("");
  }, [generatedParentEmail, initialParentId, requestId, school.id, year.id, yearData.parents]);

  // Création seulement : l'adresse suit le nom tant qu'elle n'a pas été tapée à la main. Une fiche existante ne change jamais seule.
  useEffect(() => {
    if (!form.id.startsWith("new") || emailManuallyEdited) return;
    setForm((current) => (current.id.startsWith("new") && current.email !== generatedParentEmail ? { ...current, email: generatedParentEmail } : current));
  }, [emailManuallyEdited, form.id, generatedParentEmail]);

  async function saveParentProfile() {
    setParentError("");
    setParentSuccess("");
    const nameProblem = personNameDraftProblem(nameDraft, initialGender);
    if (nameProblem) { setParentError(nameProblem); return; }
    if (!form.email || !form.phone) return;

    const isNew = form.id.startsWith("new");
    let parentId = isNew ? createId("parent") : form.id;
    const existingUser = data.users.find((item) => item.id === form.userId || item.parentId === parentId);
    let confirmedParent: ParentProfile | undefined;
    let confirmedUser: AppUser | undefined;
    if (isNew && !password) {
      setParentError("Mot de passe requis pour créer le compte de connexion du parent.");
      return;
    }
    let userId = existingUser?.id ?? form.userId;
    if (isNew) {
      setSaving(true);
      try {
        const provisioned = await provisionParent({
          schoolId: school.id,
          schoolYearId: year.id,
          parentId,
          name: personNameOf(nameDraft),
          ...personNamePayload(nameDraft),
          autoEmail: !emailManuallyEdited,
          email: form.email,
          password,
          phone: form.phone,
          address: form.address,
          studentIds: form.studentIds,
          status: form.status ?? "active",
        });
        // A recovered server receipt may refer to the first attempt's ID.
        parentId = provisioned.parent.id;
        userId = provisioned.user.id;
        confirmedParent = provisioned.parent;
        confirmedUser = provisioned.user;
      } catch (error) {
        setParentError(error instanceof Error ? `Provisionnement parent impossible : ${userFacingError(error, "erreur inconnue")}` : "Provisionnement parent impossible.");
        return;
      } finally {
        setSaving(false);
      }
    }
    if (!userId) {
      setParentError("Compte utilisateur parent introuvable. Modification du parent impossible sans recréer le compte.");
      return;
    }
    // 10/12/2026 (accord de Pacifique) : fiche existante. Nom, sexe, adresse de connexion, téléphone et adresse passent
    // par le serveur, qui change aussi le compte de connexion (avant, seule la fiche changeait).
    if (!isNew && savedParent) {
      const identityChanged = savedParent.fullName !== personNameOf(nameDraft) || (savedParent.gender ?? "") !== nameDraft.gender
        || Boolean(savedParent.lastName || savedParent.middleName || savedParent.firstName) && ((savedParent.lastName ?? "") !== nameDraft.lastName || (savedParent.middleName ?? "") !== nameDraft.middleName || (savedParent.firstName ?? "") !== nameDraft.firstName)
        || savedParent.email.trim().toLowerCase() !== form.email.trim().toLowerCase() || savedParent.phone !== form.phone || (savedParent.address ?? "") !== (form.address ?? "");
      if (identityChanged) {
        setSaving(true);
        try {
          const saved = await updateParentAccount({ schoolId: school.id, parentId, ...personNamePayload(nameDraft), email: form.email.trim(), phone: form.phone.trim(), address: form.address ?? "" });
          confirmedParent = { ...saved.parent, studentIds: form.studentIds };
          confirmedUser = saved.user;
        } catch (error) {
          setParentError(userFacingError(error, "Modification du parent impossible."));
          return;
        } finally {
          setSaving(false);
        }
      }
    }
    const parent: ParentProfile = confirmedParent ?? {
      ...form,
      id: parentId,
      userId,
      schoolId: school.id,
      schoolYearId: year.id,
      status: form.status ?? "active",
      studentIds: form.studentIds,
    };
    const parentUser: AppUser = confirmedUser ?? {
      id: userId,
      name: parent.fullName,
      email: parent.email,
      role: "parent",
      schoolId: school.id,
      activeSchoolYearId: year.id,
      parentId: parent.id,
      studentIds: parent.studentIds,
      status: parent.status,
      phone: parent.phone,
      address: parent.address,
    };
    const nextParents = isNew ? [...data.parents, parent] : data.parents.map((item) => (item.id === parent.id ? parent : item));
    const nextUsers = isNew ? [...data.users, parentUser] : existingUser ? data.users.map((item) => (item.id === userId ? { ...item, ...parentUser } : item)) : data.users;
    const nextStudents = data.students.map((student) => {
      if (parent.studentIds.includes(student.id)) return { ...student, parentId: parent.id };
      if (student.parentId === parent.id) return { ...student, parentId: undefined };
      return student;
    });

    const studentLinksChanged = !isNew && JSON.stringify([...(savedParent?.studentIds ?? [])].sort()) !== JSON.stringify([...parent.studentIds].sort());
    if (isNew || !studentLinksChanged) {
      // Déjà enregistré par le serveur (création, ou nom et coordonnées) : rien à réécrire depuis l'appareil.
      updateData({ parents: nextParents, users: nextUsers, students: nextStudents }, { persist: false });
    } else {
      // Liens avec les élèves : enregistrés depuis l'appareil comme avant, et SEULEMENT eux (fiche déjà connue + nouveaux
      // liens), pour rester dans ce que les règles permettent au Secrétariat. Le compte `users` n'est jamais écrit ici ;
      // le nom et l'adresse renvoyés par le serveur sont ensuite affichés sans nouvelle écriture.
      const linksOnly = data.parents.map((item) => (item.id === parent.id ? { ...item, studentIds: parent.studentIds } : item));
      updateData({ parents: linksOnly, students: nextStudents });
      updateData({ parents: nextParents, users: nextUsers }, { persist: false });
    }
    setForm({ ...emptyParent(school.id, year.id), email: "" });
    setNameDraft(emptyPersonName());
    setInitialGender("");
    setPassword("");
    setEmailManuallyEdited(false);
    setPasswordManuallyEdited(false);
    setStudentLinkSearch("");
    setStudentSelectorOpen(false);
    setStudentSectionFilter("");
    setStudentClassFilter("");
    if (isNew) {
      setParentSuccess(`Compte parent créé avec succès. Adresse de connexion : ${parentUser.email}. Il peut maintenant se connecter avec son e-mail et son mot de passe.`);
    } else {
      setParentSuccess("Fiche parent enregistrée.");
    }
  }

  function toggleLinkedStudent(studentId: string) {
    setForm((current) => ({
      ...current,
      studentIds: current.studentIds.includes(studentId) ? current.studentIds.filter((id) => id !== studentId) : [...current.studentIds, studentId],
    }));
  }

  function requestRemoveLinkedStudent(studentId: string) {
    setStudentUnlinkTarget(studentId);
    setStudentUnlinkConfirmation("");
    setStudentUnlinkError("");
  }

  function closeStudentUnlink() {
    if (studentUnlinkBusy) return;
    setStudentUnlinkTarget(null);
    setStudentUnlinkConfirmation("");
    setStudentUnlinkError("");
  }

  async function confirmStudentUnlink() {
    if (!studentUnlinkTarget || studentUnlinkBusy) return;
    if (!isExactParentStudentUnlinkConfirmation(studentUnlinkConfirmation)) {
      setStudentUnlinkError(`Veuillez saisir exactement ${PARENT_STUDENT_UNLINK_CONFIRMATION}.`);
      return;
    }
    const target = studentsById.get(studentUnlinkTarget);
    if (!form.id.startsWith("new") && (!target || target.parentId !== form.id)) {
      setStudentUnlinkError("La relation parent-élève n'est pas cohérente côté serveur.");
      return;
    }
    setStudentUnlinkBusy(true);
    setStudentUnlinkError("");
    try {
      if (!form.id.startsWith("new") && target) {
        const result = await unlinkParentFromStudent({
          schoolId: school.id,
          schoolYearId: year.id,
          studentId: target.id,
          parentId: form.id,
          confirmation: PARENT_STUDENT_UNLINK_CONFIRMATION,
        });
        updateData(applyParentUnlinkResult(data, {
          studentId: target.id,
          parentId: form.id,
          parentStudentIds: result.parentStudentIds,
        }), { persist: false });
      }
      setForm((current) => ({ ...current, studentIds: current.studentIds.filter((id) => id !== studentUnlinkTarget) }));
      setStudentUnlinkTarget(null);
      setStudentUnlinkConfirmation("");
      setStudentUnlinkError("");
    } catch (error) {
      setStudentUnlinkError(userFacingError(error, "Déliaison de l'élève impossible."));
    } finally {
      setStudentUnlinkBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-3">
      <ErrorNotice error={parentError} onRetry={() => void saveParentProfile()} />
      {parentSuccess && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{parentSuccess}</p>}
      <FormPanel title="">
        <PersonNameFields value={nameDraft} onChange={changeName} />
        <Field
          label="Téléphone"
          value={form.phone}
          onChange={(value) => {
            setForm({ ...form, phone: value });
            if (form.id.startsWith("new")) setPassword(temporaryPasswordAfterPhoneChange({ nextPhone: value, currentPassword: password, manuallyEdited: passwordManuallyEdited }));
          }}
        />
        <Field
          label="Adresse e-mail"
          value={form.email}
          onChange={(value) => {
            setForm({ ...form, email: value });
            if (form.id.startsWith("new")) setEmailManuallyEdited(true);
          }}
          type="email"
        />
        <Field label="Adresse physique" value={form.address} onChange={(value) => setForm({ ...form, address: value })} />
        {form.id.startsWith("new") && (
          <PasswordField
            label="Mot de passe temporaire"
            value={password}
            onChange={(value) => {
              setPassword(value);
              setPasswordManuallyEdited(true);
            }}
            visible={showParentPassword}
            onToggle={() => setShowParentPassword(!showParentPassword)}
          />
        )}
        <button type="button" onClick={() => setStudentSelectorOpen(true)} className="secondary-button button-text w-full justify-center whitespace-nowrap px-2">
          <Link2 className="h-4 w-4" /> Lier à un élève <span className="font-normal text-slate-500">(facultatif)</span>
        </button>
        {studentSelectorOpen && (
          <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-slate-50 p-3" aria-label="Sélectionner les élèves à lier">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-ink">Sélectionner un ou plusieurs élèves</p>
              <button type="button" onClick={closeStudentSelector} className="rounded p-2 text-slate-500 hover:bg-white" aria-label="Fermer le sélecteur d'élèves"><X className="h-4 w-4" /></button>
            </div>
            <input value={studentLinkSearch} onChange={(event) => setStudentLinkSearch(event.target.value)} className="input" placeholder="Nom, matricule ou classe" />
            <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-2">
              <select value={studentSectionFilter} onChange={(event) => { setStudentSectionFilter(event.target.value); setStudentClassFilter(""); }} className="input" aria-label="Filtrer par section">
                <option value="">Toutes les sections</option>
                {studentSections.map((section) => <option key={section} value={section}>{section}</option>)}
              </select>
              <select value={studentClassFilter} onChange={(event) => setStudentClassFilter(event.target.value)} className="input" aria-label="Filtrer par classe">
                <option value="">Toutes les classes</option>
                {studentClasses.map((className) => <option key={className} value={className}>{className}</option>)}
              </select>
            </ButtonBar>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded border border-slate-200 bg-white p-2 scrollbar-thin">
            {studentLinkSearchResults.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun élève trouvé.</p>}
            {studentLinkSearchResults.map((student) => {
              const isSelected = form.studentIds.includes(student.id);
              const classLabel = student.option?.trim() ? `${student.className} ${schoolOptionDisplayName(school, student.option)}` : student.className;
              return (
                <button
                  key={student.id}
                  onClick={() => toggleLinkedStudent(student.id)}
                  disabled={Boolean(student.parentId && student.parentId !== form.id)}
                  className={`w-full rounded border p-3 text-left text-sm transition ${
                    isSelected ? "border-blue-200 bg-blue-50" : student.parentId && student.parentId !== form.id ? "cursor-not-allowed border-slate-100 bg-slate-100 opacity-60" : "border-slate-100 bg-slate-50 hover:border-blue-200 hover:bg-blue-50"
                  }`}
                  type="button"
                >
                  <p className="font-semibold text-ink">{`${student.nom} ${student.postnom} ${student.prenom}`.replace(/\s+/g, " ").trim()}</p>
                  <p className="text-xs text-slate-500">
                    {classLabel}{student.matricule ? <> · <Matricule value={student.matricule} /></> : ""}{student.parentId && student.parentId !== form.id ? " · déjà lié" : ""}
                  </p>
                </button>
              );
            })}
            </div>
          </section>
        )}
        {selectedLinkedStudents.length > 0 && (
          <div className="grid gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm">
            <p className="font-semibold text-ink">{countLabel(selectedLinkedStudents.length, "élève lié", "élèves liés")}</p>
            <div className="grid gap-2">
              {selectedLinkedStudents.map((student) => {
                const classLabel = student.option?.trim() ? `${student.className} ${schoolOptionDisplayName(school, student.option)}` : student.className;
                const studentLabel = `${student.nom} ${student.postnom} ${student.prenom}`.replace(/\s+/g, " ").trim();
                return (
                  <div key={student.id} className="flex min-w-0 items-center justify-between gap-3 rounded bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{studentLabel}</p>
                      <p className="truncate text-xs text-slate-500">{classLabel}{student.matricule ? <> · <Matricule value={student.matricule} /></> : ""}</p>
                    </div>
                    <button
                      onClick={() => requestRemoveLinkedStudent(student.id)}
                      disabled={studentUnlinkBusy}
                      className="shrink-0 rounded-full p-1 text-slate-500 transition hover:bg-slate-100 hover:text-red-600"
                      type="button"
                      aria-label={`Retirer ${studentLabel}`}
                    >
                      X
                    </button>
                  </div>
              );
            })}
            </div>
            {studentUnlinkTarget && (
              <div className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="dialog" aria-label="Confirmer la déliaison de l'élève">
                <p>Vous êtes sur le point de délier cet élève du parent.</p>
                <p>Pour confirmer, saisissez exactement : <strong>{PARENT_STUDENT_UNLINK_CONFIRMATION}</strong></p>
                <label className="grid gap-1 font-semibold">
                  Confirmation
                  <input className="input bg-white" value={studentUnlinkConfirmation} disabled={studentUnlinkBusy} placeholder={PARENT_STUDENT_UNLINK_CONFIRMATION} onChange={(event) => setStudentUnlinkConfirmation(event.target.value)} />
                </label>
                <ErrorNotice error={studentUnlinkError} onRetry={() => void confirmStudentUnlink()} />
                <ButtonBar className="grid grid-cols-2 gap-2">
                  <button type="button" className="secondary-button justify-center" disabled={studentUnlinkBusy} onClick={cancelStudentUnlink}>Annuler</button>
                  <button type="button" className="rounded bg-red-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" disabled={studentUnlinkBusy || !isExactParentStudentUnlinkConfirmation(studentUnlinkConfirmation)} onClick={() => void confirmStudentUnlink()}>{studentUnlinkBusy ? "Déliaison…" : "Confirmer la déliaison"}</button>
                </ButtonBar>
              </div>
            )}
          </div>
        )}
        <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
          <button
            onClick={() => {
              setForm({ ...emptyParent(school.id, year.id), email: generatedParentEmail });
              setPassword("");
              setEmailManuallyEdited(false);
              setPasswordManuallyEdited(false);
              setStudentLinkSearch("");
            }}
            className="secondary-button"
          >
            Annuler
          </button>
          <button onClick={saveParentProfile} className="primary-button"><CheckCircle2 className="h-4 w-4" /> Enregistrer</button>
        </ButtonBar>
      </FormPanel>
    </div>
  );
}

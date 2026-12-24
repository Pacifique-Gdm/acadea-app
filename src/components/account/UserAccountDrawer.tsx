// 9/12/2026 (accord de Pacifique) : tiroir « Modifier l'utilisateur » du Super admin.
// Nom, Post-nom, Prénom et Sexe pour tous (10/12/2026 ; pour le personnel, les mêmes cases que la fiche, donc un seul
// nom ; ancien compte sans cases : l'ancien nom complet dans « Nom »), adresse de connexion (jamais changée seule),
// nouveau mot de passe (vide = inchangé ; l'ancien n'est jamais visible). Aucune donnée financière n'est chargée.
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { TerminalEnrollmentPanel } from "../biometrics/TerminalEnrollmentPanel";
import { AdminDrawer, ErrorNotice, PasswordField, PersonNameFields, DEFAULT_PERSON_GENDER, emptyPersonName, personNameDraftEditProblem, oldNameInOneBox, OLD_NAME_MESSAGE, type PersonNameDraft } from "../ui";
import { SexToVerifyMark } from "../ui/SexToVerifyMark";

const PERSONNEL_ROLES = ["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "pedagogical_advisor", "orientation_advisor"];
/** 23/12/2026 (« Sexe obligatoire ») : membre du personnel sans sexe ou « sexe à vérifier » : la liste reste vide (« à vérifier »). */
const sexPendingOf = (loaded: ManagedAccountDetail | null) => Boolean(loaded && PERSONNEL_ROLES.includes(loaded.account.role) && (!loaded.gender || loaded.sexToVerify));
import { roleLabel } from "../../utils/roleLabels";
import { isValidProvisioningPhone } from "../../utils/schoolAccountCredentials";
import { generatePassword, loadManagedAccount, PASSWORD_MIN_LENGTH, saveManagedAccount, type ManagedAccount, type ManagedAccountDetail, type NameParts } from "../../services/userAccounts";
import { Notice } from "../ui/Notice";
import { LoadingSkeleton } from "../ui/Skeleton";
import { ButtonLoading } from "../ui";

const inputClass = "input min-w-0 w-full";

function TextField({ label, value, onChange, type = "text", disabled, help }: { label: string; value: string; onChange: (value: string) => void; type?: string; disabled?: boolean; help?: string }) {
  return <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">
    {label}
    <input className={inputClass} type={type} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} autoComplete="off" />
    {help && <span className="break-words text-xs font-normal text-slate-500">{help}</span>}
  </label>;
}

function shownDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function UserAccountDrawer({ userId, context, schoolId, administrator = false, onClose, onSaved }: {
  userId: string; context?: string;
  /** École du compte : avec elle, un membre du personnel voit sa partie « Empreinte et carte » (19/12/2026). */
  schoolId?: string | null;
  /** « Modifier l'administrateur » du Super admin (maquette E6). */
  administrator?: boolean;
  onClose: () => void; onSaved: (account: ManagedAccount) => void;
}) {
  const [detail, setDetail] = useState<ManagedAccountDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [parts, setParts] = useState<PersonNameDraft>(emptyPersonName);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [success, setSuccess] = useState("");
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    loadManagedAccount(userId).then((loaded) => {
      if (!active) return;
      setDetail(loaded);
      setEmail(loaded.account.email);
      setPhone(loaded.phone);
      // 23/12/2026 (« Sexe obligatoire ») : personnel sans sexe ou à vérifier : liste vide, jamais Masculin mis en silence ;
      // les autres comptes (parents, coordination) gardent Masculin préchoisi (décision du 11/12).
      setParts({ ...(loaded.nameParts ?? { lastName: loaded.account.name, middleName: "", firstName: "" }), gender: sexPendingOf(loaded) ? "" : loaded.gender || DEFAULT_PERSON_GENDER });
    }).catch((cause) => { if (active) setLoadError(cause); });
    return () => { active = false; };
  }, [userId]);

  const personnel = PERSONNEL_ROLES.includes(detail?.account.role ?? "");
  const sexPending = sexPendingOf(detail) && !parts.gender;
  const initialParts: NameParts = detail?.nameParts ?? { lastName: detail?.account.name ?? "", middleName: "", firstName: "" };
  // 23/12/2026 : sexe à choisir (liste vide) = pas une saisie tant que rien n'est choisi ; choisir, même « Masculin » déjà
  // enregistré, confirme le sexe et s'enregistre. Pour les autres comptes sans sexe, le formulaire affiche le sexe par
  // défaut ; ce n'est pas une saisie non plus : ✕ et Retour ferment sans « Abandonner la saisie ? ».
  const genderTyped = sexPendingOf(detail) ? Boolean(parts.gender) : parts.gender !== (detail?.gender || DEFAULT_PERSON_GENDER);
  const nameChanged = (["lastName", "middleName", "firstName"] as const).some((key) => parts[key].trim() !== initialParts[key]) || genderTyped;
  // Petit lot 2 : téléphone remis ; vide au départ et laissé vide = inchangé.
  const phoneChanged = phone.trim() !== (detail?.phone ?? "");
  const emailChanged = email.trim().toLowerCase() !== (detail?.account.email ?? "").toLowerCase();
  const dirty = Boolean(detail) && (nameChanged || phoneChanged || emailChanged || Boolean(password));
  // Sexe pas encore choisi : mot de passe, téléphone, adresse… s'enregistrent sans envoyer de sexe (rien d'inventé).
  const nameProblem = personNameDraftEditProblem(sexPending ? { ...parts, gender: "M" } : parts, initialParts, detail?.gender ?? "");
  const problem = !detail ? "" : nameProblem ? nameProblem
    : phoneChanged && !isValidProvisioningPhone(phone) ? "Téléphone invalide : au moins 6 chiffres (ex. +243 812 345 678)."
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "Adresse de connexion invalide."
      : password && password.length < PASSWORD_MIN_LENGTH ? `Le mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`
        : "";
  // 24/12/2026 (Pacifique) : « Enregistrer » gris avec une saisie en cours : la raison est toujours écrite juste au-dessus.
  const blockedReason = dirty && !saving && !problem.startsWith("Téléphone") ? problem : "";

  async function save() {
    if (!detail || inFlight.current || problem || !dirty) return;
    inFlight.current = true; setSaving(true); setError(""); setSuccess("");
    try {
      const saved = await saveManagedAccount({ userId, email: email.trim(), nameParts: { lastName: parts.lastName.trim(), middleName: parts.middleName.trim(), firstName: parts.firstName.trim() }, ...(sexPending ? {} : { gender: parts.gender }), ...(phoneChanged ? { phone: phone.trim() } : {}), ...(password ? { password } : {}) });
      setDetail({ ...detail, account: saved.account, nameParts: saved.nameParts ?? detail.nameParts, gender: saved.gender || parts.gender, sexToVerify: parts.gender ? undefined : detail.sexToVerify, phone: saved.phone || phone.trim(), history: [{ at: new Date().toISOString(), actorName: "Vous", byOwner: false, changes: saved.changes }, ...detail.history].slice(0, 5) });
      setEmail(saved.account.email); setPhone(saved.phone || phone.trim()); if (saved.nameParts) setParts({ ...saved.nameParts, gender: saved.gender || parts.gender });
      setPassword(""); setPasswordVisible(false);
      setSuccess(password ? "Modification enregistrée. Donnez le nouveau mot de passe à la personne." : "Modification enregistrée.");
      onSaved(saved.account);
    } catch (cause) {
      setError(cause);
    } finally {
      inFlight.current = false; setSaving(false);
    }
  }

  const subtitle = [detail ? roleLabel(detail.account.role) : "", context].filter(Boolean).join(" · ");
  return <AdminDrawer title={administrator ? "Modifier l'administrateur" : "Modifier l'utilisateur"} closeLabel="Fermer la modification de l'utilisateur" onClose={onClose} width={personnel && schoolId ? "full" : "default"} dirty={dirty} locked={saving}
    footer={<div className="grid min-w-0 gap-2">
      {blockedReason && <div className="min-w-0" data-user-account-blocked><Notice tone="wait">{blockedReason}</Notice></div>}
      <div className="grid min-w-0 grid-cols-2 gap-2">
      <button type="button" className="secondary-button w-full min-w-0 justify-center" disabled={saving} onClick={onClose}>Annuler</button>
      <button type="button" className="primary-button w-full min-w-0 justify-center" disabled={!detail || saving || Boolean(problem) || !dirty} onClick={() => void save()} data-user-account-save>
        <CheckCircle2 className="h-4 w-4 shrink-0" /> <ButtonLoading busy={saving} label="Enregistrement du compte…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading>
      </button>
      </div>
    </div>}>
    <form className="grid min-w-0 gap-3" data-user-account-form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {subtitle && <p className="break-words text-sm text-slate-500">{subtitle}</p>}
      {!detail && !loadError && <LoadingSkeleton label="Chargement du compte…" shape="rows" count={3} />}
      <ErrorNotice error={loadError} />
      {detail && <>
        <PersonNameFields value={parts} disabled={saving} onChange={setParts} />
        {sexPending && <SexToVerifyMark who="personnel" inForm />}
        {oldNameInOneBox(parts, initialParts) && <Notice tone="info">{OLD_NAME_MESSAGE}</Notice>}
        {personnel && <p className="break-words text-xs text-slate-500">Mêmes cases que la fiche du personnel : le nom change dans le compte et dans la fiche en même temps.</p>}
        <TextField label="Téléphone" type="tel" value={phone} disabled={saving} onChange={setPhone} />
        {phoneChanged && !isValidProvisioningPhone(phone) && <Notice tone="error" data-user-account-phone-error>Téléphone invalide : au moins 6 chiffres (ex. +243 812 345 678).</Notice>}
        <TextField label="Adresse de connexion" type="email" value={email} disabled={saving} onChange={setEmail}
          help="C'est l'adresse tapée sur l'écran de connexion. Elle n'a pas besoin d'être une vraie boîte mail." />
        <div className="grid min-w-0 gap-1">
          <PasswordField label="Nouveau mot de passe" value={password} onChange={setPassword} visible={passwordVisible} onToggle={() => setPasswordVisible((value) => !value)}
            placeholder="Laisser vide pour ne pas le changer" autoComplete="new-password" disabled={saving} minLength={PASSWORD_MIN_LENGTH} />
          <span className="break-words text-xs text-slate-500">L'ancien mot de passe n'est jamais visible. Au moins {PASSWORD_MIN_LENGTH} caractères.</span>
        </div>
        <button type="button" className="secondary-button w-full min-w-0 justify-center" disabled={saving} onClick={() => { setPassword(generatePassword()); setPasswordVisible(true); }} data-generate-password>
          <RefreshCw className="h-4 w-4 shrink-0" /> Générer un mot de passe
        </button>
        <p className="break-words rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Donnez le nouveau mot de passe à la personne. Elle pourra le garder, ou le changer quand elle veut depuis son Menu. Rien ne l'y oblige.</p>
        <ErrorNotice error={error} />
        {success && <Notice tone="info" role="status">{success}</Notice>}
        {personnel && schoolId && <TerminalEnrollmentPanel schoolId={schoolId} personType="personnel" personId={userId} administrator={administrator} />}
        {detail.history.length > 0 && <div className="grid min-w-0 gap-2" data-user-account-history>
          <p className="text-xs font-bold text-slate-600">Dernières modifications</p>
          {detail.history.map((line, index) => <p key={`${line.at}-${index}`} className="break-words border-l-4 border-mint pl-3 text-xs text-slate-600">
            {shownDate(line.at)} · {line.byOwner ? "la personne elle-même" : line.actorName || "Super admin"} · {line.changes || "modification"}
          </p>)}
        </div>}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </>}
    </form>
  </AdminDrawer>;
}

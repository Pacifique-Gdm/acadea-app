// 9/12/2026 (accord de Pacifique) : tiroir « Modifier l'utilisateur » du Super admin.
// Nom (Nom, Postnom, Prénom pour le personnel : les mêmes cases que la fiche, donc un seul nom), adresse de connexion,
// nouveau mot de passe (vide = inchangé ; l'ancien n'est jamais visible). Aucune donnée financière n'est chargée.
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { AdminDrawer, ErrorNotice, PasswordField } from "../ui";
import { roleLabel } from "../../utils/roleLabels";
import { isValidProvisioningPhone } from "../../utils/schoolAccountCredentials";
import { generatePassword, loadManagedAccount, PASSWORD_MIN_LENGTH, saveManagedAccount, type ManagedAccount, type ManagedAccountDetail, type NameParts } from "../../services/userAccounts";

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

export function UserAccountDrawer({ userId, context, onClose, onSaved }: { userId: string; context?: string; onClose: () => void; onSaved: (account: ManagedAccount) => void }) {
  const [detail, setDetail] = useState<ManagedAccountDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [name, setName] = useState("");
  const [parts, setParts] = useState<NameParts>({ lastName: "", middleName: "", firstName: "" });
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
      setName(loaded.account.name);
      setEmail(loaded.account.email);
      setPhone(loaded.phone);
      if (loaded.nameParts) setParts(loaded.nameParts);
    }).catch((cause) => { if (active) setLoadError(cause); });
    return () => { active = false; };
  }, [userId]);

  const personnel = Boolean(detail?.nameParts);
  const initialParts = detail?.nameParts;
  const nameChanged = personnel
    ? (["lastName", "middleName", "firstName"] as const).some((key) => parts[key].trim() !== (initialParts?.[key] ?? ""))
    : name.trim() !== (detail?.account.name ?? "");
  // Petit lot 2 : téléphone remis ; vide au départ et laissé vide = inchangé.
  const phoneChanged = phone.trim() !== (detail?.phone ?? "");
  const emailChanged = email.trim().toLowerCase() !== (detail?.account.email ?? "").toLowerCase();
  const dirty = Boolean(detail) && (nameChanged || phoneChanged || emailChanged || Boolean(password));
  const nameMissing = personnel ? !parts.lastName.trim() && !parts.middleName.trim() && !parts.firstName.trim() : !name.trim();
  const problem = !detail ? "" : nameMissing ? "Le nom est requis."
    : phoneChanged && !isValidProvisioningPhone(phone) ? "Téléphone invalide : au moins 6 chiffres (ex. +243 812 345 678)."
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? "Adresse de connexion invalide."
      : password && password.length < PASSWORD_MIN_LENGTH ? `Le mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`
        : "";

  async function save() {
    if (!detail || inFlight.current || problem || !dirty) return;
    inFlight.current = true; setSaving(true); setError(""); setSuccess("");
    try {
      const saved = await saveManagedAccount({ userId, email: email.trim(), ...(personnel ? { nameParts: { lastName: parts.lastName.trim(), middleName: parts.middleName.trim(), firstName: parts.firstName.trim() } } : { name: name.trim() }), ...(phoneChanged ? { phone: phone.trim() } : {}), ...(password ? { password } : {}) });
      setDetail({ ...detail, account: saved.account, nameParts: saved.nameParts ?? detail.nameParts, phone: saved.phone || phone.trim(), history: [{ at: new Date().toISOString(), actorName: "Vous", byOwner: false, changes: saved.changes }, ...detail.history].slice(0, 5) });
      setName(saved.account.name); setEmail(saved.account.email); setPhone(saved.phone || phone.trim()); if (saved.nameParts) setParts(saved.nameParts);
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
  return <AdminDrawer title="Modifier l'utilisateur" closeLabel="Fermer la modification de l'utilisateur" onClose={onClose} dirty={dirty} locked={saving}
    footer={<div className="grid min-w-0 grid-cols-2 gap-2">
      <button type="button" className="secondary-button w-full min-w-0 justify-center" disabled={saving} onClick={onClose}>Annuler</button>
      <button type="button" className="primary-button w-full min-w-0 justify-center" disabled={!detail || saving || Boolean(problem) || !dirty} onClick={() => void save()} data-user-account-save>
        <CheckCircle2 className="h-4 w-4 shrink-0" /> {saving ? "Enregistrement…" : "Enregistrer"}
      </button>
    </div>}>
    <form className="grid min-w-0 gap-3" data-user-account-form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {subtitle && <p className="break-words text-sm text-slate-500">{subtitle}</p>}
      {!detail && !loadError && <p role="status" className="text-sm text-slate-500">Chargement…</p>}
      <ErrorNotice error={loadError} />
      {detail && <>
        {personnel
          ? <>
              <TextField label="Nom" value={parts.lastName} disabled={saving} onChange={(lastName) => setParts({ ...parts, lastName })} />
              <TextField label="Postnom" value={parts.middleName} disabled={saving} onChange={(middleName) => setParts({ ...parts, middleName })} />
              <TextField label="Prénom" value={parts.firstName} disabled={saving} onChange={(firstName) => setParts({ ...parts, firstName })} />
              <p className="break-words text-xs text-slate-500">Mêmes cases que la fiche du personnel : le nom change dans le compte et dans la fiche en même temps.</p>
            </>
          : <TextField label="Nom" value={name} disabled={saving} onChange={setName} />}
        <TextField label="Téléphone" type="tel" value={phone} disabled={saving} onChange={setPhone} />
        {phoneChanged && !isValidProvisioningPhone(phone) && <p className="break-words text-xs font-semibold text-red-700" data-user-account-phone-error>Téléphone invalide : au moins 6 chiffres (ex. +243 812 345 678).</p>}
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
        {success && <p role="status" className="break-words rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{success}</p>}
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

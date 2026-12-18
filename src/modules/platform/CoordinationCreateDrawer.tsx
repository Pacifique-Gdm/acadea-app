import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { AdminDrawer, PasswordField, PersonNameFields, autoLoginEmail, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload, type PersonNameDraft } from "../../components/ui";
import { loginEmailDomain } from "../../../api/_lib/personName.js";
import type { School } from "../../types";
import { createCoordination } from "../../services/coordinationService";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { ButtonLoading } from "../../components/ui";

export function CoordinationCreateDrawer({ schools, onClose, onSuccess }: { schools: School[]; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe du Coordinateur ; adresse = Prénom + Nom @ sigle de la Coordination,
  // tant qu'elle n'a pas été tapée à la main (un chiffre est ajouté par le serveur si elle existe déjà).
  const [coordinatorNameDraft, setCoordinatorNameDraft] = useState<PersonNameDraft>(emptyPersonName);
  const [coordinatorEmail, setCoordinatorEmail] = useState("");
  const [coordinatorEmailEdited, setCoordinatorEmailEdited] = useState(false);
  const suggestedCoordinatorEmail = useMemo(() => autoLoginEmail(coordinatorNameDraft, loginEmailDomain(code.trim() || name.trim())), [code, coordinatorNameDraft, name]);
  useEffect(() => { if (!coordinatorEmailEdited) setCoordinatorEmail(suggestedCoordinatorEmail); }, [coordinatorEmailEdited, suggestedCoordinatorEmail]);
  const [coordinatorPassword, setCoordinatorPassword] = useState("");
  const [selectedSchools, setSelectedSchools] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const availableSchools = schools.filter((school) => !school.activeCoordinationId);
  const toggleSchool = (schoolId: string) => setSelectedSchools((current) => current.includes(schoolId) ? current.filter((id) => id !== schoolId) : [...current, schoolId]);

  async function submit() {
    const nameProblem = personNameDraftProblem(coordinatorNameDraft);
    if (nameProblem) { setError(nameProblem); return; }
    if (!name.trim() || !coordinatorEmail.includes("@") || coordinatorPassword.length < 6 || selectedSchools.length === 0) {
      setError("Nom, Coordinateur, mot de passe et au moins une école sont requis.");
      return;
    }
    setBusy(true); setError("");
    try {
      await createCoordination({ name: name.trim(), code: code.trim() || undefined, phone: phone.trim() || undefined, email: email.trim() || undefined, address: address.trim() || undefined, schoolIds: selectedSchools, coordinator: { name: personNameOf(coordinatorNameDraft), ...personNamePayload(coordinatorNameDraft), autoEmail: !coordinatorEmailEdited, email: coordinatorEmail.trim(), password: coordinatorPassword } });
      onSuccess(); onClose();
    } catch (cause) { setError(userFacingError(cause, "Création impossible.")); }
    finally { setBusy(false); }
  }

  return <AdminDrawer title="Créer Coordination" closeLabel="Fermer la création de Coordination" onClose={() => !busy && onClose()}>
    <div className="grid min-w-0 gap-3" data-form-grid>
      <label className="grid gap-1 text-sm font-medium">Nom<input className="input" value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="grid gap-1 text-sm font-medium">Code / sigle<input className="input" value={code} onChange={(event) => setCode(event.target.value)} /></label>
      <label className="grid gap-1 text-sm font-medium">Téléphone<input className="input" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
      <label className="grid gap-1 text-sm font-medium">E-mail institutionnel<input className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label className="col-span-full grid gap-1 text-sm font-medium">Adresse<input className="input" value={address} onChange={(event) => setAddress(event.target.value)} /></label>
      <p className="col-span-full text-sm font-semibold text-slate-700">Coordinateur</p>
      <div className="col-span-full min-w-0"><PersonNameFields value={coordinatorNameDraft} onChange={setCoordinatorNameDraft} /></div>
      <label className="grid gap-1 text-sm font-medium">E-mail Coordinateur<input className="input" type="email" value={coordinatorEmail} onChange={(event) => { setCoordinatorEmail(event.target.value); setCoordinatorEmailEdited(true); }} /></label>
      <PasswordField label="Mot de passe temporaire" value={coordinatorPassword} onChange={setCoordinatorPassword} minLength={6}/>
      <fieldset className="grid gap-2 rounded border p-3"><legend className="px-1 text-sm font-semibold">Écoles rattachées</legend>{availableSchools.map((school) => <label key={school.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedSchools.includes(school.id)} onChange={() => toggleSchool(school.id)} />{schoolChoiceLabel(school, availableSchools)}</label>)}{availableSchools.length === 0 && <p className="text-sm text-slate-500">Aucune école disponible.</p>}</fieldset>
      <ErrorNotice error={error} onRetry={() => void submit()} />
      <button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void submit()}><Plus className="h-4 w-4" /> <ButtonLoading busy={busy} label="Création de la Coordination…" shortLabel="Création…">{"Créer"}</ButtonLoading></button>
    </div>
  </AdminDrawer>;
}

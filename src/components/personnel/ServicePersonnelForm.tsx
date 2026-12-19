import { useState, type FormEvent } from "react";
import { Field, PersonNameFields, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload } from "../ui";
import { createServicePersonnel } from "../../services/personnel";
import { TerminalEnrollmentPanel } from "../biometrics/TerminalEnrollmentPanel";
import { isValidProvisioningPhone } from "../../utils/schoolAccountCredentials";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { Notice } from "../ui/Notice";
import { ButtonLoading } from "../ui";

export const SERVICE_PERSONNEL_FUNCTIONS = [
  "Vigile", "Gardien", "Agent de sécurité", "Agent d'entretien", "Personnel de ménage",
  "Intendant", "Jardinier", "Technicien", "Agent de maintenance", "Autre fonction",
] as const;

export function ServicePersonnelForm({ schoolId, onCreated }: { schoolId: string; onCreated?: () => void }) {
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; le nom enregistré reste « Nom Post-nom Prénom ».
  const [nameDraft, setNameDraft] = useState(emptyPersonName);
  const [phone, setPhone] = useState("");
  const [jobTitle, setJobTitle] = useState<string>(SERVICE_PERSONNEL_FUNCTIONS[0]);
  const [otherJobTitle, setOtherJobTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  // Maquette E3 (19/12/2026) : après « Créer », le numéro pour le terminal du nouveau membre.
  const [created, setCreated] = useState<{ id: string; matricule: string | null } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(""); setSuccess(""); setCreated(null);
    const nameProblem = personNameDraftProblem(nameDraft);
    if (nameProblem) { setError(nameProblem); return; }
    if (!isValidProvisioningPhone(phone) || jobTitle === "Autre fonction" && !otherJobTitle.trim()) {
      setError("Téléphone valide et fonction professionnelle sont requis.");
      return;
    }
    setBusy(true);
    try {
      const result = await createServicePersonnel({ schoolId, name: personNameOf(nameDraft), ...personNamePayload(nameDraft), phone: phone.trim(), jobTitle, otherJobTitle: jobTitle === "Autre fonction" ? otherJobTitle.trim() : undefined });
      setNameDraft(emptyPersonName()); setPhone(""); setJobTitle(SERVICE_PERSONNEL_FUNCTIONS[0]); setOtherJobTitle("");
      setSuccess("Fiche du personnel créée sans compte Acadéa.");
      const personnel = (result as { personnel?: { id?: string; matricule?: string } } | undefined)?.personnel;
      if (personnel?.id) setCreated({ id: personnel.id, matricule: personnel.matricule ?? null });
      onCreated?.();
    } catch (cause) {
      setError(userFacingError(cause, "Création du personnel impossible."));
    } finally { setBusy(false); }
  }

  return <form onSubmit={(event) => void submit(event)} className="grid min-w-0 gap-4" data-form-grid>
    <PersonNameFields value={nameDraft} onChange={setNameDraft} />
    <Field label="Téléphone" value={phone} onChange={setPhone}/>
    <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">Fonction professionnelle
      <select className="input min-w-0" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)}>{SERVICE_PERSONNEL_FUNCTIONS.map((title) => <option key={title} value={title}>{title}</option>)}</select>
    </label>
    {jobTitle === "Autre fonction" && <Field label="Préciser la fonction" value={otherJobTitle} onChange={setOtherJobTitle}/>}
    <ErrorNotice error={error} />
    {success && <Notice tone="info" role="status">{success}</Notice>}
    {created && <TerminalEnrollmentPanel schoolId={schoolId} personType="personnel" personId={created.id} matricule={created.matricule} />}
    <button type="submit" className="primary-button justify-center" disabled={busy}><ButtonLoading busy={busy} label="Création du personnel…" shortLabel="Création…">{"Créer le personnel sans compte"}</ButtonLoading></button>
  </form>;
}

import { useState, type FormEvent } from "react";
import { ButtonBar } from "../ui/ButtonBar";
import { Field, PersonNameFields, emptyPersonName, personNameDraftProblem, personNameOf, personNamePayload } from "../ui";
import { createServicePersonnel } from "../../services/personnel";
import { TerminalEnrollmentPanel } from "../biometrics/TerminalEnrollmentPanel";
import { terminalNumberOf } from "../../utils/terminalNumber";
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
      const createdName = personNameOf(nameDraft);
      const result = await createServicePersonnel({ schoolId, name: personNameOf(nameDraft), ...personNamePayload(nameDraft), phone: phone.trim(), jobTitle, otherJobTitle: jobTitle === "Autre fonction" ? otherJobTitle.trim() : undefined });
      setNameDraft(emptyPersonName()); setPhone(""); setJobTitle(SERVICE_PERSONNEL_FUNCTIONS[0]); setOtherJobTitle("");
      const personnel = (result as { personnel?: { id?: string; matricule?: string } } | undefined)?.personnel;
      // 19/12/2026 (Pacifique) : les cases se vident pour le membre suivant ; le numéro du membre créé n'est plus
      // montré dans « Empreinte et carte » (il semblait appartenir au formulaire vide), mais dans ce message, avec son nom.
      setSuccess(personnel?.matricule ? `${createdName} enregistré(e) · matricule ${personnel.matricule} · numéro pour le terminal ${terminalNumberOf(personnel.matricule)}.` : `${createdName} enregistré(e).`);
      if (personnel?.id) setCreated({ id: personnel.id, matricule: personnel.matricule ?? null });
      onCreated?.();
    } catch (cause) {
      setError(userFacingError(cause, "Création du personnel impossible."));
    } finally { setBusy(false); }
  }

  // Une nouvelle saisie commence : le numéro du membre précédent n'est plus montré (« Donné dès l'enregistrement »).
  const startNew = () => { if (created) { setCreated(null); setSuccess(""); } };
  return <form onSubmit={(event) => void submit(event)} onInput={startNew} className="grid min-w-0 gap-4" data-form-grid>
    <Notice tone="info">Ce membre du personnel n’aura pas de compte Acadéa.</Notice>
    <PersonNameFields value={nameDraft} onChange={setNameDraft} />
    <Field label="Téléphone" value={phone} onChange={setPhone}/>
    <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">Fonction professionnelle
      <select className="input min-w-0" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)}>{SERVICE_PERSONNEL_FUNCTIONS.map((title) => <option key={title} value={title}>{title}</option>)}</select>
    </label>
    {jobTitle === "Autre fonction" && <Field label="Préciser la fonction" value={otherJobTitle} onChange={setOtherJobTitle}/>}
    <ErrorNotice error={error} />
    {success && <Notice tone="info" role="status">{success}</Notice>}
    {/* Maquette E3 : avant l'enregistrement « Donné dès l'enregistrement » ; après, le numéro du membre créé. */}
    <TerminalEnrollmentPanel key={created?.id ?? "nouveau"} schoolId={schoolId} personType="personnel" personId={null} matricule={null} />
    <ButtonBar phoneOnly><button type="submit" className="primary-button justify-center" disabled={busy}><ButtonLoading busy={busy} label="Création du personnel…" shortLabel="Création…">{"Créer le personnel sans compte"}</ButtonLoading></button></ButtonBar>
  </form>;
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdminDrawer, PasswordField, PersonNameFields, autoLoginEmail, emptyPersonName, personNameDraftFrom, personNameDraftProblem, personNameOf, personNamePayload, type PersonNameDraft } from "../../components/ui";
import { loginEmailDomain } from "../../../api/_lib/personName.js";
import { UserAccountDrawer } from "../../components/account/UserAccountDrawer";
import type { AppUser, Coordination } from "../../types";
import { createCoordinator, setCoordinatorStatus, updateCoordinationAsSuperAdmin, updateCoordinator } from "../../services/coordinationService";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading, LoadingSkeleton } from "../../components/ui";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { Reserved } from "../../components/ui/Reserved";

export function CoordinationAdminActions({ coordination, coordinators, coordinatorsLoaded = true, children, onClose }: { coordination: Coordination; coordinators: AppUser[]; coordinatorsLoaded?: boolean; children: ReactNode; onClose: () => void }) {
  const [panel, setPanel] = useState<"edit" | "coordinators" | "add-coordinator" | null>(null);
  const [values, setValues] = useState({ name: "", code: "", phone: "", email: "", address: "" });
  const [editor, setEditor] = useState<"new" | AppUser | null>(null);
  const [identity, setIdentity] = useState({ name: "", phone: "", email: "", password: "" });
  // 10/12/2026 : Nom, Post-nom, Prénom et Sexe ; à l'ajout, adresse = Prénom + Nom @ sigle de la Coordination tant
  // qu'elle n'a pas été tapée à la main. En modification, l'adresse ne change jamais toute seule.
  const [nameDraft, setNameDraft] = useState<PersonNameDraft>(emptyPersonName);
  const [initialGender, setInitialGender] = useState("");
  const [emailEdited, setEmailEdited] = useState(false);
  const suggestedEmail = useMemo(() => autoLoginEmail(nameDraft, loginEmailDomain(coordination.code || coordination.name), coordinators.map((user) => user.email ?? "")), [coordination.code, coordination.name, coordinators, nameDraft]);
  useEffect(() => { if (editor === "new" && !emailEdited) setIdentity((current) => current.email === suggestedEmail ? current : { ...current, email: suggestedEmail }); }, [editor, emailEdited, suggestedEmail]);
  // 9/12/2026 : nouveau mot de passe donné par le Super admin (tiroir « Modifier l'utilisateur »).
  const [passwordTarget, setPasswordTarget] = useState("");
  const [removeTarget, setRemoveTarget] = useState<AppUser | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const inFlight = useRef(false);
  const users = coordinators.filter((user) => user.coordinationId === coordination.id && !user.removedAt);
  async function run(action: () => Promise<unknown>, success: string) {
    if (inFlight.current) return false;
    inFlight.current = true; setBusy(true); setError(""); setMessage("");
    try { await action(); setMessage(success); setEditor(null); setIdentity({ name: "", email: "", phone: "", password: "" }); setRemoveTarget(null); setConfirmation(""); return true; }
    catch (cause) { setError(userFacingError(cause, "Opération impossible.")); return false; }
    finally { inFlight.current = false; setBusy(false); }
  }
  function editUser(user: "new" | AppUser) {
    setEditor(user); setError(""); setMessage(""); setRemoveTarget(null);
    setIdentity(user === "new" ? { name: "", email: "", phone: "", password: "" } : { name: user.name, email: user.email, phone: user.phone ?? "", password: "" });
    setNameDraft(user === "new" ? emptyPersonName() : personNameDraftFrom(user)); setInitialGender(user === "new" ? "" : user.gender ?? ""); setEmailEdited(false);
  }
  function closePanel() {
    if (busy) return;
    setPanel(panel === "add-coordinator" ? "coordinators" : null); setEditor(null); setIdentity({ name: "", email: "", phone: "", password: "" }); setRemoveTarget(null); setConfirmation(""); setError("");
  }
  return <AdminDrawer key={panel ?? "details"} title={panel === "edit" ? "Modifier la Coordination" : panel === "coordinators" ? "Coordinateurs" : panel === "add-coordinator" ? "Ajouter coordinateur" : coordination.name} closeLabel={panel === "add-coordinator" ? "Retour aux Coordinateurs" : panel ? "Retour aux informations de la Coordination" : "Fermer la fiche Coordination"} onClose={panel ? closePanel : onClose}>
    <section className="grid min-w-0 gap-3" aria-label="Gestion de la Coordination">
    {!panel && <>
    <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
      <button type="button" disabled={busy} className="secondary-button min-w-0 justify-center" onClick={() => { setPanel("edit"); setError(""); setMessage(""); setValues({ name: coordination.name, code: coordination.code ?? "", phone: coordination.phone ?? "", email: coordination.email ?? "", address: coordination.address ?? "" }); }}>Modifier</button>
      <button type="button" disabled={busy} className="secondary-button min-w-0 justify-center" onClick={() => { setPanel("coordinators"); setError(""); setMessage(""); }}>Coordinateurs</button>
    </ButtonBar>
    {children}
    </>}
    <ErrorNotice error={error} />
    {message && <Notice tone="info" role="status">{message}</Notice>}
    {panel === "edit" && <form className="grid min-w-0 gap-3" data-form-grid="single" onSubmit={(event) => { event.preventDefault(); void run(() => updateCoordinationAsSuperAdmin(coordination.id, values), "Coordination modifiée.").then((saved) => { if (saved) setPanel(null); }); }}>
      {([ ["name", "Nom"], ["code", "Code / sigle"], ["phone", "Téléphone"], ["email", "E-mail institutionnel"], ["address", "Adresse"] ] as const).map(([key, label]) => <label key={key} className={`grid min-w-0 gap-1 text-sm${key === "address" ? " col-span-full" : ""}`}>{label}<input className="input min-w-0" disabled={busy} required={key === "name"} type={key === "email" ? "email" : "text"} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })}/></label>)}
      <button type="submit" disabled={busy} className="primary-button justify-center"><ButtonLoading busy={busy} label="Enregistrement de la Coordination…" shortLabel="Enregistrement…">{"Enregistrer la Coordination"}</ButtonLoading></button>
    </form>}
    {passwordTarget && <UserAccountDrawer key={passwordTarget} userId={passwordTarget} context={coordination.name} onClose={() => setPasswordTarget("")} onSaved={() => setMessage("Compte du Coordinateur modifié.")} />}
    {panel === "coordinators" && <div className="grid min-w-0 gap-3">
      <button type="button" disabled={busy || coordination.status !== "active"} className="primary-button w-full min-w-0 justify-center" onClick={() => { editUser("new"); setPanel("add-coordinator"); }}>Ajouter coordinateur</button>
      {!coordinatorsLoaded ? <LoadingSkeleton label="Chargement des Coordinateurs…" shape="rows" count={2} /> : users.length === 0 && <p>Aucun Coordinateur.</p>}
      {users.map((user) => <article key={user.id} className="grid min-w-0 gap-2 rounded border p-3" aria-label={`Coordinateur ${user.name}`}><strong className="break-words">{user.name}</strong><p className="break-all text-sm">{user.email}</p><p className="text-sm">{user.phone || "—"} · {user.status === "inactive" || user.active === false ? "Suspendu" : "Actif"}</p><ButtonBar className="grid min-w-0 grid-cols-3 gap-2" data-coordinator-actions>
        <button type="button" disabled={busy} className="secondary-button h-full min-w-0 justify-center whitespace-normal px-2 text-center" onClick={() => editUser(user)}>Modifier</button>
        <button type="button" disabled={busy} className="secondary-button h-full min-w-0 justify-center whitespace-normal px-2 text-center" onClick={() => void run(() => setCoordinatorStatus(coordination.id, user.id, user.status === "inactive" || user.active === false ? "reactivate-coordinator" : "suspend-coordinator"), "État du Coordinateur mis à jour.")}><Reserved longest="Suspendre">{user.status === "inactive" || user.active === false ? "Réactiver" : "Suspendre"}</Reserved></button>
        <button type="button" disabled={busy} className="secondary-button h-full min-w-0 justify-center whitespace-normal px-2 text-center text-red-700" onClick={() => { setRemoveTarget(user); setConfirmation(""); setEditor(null); }}>Supprimer</button>
      </ButtonBar><button type="button" disabled={busy} className="secondary-button w-full min-w-0 justify-center" onClick={() => setPasswordTarget(user.id)} data-coordinator-password>Mot de passe et connexion</button></article>)}
      {removeTarget && <div role="alertdialog" aria-label="Supprimer le Coordinateur" className="grid min-w-0 gap-3 rounded border border-red-200 p-3"><BackLevel close={() => { if (!busy) setRemoveTarget(null); }} /><p>Supprimer l'accès de {removeTarget.name} ? La Coordination, ses écoles et les historiques seront conservés.</p><label className="grid gap-1 text-sm">Tapez SUPPRIMER CE COORDINATEUR<input className="input min-w-0" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={busy}/></label><ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setRemoveTarget(null)}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy || confirmation !== "SUPPRIMER CE COORDINATEUR"} onClick={() => void run(() => setCoordinatorStatus(coordination.id, removeTarget.id, "remove-coordinator", confirmation), "Accès du Coordinateur supprimé.")}>Confirmer la suppression</button></ButtonBar></div>}
    </div>}
    {editor && (panel === "coordinators" || panel === "add-coordinator") && <form className="grid min-w-0 gap-3 rounded border p-3" data-form-grid="single" aria-label={editor === "new" ? "Ajouter coordinateur" : "Modifier le Coordinateur"} onSubmit={(event) => { event.preventDefault(); const nameProblem = personNameDraftProblem(nameDraft, initialGender); if (nameProblem) { setError(nameProblem); return; } const { password, ...rest } = identity; const fields = { ...rest, name: personNameOf(nameDraft), ...personNamePayload(nameDraft), ...(editor === "new" ? { autoEmail: !emailEdited } : {}) }; void run(() => editor === "new" ? createCoordinator(coordination.id, { ...fields, password }) : updateCoordinator(coordination.id, editor.id, fields), editor === "new" ? "Coordinateur ajouté." : "Coordinateur modifié.").then((saved) => { if (saved && editor === "new") setPanel("coordinators"); }); }}>
        <PersonNameFields value={nameDraft} onChange={setNameDraft} disabled={busy} />
        {([ ["email", "E-mail Coordinateur"], ["phone", "Téléphone Coordinateur"] ] as const).map(([key, label]) => <label key={key} className="grid min-w-0 gap-1 text-sm">{label}<input className="input min-w-0" disabled={busy} required={key !== "phone"} type={key === "email" ? "email" : "text"} value={identity[key]} onChange={(event) => { setIdentity({ ...identity, [key]: event.target.value }); if (key === "email") setEmailEdited(true); }}/></label>)}
        {editor === "new" && <PasswordField label="Mot de passe temporaire" value={identity.password} onChange={(password) => setIdentity({ ...identity, password })} minLength={6} disabled={busy}/>}
        <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" disabled={busy} className="secondary-button justify-center" onClick={() => { setEditor(null); setPanel("coordinators"); setIdentity({ name: "", email: "", phone: "", password: "" }); }}>Annuler</button><button type="submit" disabled={busy} className="primary-button justify-center">Enregistrer</button></ButtonBar>
      </form>}
    </section>
  </AdminDrawer>;
}

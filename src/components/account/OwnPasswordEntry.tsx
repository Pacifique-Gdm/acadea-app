// 9/12/2026 (accord de Pacifique) : « Changer mon mot de passe », dans le Menu de chaque rôle.
// Mot de passe actuel, puis le nouveau deux fois. Rien d'obligatoire : la personne le change quand elle veut.
// Firebase vérifie l'ancien et enregistre le nouveau dans le navigateur ; le serveur écrit seulement la trace.
import { useRef, useState } from "react";
import type { MenuToolTrigger } from "../ui/MenuFamilies";
import { CheckCircle2, KeyRound } from "lucide-react";
import { AdminDrawer, ErrorNotice, PasswordField } from "../ui";
import { changeOwnPassword, ownPasswordProblem, PASSWORD_MIN_LENGTH } from "../../services/userAccounts";
import { Notice } from "../ui/Notice";
import { ButtonLoading } from "../ui";
import { ButtonBar } from "../ui/ButtonBar";

export function OwnPasswordEntry({ email, trigger }: { email?: string; trigger?: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const inFlight = useRef(false);

  function reset() { setCurrent(""); setNext(""); setConfirmation(""); setError(""); setDone(false); }
  function close() { if (inFlight.current) return; setOpen(false); reset(); }

  const problem = ownPasswordProblem(current, next, confirmation);
  const ruleMet = next.length >= PASSWORD_MIN_LENGTH && next === confirmation;

  async function save() {
    if (inFlight.current || problem) { if (problem) setError(problem); return; }
    inFlight.current = true; setSaving(true); setError("");
    try {
      await changeOwnPassword(current, next);
      setCurrent(""); setNext(""); setConfirmation(""); setDone(true);
    } catch (cause) {
      setError(cause);
    } finally {
      inFlight.current = false; setSaving(false);
    }
  }

  const dirty = !done && Boolean(current || next || confirmation);
  return <>
    {trigger ? trigger(() => { reset(); setOpen(true); }) : <button type="button" data-own-password-entry onClick={() => { reset(); setOpen(true); }}
      className="min-w-0 rounded border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-mint">
      <span className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><KeyRound className="h-5 w-5" /></span>
        <span className="min-w-0">
          <span className="block break-words font-bold text-ink">Changer mon mot de passe</span>
          <span className="mt-1 block break-words text-sm text-slate-500">Mot de passe actuel, puis le nouveau deux fois.</span>
        </span>
      </span>
    </button>}
    {open && <AdminDrawer title="Changer mon mot de passe" closeLabel="Fermer le changement de mot de passe" onClose={close} dirty={dirty} locked={saving}
      footer={done
        ? <button type="button" className="primary-button w-full justify-center" onClick={close}>Fermer</button>
        : <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
            <button type="button" className="secondary-button w-full min-w-0 justify-center" disabled={saving} onClick={close}>Annuler</button>
            <button type="button" className="primary-button w-full min-w-0 justify-center" disabled={saving || Boolean(problem)} onClick={() => void save()} data-own-password-save>
              <CheckCircle2 className="h-4 w-4 shrink-0" /> <ButtonLoading busy={saving} label="Enregistrement du mot de passe…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading>
            </button>
          </ButtonBar>}>
      <form className="grid min-w-0 gap-3" data-own-password-form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {email && <p className="break-words text-sm text-slate-500">Compte : {email}</p>}
        {/* Champ caché pour les gestionnaires de mots de passe du navigateur (adresse du compte). */}
        {email && <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
        {done
          ? <Notice tone="info" role="status" data-own-password-done>Mot de passe changé. Il servira à votre prochaine connexion.</Notice>
          : <>
              <PasswordField label="Mot de passe actuel" value={current} onChange={(value) => { setCurrent(value); setError(""); }} autoComplete="current-password" disabled={saving} />
              <PasswordField label="Nouveau mot de passe" value={next} onChange={(value) => { setNext(value); setError(""); }} autoComplete="new-password" disabled={saving} minLength={PASSWORD_MIN_LENGTH} />
              <PasswordField label="Confirmer le nouveau mot de passe" value={confirmation} onChange={(value) => { setConfirmation(value); setError(""); }} autoComplete="new-password" disabled={saving} minLength={PASSWORD_MIN_LENGTH} />
              <p className={`text-xs font-semibold ${ruleMet ? "text-mint" : "text-amber-700"}`}>Au moins {PASSWORD_MIN_LENGTH} caractères, et les deux nouveaux identiques.</p>
              <ErrorNotice error={error} />
              <p className="break-words rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">Si vous avez oublié votre mot de passe actuel, contactez l'équipe ACADÉA, demandez-leur de vous en donner un nouveau.</p>
              <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
            </>}
      </form>
    </AdminDrawer>}
  </>;
}

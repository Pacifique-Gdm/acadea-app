// « Empreinte et carte » (maquettes E1 à E6 validées par Pacifique le 19/12/2026) : sous le vrai formulaire de
// l'élève, du membre du personnel ou de l'administrateur. L'empreinte et la carte s'enregistrent sur le terminal,
// jamais dans Acadéa ; Acadéa montre seulement le numéro à taper (le matricule sans tirets) et ce que les
// passages reçus ont montré. Rien ne s'enregistre depuis ce panneau.
import { useEffect, useState } from "react";
import { Check, Copy, Minus } from "lucide-react";
import { requestPersonBiometricStatus, type PersonBiometricStatus } from "../../services/provisioning";
import { dateHourText } from "../../utils/schoolTime.js";
import { terminalNumberOf } from "../../utils/terminalNumber";


function StateLine({ label, at, testId }: { label: "Empreinte" | "Carte"; at: string | null; testId: string }) {
  const done = Boolean(at);
  const feminine = "enregistrée";
  return <div className="flex min-w-0 items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-b-0" data-testid={testId} data-state={done ? "done" : "not-yet"}>
    <div className="min-w-0">
      <p className="break-words text-sm font-bold text-ink">{label} : {done ? feminine : `pas encore ${feminine}`}</p>
      <p className="break-words text-xs text-slate-500">{done ? `premier passage ${dateHourText(at, undefined)}` : "se met à jour toute seule au premier passage"}</p>
    </div>
    {done ? <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-label="enregistrée" /> : <Minus className="h-5 w-5 shrink-0 text-slate-400" aria-label="pas encore" />}
  </div>;
}

export function TerminalEnrollmentPanel({ schoolId, personType, personId, matricule, administrator = false }: {
  schoolId?: string | null;
  personType: "student" | "personnel";
  /** Absent avant le premier enregistrement : seul le numéro (s'il est connu) est montré. */
  personId?: string | null;
  /** Matricule déjà connu de l'écran ; sinon il vient du serveur. */
  matricule?: string | null;
  /** Création d'école / modification de l'administrateur (Super admin). */
  administrator?: boolean;
}) {
  const [status, setStatus] = useState<PersonBiometricStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!schoolId || !personId) return undefined;
    let active = true;
    requestPersonBiometricStatus({ schoolId, personType, personId })
      .then((loaded) => { if (active) setStatus(loaded); })
      // Compte qui n'a pas le droit de voir ces états : la partie reste cachée (rien à deviner).
      .catch(() => { if (active) setHidden(true); });
    return () => { active = false; };
  }, [schoolId, personType, personId]);

  if (hidden && !matricule) return null;
  const number = terminalNumberOf(matricule) || status?.terminalNumber || "";
  const copy = () => {
    if (!number || !navigator.clipboard) return;
    void navigator.clipboard.writeText(number).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); });
  };

  return <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3 shadow-sm sm:p-4" data-terminal-enrollment>
    <div className="min-w-0">
      <h3 className="break-words text-base font-bold text-ink">Empreinte et carte</h3>
      <p className="break-words text-sm text-slate-600">
        Elles s’enregistrent sur le terminal, jamais dans Acadéa. {administrator ? "Numéro de l’administrateur : son matricule sans tirets." : "Le numéro est le matricule sans tirets."}
      </p>
    </div>
    <div className="flex min-w-0 items-center justify-between gap-3 rounded bg-slate-100 p-3">
      <div className="min-w-0">
        <p className="text-xs text-slate-600">Numéro pour le terminal</p>
        {number
          ? <p className="whitespace-nowrap font-mono text-lg font-bold text-ink" data-terminal-number>{number}</p>
          : <p className="break-words text-sm font-semibold text-slate-600" data-terminal-number-missing>{personId ? "Sans matricule : le numéro apparaîtra dès que le matricule sera donné." : "Donné dès l’enregistrement (le matricule sans tirets)."}</p>}
      </div>
      {number && <button type="button" className="secondary-button shrink-0" onClick={copy} data-copy-terminal-number>
        <Copy className="h-4 w-4 shrink-0" /> {copied ? "Copié" : "Copier"}
      </button>}
    </div>
    <div className="grid min-w-0">
      <StateLine label="Empreinte" at={status?.fingerprintAt ?? null} testId="enrollment-fingerprint" />
      <StateLine label="Carte" at={status?.cardAt ?? null} testId="enrollment-card" />
    </div>
    <p className="break-words rounded bg-sky-50 p-3 text-sm text-sky-900">Sur le terminal : « Ajouter une personne », tapez ce numéro, puis posez le doigt et passez la carte.</p>
  </section>;
}

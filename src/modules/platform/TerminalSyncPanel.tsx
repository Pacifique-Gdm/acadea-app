// Lot 2 présence par empreintes : partie Super admin d'un terminal (maquette P1 validée par Pacifique, 19/12/2026).
// - Connexion d'Acadéa Sync : clé créée, annulée ou remplacée ; la clé n'est montrée qu'UNE fois (le serveur
//   n'en garde que l'empreinte) ;
// - Vérification exigée : « Carte ou empreinte » (par défaut) ou « Carte et empreinte » ;
// - Heure du terminal : écart d'horloge mesuré et fuseau, lus sur la fiche du terminal.
// Tout passe par le serveur (`manage-school`, Super admin seulement) ; chaque action y est tracée.
import { useState } from "react";
import { Copy } from "lucide-react";
import { manageTerminal } from "../../services/provisioning";
import type { BiometricTerminal } from "../../types";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { Notice } from "../../components/ui/Notice";
import { dateHourText } from "../../utils/schoolTime.js";
import { Line, Pill } from "../biometrics/PresenceDeskPage";
import { driftText, schoolZoneLabel } from "../biometrics/presenceDesk";

type Rule = "card_or_fingerprint" | "card_and_fingerprint";

function Block({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <div className="grid min-w-0 content-start gap-2 rounded border border-slate-200 bg-white p-3">
    <div className="min-w-0"><h4 className="break-words font-bold text-ink">{title}</h4><p className="break-words text-sm text-slate-600">{description}</p></div>
    {children}
  </div>;
}

export function TerminalSyncPanel({ terminal, timeZone }: { terminal: BiometricTerminal; timeZone?: string }) {
  const [local, setLocal] = useState<Partial<BiometricTerminal>>({});
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const current = { ...terminal, ...local };
  const keyStatus = current.keyStatus;
  const rule: Rule = current.verificationRule === "card_and_fingerprint" ? "card_and_fingerprint" : "card_or_fingerprint";
  const disabled = current.status === "disabled" || Boolean(current.replacedByTerminalId);

  async function run(name: string, action: () => Promise<void>) {
    setBusy(name); setError(null);
    try { await action(); } catch (failure) { setError(failure); } finally { setBusy(""); }
  }
  const issue = () => run("issue", async () => {
    const result = await manageTerminal({ action: "terminal-key-issue", terminalId: terminal.id });
    setKey(result.key ?? ""); setCopied(false);
    setLocal((value) => ({ ...value, keyStatus: "active", keyIssuedAt: result.issuedAt ?? new Date().toISOString(), keyRevokedAt: null }));
  });
  const revoke = () => run("revoke", async () => {
    const result = await manageTerminal({ action: "terminal-key-revoke", terminalId: terminal.id });
    setKey(""); setConfirmRevoke(false);
    setLocal((value) => ({ ...value, keyStatus: "revoked", keyRevokedAt: result.revokedAt ?? new Date().toISOString() }));
  });
  const choose = (next: Rule) => next !== rule && run(`rule:${next}`, async () => {
    await manageTerminal({ action: "terminal-verification-rule", terminalId: terminal.id, verificationRule: next });
    setLocal((value) => ({ ...value, verificationRule: next }));
  });
  const copy = () => {
    if (!key || !navigator.clipboard) return;
    void navigator.clipboard.writeText(key).then(() => setCopied(true));
  };

  const keyPill = keyStatus === "active" ? <Pill tone="ok">Active</Pill> : keyStatus === "revoked" ? <Pill tone="bad">Annulée</Pill> : <Pill tone="grey">Aucune clé</Pill>;
  const drift = typeof current.lastClockOffsetSeconds === "number" ? current.lastClockOffsetSeconds : null;

  return <div className="mt-4 grid min-w-0 gap-3 lg:grid-cols-2" data-terminal-sync={terminal.id}>
    <ErrorNotice error={error} className="lg:col-span-2" />
    <Block title="Connexion d'Acadéa Sync" description="La clé permet à Acadéa Sync d'envoyer les passages de CE terminal, pour CETTE école seulement.">
      <div className="grid min-w-0">
        <Line label="Clé">{keyPill}</Line>
        {current.keyIssuedAt && <Line label="Créée">{dateHourText(current.keyIssuedAt, timeZone)}</Line>}
        {keyStatus === "revoked" && current.keyRevokedAt && <Line label="Annulée">{dateHourText(current.keyRevokedAt, timeZone)}</Line>}
        <Line label="Dernier envoi reçu">{current.lastSyncAt ? dateHourText(current.lastSyncAt, timeZone) : "aucun"}</Line>
      </div>
      {disabled
        ? <p className="text-sm text-slate-600">Terminal désactivé ou remplacé : aucune clé.</p>
        : <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={() => void issue()}>
            <ButtonLoading busy={busy === "issue"} label="Création de la clé…" shortLabel="Création…">{keyStatus === "active" ? "Nouvelle clé" : "Créer la clé"}</ButtonLoading>
          </button>
          {keyStatus === "active" && (confirmRevoke
            ? <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void revoke()}>
              <ButtonLoading busy={busy === "revoke"} label="Annulation…" shortLabel="Annulation…">Confirmer l'annulation</ButtonLoading>
            </button>
            : <button type="button" className="inline-flex items-center justify-center rounded bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-100" disabled={Boolean(busy)} onClick={() => setConfirmRevoke(true)}>Annuler la clé</button>)}
        </div>}
      {confirmRevoke && <p className="text-sm text-slate-600">Après l'annulation, Acadéa Sync ne pourra plus rien envoyer pour ce terminal.</p>}
      {keyStatus === "active" && <Notice tone="info">« Nouvelle clé » remplace l'ancienne : Acadéa Sync devra recevoir la nouvelle.</Notice>}
    </Block>

    {key && <Block title="Clé créée : à copier maintenant" description="Elle ne sera plus jamais montrée. Collez-la vous-même dans Acadéa Sync, ne l'écrivez nulle part.">
      <p className="break-all rounded bg-slate-100 p-3 font-mono text-sm font-bold text-ink" data-terminal-key>{key}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="primary-button justify-center" onClick={copy}><Copy className="h-4 w-4" /> {copied ? "Copiée" : "Copier la clé"}</button>
        <button type="button" className="secondary-button justify-center" onClick={() => { setKey(""); setCopied(false); }}>J'ai fini</button>
      </div>
      <p className="text-sm text-slate-500">Clé perdue : créez-en une nouvelle (l'ancienne cesse de marcher).</p>
    </Block>}

    <Block title="Vérification exigée" description="Ce qui compte comme présence pour ce terminal.">
      <div className="grid gap-2" role="radiogroup" aria-label="Vérification exigée">
        {([["card_or_fingerprint", "Carte ou empreinte", "Par défaut. L'une des deux suffit."], ["card_and_fingerprint", "Carte et empreinte", "Les deux ensemble, sinon « incomplet »."]] as const).map(([value, label, hint]) =>
          <button key={value} type="button" role="radio" aria-checked={rule === value} disabled={Boolean(busy)} onClick={() => void choose(value)}
            className={`grid min-w-0 rounded border p-3 text-left ${rule === value ? "border-ink bg-slate-50 ring-1 ring-ink" : "border-slate-200 bg-white"}`}>
            <b className="text-sm text-ink"><ButtonLoading busy={busy === `rule:${value}`} label="Enregistrement de la vérification exigée…" shortLabel="Enregistrement…">{label}</ButtonLoading></b><small className="text-xs text-slate-600">{hint}</small>
          </button>)}
      </div>
      <Notice tone="info">Le même réglage doit être fait sur le terminal.</Notice>
    </Block>

    <Block title="Heure du terminal" description={`Heure de l'école : ${schoolZoneLabel(timeZone)}.`}>
      <div className="grid min-w-0">
        <Line label="Écart d'horloge mesuré">{drift === null ? "pas encore mesuré" : <span className="inline-flex flex-wrap items-center justify-end gap-1"><span className="whitespace-nowrap">{driftText(drift)}</span>{current.clockNeedsCheck ? <Pill tone="wait">à vérifier</Pill> : <Pill tone="ok">juste</Pill>}</span>}</Line>
        <Line label="Fuseau du terminal">{drift === null ? "pas encore lu" : current.timeZoneMismatch ? <Pill tone="wait">différent</Pill> : <Pill tone="ok">identique</Pill>}</Line>
      </div>
      <p className="text-sm text-slate-600">Un écart de 2 minutes ou plus met les passages « à vérifier » : l'école accepte l'heure corrigée ou les ignore.</p>
    </Block>
  </div>;
}

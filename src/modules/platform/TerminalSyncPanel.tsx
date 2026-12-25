// Lot 2 présence par empreintes : partie Super admin d'un terminal (maquette P1 validée par Pacifique, 19/12/2026).
// - Connexion d'Acadéa Sync : clé créée, annulée ou remplacée ; la clé n'est montrée qu'UNE fois (le serveur
//   n'en garde que l'empreinte) ; une clé par appareil (22/12/2026) : la clé d'avant est l'appareil « PC »,
//   le Super admin ajoute un appareil par son nom, voit son dernier envoi et annule sa clé seule ;
//   24/12/2026 (Pacifique) : TOUS les appareils ont les mêmes actions et le même aspect (« Nouvelle clé » et
//   « Annuler la clé », 50/50, note bleue à leur nom), et chaque action demande une confirmation Non / Oui ;
//   « Nouvelle clé » demande en plus, après « Oui », de taper à la main « GÉNÉRER UNE NOUVELLE CLÉ » ;
//   la clé créée se montre sur la carte de SON appareil, à l'endroit du clic, et l'écran défile jusqu'à elle ;
// - Vérification exigée : « Carte ou empreinte » (par défaut) ou « Carte et empreinte » ;
// - Heure du terminal : écart d'horloge mesuré et fuseau, lus sur la fiche du terminal.
// Tout passe par le serveur (`manage-school`, Super admin seulement) ; chaque action y est tracée.
import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { manageTerminal } from "../../services/provisioning";
import type { BiometricKeyDevice, BiometricTerminal } from "../../types";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { Notice } from "../../components/ui/Notice";
import { useBackLevel } from "../../components/ui/drawerLevel";
import { dateHourText } from "../../utils/schoolTime.js";
import { Line, Pill } from "../biometrics/PresenceDeskPage";
import { driftText, schoolZoneLabel } from "../biometrics/presenceDesk";
import { NEW_KEY_PHRASE, newKeyPhraseMatches, notTyped } from "./terminalKeyPhrase";

type Rule = "card_or_fingerprint" | "card_and_fingerprint";
type DeviceRow = { id: string; name: string; status?: "active" | "revoked"; issuedAt?: string | null; revokedAt?: string | null; lastSyncAt?: string | null };

/** Appareils du terminal : « PC » (la clé d'avant) d'abord, puis les autres par date de création. */
function terminalDevices(terminal: Pick<BiometricTerminal, "keyStatus" | "keyIssuedAt" | "keyRevokedAt" | "lastSyncAt" | "keyDevices">): DeviceRow[] {
  const devices = terminal.keyDevices ?? {};
  const others = Object.entries(devices).filter(([id]) => id !== "pc")
    .map(([id, device]: [string, BiometricKeyDevice]) => ({ id, name: device.name || "Appareil", status: device.status, issuedAt: device.issuedAt, revokedAt: device.revokedAt, lastSyncAt: device.lastSyncAt ?? null }))
    .sort((a, b) => String(a.issuedAt ?? "").localeCompare(String(b.issuedAt ?? "")));
  // Avant les appareils, tous les envois venaient du PC : son dernier envoi est celui du terminal.
  const pcLast = devices.pc?.lastSyncAt ?? (others.some((device) => device.lastSyncAt) ? null : terminal.lastSyncAt ?? null);
  return [{ id: "pc", name: "PC", status: terminal.keyStatus, issuedAt: terminal.keyIssuedAt, revokedAt: terminal.keyRevokedAt, lastSyncAt: pcLast }, ...others];
}

function Block({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <div className="grid min-w-0 content-start gap-2 rounded border border-slate-200 bg-white p-3">
    <div className="min-w-0"><h4 className="break-words font-bold text-ink">{title}</h4><p className="break-words text-sm text-slate-600">{description}</p></div>
    {children}
  </div>;
}

/** Clé créée, montrée une seule fois : sur la carte de l'appareil, et toujours amenée à l'écran. */
function CreatedKey({ name, value, copied, onCopy, onDone }: { name: string; value: string; copied: boolean; onCopy: () => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "center" }); }, [value]);
  return <div ref={box} className="min-w-0" data-terminal-created-key>
    <Block title={`Clé créée pour «\u00a0${name}\u00a0»\u00a0: à copier maintenant`} description="Elle ne sera plus jamais montrée. Collez-la vous-même dans Acadéa Sync sur cet appareil, ne l'écrivez nulle part.">
      <p className="break-all rounded bg-slate-100 p-3 font-mono text-sm font-bold text-ink" data-terminal-key>{value}</p>
      <ButtonBar className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-2" data-terminal-created-key-actions>
        <button type="button" className="primary-button justify-center !px-2" onClick={onCopy}><Copy className="h-4 w-4 shrink-0" /> {copied ? "Copiée" : "Copier la clé"}</button>
        <button type="button" className="secondary-button justify-center !px-2" onClick={onDone}>J'ai fini</button>
      </ButtonBar>
      <p className="text-sm text-slate-500">Clé perdue : créez-en une nouvelle (l'ancienne cesse de marcher).</p>
    </Block>
  </div>;
}

export function TerminalSyncPanel({ terminal, timeZone }: { terminal: BiometricTerminal; timeZone?: string }) {
  const [local, setLocal] = useState<Partial<BiometricTerminal>>({});
  const [key, setKey] = useState("");
  const [keyFor, setKeyFor] = useState("");
  const [keyDevice, setKeyDevice] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [question, setQuestion] = useState<{ action: "issue" | "phrase" | "revoke"; deviceId: string } | null>(null);
  const [phrase, setPhrase] = useState("");
  const [newDevice, setNewDevice] = useState("");
  // Question Non / Oui : la croix du tiroir et le Retour du téléphone la ferment elle seule.
  const closeQuestion = useBackLevel(Boolean(question), () => { if (!busy) { setQuestion(null); setPhrase(""); } });
  const current = { ...terminal, ...local };
  const devices = terminalDevices(current);
  const rule: Rule = current.verificationRule === "card_and_fingerprint" ? "card_and_fingerprint" : "card_or_fingerprint";
  const disabled = current.status === "disabled" || Boolean(current.replacedByTerminalId);

  async function run(name: string, action: () => Promise<void>) {
    setBusy(name); setError(null);
    try { await action(); } catch (failure) { setError(failure); } finally { setBusy(""); }
  }
  /** Crée ou remplace la clé d'UN appareil, le même geste pour tous ; les autres appareils ne changent pas. */
  const issue = (device: DeviceRow) => run(`issue:${device.id}`, async () => {
    const result = await manageTerminal({ action: "terminal-key-issue", terminalId: terminal.id, ...(device.id === "pc" ? {} : { deviceId: device.id }) });
    setKey(result.key ?? ""); setKeyFor(device.name); setKeyDevice(device.id); setCopied(false); setQuestion(null); setPhrase("");
    const issuedAt = result.issuedAt ?? new Date().toISOString();
    if (device.id === "pc") setLocal((value) => ({ ...value, keyStatus: "active", keyIssuedAt: issuedAt, keyRevokedAt: null }));
    else setLocal((value) => {
      const all = { ...(value.keyDevices ?? terminal.keyDevices ?? {}) };
      all[device.id] = { ...all[device.id], status: "active", issuedAt, revokedAt: null };
      return { ...value, keyDevices: all };
    });
  });
  const addDevice = () => run("add", async () => {
    const result = await manageTerminal({ action: "terminal-key-issue", terminalId: terminal.id, deviceName: newDevice });
    const deviceId = result.deviceId ?? "";
    setKey(result.key ?? ""); setKeyFor(result.deviceName ?? newDevice.trim()); setKeyDevice(deviceId); setCopied(false); setNewDevice("");
    if (deviceId) setLocal((value) => ({ ...value, keyDevices: { ...(value.keyDevices ?? terminal.keyDevices ?? {}), [deviceId]: { name: result.deviceName, status: "active", issuedAt: result.issuedAt ?? new Date().toISOString(), revokedAt: null, lastSyncAt: null } } }));
  });
  const revoke = (deviceId: string) => run(`revoke:${deviceId}`, async () => {
    const result = await manageTerminal({ action: "terminal-key-revoke", terminalId: terminal.id, ...(deviceId === "pc" ? {} : { deviceId }) });
    setKey(""); setQuestion(null);
    const revokedAt = result.revokedAt ?? new Date().toISOString();
    if (deviceId === "pc") setLocal((value) => ({ ...value, keyStatus: "revoked", keyRevokedAt: revokedAt }));
    else setLocal((value) => {
      const all = { ...(value.keyDevices ?? terminal.keyDevices ?? {}) };
      all[deviceId] = { ...all[deviceId], status: "revoked", revokedAt };
      return { ...value, keyDevices: all };
    });
  });
  const choose = (next: Rule) => next !== rule && run(`rule:${next}`, async () => {
    await manageTerminal({ action: "terminal-verification-rule", terminalId: terminal.id, verificationRule: next });
    setLocal((value) => ({ ...value, verificationRule: next }));
  });
  const copy = () => {
    if (!key || !navigator.clipboard) return;
    void navigator.clipboard.writeText(key).then(() => setCopied(true));
  };

  const createdKey = key ? <CreatedKey name={keyFor} value={key} copied={copied} onCopy={copy} onDone={() => { setKey(""); setKeyFor(""); setKeyDevice(""); setCopied(false); }} /> : null;

  const block = (event: { preventDefault: () => void }) => event.preventDefault();
  const pill = (status?: string) => status === "active" ? <Pill tone="ok">Active</Pill> : status === "revoked" ? <Pill tone="bad">Annulée</Pill> : <Pill tone="grey">Aucune clé</Pill>;
  const drift = typeof current.lastClockOffsetSeconds === "number" ? current.lastClockOffsetSeconds : null;

  return <div className="mt-4 grid min-w-0 gap-3" data-terminal-sync={terminal.id}>
    <ErrorNotice error={error} />
    <Block title="Connexion d'Acadéa Sync" description="Chaque appareil (PC, téléphone…) a sa propre clé pour envoyer les passages de CE terminal, pour CETTE école seulement.">
      {disabled && <p className="text-sm text-slate-600">Terminal désactivé ou remplacé : aucune clé.</p>}
      <div className="grid min-w-0 gap-2">
        {devices.map((device) => <div key={device.id} className="grid min-w-0 gap-2 rounded border border-slate-200 p-2" data-terminal-device={device.id}>
          <div className="flex min-w-0 items-center justify-between gap-2"><b className="min-w-0 break-words text-sm text-ink">{device.name}</b>{pill(device.status)}</div>
          <div className="grid min-w-0">
            {device.issuedAt && <Line label="Créée">{dateHourText(device.issuedAt, timeZone)}</Line>}
            {device.status === "revoked" && device.revokedAt && <Line label="Annulée">{dateHourText(device.revokedAt, timeZone)}</Line>}
            <Line label="Dernier envoi reçu">{device.lastSyncAt ? dateHourText(device.lastSyncAt, timeZone) : "aucun"}</Line>
          </div>
          {!disabled && question?.deviceId !== device.id && <ButtonBar className="grid auto-cols-fr grid-flow-col gap-2" data-terminal-device-actions>
            {device.status === "active"
              ? <button type="button" className="secondary-button justify-center !px-2" disabled={Boolean(busy)} onClick={() => setQuestion({ action: "issue", deviceId: device.id })}>Nouvelle clé</button>
              : <button type="button" className="secondary-button justify-center !px-2" disabled={Boolean(busy)} onClick={() => void issue(device)}>
                <ButtonLoading busy={busy === `issue:${device.id}`} label="Création de la clé…" shortLabel="Création…">Créer la clé</ButtonLoading>
              </button>}
            {device.status === "active" && <button type="button" className="inline-flex min-w-0 items-center justify-center rounded bg-red-50 px-2 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => setQuestion({ action: "revoke", deviceId: device.id })}>Annuler la clé</button>}
          </ButtonBar>}
          {/* data-saisie-gardee : une phrase de confirmation n'est pas une saisie à garder, « Annuler » ferme sans autre question. */}
          {!disabled && question?.deviceId === device.id && question.action === "phrase" && <div className="grid min-w-0 gap-2 rounded border border-amber-300 bg-amber-50 p-2" role="group" aria-label="Phrase de confirmation" data-terminal-device-phrase data-saisie-gardee>
            <p className="break-words text-sm font-bold text-ink">{`L'ancienne clé de «\u00a0${device.name}\u00a0» cesse de marcher tout de suite.`}</p>
            <p className="select-none text-sm text-slate-700" onCopy={block} onContextMenu={block}>Pour confirmer, tapez à la main :<br /><strong className="text-ink">{NEW_KEY_PHRASE}</strong></p>
            <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">Phrase de confirmation
              <input className="input min-w-0" value={phrase} disabled={Boolean(busy)} autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} data-terminal-key-phrase
                onPaste={block} onDrop={block} onDragOver={block} onContextMenu={block}
                onChange={(event) => { if (!notTyped((event.nativeEvent as InputEvent).inputType)) setPhrase(event.target.value); }} />
            </label>
            {phrase && !newKeyPhraseMatches(phrase) && <Notice tone="wait">La phrase n'est pas encore exacte.</Notice>}
            <ButtonBar className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2" data-terminal-phrase-actions>
              <button type="button" className="secondary-button justify-center !px-2" disabled={Boolean(busy)} onClick={closeQuestion}>Annuler</button>
              <button type="button" className="primary-button justify-center !px-2 disabled:cursor-not-allowed disabled:opacity-50" disabled={Boolean(busy) || !newKeyPhraseMatches(phrase)} onClick={() => { if (newKeyPhraseMatches(phrase)) void issue(device); }}>
                <ButtonLoading busy={busy === `issue:${device.id}`} label="Création de la clé…" shortLabel="Création…">Générer</ButtonLoading>
              </button>
            </ButtonBar>
          </div>}
          {!disabled && question?.deviceId === device.id && question.action !== "phrase" && <div className="grid min-w-0 gap-2 rounded border border-amber-300 bg-amber-50 p-2" role="group" aria-label="Confirmation" data-terminal-device-question={question.action}>
            <p className="break-words text-sm font-bold text-ink">{question.action === "issue" ? `Créer une nouvelle clé pour «\u00a0${device.name}\u00a0»\u00a0?` : `Annuler la clé de «\u00a0${device.name}\u00a0»\u00a0?`}</p>
            <p className="break-words text-sm text-slate-700">{question.action === "issue"
              ? "La clé actuelle cessera de marcher tout de suite. Cet appareil n'enverra plus de passages tant que la nouvelle clé ne sera pas mise dans Acadéa Sync. Les autres appareils continuent."
              : "Cet appareil ne pourra plus envoyer de passages. Les autres appareils continuent. Les passages déjà reçus sont gardés."}</p>
            <ButtonBar className="grid grid-cols-2 gap-2">
              <button type="button" className="secondary-button justify-center" disabled={Boolean(busy)} onClick={closeQuestion}>Non</button>
              {question.action === "issue"
                ? <button type="button" className="primary-button justify-center" disabled={Boolean(busy)} onClick={() => { setPhrase(""); setQuestion({ action: "phrase", deviceId: device.id }); }}><ButtonLoading busy={false} label="Oui" shortLabel="Oui">Oui</ButtonLoading></button>
                : <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void revoke(device.id)}><ButtonLoading busy={busy === `revoke:${device.id}`} label="Annulation…" shortLabel="Annulation…">Oui</ButtonLoading></button>}
            </ButtonBar>
          </div>}
          {keyDevice === device.id && createdKey}
          {!disabled && device.status === "active" && <Notice tone="info" className="max-[359px]:gap-x-2 max-[359px]:p-2">{`«\u00a0Nouvelle clé\u00a0» remplace celle de «\u00a0${device.name}\u00a0»\u00a0: Acadéa Sync sur cet appareil devra recevoir la nouvelle.`}</Notice>}
        </div>)}
      </div>
      {!devices.some((device) => device.id === keyDevice) && createdKey}
      {!disabled && <form className="grid min-w-0 gap-2" onSubmit={(event) => { event.preventDefault(); if (newDevice.trim()) void addDevice(); }}>
        <input className="input min-w-0" value={newDevice} maxLength={40} onChange={(event) => setNewDevice(event.target.value)} placeholder="Nom (ex. Téléphone)" aria-label="Nom du nouvel appareil" />
        <button type="submit" className="secondary-button justify-center" disabled={Boolean(busy) || !newDevice.trim()}>
          <ButtonLoading busy={busy === "add"} label="Création de la clé…" shortLabel="Création…">Ajouter un appareil</ButtonLoading>
        </button>
      </form>}
    </Block>

    <Block title="Vérification exigée" description="Ce qui compte comme présence pour ce terminal.">
      <div className="grid gap-2" role="radiogroup" aria-label="Vérification exigée">
        {([["card_or_fingerprint", "Carte ou empreinte", "Par défaut. L'une des deux suffit."], ["card_and_fingerprint", "Carte et empreinte", "Les deux ensemble, sinon «\u00a0incomplet\u00a0»."]] as const).map(([value, label, hint]) =>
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

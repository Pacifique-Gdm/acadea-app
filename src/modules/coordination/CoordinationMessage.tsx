import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useMemo, useState } from "react";
import type { School } from "../../types";
import { loadCoordinationRecipients, sendCoordinationAudienceMessage, sendCoordinationMessage, type CoordinationRecipient } from "../../services/coordinationMessaging";
import { SUCCESS_MESSAGE_DURATION_MS, useAutoDismissMessage } from "../../hooks/useAutoDismissMessage";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { coordinationRecipientKey, coordinationRecipientMemory } from "./coordinationRecipientMemory";
import { pluralWord, recipientCountLabel, SEND_TO_LABEL } from "../messages/administrativeRecipientSelection";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { ButtonLoading } from "../../components/ui/ButtonLoading";

const roleLabels: Record<string, string> = { school_admin: "Administrateurs", discipline_director: "Directeurs de discipline", study_director: "Directeurs des études", cashier: "Caissiers", teacher: "Enseignants", parent: "Parents", secretary: "Secrétaires" };

/** 10/12/2026 : singulier et pluriel de chaque groupe, pour la question du 2e champ et la ligne du compte. */
const roleWords: Record<string, [string, string]> = { school_admin: ["administrateur", "administrateurs"], discipline_director: ["directeur de discipline", "directeurs de discipline"], study_director: ["directeur des études", "directeurs des études"], cashier: ["caissier", "caissiers"], teacher: ["enseignant", "enseignants"], parent: ["parent", "parents"], secretary: ["secrétaire", "secrétaires"] };

export function CoordinationMessage({ schools, schoolId, refreshToken = 0 }: { schools: School[]; schoolId: string; refreshToken?: number }) {
  // Petit lot « Message » : liste gardée en mémoire ; « Chargement… » seulement au tout premier chargement de l'école.
  const staffKey = coordinationRecipientKey(schoolId, "staff", refreshToken);
  const [recipients, setRecipients] = useState<CoordinationRecipient[]>(() => coordinationRecipientMemory.peek(staffKey) ?? []);
  const [selectedRole, setSelectedRole] = useState("school_admin");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Lot 23 : « Tous les … » de la catégorie et de l'école choisies (ou de toutes les écoles).
  const [allOfRole, setAllOfRole] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [success, setSuccess] = useState("");
  useAutoDismissMessage(success, () => setSuccess(""), SUCCESS_MESSAGE_DURATION_MS);

  useEffect(() => {
    let cancelled = false; setErrorLoad(""); setSelectedIds([]); setAllOfRole(false); setConfirming(false);
    const kept = coordinationRecipientMemory.peek(staffKey);
    if (kept) { setRecipients(kept); setLoading(false); return undefined; }
    setLoading(true);
    // Lot lectures 2 : le personnel seulement ; les parents (la grande majorité des comptes) sont lus à part, plus bas.
    coordinationRecipientMemory.load(staffKey, () => loadCoordinationRecipients(schoolId, "staff")).then((items) => { if (!cancelled) setRecipients(items); }).catch((cause) => { if (!cancelled) setErrorLoad(userFacingError(cause, "Chargement impossible.")); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [staffKey, schoolId, errorLoadRetry.token]);

  // Lot lectures 2 : les parents ne sont lus que lorsque le groupe « Parents » est choisi, une fois par école et par actualisation.
  const wantsParents = selectedRole === "parent";
  const parentsKey = `${schoolId}|${refreshToken}|${errorLoadRetry.token}`;
  const [parents, setParents] = useState<{ key: string; items: CoordinationRecipient[] } | null>(null);
  const [parentsLoading, setParentsLoading] = useState(false);
  const loadedParentsKey = parents?.key;
  useEffect(() => {
    if (!wantsParents || loadedParentsKey === parentsKey) return undefined;
    const memoryKey = coordinationRecipientKey(schoolId, "parents", refreshToken);
    const kept = coordinationRecipientMemory.peek(memoryKey);
    if (kept) { setParents({ key: parentsKey, items: kept }); return undefined; }
    let cancelled = false; setParentsLoading(true); setErrorLoad("");
    coordinationRecipientMemory.load(memoryKey, () => loadCoordinationRecipients(schoolId, "parents")).then((items) => { if (!cancelled) setParents({ key: parentsKey, items }); }).catch((cause) => { if (!cancelled) setErrorLoad(userFacingError(cause, "Chargement impossible.")); }).finally(() => { if (!cancelled) setParentsLoading(false); });
    return () => { cancelled = true; };
  }, [wantsParents, parentsKey, loadedParentsKey, schoolId, refreshToken]);
  const listLoading = wantsParents ? parentsLoading || loading : loading;
  useTrackLoading(listLoading);

  const visible = useMemo(() => wantsParents
    ? (parents?.key === parentsKey ? parents.items.filter((item) => item.role === "parent") : [])
    : recipients.filter((item) => item.role === selectedRole), [parents, parentsKey, recipients, selectedRole, wantsParents]);
  function toggle(uid: string) { setSelectedIds((current) => current.includes(uid) ? current.filter((item) => item !== uid) : [...current, uid]); }
  const chosenCount = allOfRole ? visible.length : selectedIds.length;
  const groupLabel = (roleLabels[selectedRole] ?? "destinataires").toLowerCase();
  const words = roleWords[selectedRole] ?? ["destinataire", "destinataires"];
  async function submit() {
    if (sending || !chosenCount || !subject.trim() || !body.trim()) return;
    // Confirmation avant tout envoi à un groupe.
    if (allOfRole && !confirming) { setConfirming(true); return; }
    setSending(true); setError(""); setSuccess("");
    try {
      if (allOfRole) {
        const result = await sendCoordinationAudienceMessage({ audience: { role: selectedRole, ...(schoolId ? { schoolId } : {}) }, subject: subject.trim(), body: body.trim(), idempotencyKey: crypto.randomUUID() });
        setSuccess(`Message envoyé à ${result.recipientCount ?? chosenCount} ${pluralWord(result.recipientCount ?? chosenCount, words[0], words[1])}.`);
      } else {
        await sendCoordinationMessage({ schoolId: schoolId || undefined, recipientIds: selectedIds, subject: subject.trim(), body: body.trim(), idempotencyKey: crypto.randomUUID() });
        setSuccess("Message envoyé.");
      }
      setSubject(""); setBody(""); setSelectedIds([]); setAllOfRole(false); setConfirming(false);
    }
    catch (cause) { setError(userFacingError(cause, "Message non envoyé.")); }
    finally { setSending(false); }
  }
  return <section className="grid gap-4 rounded border bg-white p-5 shadow-sm"><div><h2 className="text-lg font-bold">Message</h2><p className="text-sm text-slate-600">{schoolId ? schools.find((item) => item.id === schoolId)?.name : "Toutes les écoles actives"}</p></div><ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les destinataires n'ont pas pu être chargés" /><ErrorNotice error={error} />{success && <Notice tone="info" role="status">{success}</Notice>}<label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">{SEND_TO_LABEL}<select className="input" aria-label={SEND_TO_LABEL} value={selectedRole} onChange={(event) => { setSelectedRole(event.target.value); setSelectedIds([]); setAllOfRole(false); setConfirming(false); }}>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><fieldset className="grid h-64 min-w-0 content-start gap-2 overflow-y-auto rounded border p-3"><legend className="px-1 text-sm font-semibold">{`Quels ${words[1]} ?`}</legend>{!listLoading && visible.length > 0 && <label className="flex items-center gap-2 border-b pb-2 text-sm font-semibold"><input type="checkbox" checked={allOfRole} onChange={(event) => { setAllOfRole(event.target.checked); setSelectedIds(event.target.checked ? visible.map((item) => item.uid) : []); setConfirming(false); }}/><span>Tous les {groupLabel} ({visible.length})</span></label>}{listLoading ? <LoadingSkeleton label="Chargement des destinataires…" shape="rows" count={3} /> : visible.map((recipient) => <label key={recipient.uid} className="flex min-w-0 items-start gap-2 text-sm"><input type="checkbox" className="mt-1 shrink-0" disabled={allOfRole} checked={allOfRole || selectedIds.includes(recipient.uid)} onChange={() => toggle(recipient.uid)}/><span className="flex min-w-0 flex-wrap items-center gap-x-2"><span>{recipient.name}</span><span className="text-xs text-slate-500">{schools.find((item) => item.id === recipient.schoolId)?.name ?? recipient.schoolId}</span></span></label>)}{!listLoading && visible.length === 0 && <p className="text-sm text-slate-500">Aucun destinataire disponible.</p>}</fieldset><p className="flex min-h-16 items-center rounded bg-slate-50 p-3 text-sm font-semibold text-slate-600 sm:min-h-11">{listLoading ? "\u00a0" : recipientCountLabel(chosenCount, words[0], words[1])}</p><input className="input" placeholder="Objet" value={subject} onChange={(event) => setSubject(event.target.value)}/><textarea className="input min-h-32" placeholder="Message" value={body} onChange={(event) => setBody(event.target.value)}/>{confirming && <Notice tone="wait" role="alertdialog">Envoyer à {chosenCount} {pluralWord(chosenCount, words[0], words[1])} ? <button type="button" className="ml-2 underline" onClick={() => setConfirming(false)}>Annuler</button></Notice>}<button type="button" className="primary-button justify-center" disabled={sending || !chosenCount || !subject.trim() || !body.trim()} onClick={() => void submit()}><ButtonLoading busy={sending} label="Envoi du message…" shortLabel="Envoi…">{confirming ? `Confirmer l'envoi à ${chosenCount} ${pluralWord(chosenCount, words[0], words[1])}` : "Envoyer"}</ButtonLoading></button></section>;
}

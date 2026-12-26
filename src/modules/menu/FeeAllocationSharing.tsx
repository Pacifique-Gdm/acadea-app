import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { TreeArrowName } from "./TreeArrowName";
import { AdminDrawer } from "../../components/ui";
import { AllocationApiError, revokeShare, setRubricShare, setRubricShares, staffPersonLabel, type AllocationShares } from "../../services/feeAllocation";
import { allocationViewers, shareRuleLabel, shareTreeLines, type Viewer } from "./feeAllocationSharingState";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { usePhoneBack } from "../../components/ui/phoneBack";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { LoadingSkeleton } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

/** Lot « Deux onglets et partage des rubriques » (maquette validée le 19/11). */
const message = (cause: unknown) => userFacingError(cause, "Partage indisponible.");
/** Phrases à taper exactement (demande du 19/11) : le bouton reste désactivé sinon. */
export const SHARE_PHRASE = "PARTAGER AVEC CE PERSONNEL";
export const REVOKE_PHRASE = "RETIRER CE PARTAGE";
/** Version 1.15.2 : renommer une rubrique exige cette phrase, tapée à la main. */
export const RENAME_PHRASE = "RENOMMER CETTE RUBRIQUE";
/** Seule la frappe au clavier est acceptée : pas de coller, de glisser-déposer ni de remplissage automatique. */
export const HAND_TYPED_INPUTS = new Set(["insertText", "insertCompositionText", "deleteContentBackward", "deleteContentForward", "deleteWordBackward", "deleteWordForward"]);
export function blockNonTyped(event: FormEvent<HTMLInputElement>) {
  const inputType = (event.nativeEvent as InputEvent).inputType;
  if (inputType && !HAND_TYPED_INPUTS.has(inputType)) event.preventDefault();
}

/** Phrase à taper à la main (renommage) : coller et remplissage automatique refusés. */
export function HandTypedPhraseField({ phrase, value, onChange }: { phrase: string; value: string; onChange: (value: string) => void }) {
  return <label className="mt-2 grid gap-1 text-left text-sm">Pour confirmer, tapez à la main «&nbsp;{phrase}&nbsp;»
    <input className="input" value={value} name={`phrase-${phrase.length}`} autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} data-lpignore="true" data-1p-ignore="true"
      aria-label={`Tapez à la main « ${phrase} »`} onBeforeInput={blockNonTyped} onPaste={(event) => event.preventDefault()} onDrop={(event) => event.preventDefault()}
      onChange={(event) => onChange(event.target.value)} /></label>;
}
/** Boutons côte à côte à parts égales ; un bouton seul prend toute la largeur. */
export const BUTTON_ROW = "grid w-full min-w-0 auto-cols-fr grid-flow-col gap-2";

function PhraseField({ phrase, value, onChange }: { phrase: string; value: string; onChange: (value: string) => void }) {
  return <label className="mt-3 grid gap-1 text-sm">Pour confirmer, tapez exactement «&nbsp;{phrase}&nbsp;»
    <input className="input" value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label={`Tapez exactement « ${phrase} »`} /></label>;
}

/** Petite fenêtre : à côté du bouton cliqué sur ordinateur, par le bas de l'écran sur téléphone (même contenu). */
export function SidePopover({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  usePhoneBack(true, onClose);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", close); box.current?.focus();
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);
  return <>
    <div className="fixed inset-0 z-40 bg-black/20 sm:hidden" aria-hidden onClick={onClose} />
    <div ref={box} tabIndex={-1} role="dialog" aria-label={title}
      className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] overflow-y-auto rounded-t-2xl border border-slate-300 bg-white p-4 text-sm shadow-lg outline-none sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-1 sm:w-80 sm:max-h-none sm:rounded-xl">
      <h2 className="titre-fenetre mb-2">{title}</h2>
      {children}
    </div>
  </>;
}

type ShareTreeRubric = { id: string; name: string; subRubrics?: { id: string; name: string; children?: { id: string; name: string }[] }[] };
/** Bouton « Partager » d'une rubrique : tout le personnel, ou des personnes au choix (avec espace Acadéa).
 * Lot « Arbre complet » : s'il y a des sous-rubriques, on choisit d'abord quoi partager.
 * Petit lot 1.53.4 : cases à cocher : plusieurs rubriques, sous-rubriques et sous-sous-rubriques à la fois (toutes les
 * rubriques de l'année), puis « Avec qui ». Le serveur vérifie chaque ligne ; la personne ne voit que les lignes partagées. */
export function ShareRubricButton({ schoolId, rubric, rubrics, shares, onChanged }: { schoolId: string; rubric: ShareTreeRubric; rubrics?: ShareTreeRubric[]; shares: AllocationShares; onChanged: (next: AllocationShares) => void }) {
  const all = rubrics?.length ? rubrics : [rubric];
  const groups = all.map((item) => ({ rubric: item, tree: shareTreeLines(item) }));
  const tree = groups.flatMap((group) => group.tree);
  const ruleOf = (key: string) => key.includes(":") ? shares.lines?.[key] : shares.rubrics[key];
  const nameOf = (key: string) => groups.find((group) => group.rubric.id === key)?.rubric.name ?? tree.find((line) => line.key === key)?.name ?? rubric.name;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([rubric.id]);
  const first = ruleOf(rubric.id);
  const [mode, setMode] = useState<"all" | "some">(first?.all ? "all" : "some");
  const [chosen, setChosen] = useState<string[]>(first?.all ? [] : first?.userIds ?? []);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [typed, setTyped] = useState("");
  const targetName = selected.length === 1 ? nameOf(selected[0]) : `${selected.length} lignes cochées`;
  const toggle = (key: string, checked: boolean) => {
    const next = checked ? [...selected.filter((item) => item !== key), key] : selected.filter((item) => item !== key);
    setSelected(next);
    // Un seul choix : on reprend le partage déjà en place pour cette ligne.
    if (next.length === 1) { const rule = ruleOf(next[0]); setMode(rule?.all ? "all" : "some"); setChosen(rule?.all ? [] : rule?.userIds ?? []); }
  };
  const begin = () => { const rule = ruleOf(rubric.id); setSelected([rubric.id]); setMode(rule?.all ? "all" : "some"); setChosen(rule?.all ? [] : rule?.userIds ?? []); setError(""); setTyped(""); setOpen(true); };
  async function save() {
    if (busy || typed !== SHARE_PHRASE) return;
    if (!selected.length) { setError("Cochez au moins une rubrique ou une ligne à partager."); return; }
    setBusy(true); setError("");
    try {
      const targets = selected.map((key) => key.includes(":") ? { rubricId: key.split(":")[0], line: key } : { rubricId: key });
      const next = targets.length === 1 ? await setRubricShare(schoolId, shares.revision, targets[0].rubricId, mode === "all", mode === "all" ? [] : chosen, targets[0].line)
        : await setRubricShares(schoolId, shares.revision, targets, mode === "all", mode === "all" ? [] : chosen);
      onChanged({ ...shares, revision: next.revision, rubrics: next.rubrics, ...(next.lines ? { lines: next.lines } : {}) }); setOpen(false);
    } catch (cause) { setError(cause instanceof AllocationApiError && cause.status === 409 ? "Le partage a changé entre-temps. Fermez puis rouvrez pour voir la dernière version." : message(cause)); }
    finally { setBusy(false); }
  }
  const pick = (key: string, depth: number, label: ReactNode) => <label key={key} className={`flex items-start gap-2 rounded border p-2 ${depth === 1 ? "ml-4 bg-slate-50" : depth === 2 ? "ml-8 bg-slate-50 text-xs" : ""} ${selected.includes(key) ? "border-ink" : "border-slate-200"}`} data-share-pick={key}>
    <input type="checkbox" checked={selected.includes(key)} onChange={(event) => toggle(key, event.target.checked)} />
    <span className="min-w-0 break-words text-left">{label}
      {shareRuleLabel(ruleOf(key)) && <span className="ml-2 rounded bg-emerald-50 px-2 py-0.5 text-xs font-normal text-emerald-800">{shareRuleLabel(ruleOf(key))}</span>}</span></label>;
  const several = tree.length > 0 || groups.length > 1;
  // Version 1.15.2 : le partage se fait dans un drawer à part, avec la croix pour revenir.
  return <span className="relative block min-w-0">
    <button type="button" className="secondary-button w-full justify-center" aria-expanded={open} onClick={() => open ? setOpen(false) : begin()}>Partager</button>
    {open && <AdminDrawer title={`Partager « ${rubric.name} »`} closeLabel="Fermer le partage" onClose={() => { if (!busy) setOpen(false); }}>
      <div className="grid gap-1 text-left text-sm">
      {several && <><p data-texte-non className="mb-2 text-left font-semibold">1. Que partager&nbsp;? <span className="font-normal text-slate-600">(cochez une ou plusieurs lignes)</span></p>
        <fieldset className="mb-3 grid gap-1" aria-label="Que partager&nbsp;?">
          {groups.flatMap((group) => [pick(group.rubric.id, 0, group.tree.length ? <><b>{group.rubric.name}</b> (toute la rubrique, avec toutes ses sous-lignes)</> : <b>{group.rubric.name}</b>),
            ...group.tree.map((line) => pick(line.key, line.depth, <TreeArrowName text={`${line.depth === 1 ? "↳" : "↳↳"} ${line.name}`} />))])}
        </fieldset></>}
      <p data-texte-non className="mb-2 text-left font-semibold">{several ? `2. Avec qui partager «\u00a0${targetName}\u00a0»\u00a0?` : "Avec qui partager cette rubrique\u00a0?"}</p>
      <label className="flex items-start gap-2 py-1"><input type="radio" name={`mode-${rubric.id}`} checked={mode === "all"} onChange={() => setMode("all")} />Tout le personnel (y compris celui ajouté plus tard)</label>
      <label className="flex items-start gap-2 py-1"><input type="radio" name={`mode-${rubric.id}`} checked={mode === "some"} onChange={() => setMode("some")} />Des personnes au choix :</label>
      {mode === "some" && <fieldset className="ml-6 grid gap-1" aria-label="Personnes au choix">
        {shares.staff.map((person) => <label key={person.id} className="flex items-start gap-2 py-0.5">
          <input type="checkbox" checked={chosen.includes(person.id)} onChange={(event) => setChosen((items) => event.target.checked ? [...items, person.id] : items.filter((id) => id !== person.id))} />
          <span>{person.name} — {staffPersonLabel(person)}</span></label>)}
        {!shares.staff.length && <p className="text-slate-600">Aucun membre du personnel n'a encore d'espace Acadéa.</p>}
      </fieldset>}
      <p className="mt-2 text-xs text-slate-600">Seul le personnel qui a un espace Acadéa est proposé. La personne ne voit que les lignes cochées. Ne rien cocher retire le partage {selected.length > 1 ? "de ces lignes" : selected[0]?.includes(":") ? "de cette ligne" : "de cette rubrique"}.</p>
      <PhraseField phrase={SHARE_PHRASE} value={typed} onChange={setTyped} />
      <ErrorNotice error={error} onRetry={() => void save()} />
      <ButtonBar className={`mt-3 ${BUTTON_ROW}`}><button type="button" className="secondary-button w-full justify-center" onClick={() => setOpen(false)}>Annuler</button>
        <button type="button" className="primary-button w-full justify-center" disabled={busy || typed !== SHARE_PHRASE} onClick={() => void save()}><ButtonLoading busy={busy} label="Enregistrement du partage…" shortLabel="Enregistrement…">{"Partager"}</ButtonLoading></button></ButtonBar>
      </div>
    </AdminDrawer>}
  </span>;
}

/** Onglet « Partage répartition » : la liste du personnel qui voit quelque chose, avec le retrait. */
export function SharingTab({ schoolId, shares, error, names, onChanged }: { schoolId: string; shares: AllocationShares | null; error: string; names: Map<string, string>; onChanged: (next: AllocationShares) => void }) {
  const [revoking, setRevoking] = useState<string | null>(null);
  const [whole, setWhole] = useState(true), [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(""), [typed, setTyped] = useState("");
  if (error) return <ErrorNotice error={error} />;
  if (!shares) return <LoadingSkeleton label="Chargement des partages…" shape="rows" count={2} />;
  const viewers = allocationViewers(shares, names);
  async function revoke(viewer: Viewer) {
    if (busy || (!whole && !picked.length) || typed !== REVOKE_PHRASE) return;
    setBusy(true); setFailure("");
    try {
      // Lot « Arbre complet » : les cases cochées mêlent rubriques et lignes (« rubrique:sous-rubrique… »).
      const next = await revokeShare(schoolId, shares!.revision, viewer.id, whole ? null : picked.filter((id) => !id.includes(":")), whole ? undefined : picked.filter((id) => id.includes(":")));
      onChanged({ ...shares!, revision: next.revision, rubrics: next.rubrics, ...(next.lines ? { lines: next.lines } : {}) }); setRevoking(null);
    } catch (cause) { setFailure(message(cause)); } finally { setBusy(false); }
  }
  return <div className="grid gap-2 text-sm">
    {!viewers.length && <Notice tone="info" role="status">Aucune rubrique n'est partagée. Utilisez « Partager » dans « Rubriques de l'année ».</Notice>}
    {viewers.map((viewer) => <div key={viewer.id} className="relative grid gap-2 rounded border p-3">
      <span data-texte-non><b>{viewer.label}</b>{viewer.detail && ` · ${viewer.detail}`}<br /><span className="text-slate-600">{[...viewer.rubricIds, ...viewer.lineKeys].map((id) => names.get(id) ?? (id.includes(":") ? "Ligne" : "Rubrique")).join(viewer.lineKeys.length ? " ; " : ", ")}</span></span>
      <span className="relative block"><button type="button" className="secondary-button w-full justify-center" aria-expanded={revoking === viewer.id} onClick={() => { setRevoking(revoking === viewer.id ? null : viewer.id); setWhole(true); setPicked([]); setFailure(""); setTyped(""); }}>Retirer…</button>
        {revoking === viewer.id && <SidePopover title={`Retirer à ${viewer.label}`} onClose={() => setRevoking(null)}>
          <label className="flex items-start gap-2 py-1"><input type="radio" name={`retrait-${viewer.id}`} checked={whole} onChange={() => setWhole(true)} />Tout le drawer</label>
          <label className="flex items-start gap-2 py-1"><input type="radio" name={`retrait-${viewer.id}`} checked={!whole} onChange={() => setWhole(false)} />{viewer.lineKeys.length ? "Des lignes au choix :" : "Des rubriques au choix :"}</label>
          {!whole && <fieldset className="ml-6 grid gap-1" aria-label="Rubriques à retirer">{[...viewer.rubricIds, ...viewer.lineKeys].map((id) => <label key={id} className="flex items-start gap-2">
            <input type="checkbox" checked={picked.includes(id)} onChange={(event) => setPicked((items) => event.target.checked ? [...items, id] : items.filter((x) => x !== id))} />{names.get(id) ?? (id.includes(":") ? "Ligne" : "Rubrique")}</label>)}</fieldset>}
          <PhraseField phrase={REVOKE_PHRASE} value={typed} onChange={setTyped} />
          <ErrorNotice error={failure} />
          <ButtonBar className={`mt-3 ${BUTTON_ROW}`}><button type="button" className="secondary-button w-full justify-center" onClick={() => setRevoking(null)}>Annuler</button>
            <button type="button" className="primary-button w-full justify-center" disabled={busy || (!whole && !picked.length) || typed !== REVOKE_PHRASE} onClick={() => void revoke(viewer)}><ButtonLoading busy={busy} label="Retrait du partage…" shortLabel="Retrait…">{"Retirer"}</ButtonLoading></button></ButtonBar>
        </SidePopover>}</span>
    </div>)}
    <p className="text-xs text-slate-600">S'il ne reste aucune rubrique partagée avec une personne, le drawer disparaît de son Menu.</p>
  </div>;
}

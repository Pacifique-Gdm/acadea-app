import { useState, type ReactNode } from "react";
import { AdminDrawer } from "../../components/ui";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { SchoolSection } from "../../types";
import { countLabel, plural } from "../../utils/plural";
import { userFacingError } from "../../utils/userFacingError";
import type { ClassHours } from "./blockedHours";
import { FREE_HOUR_PLACEMENTS, placementForSection, placementTitle, type FreeHourPlacement } from "./freeHourPlacement";
import { saveFreeHourPlacement, type ManagedFreeHourPlacement } from "./hourBlocksClient";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

const choice = (selected: boolean) => `secondary-button min-w-0 justify-center px-1 ${selected ? "horaire-choisi" : ""}`;
/** « du Primaire », « de la Maternelle ». */
const ofSection = (section: SchoolSection) => section === "Maternelle" ? "de la Maternelle" : `du ${section}`;

/** Six petites cases : une journée de cours ; en bleu, l'heure libre. */
function DayPreview({ free }: { free: readonly number[] }) {
  return <div aria-hidden="true" className="grid grid-cols-6 gap-1">{Array.from({ length: 6 }, (_, index) => <i key={index} className={`h-4 rounded border ${free.includes(index) ? "horaire-libre" : "border-slate-200 bg-slate-200 dark:border-slate-600 dark:bg-slate-700"}`} />)}</div>;
}

/** L1 et L2 : la place des heures libres, pour toute l'école ou pour une section. */
export function FreeHourPlacementDrawer({ schoolId, schoolYearId, placement, initialSection, onSaved, onClose }: {
  schoolId: string; schoolYearId: string; placement: ManagedFreeHourPlacement; initialSection?: SchoolSection;
  onSaved: (placement: ManagedFreeHourPlacement) => void; onClose: () => void;
}) {
  const sections = placement.manageableSections;
  const startSection = initialSection && sections.includes(initialSection) ? initialSection : placement.canManageSchool ? undefined : sections[0];
  const [section, setSection] = useState<SchoolSection | undefined>(startSection);
  const [own, setOwn] = useState(Boolean(startSection && placement.sections[startSection]));
  const [value, setValue] = useState<FreeHourPlacement>(placementForSection(placement, startSection).placement);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = placement.canManageSchool || sections.length > 0;

  function pickSection(next: SchoolSection | undefined) {
    setSection(next); setError("");
    setOwn(Boolean(next && placement.sections[next]));
    setValue(placementForSection(placement, next).placement);
  }
  async function save() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      onSaved(await saveFreeHourPlacement({ schoolId, schoolYearId }, { ...(section ? { section } : {}), placement: section && !own ? "school" : value, expectedUpdatedAt: placement.updatedAt }));
    } catch (cause) { setError(userFacingError(cause, "Enregistrement impossible.")); } finally { setBusy(false); }
  }

  return <AdminDrawer title="Place des heures libres" closeLabel="Fermer" width="wide" locked={busy} onClose={onClose}>
    <div className="grid min-w-0 gap-4 text-left">
      <p className="text-sm text-slate-600">{section ? `Section ${section}` : "Quand une classe a moins de cours que d’heures, où mettre les heures libres ?"}</p>
      {!canEdit ? <p className="rounded border border-slate-200 bg-white p-3 text-sm">Ce choix est réglé par le responsable de l’école. Choix actuel : « {placementTitle(placementForSection(placement, initialSection).placement)} ».</p> : <>
        {placement.canManageSchool && sections.length > 0 && <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!section} className={choice(!section)} onClick={() => pickSection(undefined)}>Toute l’école</button><button type="button" aria-pressed={Boolean(section)} className={choice(Boolean(section))} onClick={() => pickSection(section ?? sections[0])}>Une section</button></ButtonBar>}
        {section && sections.length > 1 && <label className="grid gap-1 text-sm font-semibold">Section<select className="input font-normal" value={section} onChange={(event) => pickSection(event.target.value as SchoolSection)}>{sections.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
        {section && <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!own} className={choice(!own)} onClick={() => { setOwn(false); setValue(placement.school); }}>Comme l’école</button><button type="button" aria-pressed={own} className={choice(own)} onClick={() => setOwn(true)}>Choix de la section</button></ButtonBar>}
        {section && !own ? <p className="rounded border border-slate-200 bg-white p-3 text-sm">Choix de l’école : <b>« {placementTitle(placement.school)} »</b>.</p>
          : <div role="radiogroup" aria-label="Place des heures libres" className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4">{FREE_HOUR_PLACEMENTS.map((item) => {
            const selected = value === item.value;
            return <button key={item.value} type="button" role="radio" aria-checked={selected} className={`grid min-w-0 content-start gap-2 rounded-lg border p-3 text-left ${selected ? "horaire-choisi" : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"}`} onClick={() => setValue(item.value)}>
              <span className="break-words font-bold">{selected ? "✓ " : ""}{item.title}</span><span className="text-sm text-slate-600 dark:text-slate-300">{item.hint}</span><DayPreview free={item.preview} />
            </button>;
          })}</div>}
        {!section || own ? <p className="text-sm text-slate-600">Petites cases : une journée de cours. En bleu : l’heure libre.</p> : null}
        {section ? <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><p className="font-bold">L’horaire publié ne change pas.</p><p>Ce choix servira au prochain horaire que vous générerez pour le {section}.</p></div>
          : <div className="rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"><p className="font-bold">Les disponibilités des enseignants passent toujours en premier.</p><p>Si votre choix n’est pas possible pour une heure, Acadéa la place autrement et vous le dit.</p></div>}
        <ErrorNotice error={error} />
        <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={onClose}>Annuler</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void save()}><ButtonLoading busy={busy} label="Enregistrement du placement…" shortLabel="Enregistrement…">{"Enregistrer"}</ButtonLoading></button></ButtonBar>
      </>}
      {!canEdit && <button type="button" className="secondary-button w-full justify-center" onClick={onClose}>Fermer</button>}
    </div>
  </AdminDrawer>;
}

function Row({ name, hint, value }: { name: string; hint?: string; value: ReactNode }) {
  return <div className="flex min-w-0 items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-700"><div className="min-w-0"><p className="break-words font-semibold">{name}</p>{hint && <p className="break-words text-xs text-slate-500 dark:text-slate-400">{hint}</p>}</div><div className="shrink-0 font-bold">{value}</div></div>;
}
const pill = (tone: "ok" | "no", text: string) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${tone === "ok" ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100" : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100"}`}>{text}</span>;
const card = "grid min-w-0 content-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-900";

export interface ClassWeekDetail { daysCount: number; perDay?: number; blockLabels: string[]; section: SchoolSection }

/** L3 (tout tient) et L5 (surcharge) : le résumé avant de générer. */
export function GenerationSummaryDrawer({ rows, focusClassId, detail, section, scopeLabel, placement, canChangePlacement, onGenerate, onChangePlacement, onOpenBlocks, onOpenPeriods, onClose }: {
  rows: ClassHours[]; focusClassId?: string; detail: (classId: string) => ClassWeekDetail | undefined; section?: SchoolSection;
  /** Lot 4 : nom du groupe affiché (« CTEB + Secondaire ») quand l'horaire couvre deux sections. */
  scopeLabel?: string;
  placement: ManagedFreeHourPlacement; canChangePlacement: boolean; onGenerate: () => void; onChangePlacement: (section?: SchoolSection) => void;
  onOpenBlocks: () => void; onOpenPeriods?: () => void; onClose: () => void;
}) {
  const overloaded = rows.filter((item) => item.missing > 0);
  const focus = (overloaded.length ? overloaded.find((item) => item.classId === focusClassId) ?? overloaded[0]
    : rows.find((item) => item.classId === focusClassId) ?? rows.find((item) => item.free > 0) ?? rows[0]);
  const info = focus ? detail(focus.classId) : undefined;
  const others = rows.filter((item) => item !== focus);
  const focusSection = section ?? info?.section;
  const { placement: chosen, fromSection } = placementForSection(placement, focusSection);
  return <AdminDrawer title="Avant de générer" closeLabel="Fermer" width="wide" onClose={onClose}>
    <div className="grid min-w-0 gap-3 text-left">
      <p className="text-sm text-slate-600 dark:text-slate-300">{scopeLabel ?? (section ? `Section ${section}` : "Toute l’école")}{focus ? ` · ${focus.className}` : ""}</p>
      {!focus ? <p className="rounded border border-slate-200 bg-white p-3 text-sm">Aucune classe n’a de cours à placer.</p> : <>
        {overloaded.length ? <div role="alert" className="grid gap-1 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><p className="font-bold">{focus.className} : il manque {countLabel(focus.missing, "heure")}.</p><p>Il y a {focus.required} cours à placer, mais seulement {countLabel(focus.available, "heure disponible", "heures disponibles")}. Aucun horaire n’a été changé.</p>{overloaded.length > 1 && <p>{plural(overloaded.length - 1, "Une autre classe a", `${overloaded.length - 1} autres classes ont`)} aussi trop de cours : {overloaded.filter((item) => item !== focus).map((item) => item.className).join(", ")}.</p>}</div>
          : <div role="status" className="grid gap-1 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"><p className="font-bold">Tous les cours ont une place.</p><p>{focus.free ? `Il restera ${countLabel(focus.free, "heure libre", "heures libres")} par semaine.` : "Il ne restera aucune heure libre."}</p></div>}
        <div className="grid min-w-0 gap-3 lg:grid-cols-2">
          <div className={card}><h2 className="font-bold">{focus.className}, par semaine</h2>
            <Row name="Heures de cours de la semaine" hint={info ? info.perDay ? `${info.perDay} par jour, ${countLabel(info.daysCount, "jour")}` : `sur ${countLabel(info.daysCount, "jour")}` : undefined} value={focus.total} />
            <Row name="Heures réservées" hint={info?.blockLabels.length ? info.blockLabels.join(", ") : "aucune heure de cours"} value={focus.blocked} />
            <Row name="Heures disponibles" hint={`${focus.total} moins ${focus.blocked}`} value={focus.available} />
            <Row name="Cours à placer" hint="selon les affectations" value={focus.required} />
            {focus.missing ? <Row name="Il manque" hint={`${focus.required} moins ${focus.available}`} value={pill("no", countLabel(focus.missing, "heure"))} />
              : <Row name="Heures libres qui resteront" hint={`${focus.available} moins ${focus.required}`} value={focus.free} />}
          </div>
          <div className="grid min-w-0 content-start gap-3">
            {overloaded.length ? <div className={card}><h2 className="font-bold">Que faire ?</h2>
              <Row name="Retirer une heure réservée" hint={info?.blockLabels.length ? info.blockLabels.join(", ") : "dans l’écran Heures réservées"} value="" />
              <Row name="Ajouter une période" hint="dans l’écran Périodes" value="" />
              <Row name="Diminuer un cours" hint="dans l’écran Affectations" value="" />
            </div> : null}
            {others.length > 0 && <div className={card}><h2 className="font-bold">Les autres classes{section ? ` ${ofSection(section)}` : ""}</h2>
              {others.map((item) => <Row key={item.classId} name={item.className} hint={`${countLabel(item.required, "cours", "cours")} pour ${countLabel(item.available, "heure")}`}
                value={item.missing ? pill("no", `il manque ${item.missing}`) : pill("ok", item.free ? countLabel(item.free, "libre") : "Complet")} />)}
            </div>}
            {!overloaded.length && <div className={card}><h2 className="font-bold">Place des heures libres</h2>
              <Row name={placementTitle(chosen)} hint={fromSection && focusSection ? `Choix de la section ${focusSection}` : "Choix de l’école"} value="" />
              {canChangePlacement && <button type="button" className="secondary-button w-full justify-center" onClick={() => onChangePlacement(focusSection)}>Changer la place</button>}
            </div>}
          </div>
        </div>
      </>}
      {overloaded.length ? <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="primary-button justify-center" onClick={onOpenBlocks}>Heures réservées</button>{onOpenPeriods ? <button type="button" className="secondary-button justify-center" onClick={onOpenPeriods}>Périodes</button> : <button type="button" className="secondary-button justify-center" onClick={onClose}>Fermer</button>}</ButtonBar>
        : <ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" onClick={onClose}>Annuler</button><button type="button" className="primary-button justify-center" disabled={!focus} onClick={onGenerate}>Générer</button></ButtonBar>}
    </div>
  </AdminDrawer>;
}

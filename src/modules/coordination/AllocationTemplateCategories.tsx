import { useState } from "react";
import { visibleSections } from "./allocationTemplateView";
import {
  newTemplateId, optionSchools, removeCategory, unrankedSchoolOptions, type TemplateForm, type TemplateFormCategory, type TemplateSchools, type TemplateSection,
} from "../../services/coordinationAllocationTemplate";
import { ButtonBar } from "../../components/ui/ButtonBar";

/** Modèle ECP — section « Catégories » du Coordinateur (maquette acceptée le 30/11/2026).
 * Tout vient des écoles réelles de la coordination : sections, classes (liste fixe d'Acadéa) et options, écrites comme
 * dans Acadéa, avec le nombre d'écoles. Une catégorie dont la section n'existe dans aucune école est cachée. */
const SECTION_CLASSES: Partial<Record<TemplateSection, string[]>> = { Maternelle: ["Maternelle 1", "Maternelle 2", "Maternelle 3"], CTEB: ["7ème CTEB", "8ème CTEB"] };
const chip = "max-w-full break-words rounded-full bg-mint/10 px-2 py-0.5 text-xs font-semibold text-ink";
const tag = "inline-block shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600";
const linkButton = "shrink-0 text-xs font-bold text-mint underline";
const pair = "grid min-w-0 grid-cols-2 gap-2";
const pairButton = "secondary-button w-full min-w-0 justify-center whitespace-normal px-2";

const count = (value: number | undefined) => (value ? ` (${value})` : "");

function CategoryChips({ category, schools }: { category: TemplateFormCategory; schools?: TemplateSchools }) {
  const classes = SECTION_CLASSES[category.section];
  const items = classes ? classes.map((name) => `${name}${count(schools?.sectionSchools?.[category.section])}`)
    : category.options.map((option) => `${option.name}${count(optionSchools(schools, option.name))}`);
  if (!items.length) return <p className="text-xs text-slate-500">Aucune option : ajoutez-en avec « Modifier ».</p>;
  return <div className="flex flex-wrap gap-1.5">{items.map((item) => <span key={item} className={chip}>{item}</span>)}</div>;
}

type Change = (change: (draft: TemplateForm) => TemplateForm) => void;

function CategoryEditor({ form, index, schools, update, onClose }: { form: TemplateForm; index: number; schools?: TemplateSchools; update: Change; onClose: () => void }) {
  const category = (form.categories ?? [])[index];
  const [optionChoice, setOptionChoice] = useState("");
  const [aliases, setAliases] = useState<Record<number, string>>({});
  const unranked = unrankedSchoolOptions(form, schools);
  const sections = visibleSections(schools).filter((section): section is TemplateSection => section !== "Primaire"
    && (section === "Secondaire" || section === category.section || !(form.categories ?? []).some((other) => other.section === section)));
  const edit = (change: (current: TemplateFormCategory) => void) => update((draft) => { change(draft.categories![index]); return draft; });
  const listId = `options-${category.id}`;
  return <div className="grid min-w-0 gap-2">
    <label className="grid min-w-0 gap-1 font-semibold">Nom de la catégorie
      <textarea rows={1} className="input min-w-0 w-full resize-none overflow-hidden break-words [field-sizing:content]" value={category.name} maxLength={120} placeholder="Enseignement normal"
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} onChange={(event) => edit((current) => { current.name = event.target.value.replace(/\s*\n\s*/g, " "); })} />
    </label>
    <label className="grid min-w-0 gap-1 font-semibold">Section
      <select className="input min-w-0 w-full" value={category.section} onChange={(event) => edit((current) => { current.section = event.target.value as TemplateSection; if (current.section !== "Secondaire") current.options = []; })}>
        {sections.map((section) => <option key={section} value={section}>{section}</option>)}
      </select>
    </label>
    {category.section === "Secondaire" && <>
      {category.options.map((option, optionIndex) => <div key={`${option.name}-${optionIndex}`} className="grid min-w-0 gap-1.5 rounded border border-slate-200 p-2">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <span className="min-w-0 break-words font-bold">{option.name}{count(optionSchools(schools, option.name))}</span>
          <button type="button" className="shrink-0 text-xs font-bold text-red-700" onClick={() => edit((current) => { current.options.splice(optionIndex, 1); })}>Retirer</button>
        </div>
        {option.aliases.length > 0 && <div className="flex flex-wrap gap-1.5">{option.aliases.map((alias, aliasIndex) => <span key={`${alias}-${aliasIndex}`} className="inline-flex max-w-full items-center gap-1 break-words rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
          {alias}{count(optionSchools(schools, alias))}
          <button type="button" className="font-bold text-red-700" aria-label={`Retirer l'autre nom ${alias}`} onClick={() => edit((current) => { current.options[optionIndex].aliases.splice(aliasIndex, 1); })}>✕</button>
        </span>)}</div>}
        <ButtonBar className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input className="input min-w-0 w-full" list={listId} maxLength={80} aria-label={`Autre nom de ${option.name}`} placeholder="Autre nom : choisir une option de vos écoles" value={aliases[optionIndex] ?? ""} onChange={(event) => setAliases({ ...aliases, [optionIndex]: event.target.value })} />
          <button type="button" className="secondary-button justify-center px-3" disabled={!(aliases[optionIndex] ?? "").trim()} onClick={() => {
            edit((current) => { current.options[optionIndex].aliases.push((aliases[optionIndex] ?? "").trim()); });
            setAliases({ ...aliases, [optionIndex]: "" });
          }}>Ajouter</button>
        </ButtonBar>
      </div>)}
      <datalist id={listId}>{unranked.map((option) => <option key={option.name} value={option.name} />)}</datalist>
      <label className="grid min-w-0 gap-1 font-semibold">Ajouter une option à cette catégorie <span className="text-xs font-normal text-slate-600">(options de vos écoles pas encore rangées)</span>
        <ButtonBar as="span" className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
          <select className="input min-w-0 w-full" value={optionChoice} onChange={(event) => setOptionChoice(event.target.value)}>
            <option value="">{unranked.length ? "Choisir une option" : "Toutes les options sont rangées"}</option>
            {unranked.map((option) => <option key={option.name} value={option.name}>{option.name} ({option.schools})</option>)}
          </select>
          <button type="button" className="secondary-button justify-center px-3" disabled={!optionChoice} onClick={() => { edit((current) => { current.options.push({ name: optionChoice, aliases: [] }); }); setOptionChoice(""); }}>Ajouter l'option</button>
        </ButtonBar>
      </label>
    </>}
    <ButtonBar className={pair}>
      <button type="button" className={pairButton} onClick={() => { update((draft) => removeCategory(draft, category.id)); onClose(); }}>Supprimer la catégorie</button>
      <button type="button" className={pairButton} onClick={onClose}>Fermer</button>
    </ButtonBar>
  </div>;
}

/** Section « Catégories ». `update` : même fonction que le reste du formulaire (brouillon automatique). */
export function CategoriesSection({ form, schools, update }: { form: TemplateForm; schools?: TemplateSchools; update: Change }) {
  const [open, setOpen] = useState("");
  const sections = visibleSections(schools);
  const categories = form.categories ?? [];
  const free = (["Maternelle", "CTEB", "Secondaire"] as const).filter((section) => sections.includes(section) && (section === "Secondaire" || !categories.some((category) => category.section === section)));
  return <section className="grid min-w-0 gap-2" aria-label="Catégories">
    <h3 className="font-semibold">Catégories</h3>
    <p className="text-left text-xs text-slate-600">
      Tout vient de {schools?.schoolCount ? `vos ${schools.schoolCount} école${schools.schoolCount > 1 ? "s" : ""} réelle${schools.schoolCount > 1 ? "s" : ""}` : "vos écoles réelles"} : seules leurs sections, leurs classes et leurs options existantes sont affichées, écrites comme dans Acadéa (le chiffre = nombre d'écoles).
      {schools?.sections?.length ? ` Sections trouvées : ${schools.sections.join(", ")}.` : ""} Ce qui est décidé pour une classe s'applique automatiquement à toutes ses sous-classes. Si Acadéa n'est pas sûr, la classe reste « À choisir » à l'école : jamais de devinette.
    </p>
    {categories.map((category, index) => sections.includes(category.section) && <div key={category.id} className={`grid min-w-0 gap-2 rounded p-2.5 ${open === category.id ? "border-2 border-mint" : "border border-slate-200"}`} data-template-category>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <span className="min-w-0 break-words font-bold text-ink">{category.name.trim() || "Catégorie sans nom"} <span className={tag}>{category.section}</span></span>
        {open !== category.id && <button type="button" className={linkButton} onClick={() => setOpen(category.id)}>Modifier</button>}
      </div>
      {open === category.id ? <CategoryEditor form={form} index={index} schools={schools} update={update} onClose={() => setOpen("")} /> : <CategoryChips category={category} schools={schools} />}
    </div>)}
    {sections.includes("Primaire") && <div className="grid min-w-0 gap-1 rounded border border-slate-200 p-2.5">
      <span className="min-w-0 break-words font-bold text-ink">Primaire (gratuité) <span className={tag}>Primaire</span> <span className="text-xs font-semibold text-slate-500">non concernée</span></span>
      <p className="text-xs text-slate-600">1ère à 6ème Primaire{count(schools?.sectionSchools?.Primaire) ? ` (${schools?.sectionSchools?.Primaire} école${(schools?.sectionSchools?.Primaire ?? 0) > 1 ? "s" : ""})` : ""}. Aucun montant fixe, jamais « À choisir », ne bloque jamais. Un frais éventuel au primaire suit « Tout autre frais ».</p>
    </div>}
    <button type="button" className="secondary-button w-full justify-center" disabled={!free.length} onClick={() => {
      const id = newTemplateId();
      update((draft) => ({ ...draft, categories: [...(draft.categories ?? []), { id, name: "", section: free[0], options: [] }] }));
      setOpen(id);
    }}>Ajouter une catégorie</button>
  </section>;
}

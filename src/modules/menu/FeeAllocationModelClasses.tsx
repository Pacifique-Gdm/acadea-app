import type { ModelClass, ModelGroup, ModelSnapshot } from "../../../api/_lib/feeAllocationModelPlan.js";
import { formatCurrencyMoney } from "../../utils/currency";

/** Modèle ECP (maquette acceptée le 30/11/2026) — « Utiliser le modèle », côté école :
 * tableau « Vos classes et leur catégorie » et exemple de calcul. Rien n'est écrit ici. */
const cell = "border-b border-slate-200 py-1.5 pl-1 pr-1 align-middle sm:px-1.5";
const amountKey = (currency: "USD" | "CDF") => (currency === "CDF" ? "fixedCdfMinor" : "fixedUsdMinor");

/** Première rubrique « selon la catégorie » du modèle (colonne de montant du tableau des classes). */
function categoryRubric(template: ModelSnapshot) {
  const line = [...(template.feeTypes ?? []).flatMap((type) => type.allocations), ...(template.defaultAllocations ?? [])].find((item) => item.mode === "category");
  return line ? { line, name: (template.rubrics ?? []).find((rubric) => rubric.id === line.rubricId)?.name ?? "Montant" } : null;
}

export function ModelClassesTable({ classes, template, currency, value, disabled, onChoose }: {
  classes: ModelClass[]; template: ModelSnapshot; currency: "USD" | "CDF"; value: Record<string, string>; disabled: boolean; onChoose: (key: string, categoryId: string) => void;
}) {
  const categories = template.categories ?? [];
  const rubric = categoryRubric(template);
  const nameOf = (id: string | null) => categories.find((category) => category.id === id)?.name ?? "";
  const money = (minor: number) => formatCurrencyMoney(minor / 100, currency);
  return <div className="min-w-0" data-model-classes>
    <h4 className="mb-1 text-[13px] font-bold">Vos classes et leur catégorie</h4>
    <table className="acadea-model-table w-full table-fixed border-collapse text-xs sm:text-[13px]">
      <thead><tr className="text-xs text-slate-600"><th className={`${cell} text-left`}>Classe (option)</th><th className={`${cell} w-[42%] text-left`}>Catégorie</th><th className={`${cell} w-[26%] text-right`}>{rubric?.name ?? "Montant"}</th></tr></thead>
      <tbody>{classes.map((item) => {
        const choose = item.status === "choose" || item.status === "chosen";
        const amount = item.categoryId && rubric ? rubric.line.byCategory?.[item.categoryId]?.[amountKey(currency)] : undefined;
        return <tr key={item.key} className={item.status === "choose" && item.needed ? "bg-red-50" : undefined} data-model-class={item.status}>
          <td className={`${cell} break-words font-semibold`}>{item.className}{item.option && <span className="block text-[11px] font-medium text-slate-500">option : {item.option}</span>}</td>
          <td className={`${cell} break-words`}>{choose
            ? <select aria-label={`Catégorie de ${item.label}`} disabled={disabled} value={value[item.key] ?? ""} onChange={(event) => onChoose(item.key, event.target.value)}
              className={`w-full min-w-0 rounded bg-white p-1.5 ${item.status === "choose" && item.needed ? "border-2 border-red-700 font-bold text-red-700" : "border border-slate-300"}`}>
              <option value="">À choisir</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            : item.status === "primary" ? "Primaire (gratuité) — non concernée"
            : item.status === "none" ? <span className="text-slate-500">Aucune catégorie</span>
            : <>{nameOf(item.categoryId)}{item.status === "alias" && <span className="block text-[11px] font-bold text-emerald-700">✓ reconnue (autre nom «&nbsp;{item.matchedName ?? item.option}&nbsp;»)</span>}</>}
            {item.status === "choose" && item.needed && <span className="block text-[11px] font-bold text-red-700">⚠ obligatoire</span>}
          </td>
          <td className={`${cell} text-right ${item.status === "primary" ? "whitespace-normal text-slate-500" : "whitespace-nowrap"}`}>{item.status === "primary" ? "Aucun montant fixe" : amount ? money(amount) : "—"}</td>
        </tr>;
      })}</tbody>
    </table>
    <p className="mt-1 text-[11px] text-slate-600">Votre choix est retenu pour la prochaine fois. Une classe décidée ici s'applique automatiquement à toutes ses sous-classes.</p>
  </div>;
}

/** Version 3 : part de chaque sous-sous-rubrique en pourcentage (même règle que le serveur : arrondi vers le bas ;
 * groupe à 100 % : le centime qui reste va à la plus grosse ligne, par la plus forte moyenne). */
function childShares(children: Array<{ id: string; name: string; mode?: string; basisPoints?: number }>, amountMinor: number) {
  const rows = children.filter((child) => child.mode !== "fixed" && child.basisPoints).map((child) => ({ id: child.id, name: child.name, basisPoints: child.basisPoints!, amountMinor: Math.floor((amountMinor * child.basisPoints!) / 10000) }));
  if (rows.length !== children.length || rows.reduce((n, row) => n + row.basisPoints, 0) !== 10000) return rows;
  for (let left = amountMinor - rows.reduce((n, row) => n + row.amountMinor, 0); left > 0; left -= 1) {
    const best = rows.reduce((top, row) => (row.basisPoints * (top.amountMinor + 1) > top.basisPoints * (row.amountMinor + 1) ? row : top), rows[0]);
    best.amountMinor += 1;
  }
  return rows;
}

/** Exemple de calcul sur le plus gros frais préparé : rubriques et sous-rubriques, total juste au centime. */
export function ModelExample({ groups, template, currency, label }: { groups: ModelGroup[]; template: ModelSnapshot; currency: "USD" | "CDF"; label: (group: ModelGroup) => string }) {
  const group = groups.filter((item) => !item.skipped && item.rows.some((row) => row.fixedMinor !== null)).sort((a, b) => b.amountMinor - a.amountMinor)[0];
  if (!group) return null;
  const money = (minor: number) => formatCurrencyMoney(minor / 100, currency);
  const rows = group.rows.filter((row) => row.fixedMinor !== null);
  const total = rows.reduce((sum, row) => sum + (row.fixedMinor ?? 0), 0);
  const line = "grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-slate-100 py-1";
  return <div className="min-w-0 rounded border border-slate-200 p-2.5 text-xs sm:text-[13px]" data-model-example>
    <h4 className="mb-1 break-words font-bold">Exemple : {label(group)}, {money(group.amountMinor)}</h4>
    {rows.map((row) => {
      const subs = (template.rubrics ?? []).find((rubric) => rubric.name.trim().toLocaleLowerCase("fr") === row.name.trim().toLocaleLowerCase("fr"))?.subRubrics ?? [];
      return <div key={row.key}>
        <div className={`${line} font-bold text-ink`}><span className="break-words">{row.name}</span><span className="whitespace-nowrap text-right">{money(row.fixedMinor ?? 0)}</span></div>
        {subs.filter((sub) => sub.mode !== "fixed" && sub.basisPoints).map((sub) => { const subMinor = Math.floor(((row.fixedMinor ?? 0) * sub.basisPoints!) / 10000); return <div key={sub.id}>
          <div className={`${line} pl-3.5 text-slate-700`}>
            <span className="break-words">↳ {sub.name} ({(sub.basisPoints! / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %)</span>
            <span className="whitespace-nowrap text-right">{money(subMinor)}</span>
          </div>
          {/* Version 3 : sous-sous-rubriques, comptées DANS la sous-rubrique (elles ne s'ajoutent pas au total). */}
          {childShares(sub.subRubrics ?? [], subMinor).map((child) => <div key={child.id} className={`${line} pl-7 text-[11px] text-slate-600`} data-model-example-child>
            <span className="break-words">↳ {child.name} ({(child.basisPoints / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} % de {sub.name})</span>
            <span className="whitespace-nowrap text-right">{money(child.amountMinor)}</span>
          </div>)}
        </div>; })}
      </div>;
    })}
    <div className={`${line} border-t-2 border-slate-300 font-extrabold`}><span>Total</span><span className="whitespace-nowrap text-right">{money(total)}{total === group.amountMinor ? " ✓" : ""}</span></div>
  </div>;
}

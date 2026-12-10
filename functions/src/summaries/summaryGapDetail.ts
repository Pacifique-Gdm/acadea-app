import { fromMinor, lineDelta, parseKey, type Counters, type LineContribution } from "./summaryMath.js";

/**
 * Contrôle de nuit des résumés — détail de chaque écart (accord de Pacifique, 7/12/2026) : quel chiffre, quel montant.
 * Ce détail va SEULEMENT dans les journaux Google du serveur. Il n'est jamais écrit dans la base ni envoyé en
 * notification : le Super admin ne voit jamais les données financières des écoles.
 */
export type GapDetail = {
  /** La fiche recalculée (« students/… », « expenses/… ») ou le résumé de l'école. */
  fiche: string;
  chiffre: string;
  /** « année », ou le jour « AAAA-MM-JJ » : un même montant daté apparaît dans les deux. */
  periode: string;
  monnaie?: string;
  /** Valeur rangée dans le résumé, valeur juste (vraies fiches), et écart = rangé − juste. */
  range: number;
  juste: number;
  ecart: number;
};

const LABELS: Record<string, string> = {
  n: "Nombre d'élèves", par: "Élèves liés à un parent", fo: "Frais officiels", fr: "Réductions", fe: "Frais à payer", ov: "Trop-perçu",
  pa: "Paiements encaissés", pn: "Nombre de paiements", fp: "Payé par frais", fm: "Payé par d'anciens élèves",
  ex: "Dépenses", exn: "Nombre de dépenses", ci: "Autres entrées", cin: "Nombre d'autres entrées",
  exq: "Dépenses sans monnaie", unk: "Opérations de monnaie inconnue", err: "Fiches à vérifier",
};
const MONEY = new Set(["fo", "fr", "fe", "ov", "pa", "fp", "fm", "ex", "ci"]);
const OPERATIONS = new Set(["ex", "exn", "ci", "cin"]);

/** Un compteur en français : « Payé par frais — 3ème Primaire, minerval ». L'identifiant du parent n'est jamais repris. */
function describe(name: string, schoolCurrency: string | undefined) {
  const [kind = "", ...rest] = parseKey(name);
  const currency = rest.find((part, index) => (part === "CDF" || part === "USD") && (OPERATIONS.has(kind) || kind === "fm" ? index === 0 : index === rest.length - 1));
  const about = OPERATIONS.has(kind) ? [] : kind === "fm" ? rest.slice(1) : kind === "par" ? rest.slice(0, 2) : rest.filter((part, index) => !(currency && index === rest.length - 1));
  const words = about.filter(Boolean).join(", ");
  return { money: MONEY.has(kind), chiffre: `${LABELS[kind] ?? kind}${words ? ` — ${words}` : ""}`, monnaie: MONEY.has(kind) ? currency ?? schoolCurrency : currency };
}

/** Tous les compteurs différents entre ce qui est rangé et ce qui est juste. */
export function gapDetails(fiche: string, stored: Pick<LineContribution, "c" | "d"> | undefined, right: Pick<LineContribution, "c" | "d">, schoolCurrency?: string): GapDetail[] {
  const delta = lineDelta(stored, right);
  const list = (periode: string, changed: Counters, old: Counters = {}, next: Counters = {}) => Object.keys(changed).sort().map((name) => {
    const { money, chiffre, monnaie } = describe(name, schoolCurrency);
    const value = (amount: number) => (money ? fromMinor(amount) : amount);
    return { fiche, chiffre, periode, ...(monnaie ? { monnaie } : {}), range: value(old[name] ?? 0), juste: value(next[name] ?? 0), ecart: value((old[name] ?? 0) - (next[name] ?? 0)) };
  });
  return [
    ...list("année", delta.c, stored?.c, right.c),
    ...Object.keys(delta.d).sort().flatMap((day) => list(day, delta.d[day]!, stored?.d?.[day], right.d[day])),
  ];
}

import { remainingMoney } from "./money";
import { formatPercentFr } from "./percentFr";

/** Les deux camemberts de l'Accueil (demande de Pacifique, 9/12/2026), les mêmes à l'écran et dans le PDF.
 * Ils reprennent les montants des cartes « Indicateurs financiers » et tout l'argent reçu (sumCashReceived). */
export type FinancialCash = {
  /** Frais de l'année, arriérés et autres entrées de caisse. */
  received: number;
  /** « En caisse » n'est vrai que pour toute l'année ; les dépenses ne sont pas réparties par section. */
  scope: "year" | "period" | "section";
};
export type FinancialPieAmounts = { expected: number; paid: number; remaining: number; expenses: number; cash?: FinancialCash };
export type PieSlice = { path: string; color: string; text: string; textColor?: string; x: number; y: number; anchor: "start" | "middle" | "end" };
export type FinancialPie = {
  title: string;
  /** Vide quand un camembert serait faux : « message » le remplace. */
  slices: PieSlice[];
  message?: "nothing-due" | "nothing-received" | "overspent" | "section" | "unconfirmed";
  legend: { label: string; amount: number; color: string }[];
  total: { label: string; amount: number };
  note?: string;
};

export const PIE_WIDTH = 312;
export const PIE_HEIGHT = 136;
const CENTER_X = PIE_WIDTH / 2, CENTER_Y = PIE_HEIGHT / 2, RADIUS = 60, GAP = 3;
/** Une part plus petite est dessinée à cette taille pour rester visible ; son pourcentage écrit reste le vrai. */
const MIN_SHARE = 0.04;
/** En dessous, le pourcentage ne tient pas dans la part : il est écrit à côté. */
const TEXT_INSIDE_SHARE = 0.14;

type Part = { label: string; amount: number; color: string; textColor: string; alone: string };

/** Pourcentages arrondis dont la somme fait 100 ; une petite part n'est jamais écrite « 0 % », ni sa voisine « 100 % ». */
function percentTexts(share: number): [string, string] {
  const rounded = Math.round(share * 100);
  if (rounded <= 0) return ["moins de 1 %", "plus de 99 %"];
  if (rounded >= 100) return ["plus de 99 %", "moins de 1 %"];
  return [formatPercentFr(rounded), formatPercentFr(100 - rounded)];
}

function point(angle: number, distance: number, x = CENTER_X, y = CENTER_Y): [number, number] {
  return [Number((x + Math.cos(angle) * distance).toFixed(2)), Number((y + Math.sin(angle) * distance).toFixed(2))];
}

function drawSlices(first: Part, second: Part): PieSlice[] {
  const total = first.amount + second.amount;
  const alone = first.amount <= 0 ? second : second.amount <= 0 ? first : undefined;
  if (alone) {
    const [left, right] = [CENTER_X - RADIUS, CENTER_X + RADIUS];
    return [{ path: `M${left} ${CENTER_Y}A${RADIUS} ${RADIUS} 0 1 1 ${right} ${CENTER_Y}A${RADIUS} ${RADIUS} 0 1 1 ${left} ${CENTER_Y}Z`, color: alone.color, text: alone.alone, textColor: alone.textColor, x: CENTER_X, y: CENTER_Y, anchor: "middle" }];
  }
  const share = first.amount / total;
  const drawn = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
  const texts = percentTexts(share);
  // La première part est centrée à droite, la seconde à gauche : une petite part a toujours la place de son texte.
  return [first, second].map((part, index) => {
    const size = index ? 1 - drawn : drawn, middle = index ? Math.PI : 0, half = size * Math.PI;
    const [x, y] = point(middle, GAP);
    const [startX, startY] = point(middle - half, RADIUS, x, y), [endX, endY] = point(middle + half, RADIUS, x, y);
    const inside = size >= TEXT_INSIDE_SHARE;
    const [textX, textY] = point(middle, inside ? RADIUS * 0.6 : RADIUS + 8, x, y);
    return {
      path: `M${x} ${y}L${startX} ${startY}A${RADIUS} ${RADIUS} 0 ${size > 0.5 ? 1 : 0} 1 ${endX} ${endY}Z`,
      color: part.color, text: texts[index], textColor: inside ? part.textColor : undefined, x: textX, y: textY,
      anchor: inside ? "middle" : index ? "end" : "start",
    };
  });
}

export function buildFinancialPies({ expected, paid, remaining, expenses, cash }: FinancialPieAmounts): [FinancialPie, FinancialPie] {
  const received = cash?.received ?? 0, wholeYear = cash?.scope === "year";
  const paidPart: Part = { label: "Payé", amount: paid, color: "#047857", textColor: "#ffffff", alone: "100 % payé" };
  const duePart: Part = { label: "Reste à payer", amount: remaining, color: "#cbd5e1", textColor: "#14213d", alone: "0 % payé" };
  const spentPart: Part = { label: "Dépensé", amount: expenses, color: "#dc2626", textColor: "#ffffff", alone: "100 % dépensé" };
  const leftPart: Part = { label: wholeYear ? "Reste en caisse" : "Reste après dépenses", amount: remainingMoney(received, expenses), color: "#2563eb", textColor: "#ffffff", alone: wholeYear ? "100 % en caisse" : "0 % dépensé" };
  const legend = (parts: Part[]) => parts.map(({ label, amount, color }) => ({ label, amount, color }));
  const receivedMessage = !cash ? "unconfirmed" : cash.scope === "section" ? "section" : expenses > received ? "overspent" : received <= 0 ? "nothing-received" : undefined;
  return [
    {
      title: "Combien les parents ont payé ?",
      ...(expected > 0 ? { slices: drawSlices(paidPart, duePart), legend: legend([paidPart, duePart]) } : { slices: [], legend: [], message: "nothing-due" as const }),
      total: { label: "Net exigible", amount: expected },
    },
    {
      title: "Qu'est devenu l'argent reçu ?",
      ...(receivedMessage ? { slices: [], legend: [], message: receivedMessage } : { slices: drawSlices(spentPart, leftPart), legend: legend([spentPart, leftPart]) }),
      total: { label: "Argent reçu", amount: received },
      ...(cash && cash.scope !== "section" ? { note: `Argent reçu ${wholeYear ? "cette année" : "pendant la période"} : frais, arriérés et autres entrées de caisse.` } : {}),
    },
  ];
}

/** Phrase affichée à la place d'un camembert qui serait faux. */
export function financialPieMessage(message: NonNullable<FinancialPie["message"]>, { expenses, cash }: FinancialPieAmounts, format: (value: number) => string) {
  if (message === "nothing-due") return "Aucun frais à payer pour cette sélection.";
  if (message === "nothing-received") return "Aucun argent reçu pour cette sélection.";
  if (message === "section") return "Les dépenses ne sont pas réparties par section. Choisissez « Toutes les sections » pour voir ce calcul.";
  if (message === "unconfirmed") return "Argent reçu non confirmé pour le moment.";
  return `Les dépenses (${format(expenses)}) dépassent l'argent reçu (${format(cash?.received ?? 0)}).`;
}

export function financialPieAriaLabel(pie: FinancialPie, format: (value: number) => string) {
  return `${pie.title} ${pie.legend.map((row) => `${row.label} : ${format(row.amount)}`).join(", ")}`;
}

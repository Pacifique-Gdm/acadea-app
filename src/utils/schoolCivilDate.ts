import { validDay } from "../../api/_lib/leaveRules.js";

/** Jour en cours à l'école (AAAA-MM-JJ), à son fuseau ; indéfini si le fuseau manque ou n'existe pas. */
export function schoolCivilDate(now: Date, timeZone: string | undefined): string | undefined {
  if (!timeZone) return undefined;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    const value = `${part("year")}-${part("month")}-${part("day")}`;
    return validDay(value) ? value : undefined;
  } catch { return undefined; }
}

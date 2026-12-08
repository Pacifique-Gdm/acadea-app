/** Reconnaît les téléphones par leur forme : jamais un montant, une date ni une année scolaire. */
const SEPARATOR = "[ .()/-]*";
const digits = (count: string) => `(?:${SEPARATOR}\\d)${count}`;
// Dates (08-12-2026, 12.12.2026, 2026-12-08) et années scolaires (2026-2027).
const NOT_A_DATE = "(?!\\d{1,2}([ ./-])\\d{1,2}\\1(?:19|20)\\d{2}(?!\\d))(?!(?:19|20)\\d{2}[ ./-]+(?:\\d{1,2}[ ./-]+\\d{1,2}|(?:19|20)\\d{2})(?!\\d))";
const NOT_MONEY = "(?!\\s*(?:FC|CDF|USD|EUR|francs?|dollars?|euros?)(?![\\p{L}])|\\s*[$€%])";
const START = "(?<![\\p{L}\\d])", END = "(?!\\d)";

const SHAPES = [
  // +243 ou 00243, puis 9 chiffres.
  new RegExp(`(?<![\\p{L}\\d+])(?:\\+|00)${SEPARATOR}243(?:${SEPARATOR}\\(0\\))?${digits("{9}")}${END}`, "gu"),
  // 243 sans signe, puis un réseau congolais (8 ou 9).
  new RegExp(`${START}243${SEPARATOR}[89]${digits("{8}")}${END}${NOT_MONEY}`, "gu"),
  // Autre pays, avec son indicatif.
  new RegExp(`(?<![\\p{L}\\d+])(?:\\+|00)[1-9]${digits("{7,13}")}${END}${NOT_MONEY}`, "gu"),
  // Numéro congolais de 10 chiffres : 0810000000, 081 000 00 00.
  new RegExp(`${START}${NOT_A_DATE}0[1-9]${digits("{8}")}${END}`, "gu"),
];
// Autre numéro, seulement après un mot qui annonce un téléphone.
const ANNOUNCED = new RegExp(`(?<![\\p{L}])((?:t[ée]l(?:[ée]phones?)?|gsm|whats ?app|portable|mobile|appel(?:er|ez)|contact(?:er|ez)?|joindre)(?![\\p{L}])[^\\d\\n]{0,25})${NOT_A_DATE.replace("\\1", "\\2")}(\\d${digits("{7,11}")})${END}${NOT_MONEY}`, "giu");

export function replacePhones(value: string, replace: (phone: string) => string) {
  const withoutShapes = SHAPES.reduce((text, shape) => text.replace(shape, (phone) => replace(phone)), value);
  return withoutShapes.replace(ANNOUNCED, (_match, before: string, _separator: string | undefined, phone: string) => `${before}${replace(phone)}`);
}

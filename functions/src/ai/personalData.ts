import { sanitizeAiText } from "./sanitize.js";

/**
 * Noms et coordonnées remplacés par des repères avant l'envoi à OpenAI, puis remis dans la réponse.
 * Les noms viennent des listes de l'école, transmises par l'écran. Un nom mal écrit ou absent des listes peut encore passer,
 * sauf après « Monsieur », « élève »… Rien n'est enregistré : les repères ne vivent que le temps de la demande.
 */
export type KnownNames = { students: string[]; teachers: string[]; parents: string[] };
type Person = { id: string; label: string; name: string; parts: Set<string> };
type Word = { raw: string; key: string; start: number; end: number };

const NAME_LISTS = { teachers: "ENSEIGNANT", students: "ÉLÈVE", parents: "PARENT" } as const;
const MAX_NAMES = 5000, MAX_NAME_LENGTH = 160;
const NAME_LABELS = new Set(["ÉLÈVE", "ENSEIGNANT", "PARENT", "PERSONNE"]);
const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’ʼ]/g, "'").toLowerCase();
const WORD = /[\p{L}\p{M}]+(?:['’ʼ][\p{L}\p{M}]+)*/gu;
const words = (value: string): Word[] => [...value.matchAll(WORD)].flatMap((match) => {
  // « d'Ilunga », « l'élève » : le mot utile commence après l'apostrophe.
  const elision = /^(?:[dlnscjmt]|qu)['’ʼ]/i.exec(match[0])?.[0].length ?? 0;
  const raw = match[0].slice(elision);
  return raw ? [{ raw, key: normalize(raw), start: match.index + elision, end: match.index + match[0].length }] : [];
});
const capitalized = (value: string) => /^\p{Lu}/u.test(value);
const allCapitals = (value: string) => value === value.toUpperCase();

// Seuls, ces mots ne sont presque jamais un nom de personne.
const ORDINARY = new Set("lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre monsieur madame mademoiselle messieurs mesdames directeur directrice prefet prefete inspecteur inspectrice ministre proviseur titulaire eleve eleves enseignant enseignante professeur parent parents tuteur tutrice ecole classe salle objet bonjour merci les des une pour dans avec sur par est sera qui que nous vous votre notre".split(" "));
const TITLES: Record<string, string> = { eleve: "ÉLÈVE", enseignant: "ENSEIGNANT", enseignante: "ENSEIGNANT", professeur: "ENSEIGNANT", prof: "ENSEIGNANT", parent: "PARENT", tuteur: "PARENT", tutrice: "PARENT", monsieur: "PERSONNE", madame: "PERSONNE", mademoiselle: "PERSONNE", m: "PERSONNE", mr: "PERSONNE", mme: "PERSONNE", mlle: "PERSONNE" };
const NOT_A_NAME = new Set([...ORDINARY, ..."le la de du en au a chef coordinateur coordinatrice conseiller conseillere gouverneur maire bourgmestre secretaire comptable caissier caissiere intendant intendante surveillant surveillante president presidente docteur adjoint general principal et".split(" ")]);

const TOKEN = /\[[^[\]\n]{1,40}\]/g;
const MASK_TOKEN = /^\[(?:eleve|enseignant|parent|personne|telephone|email|matricule|adresse|datedenaissance)\d*[a-z]?\]$/;
const tokenKey = (value: string) => normalize(value).replace(/\s+/g, "");
const tokenKeys = (value: string) => (value.match(TOKEN) ?? []).map(tokenKey);

/** Accepte aussi une page ouverte avant la mise en ligne, qui n'envoie aucune liste. */
export function readKnownNames(value: unknown): KnownNames {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const list = (key: keyof KnownNames) => Array.isArray(source[key]) ? (source[key] as unknown[]).filter((name): name is string => typeof name === "string" && Boolean(name.trim()) && name.length <= MAX_NAME_LENGTH).slice(0, MAX_NAMES) : [];
  return { students: list("students"), teachers: list("teachers"), parents: list("parents") };
}

/** « study » : un enseignant est reconnu même en minuscules, et remis avec son nom complet pour que l'écran le retrouve. */
export function createPersonalDataMask(names: KnownNames, sourceTexts: string[], options: { study?: boolean } = {}) {
  const people = (Object.keys(NAME_LISTS) as Array<keyof KnownNames>).flatMap((list) => [...new Set(names[list])].map((name, index): Person => ({
    id: `${list}-${index}`, label: NAME_LISTS[list], name: name.trim(), parts: new Set(words(name).map((part) => part.key).filter((key) => !Object.hasOwn(TITLES, key))),
  })));
  const byPart = new Map<string, Person[]>();
  for (const person of people) for (const part of person.parts) {
    const known = byPart.get(part);
    if (known) known.push(person); else byPart.set(part, [person]);
  }

  const originals = new Map<string, string>(), tokens = new Map<string, string>(), persons = new Map<string, { label: string; number: number; variants: number }>();
  const alreadyWritten = new Set(sourceTexts.flatMap((text) => tokenKeys(text)));
  const free = (token: string) => !originals.has(tokenKey(token)) && !alreadyWritten.has(tokenKey(token));
  const add = (key: string, token: string, original: string) => { tokens.set(key, token); originals.set(tokenKey(token), original); return token; };

  /** Même personne écrite autrement (« Tshala Exemple » puis « Tshala ») : [ÉLÈVE 1] puis [ÉLÈVE 1B]. */
  function personToken(personId: string, label: string, original: string) {
    const key = `${personId}|${original}`, known = tokens.get(key);
    if (known) return known;
    let person = persons.get(personId);
    if (!person || person.variants > 25) {
      let number = 1;
      while (!free(`[${label} ${number}]`)) number += 1;
      person = { label, number, variants: 0 };
      persons.set(personId, person);
    }
    const token = `[${person.label} ${person.number}${person.variants ? String.fromCharCode(65 + person.variants) : ""}]`;
    person.variants += 1;
    return add(key, token, original);
  }
  function remember(label: string, masked: string) {
    const original = restore(masked);
    if (NAME_LABELS.has(label)) return personToken(`texte-${normalize(original)}`, label, original);
    const key = `${label}|${original}`, known = tokens.get(key);
    if (known) return known;
    let token = `[${label}]`;
    for (let number = 2; !free(token); number += 1) token = `[${label} ${number}]`;
    return add(key, token, original);
  }

  type Mention = { start: number; end: number; candidates: Person[]; label?: string };
  function findMentions(text: string): Mention[] {
    const list = words(text), mentions: Mention[] = [];
    const between = (index: number) => text.slice(list[index - 1]!.end, list[index]!.start);
    const adjacent = (index: number) => index < list.length && /^(?:[ \t\u00a0]+|-)$/.test(between(index));
    const inEmail = (word: Word) => /^[\w.%+-]*@/.test(text.slice(word.end, word.end + 80)) || /@[\w.-]*$/.test(text.slice(Math.max(0, word.start - 80), word.start));
    const titleBefore = (index: number) => index > 0 && Object.hasOwn(TITLES, list[index - 1]!.key) && /^(?:\.?[ \t\u00a0]+|[ \t\u00a0]*:[ \t\u00a0]*)$/.test(between(index)) ? TITLES[list[index - 1]!.key] : undefined;
    const strong = (word: Word) => word.key.length >= 3 && !ORDINARY.has(word.key);
    /** Suite inconnue avec majuscule : sans doute le même nom, mal écrit. */
    const extend = (first: number, last: number) => {
      const capitals = list.slice(first, last + 1).every((word) => allCapitals(word.raw));
      for (let count = 0; count < 3 && adjacent(last + 1); count += 1, last += 1) {
        const next = list[last + 1]!;
        if (!capitalized(next.raw) || NOT_A_NAME.has(next.key) || Object.hasOwn(TITLES, next.key) || byPart.has(next.key) || (capitals && allCapitals(next.raw))) break;
      }
      return last;
    };
    for (let index = 0; index < list.length; index += 1) {
      const word = list[index]!, title = titleBefore(index);
      if (inEmail(word) || (!strong(word) && !capitalized(word.raw))) continue;
      let candidates = byPart.get(word.key) ?? [], last = index;
      const seen = new Set([word.key]);
      while (candidates.length && adjacent(last + 1) && !seen.has(list[last + 1]!.key)) {
        const key = list[last + 1]!.key, next = candidates.filter((person) => person.parts.has(key));
        if (!next.length) break;
        candidates = next; last += 1; seen.add(key);
      }
      // « Tshala de la classe » : « de la » ne fait pas partie du nom.
      while (last > index && !strong(list[last]!) && !capitalized(list[last]!.raw)) last -= 1;
      const found = list.slice(index, last + 1), strongCount = found.filter(strong).length;
      const thanks = word.key === "grace" && last === index && ["a", "au", "aux"].includes(list[index + 1]?.key ?? "");
      const accepted = candidates.length > 0 && !thanks && (strongCount >= 2 || (strongCount === 1 && (found.some((item) => strong(item) && capitalized(item.raw)) || Boolean(title) || (options.study === true && candidates.some((person) => person.label === "ENSEIGNANT")))) || (found.length >= 2 && found.every((item) => capitalized(item.raw))));
      if (accepted) last = extend(index, last);
      else if (title && capitalized(word.raw) && !NOT_A_NAME.has(word.key)) { candidates = []; last = extend(index, index); }
      else continue;
      mentions.push({ start: word.start, end: list[last]!.end, candidates, label: candidates.length ? undefined : title });
      index = last;
    }
    return mentions;
  }
  const citedAlone = new Set(sourceTexts.flatMap(findMentions).filter((mention) => mention.candidates.length === 1).map((mention) => mention.candidates[0]!.id));

  function maskNames(text: string) {
    let result = "", position = 0;
    for (const { start, end, candidates, label } of findMentions(text)) {
      const cited = candidates.filter((person) => citedAlone.has(person.id));
      const person = candidates.length === 1 ? candidates[0] : cited.length === 1 ? cited[0] : undefined;
      const labels = new Set(candidates.map((candidate) => candidate.label));
      const written = text.slice(start, end);
      const original = options.study && candidates.length === 1 && person?.label === "ENSEIGNANT" ? person.name : written;
      result += text.slice(position, start) + personToken(person?.id ?? `texte-${normalize(written)}`, label ?? person?.label ?? (labels.size === 1 ? [...labels][0]! : "PERSONNE"), original);
      position = end;
    }
    return result + text.slice(position);
  }
  const restore = (value: string) => value.replace(TOKEN, (token) => originals.get(tokenKey(token)) ?? token);

  return {
    mask: (text: string) => sanitizeAiText(maskNames(text), remember).sanitized,
    /** Remet les vraies valeurs dans tous les textes d'une réponse. */
    restoreAll<T>(value: T): T {
      const visit = (item: unknown): unknown => typeof item === "string" ? restore(item) : Array.isArray(item) ? item.map(visit)
        : item && typeof item === "object" ? Object.fromEntries(Object.entries(item).map(([key, child]) => [key, visit(child)])) : item;
      return visit(value) as T;
    },
    /** Repères perdus ou inventés par l'IA entre le texte envoyé et sa réponse (encore masquée). */
    compare(sent: string[], received: string[]) {
      const before = sent.flatMap(tokenKeys).filter((key) => originals.has(key)), after = received.flatMap(tokenKeys);
      const person = (key: string) => key.replace(/(\d)[a-z]\]$/, "$1]");
      const kept = new Set(after.map(person));
      return {
        lost: [...new Set(before.filter((key) => !kept.has(person(key))).map((key) => originals.get(key)!))],
        invented: after.some((key) => !originals.has(key) && !alreadyWritten.has(key) && MASK_TOKEN.test(key)),
      };
    },
  };
}
export type PersonalDataMask = ReturnType<typeof createPersonalDataMask>;

/** Ajouté aux consignes des deux assistants. */
export const MASK_INSTRUCTION = " Les repères entre crochets, comme [ÉLÈVE 1], [ENSEIGNANT 2] ou [TÉLÉPHONE], remplacent des noms et des coordonnées. Recopie-les exactement, crochets compris, sans les traduire, les renuméroter ni en créer. [ÉLÈVE 1B] désigne la même personne que [ÉLÈVE 1]. N'en déduis pas si la personne est un homme ou une femme.";

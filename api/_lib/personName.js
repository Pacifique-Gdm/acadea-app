// 10/12/2026 (tableau validé par Pacifique) : le nom d'une personne (tous les comptes sauf les élèves) se saisit en
// 3 cases « Nom », « Post-nom », « Prénom », plus le « Sexe » (Masculin / Féminin). Obligatoires : Nom, Post-nom ou
// Prénom, et Sexe. Le nom affiché reste une seule chaîne « Nom Post-nom Prénom » (cases vides sautées).
// Adresse de connexion proposée : Prénom puis Nom collés (sinon Post-nom puis Nom), en minuscules, sans accent ni
// espace, puis « @ » et le domaine (sigle de l'école ou de la Coordination). Adresse prise : 2, 3… ajouté au nom.
// Module partagé par le serveur et par l'application (aucun accès à la base ici).

export const PERSON_GENDERS = ["M", "F"];
export const PERSON_GENDER_LABELS = { M: "Masculin", F: "Féminin" };
const MAX_PART = 80;

const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Les 3 cases nettoyées (espaces en trop retirés). */
export function normalizeNameParts(parts) {
  const source = parts && typeof parts === "object" ? parts : {};
  return { lastName: clean(source.lastName), middleName: clean(source.middleName), firstName: clean(source.firstName) };
}

/** « Nom Post-nom Prénom », cases vides sautées. */
export function joinPersonName(parts) {
  const { lastName, middleName, firstName } = normalizeNameParts(parts);
  return [lastName, middleName, firstName].filter(Boolean).join(" ");
}

/** Message à afficher si la saisie est incomplète, sinon "". */
export function personNameProblem(parts, gender) {
  const { lastName, middleName, firstName } = normalizeNameParts(parts);
  if (!lastName) return "Le Nom est obligatoire.";
  if (!middleName && !firstName) return "Le Post-nom ou le Prénom est obligatoire.";
  if ([lastName, middleName, firstName].some((part) => part.length > MAX_PART)) return `Chaque case du nom compte au plus ${MAX_PART} caractères.`;
  if (!PERSON_GENDERS.includes(gender)) return "Le Sexe est obligatoire.";
  return "";
}

/** Lettres simples et chiffres seulement, en minuscules (« Agapé » → « agape »). */
export function plainEmailLabel(value) {
  return String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

/** Partie avant le @ : Prénom puis Nom ; sans prénom, Post-nom puis Nom. */
export function loginEmailLocalPart(parts) {
  const { lastName, middleName, firstName } = normalizeNameParts(parts);
  return plainEmailLabel(firstName ? `${firstName}${lastName}` : `${middleName}${lastName}`);
}

/** Domaine à partir d'un sigle (« GS Agapé » → « gsagape.com »). */
export function loginEmailDomain(acronym) {
  return `${plainEmailLabel(acronym) || "acadea"}.com`;
}

/** Même adresse avec un chiffre : (lylybembo@x.com, 2) → lylybembo2@x.com ; 1 la laisse telle quelle. */
export function numberedLoginEmail(email, number) {
  const value = String(email ?? "").trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (number <= 1 || at <= 0) return value;
  return `${value.slice(0, at)}${number}${value.slice(at)}`;
}

/** Première adresse libre parmi les adresses connues (le serveur revérifie dans tous les comptes). */
export function suggestedLoginEmail(parts, domain, takenEmails = []) {
  const local = loginEmailLocalPart(parts);
  if (!local) return "";
  const taken = new Set([...takenEmails].map((email) => String(email ?? "").trim().toLowerCase()));
  const base = `${local}@${domain}`;
  for (let number = 1; number < 100; number += 1) {
    const candidate = numberedLoginEmail(base, number);
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/** Champs enregistrés avec le compte ou la fiche : les 3 cases et le sexe. */
export function personNameFields(parts, gender) {
  const { lastName, middleName, firstName } = normalizeNameParts(parts);
  return { lastName, middleName, firstName, gender };
}

/**
 * Serveur : lit le nom envoyé. Nouvelle forme : `nameParts` + `gender` (contrôlés, puis assemblés).
 * Ancienne forme (application pas encore mise à jour sur l'appareil) : le nom seul, accepté tel quel.
 * Renvoie { name, fields } ; `fields` = les cases à enregistrer avec la fiche (vide pour l'ancienne forme).
 */
export function readPersonName(body, legacyKey = "name") {
  if (body && body.nameParts !== undefined) {
    const parts = normalizeNameParts(body.nameParts);
    const problem = personNameProblem(parts, body.gender);
    if (problem) throw Object.assign(new Error(problem), { statusCode: 400, status: 400, code: "invalid-argument" });
    return { name: joinPersonName(parts), fields: personNameFields(parts, body.gender) };
  }
  return { name: clean(body?.[legacyKey]), fields: {} };
}

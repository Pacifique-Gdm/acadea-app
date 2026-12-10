import { replacePhones } from "./phones.js";

/** Reçoit la valeur masquée et rend le repère envoyé à sa place, pour pouvoir la remettre ensuite. */
export type RememberMasked = (label: string, original: string) => string;
const forget: RememberMasked = (label) => `[${label}]`;

// « keep » : donnée personnelle remise dans la réponse. Sans « keep » : secret, jamais remis.
const SENSITIVE_PATTERNS: Array<{ code: string; expression: RegExp; replacement?: string; keep?: string }> = [
  { code: "password", expression: /\b(mot\s*de\s*passe|password|pwd)\s*[:=]\s*\S+/gi, replacement: "$1: [MASQUÉ]" },
  { code: "api_key", expression: /\b(api[_ -]?key|secret|token|bearer|clé\s+firebase)\s*[:=]\s*[^\s,;]+/gi, replacement: "$1: [MASQUÉ]" },
  { code: "uid", expression: /\b(uid|firebase\s*uid|user\s*id|school\s*id|schoolyear\s*id|document\s*id)\s*[:=]\s*[^\s,;]+/gi, replacement: "$1: [IDENTIFIANT]" },
  { code: "financial", expression: /\b(numéro de carte|compte bancaire|iban|solde bancaire)\s*[:=]\s*[^\n]+/gi, replacement: "$1: [DONNÉE FINANCIÈRE MASQUÉE]" },
  { code: "private_url", expression: /https?:\/\/(?:localhost|127\.0\.0\.1|[^\s/]+\.internal)\S*/gi, replacement: "[URL PRIVÉE MASQUÉE]" },
  { code: "email", expression: /\b()([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/gi, keep: "EMAIL" },
  { code: "matricule", expression: /\b(matricule|numéro\s+d['’]élève)\s*[:=](?!\s*\[)\s*([^\s,;]+)/gi, keep: "MATRICULE" },
  { code: "address", expression: /\b(adresse|domicile)\s*[:=](?!\s*\[)\s*([^\n]+)/gi, keep: "ADRESSE" },
  { code: "birth_date", expression: /\b(date\s+de\s+naissance|né(?:e)?\s+le)\s*[:=]?(?!\s*\[)\s*([^\n,;]+)/gi, keep: "DATE DE NAISSANCE" },
  { code: "student_identity", expression: /(élève)\s*[:=](?!\s*\[)\s*([^\n,;]+)/gi, keep: "ÉLÈVE" },
  { code: "parent_identity", expression: /(parent|tuteur)\s*[:=](?!\s*\[)\s*([^\n,;]+)/gi, keep: "PARENT" },
  { code: "teacher_identity", expression: /(enseignant|professeur)\s*[:=](?!\s*\[)\s*([^\n,;]+)/gi, keep: "ENSEIGNANT" },
];

const FORBIDDEN_CONTENT_PATTERNS = [
  // « Le diagnostic de la situation » est un mot banal : seuls « Diagnostic : … », « diagnostic médical » et « diagnostiqué » restent refusés (essai du 9/12/2026).
  { code: "medical", expression: /\b(?:groupe sanguin|rhésus|allergie|maladie chronique|traitement médical|vaccination|handicap médical|fiche médicale)\b|\bdiagnostic\s*[:=]|\bdiagnostics?\s+(?:médica(?:l|ux)|de\s+santé)|\bdiagnostiqu(?:é|ée|és|ées)(?![a-zà-ÿ])/i },
  { code: "biometric", expression: /\b(empreinte digitale|donnée biométrique|biométrie|modèle biométrique)\b/i },
];

const FORBIDDEN_CONTEXT_KEY = /password|token|secret|api.?key|medical|health|allerg|diagnos|vaccin|blood|rhesus|biometric|fingerprint|disciplin|sanction|payment|finance|attachment|url|uid|schoolId|schoolYearId|academicYearId|documentId|studentId|parentId|userId|claims?/i;
const ALLOWED_DOCUMENT_CONTEXT_KEYS = new Set(["date", "time", "endTime", "schoolName", "academicYearName"]);

export function sanitizeAiText(value: string, remember: RememberMasked = forget) {
  const detected: string[] = [];
  const keep = (code: string, label: string, original: string) => { detected.push(code); return remember(label, original); };
  let sanitized = value;
  for (const { code, expression, replacement, keep: label } of SENSITIVE_PATTERNS) {
    // Les téléphones passent après les secrets et les courriels, avant le reste.
    if (code === "matricule") sanitized = replacePhones(sanitized, (phone) => keep("phone", "TÉLÉPHONE", phone));
    if (label) sanitized = sanitized.replace(expression, (_match, before: string, original: string) => `${before ? `${before}: ` : ""}${keep(code, label, original)}`);
    else {
      const next = sanitized.replace(expression, replacement!);
      if (next !== sanitized) detected.push(code);
      sanitized = next;
    }
  }
  for (const { code, expression } of FORBIDDEN_CONTENT_PATTERNS) {
    if (!expression.test(sanitized)) continue;
    detected.push(code);
    sanitized = sanitized.split("\n").map((line) => expression.test(line) ? "[DONNÉE INTERDITE MASQUÉE]" : line).join("\n");
  }
  return { sanitized, detected: [...new Set(detected)] };
}

export function containsForbiddenAiContent(value: string) {
  return FORBIDDEN_CONTENT_PATTERNS.some((pattern) => pattern.expression.test(value));
}

export function sanitizeAiContext(value: unknown): unknown {
  if (typeof value === "string") return sanitizeAiText(value).sanitized;
  if (Array.isArray(value)) return value.slice(0, 50).map(sanitizeAiContext);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !FORBIDDEN_CONTEXT_KEY.test(key))
      .slice(0, 50)
      .map(([key, item]) => [key, sanitizeAiContext(item)]));
  }
  return value;
}

export function whitelistDocumentContext(context: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(context)
    .filter(([key, value]) => ALLOWED_DOCUMENT_CONTEXT_KEYS.has(key) && typeof value === "string")
    .map(([key, value]) => [key, sanitizeAiText(value as string).sanitized]));
}

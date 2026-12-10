import { AI_UNAVAILABLE_MESSAGE } from "./openAiModel.js";

export interface OpenAiFailure {
  status: number;
  code?: string;
  type?: string;
}

export const OPENAI_WRITING_RESPONSE_FORMAT = {
  type: "json_schema",
  name: "acadea_writing_response",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      proposedText: { type: "string" },
      sections: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { key: { type: "string" }, value: { type: "string" } },
          required: ["key", "value"],
        },
      },
      warnings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            code: { type: "string" },
            severity: { type: "string", enum: ["info", "warning", "critical"] },
            title: { type: "string" },
            message: { type: "string" },
            field: { type: "string" },
          },
          required: ["code", "severity", "title", "message", "field"],
        },
      },
      missingInformation: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { field: { type: "string" }, message: { type: "string" } },
          required: ["field", "message"],
        },
      },
    },
    required: ["proposedText", "sections", "warnings", "missingInformation"],
  },
} as const;

export function buildStructuredWritingResponseFormat(sectionKeys: string[], scopeMode: "full_document" | "selected_sections" = "full_document") {
  return {
    ...OPENAI_WRITING_RESPONSE_FORMAT,
    name: "acadea_structured_report_response",
    schema: {
      ...OPENAI_WRITING_RESPONSE_FORMAT.schema,
      properties: {
        ...OPENAI_WRITING_RESPONSE_FORMAT.schema.properties,
        scope: { type: "string", enum: [scopeMode] },
        sections: {
          type: "object",
          additionalProperties: false,
          properties: Object.fromEntries(sectionKeys.map((key) => [key, { type: "string" }])),
          required: sectionKeys,
        },
      },
      required: [...OPENAI_WRITING_RESPONSE_FORMAT.schema.required, "scope"],
    },
  } as const;
}

export function buildSingleSectionWritingResponseFormat(sectionKey: string) {
  const { sections: _sections, ...commonProperties } = OPENAI_WRITING_RESPONSE_FORMAT.schema.properties;
  void _sections;
  return {
    type: "json_schema",
    name: "acadea_single_report_section_response",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...commonProperties,
        scope: { type: "string", enum: [sectionKey] },
        section: {
          type: "object",
          additionalProperties: false,
          properties: { key: { type: "string", enum: [sectionKey] }, value: { type: "string" } },
          required: ["key", "value"],
        },
      },
      required: ["proposedText", "warnings", "missingInformation", "scope", "section"],
    },
  } as const;
}

export type OpenAiCallableErrorCode = "failed-precondition" | "resource-exhausted" | "invalid-argument" | "unavailable";

export function classifyOpenAiFailure(status: number): { code: OpenAiCallableErrorCode; message: string } {
  if (status === 401 || status === 403) return { code: "failed-precondition", message: AI_UNAVAILABLE_MESSAGE };
  if (status === 429) return { code: "resource-exhausted", message: AI_UNAVAILABLE_MESSAGE };
  if (status >= 400 && status < 500) return { code: "invalid-argument", message: AI_UNAVAILABLE_MESSAGE };
  return { code: "unavailable", message: AI_UNAVAILABLE_MESSAGE };
}

export function extractOpenAiResponseText(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const response = value as { output_text?: unknown; output?: unknown };
  if (typeof response.output_text === "string" && response.output_text.trim()) return response.output_text.trim();
  if (!Array.isArray(response.output)) return "";
  return response.output.flatMap((item) => {
    if (!item || typeof item !== "object" || !Array.isArray((item as { content?: unknown }).content)) return [];
    return (item as { content: unknown[] }).content.flatMap((content) => {
      if (!content || typeof content !== "object") return [];
      const block = content as { type?: unknown; text?: unknown };
      return block.type === "output_text" && typeof block.text === "string" ? [block.text] : [];
    });
  }).join("\n").trim();
}

export function normalizeOpenAiSections(value: unknown): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  if (!Array.isArray(value)) return {};
  return Object.fromEntries(value.flatMap((item) => item && typeof item === "object" && typeof (item as { key?: unknown }).key === "string" && typeof (item as { value?: unknown }).value === "string"
    ? [[(item as { key: string }).key, (item as { value: string }).value] as const]
    : []));
}

export function normalizeForComparison(value: string) {
  return value.replace(/\r\n?/g, "\n").trim().replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n");
}

export function isGeneratedContentIdentical(source: Record<string, string>, generated: Record<string, string>) {
  const keys = Object.keys(generated);
  return keys.length > 0 && keys.every((key) => normalizeForComparison(generated[key] ?? "") === normalizeForComparison(source[key] ?? ""));
}

const isEmptyText = (value: string | undefined) => !value || /^[\p{P}\p{S}\s]*$/u.test(value);

/**
 * Chaque rubrique demandée doit revenir. Une rubrique que la personne avait laissée vide peut revenir vide :
 * l'IA ne doit pas inventer ce qui manque (essai du 9/12/2026 : 12 lettres sur 13 refusées à tort).
 */
export function validateGeneratedSections(expectedKeys: string[], generated: Record<string, string>, source: Record<string, string> = {}) {
  const keys = Object.keys(generated);
  if (keys.length !== expectedKeys.length || keys.some((key) => !expectedKeys.includes(key)) || expectedKeys.some((key) => !(key in generated))) return false;
  if (expectedKeys.every((key) => isEmptyText(generated[key]))) return false;
  return expectedKeys.every((key) => typeof generated[key] === "string" && (!isEmptyText(generated[key]) || isEmptyText(source[key])));
}

/** Rubriques laissées vides par l'IA parce que rien n'était fourni : vidées proprement et signalées « à compléter ». */
export function markSectionsToComplete(expectedKeys: string[], generated: Record<string, string>, missing: { field: string; message: string }[]) {
  const sections = { ...generated };
  const added = [...missing];
  for (const key of expectedKeys) {
    if (!isEmptyText(sections[key])) continue;
    sections[key] = "";
    if (!added.some((item) => item.field === key)) added.push({ field: key, message: "À compléter : aucune information fournie." });
  }
  return { sections, missingInformation: added };
}

export function readOpenAiFailure(status: number, value: unknown): OpenAiFailure {
  const error = value && typeof value === "object" && "error" in value && value.error && typeof value.error === "object"
    ? value.error as { code?: unknown; type?: unknown }
    : undefined;
  return {
    status,
    code: typeof error?.code === "string" ? error.code : undefined,
    type: typeof error?.type === "string" ? error.type : undefined,
  };
}

import { confirmationMatches } from "../../api/_lib/confirmationPhrase.js";
export type SchoolSectionAction = "check" | "uncheck";

export const SCHOOL_SECTION_CONFIRMATIONS: Record<SchoolSectionAction, string> = {
  check: "COCHER CETTE SECTION",
  uncheck: "DÉCOCHER CETTE SECTION",
};

export function isSchoolSectionConfirmation(action: SchoolSectionAction, value: string): boolean {
  return confirmationMatches(value, SCHOOL_SECTION_CONFIRMATIONS[action]);
}

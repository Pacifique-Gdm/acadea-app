import type { AppData } from "../types";

export const PARENT_NO_CHILDREN_MESSAGE = "Aucun enfant n'est rattaché à ce compte.";
export const PARENT_NO_CHILDREN_THIS_YEAR_MESSAGE = "Aucun enfant pour cette année scolaire.";

/**
 * Message de la page « Enfants » quand elle est vide, seulement si la lecture a réussi. La fiche du parent arrive dans la
 * même lecture que ses enfants (toutes années) : tant qu'elle manque, rien n'est confirmé. Une actualisation en cours ou
 * en erreur ne confirme rien.
 */
export function parentEmptyChildrenMessage(data: Pick<AppData, "students" | "parents">, yearStudentCount: number, parentId: string | undefined, unconfirmed: boolean) {
  if (yearStudentCount > 0 || unconfirmed || !parentId || !data.parents.some((parent) => parent.id === parentId)) return "";
  return data.students.length === 0 ? PARENT_NO_CHILDREN_MESSAGE : PARENT_NO_CHILDREN_THIS_YEAR_MESSAGE;
}

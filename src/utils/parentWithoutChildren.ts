import type { AppData } from "../types";

export const PARENT_NO_CHILDREN_MESSAGE = "Aucun enfant n'est rattaché à ce compte.";

/**
 * Vrai seulement quand la lecture a réussi et ne contient aucun enfant. La fiche du parent arrive dans la même lecture
 * que ses enfants : tant qu'elle manque, rien n'est confirmé. Une actualisation en cours ou en erreur ne confirme rien.
 */
export function parentHasNoChildren(data: Pick<AppData, "students" | "parents">, parentId: string | undefined, unconfirmed: boolean) {
  return !unconfirmed && Boolean(parentId) && data.parents.some((parent) => parent.id === parentId) && data.students.length === 0;
}

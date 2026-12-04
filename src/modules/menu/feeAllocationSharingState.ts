import { useCallback, useEffect, useState } from "react";
import { loadAllocationShares, rubricsSharedWith, staffPersonLabel, type AllocationShares } from "../../services/feeAllocation";
import { userFacingError } from "../../utils/userFacingError";

/** Lot « Deux onglets » : état du partage des rubriques (Administrateur). */
const message = (cause: unknown) => userFacingError(cause, "Partage indisponible.");

export function useAllocationShares(schoolId: string, enabled: boolean) {
  const [shares, setShares] = useState<AllocationShares | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!enabled) return;
    try { setShares(await loadAllocationShares(schoolId)); setError(""); } catch (cause) { setError(message(cause)); }
  }, [schoolId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { shares, error, reload, setShares };
}


export type Viewer = { id: string; label: string; detail: string; rubricIds: string[]; lineKeys: string[] };
/** Personnes qui voient quelque chose : « Tout le personnel » (si une rubrique lui est partagée), puis chacun.
 * Lot « Arbre complet » : les lignes partagées seules (« R ↳ S ↳↳ C ») suivent les rubriques. */
export function allocationViewers(shares: AllocationShares, names: Map<string, string>): Viewer[] {
  const lines = shares.lines ?? {};
  const allRubrics = Object.entries(shares.rubrics).filter(([, rule]) => rule.all).map(([id]) => id);
  const allLines = Object.entries(lines).filter(([, rule]) => rule.all).map(([id]) => id);
  const viewers: Viewer[] = allRubrics.length || allLines.length ? [{ id: "all", label: "Tout le personnel", detail: "", rubricIds: allRubrics, lineKeys: allLines }] : [];
  for (const person of shares.staff) {
    const rubricIds = rubricsSharedWith(shares.rubrics, person.id), lineKeys = rubricsSharedWith(lines, person.id);
    if (rubricIds.length || lineKeys.length) viewers.push({ id: person.id, label: person.name, detail: staffPersonLabel(person), rubricIds, lineKeys });
  }
  const byName = (a: string, b: string) => (names.get(a) ?? "").localeCompare(names.get(b) ?? "", "fr");
  return viewers.map((v) => ({ ...v, rubricIds: [...v.rubricIds].sort(byName), lineKeys: [...v.lineKeys].sort(byName) }));
}

/** Lot « Arbre complet » : clé d'une ligne partagée seule (« rubrique:sous-rubrique » ou « rubrique:sous:sous-sous »). */
export const shareLineKey = (rubricId: string, subId: string, childId?: string) => [rubricId, subId, ...(childId ? [childId] : [])].join(":");
type TreeRubric = { id: string; name: string; subRubrics?: { id: string; name: string; children?: { id: string; name: string }[] }[] };
/** Lignes d'une rubrique dans l'ordre du tableau : chaque ↳ puis ses ↳↳. « UNALLOCATED » (Reste) n'est pas partageable seul. */
export function shareTreeLines(rubric: TreeRubric) {
  return (rubric.subRubrics ?? []).filter((sub) => sub.id !== "UNALLOCATED").flatMap((sub) => [
    { key: shareLineKey(rubric.id, sub.id), depth: 1 as const, name: sub.name, fullName: `${rubric.name} ↳ ${sub.name}` },
    ...(sub.children ?? []).map((child) => ({ key: shareLineKey(rubric.id, sub.id, child.id), depth: 2 as const, name: child.name, fullName: `${rubric.name} ↳ ${sub.name} ↳↳ ${child.name}` })),
  ]);
}
/** Noms complets des lignes (« R ↳ S ↳↳ C »), ajoutés aux noms des rubriques pour l'onglet « Partage répartition ». */
export function shareLineNames(rubrics: TreeRubric[]) {
  return new Map(rubrics.flatMap((rubric) => shareTreeLines(rubric).map((line) => [line.key, line.fullName] as const)));
}
/** Texte court d'un partage : « partagée : tout le personnel », « partagée : 2 personnes » ou rien. */
export function shareRuleLabel(rule: { all?: boolean; userIds?: string[] } | undefined) {
  if (!rule) return "";
  if (rule.all) return "partagée : tout le personnel";
  const n = rule.userIds?.length ?? 0;
  return n ? `partagée : ${n} personne${n > 1 ? "s" : ""}` : "";
}

import { useCallback, useEffect, useState } from "react";
import { allocationRequest } from "../services/feeAllocation";
import { ErrorNotice } from "./ui/ErrorNotice";
import { formatSignedCurrencyMoney } from "../utils/currency";
import { loadErrorMessage } from "../utils/refreshErrors";
import { LoadingSkeleton } from "./ui/Skeleton";

export type SpendRubric = { id: string; name: string; availableMinor?: number };
export type SpendOptions = { required: boolean; paused?: boolean; rubrics: SpendRubric[]; currency?: string; setupInProgress?: boolean };
/** Lot « 3 étapes », point 5 : bandeau montré au caissier pendant la mise en route de la répartition. */
export const ALLOCATION_SETUP_BANNER = "La répartition des frais est en cours de mise en route par l'administrateur. Vos encaissements sont enregistrés normalement : ils seront répartis à l'activation, sans rien refaire.";
export type SpendOptionsState = { options?: SpendOptions; error: string; reload: () => void };

/** Rubriques d'imputation : la sélection dépend de l'activation confirmée par le serveur, qui revérifie tout. */
export function useAllocationSpendOptions(schoolId: string, schoolYearId: string, enabled = true): SpendOptionsState {
  const [options, setOptions] = useState<SpendOptions>();
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setError("");
    void allocationRequest<SpendOptions>("spend-options", { schoolId, schoolYearId }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setOptions(result); })
      .catch(cause => { if (!controller.signal.aborted) { setOptions(undefined); setError(loadErrorMessage(cause)); } });
    return () => controller.abort();
  }, [schoolId, schoolYearId, round, enabled]);
  useEffect(() => { setOptions(undefined); }, [schoolId, schoolYearId]);
  const reload = useCallback(() => setRound(n => n + 1), []);
  return { options, error, reload };
}

export type RubricSpendCheck =
  | { kind: "not-required" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "choose" }
  | { kind: "ready"; rubric: SpendRubric; availableMinor: number; over: boolean };

/** Dépense avec répartition active : rubrique obligatoire, et montant limité à son disponible. */
export function rubricSpendCheck(state: Pick<SpendOptionsState, "options" | "error">, rubricId: string, debitMinor: number): RubricSpendCheck {
  if (state.error) return { kind: "unavailable" };
  if (!state.options) return { kind: "loading" };
  if (!state.options.required) return { kind: "not-required" };
  const rubric = state.options.rubrics.find(r => r.id === rubricId);
  if (!rubric) return { kind: "choose" };
  const availableMinor = rubric.availableMinor ?? 0;
  return { kind: "ready", rubric, availableMinor, over: debitMinor > 0 && debitMinor > availableMinor };
}

/** Paie (28/11/2026) : rubrique obligatoire, bloquée aussi pendant la vérification ; mêmes messages que la dépense.
 * « unavailable » : le message d'erreur est déjà affiché à la place du champ, et le serveur refuse sans rubrique. */
export function rubricSpendBlockMessage(check: RubricSpendCheck) {
  if (check.kind === "loading") return "Vérification de la répartition en cours. Réessayez dans un instant.";
  if (check.kind === "choose") return "Choisissez la rubrique d'imputation.";
  return "";
}

// F2 (28/11/2026) : même format que les tableaux (« $18,40 », « −$16,67 », « 18 400,00 FC »), jamais « USD » ni « CDF ».
const amount = (minor: number, currency?: string) => currency === "USD" || currency === "CDF" ? formatSignedCurrencyMoney(minor / 100, currency)
  : `${(minor / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency ?? ""}`.trim();

export function AllocationRubricSelect({ schoolId, schoolYearId, value, onChange, spend }: {
  schoolId: string; schoolYearId: string; value: string; onChange: (value: string) => void; spend?: SpendOptionsState;
}) {
  const own = useAllocationSpendOptions(schoolId, schoolYearId, !spend);
  const { options, error, reload } = spend ?? own;
  if (error) return <ErrorNotice error={error} onRetry={reload} load="Les rubriques n'ont pas pu être chargées" />;
  if (!options) return <LoadingSkeleton label="Vérification de la répartition…" shape="line" />;
  if (!options.required) return null;
  return <label className="grid gap-1 text-sm font-semibold">Rubrique d'imputation obligatoire
    <select required className="input" value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Choisir une rubrique</option>{options.rubrics.map(r => <option key={r.id} value={r.id}>{r.name}{typeof r.availableMinor === "number" ? ` — disponible ${amount(r.availableMinor, options.currency)}` : ""}</option>)}
    </select>
  </label>;
}

export const formatRubricAmount = amount;

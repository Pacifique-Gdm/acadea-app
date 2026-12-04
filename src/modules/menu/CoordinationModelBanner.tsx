import { useEffect, useState } from "react";
import { loadCoordinationModelStatus, type CoordinationModelStatus } from "../../services/coordinationAllocationTemplate";

/** Lot « Arbre complet » (maquette v2) : état du modèle de la coordination chez ses écoles, lu par le serveur.
 * Coordinateur seulement ; sans modèle publié, rien ne s'affiche. Une erreur de lecture n'empêche jamais le drawer. */
export function useCoordinationModelStatus(enabled: boolean, schoolIds: string[]) {
  const [status, setStatus] = useState<CoordinationModelStatus | null>(null);
  const key = [...schoolIds].sort().join("|");
  useEffect(() => {
    if (!enabled || !key) { setStatus(null); return; }
    let alive = true;
    loadCoordinationModelStatus(key.split("|")).then((next) => { if (alive) setStatus(next); }).catch(() => { if (alive) setStatus(null); });
    return () => { alive = false; };
  }, [enabled, key]);
  return status;
}

/** Nombre de noms d'écoles montrés avant « … (N autres) ». */
const SHOWN = 2;

/** Bandeau « Modèle de la coordination (version N) appliqué par X école(s) sur Y » et la liste des écoles qui ne l'ont pas appliqué. */
export function CoordinationModelBanner({ status }: { status: CoordinationModelStatus | null }) {
  const [all, setAll] = useState(false);
  if (!status || !(status.version > 0) || !status.total) return null;
  const missing = status.notApplied ?? [];
  const applied = status.applied ?? 0;
  const shown = all ? missing : missing.slice(0, SHOWN);
  return <div role="status" data-model-banner className="rounded border border-indigo-200 bg-indigo-50 p-3 text-justify text-sm text-ink">
    <b className="block">Modèle de la coordination (version {status.version}) appliqué par {applied} école{applied > 1 ? "s" : ""} sur {status.total}</b>
    {missing.length > 0 && <span>Écoles qui ne l'ont pas encore appliqué : {shown.join(", ")}{!all && missing.length > SHOWN && <>, … ({missing.length - SHOWN} autre{missing.length - SHOWN > 1 ? "s" : ""}). <button type="button" className="text-blue-700 underline" onClick={() => setAll(true)}>Voir la liste</button></>}</span>}
  </div>;
}

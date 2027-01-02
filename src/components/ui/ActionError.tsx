import { ErrorNotice } from "./ErrorNotice";

/** Message d'un enregistrement refusé, à poser SOUS les boutons du formulaire (02/01/2027) : il ne pousse ni les champs ni les
 * boutons, et l'écran descend jusqu'à lui s'il dépasse du bas. */
const show = (node: HTMLDivElement | null) => node?.scrollIntoView({ block: "nearest" });
export function ActionError({ error }: { error: unknown }) {
  return error ? <div ref={show} className="min-w-0"><ErrorNotice error={error} /></div> : null;
}

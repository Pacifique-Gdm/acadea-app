// 23/12/2026 (Pacifique, « Sexe obligatoire ») : marque « sexe à vérifier » sur la fiche d'un élève ou d'un membre du
// personnel dont le sexe a été mis « Masculin » par défaut. Elle disparaît quand l'école confirme ou corrige le sexe.
export function SexToVerifyMark({ who, inForm = false }: { who: "student" | "personnel"; inForm?: boolean }) {
  return (
    <p data-sexe-a-verifier className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
      {inForm
        ? <>Sexe à vérifier : choisissez Masculin ou Féminin, puis enregistrez (sans choix, le sexe actuel reste tel quel).</>
        : <>Sexe à vérifier : «&nbsp;Masculin&nbsp;» a été mis par défaut. Ouvrez «&nbsp;Modifier&nbsp;», choisissez le sexe {who === "student" ? "de l’élève" : "de la personne"} et enregistrez.</>}
    </p>
  );
}

/** « N élèves n'avaient pas de sexe et ont été mis Masculin par défaut : vérifiez et corrigez », avec la liste.
 * Administrateur et Secrétaire ; disparaît quand plus aucune fiche n'est à vérifier. */
export function sexToVerifyMessage(kind: "student" | "personnel", count: number) {
  const many = count > 1;
  const who = kind === "student" ? (many ? "élèves" : "élève") : (many ? "membres du personnel" : "membre du personnel");
  return `${count} ${who} n'avai${many ? "ent" : "t"} pas de sexe et ${many ? "ont" : "a"} été mis «\u00a0Masculin\u00a0» par défaut\u00a0: vérifiez et corrigez.`;
}

export function SexToVerifyNotice({ kind, items, onOpen }: { kind: "student" | "personnel"; items: { id: string; label: string }[]; onOpen?: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <section role="status" data-sexe-a-verifier-message={kind} className="mb-3 min-w-0 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-bold">{sexToVerifyMessage(kind, items.length)}</p>
      <ul className="mt-2 grid max-h-48 min-w-0 gap-1 overflow-y-auto">
        {items.map((item) => (
          <li key={item.id} className="min-w-0">
            {onOpen
              ? <button type="button" className="min-w-0 break-words text-left font-semibold underline" onClick={() => onOpen(item.id)}>{item.label}</button>
              : <span className="min-w-0 break-words font-semibold">{item.label}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

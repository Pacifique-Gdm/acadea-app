// 9/12/2026 (accord de Pacifique) : comptes d'une école vus par le Super admin (nom, rôle, adresse, état), avec une
// recherche. « Modifier » ouvre le tiroir « Modifier l'utilisateur ». Six champs par compte : aucune donnée financière.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { AdminDrawer, ErrorNotice } from "../ui";
import { roleLabel } from "../../utils/roleLabels";
import { loadSchoolAccounts, type ManagedAccount } from "../../services/userAccounts";
import { UserAccountDrawer } from "./UserAccountDrawer";
import { LoadingSkeleton } from "../ui/Skeleton";

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("fr");

export function SchoolAccountsDrawer({ schoolId, schoolName, onClose, onAccountSaved }: { schoolId: string; schoolName: string; onClose: () => void; onAccountSaved?: (account: ManagedAccount) => void }) {
  const [accounts, setAccounts] = useState<ManagedAccount[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ManagedAccount | null>(null);

  useEffect(() => {
    let active = true;
    loadSchoolAccounts(schoolId)
      .then((loaded) => { if (active) setAccounts(loaded); })
      .catch((cause) => { if (active) setError(cause); });
    return () => { active = false; };
  }, [schoolId]);

  const shown = useMemo(() => {
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    return (accounts ?? []).filter((account) => {
      const haystack = fold(`${account.name} ${account.email} ${roleLabel(account.role)}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [accounts, query]);

  return <>
    <AdminDrawer title="Comptes et mots de passe" closeLabel="Fermer les comptes de l'école" onClose={onClose}>
      <div className="grid min-w-0 gap-3" data-school-accounts>
        <p className="break-words text-sm text-slate-500">{schoolName}</p>
        <label className="relative grid min-w-0">
          <span className="sr-only">Rechercher un compte</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input className="input min-w-0 w-full pl-9" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, rôle ou adresse" />
        </label>
        {!accounts && !error && <LoadingSkeleton label="Chargement des comptes…" shape="rows" count={3} />}
        <ErrorNotice error={error} />
        {accounts && <p className="text-xs font-semibold text-slate-500">{shown.length} compte{shown.length > 1 ? "s" : ""}</p>}
        {accounts && shown.length === 0 && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">Aucun compte trouvé.</p>}
        {shown.map((account) => <div key={account.id} className="grid min-w-0 gap-2 rounded border border-slate-200 p-3" data-school-account={account.id}>
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words font-semibold text-ink">{account.name || "Sans nom"}</p>
              <p className="break-words text-xs text-slate-500">{roleLabel(account.role)} · {account.email}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${account.status === "inactive" ? "bg-slate-100 text-slate-500" : "bg-mint/10 text-mint"}`}>{account.status === "inactive" ? "Inactif" : "Actif"}</span>
          </div>
          <button type="button" className="secondary-button w-full min-w-0 justify-center" onClick={() => setEditing(account)}>Modifier</button>
        </div>)}
      </div>
    </AdminDrawer>
    {editing && <UserAccountDrawer userId={editing.id} context={schoolName} schoolId={schoolId} onClose={() => setEditing(null)} onSaved={(saved) => {
      setAccounts((current) => current?.map((account) => (account.id === saved.id ? saved : account)) ?? current);
      onAccountSaved?.(saved);
    }} />}
  </>;
}

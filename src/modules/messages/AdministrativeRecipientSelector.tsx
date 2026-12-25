import { Search, X } from "lucide-react";
import type { SchoolMessageRecipient } from "../../services/schoolMessaging";
import {
  administrativeRecipientLabel,
  filterAdministrativeRecipients,
  toggleAdministrativeRecipient,
  filterRecipientsByDirectoryKind,
  recipientCountLabel,
  recipientDirectoryLabel,
  recipientDirectoryQuestion,
  type AdministrativeRecipientMode,
  type RecipientDirectoryKind,
} from "./administrativeRecipientSelection";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { StatusLoading } from "../../components/ui";

type AdministrativeRecipientSelectorProps = {
  mode: AdministrativeRecipientMode;
  onModeChange: (mode: AdministrativeRecipientMode) => void;
  search: string;
  onSearchChange: (search: string) => void;
  recipients: SchoolMessageRecipient[];
  selectedIds: string[];
  onSelectedIdsChange: (ids: string[]) => void;
  isLoading: boolean;
  error: string;
  /** Relance la lecture des destinataires (flèche ↻ de l'en-tête). */
  onRetry?: () => void;
  showLabel?: boolean;
  kind?: RecipientDirectoryKind;
  showRecipientsWithoutSearch?: boolean;
};

export function AdministrativeRecipientSelector({
  mode,
  onModeChange,
  search,
  onSearchChange,
  recipients,
  selectedIds,
  onSelectedIdsChange,
  isLoading,
  error,
  onRetry,
  showLabel = true,
  kind = "administrative",
  showRecipientsWithoutSearch = false,
}: AdministrativeRecipientSelectorProps) {
  const scopedRecipients = filterRecipientsByDirectoryKind(recipients, kind);
  const selectedRecipients = scopedRecipients.filter((recipient) => selectedIds.includes(recipient.uid));
  const searchResults = showRecipientsWithoutSearch && !search.trim()
    ? scopedRecipients
    : filterAdministrativeRecipients(scopedRecipients, search);
  const label = recipientDirectoryLabel(kind);
  // 10/12/2026 : sur la page Message, l'écran affiche au-dessus la question qui suit le choix (« Quels administratifs ? »…),
  // avec showLabel={false} ; le champ garde ce même nom pour les lecteurs d'écran.
  const question = recipientDirectoryQuestion(kind);
  const chosenCount = mode === "all" ? scopedRecipients.length : selectedRecipients.length;

  function changeMode(nextMode: AdministrativeRecipientMode) {
    onModeChange(nextMode);
    onSearchChange("");
    onSelectedIdsChange([]);
  }

  return (
    <>
      <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700">
        {showLabel && <span>Filtre des {label}s</span>}
        <select aria-label={question} value={mode} onChange={(event) => changeMode(event.target.value as AdministrativeRecipientMode)} className="input">
          <option value="all">Tous les {label}s</option>
          <option value="selection">Sélection {label}</option>
        </select>
      </label>
      {mode === "all" ? null : (
        <>
          <label className="flex min-w-0 items-center gap-2 rounded border border-slate-200 bg-white px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input value={search} onChange={(event) => onSearchChange(event.target.value)} className="min-w-0 flex-1 outline-none" placeholder="Rechercher par nom ou fonction" />
          </label>
          {selectedRecipients.length > 0 && (
            <div className="flex min-w-0 flex-wrap gap-2 rounded bg-blue-50 p-3" aria-label={`${label}s sélectionnés`}>
              {selectedRecipients.map((recipient) => (
                <span key={recipient.uid} className="inline-flex max-w-full items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-semibold text-blue-700">
                  <span className="min-w-0 truncate">{recipient.name} — {administrativeRecipientLabel(recipient)}</span>
                  <button type="button" onClick={() => onSelectedIdsChange(selectedIds.filter((id) => id !== recipient.uid))} className="shrink-0 rounded-full p-0.5 transition hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600" aria-label={`Retirer ${recipient.name}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          {(showRecipientsWithoutSearch || search.trim()) ? <div className="grid max-h-60 min-w-0 gap-2 overflow-y-auto pr-1 scrollbar-thin sm:grid-cols-2">
            {searchResults.map((recipient) => (
              <label key={recipient.uid} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded border border-slate-200 px-3 py-2 transition hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-600">
                <input type="checkbox" checked={selectedIds.includes(recipient.uid)} onChange={() => onSelectedIdsChange(toggleAdministrativeRecipient(selectedIds, recipient.uid))} />
                <strong className="min-w-0 break-words text-sm text-slate-800">{recipient.name} — {administrativeRecipientLabel(recipient)}</strong>
              </label>
            ))}
            {search.trim() && !searchResults.length && <p className="rounded bg-slate-50 p-3 text-sm text-slate-500 sm:col-span-2">Aucun {label} trouvé.</p>}
          </div> : <p className="rounded bg-slate-50 p-3 text-sm text-slate-500">{label === "administratif" ? "Recherchez un administratif par nom ou fonction." : "Recherchez un enseignant par nom ou fonction."}</p>}
        </>
      )}
      {/* La ligne du compte suit le choix : tous, ou seulement les personnes cochées. */}
      {/* 25/12/2026 : même place pendant le chargement, l'objet et « Envoyer » ne bougent plus. */}
      <p className="flex min-h-16 items-center rounded bg-slate-50 p-3 text-sm font-semibold text-slate-600 sm:min-h-11">{isLoading ? <StatusLoading inline label={`Chargement des ${label}s…`} /> : recipientCountLabel(chosenCount, label)}</p>
      {!isLoading && !scopedRecipients.length && !error && <p className="text-sm text-slate-500">Aucun {label} actif disponible.</p>}
      <ErrorNotice error={error} onRetry={onRetry} load="Les destinataires n'ont pas pu être chargés" />
    </>
  );
}

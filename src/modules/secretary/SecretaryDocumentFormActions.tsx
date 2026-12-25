import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
export function SecretaryDocumentFormActions({ generateLabel, busyLabel, busyShortLabel, busy, disabled = false, onCancel, onGenerate }: { generateLabel: string; busyLabel: string; busyShortLabel: string; busy: boolean; disabled?: boolean; onCancel: () => void; onGenerate?: () => void }) {
  return <div className="sticky bottom-0 z-10 w-full border-t bg-white py-3"><ButtonBar className="grid w-full grid-cols-2 gap-2"><button type="button" className="secondary-button h-11 w-full justify-center" disabled={busy} onClick={onCancel}>Annuler</button><button type={onGenerate ? "button" : "submit"} className="primary-button h-11 w-full justify-center" disabled={busy || disabled} onClick={onGenerate}><ButtonLoading busy={busy} label={busyLabel} shortLabel={busyShortLabel}>{generateLabel}</ButtonLoading></button></ButtonBar></div>;
}

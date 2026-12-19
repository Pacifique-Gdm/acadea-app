import { Matricule } from "../ui/Matricule";
import { terminalNumber } from "../../utils/terminalNumber";

// 19/12/2026 (demande de Pacifique) : à côté du matricule, le numéro à taper sur le terminal de présence
// (le matricule sans tirets). Rien n'est affiché s'il n'y a pas de matricule.
export function TerminalNumberLine({ matricule, className = "text-xs text-slate-500" }: { matricule?: string | null; className?: string }) {
  if (!matricule) return null;
  return <p className={`break-words ${className}`} data-terminal-number>Matricule <Matricule value={matricule} /> · Numéro pour le terminal : <span className="whitespace-nowrap font-semibold">{terminalNumber(matricule)}</span></p>;
}

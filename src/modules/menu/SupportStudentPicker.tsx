import { countLabel } from "../../utils/plural";
import { useDeferredValue, useRef } from "react";
import type { Student } from "../../types";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { Matricule } from "../../components/ui/Matricule";

export function SupportStudentPicker({ students, classLabel, selectedIds, onChange, query, onQuery, disabled, loading }: {
  students: Student[]; classLabel: (student: Student) => string; selectedIds: string[]; onChange: (ids: string[]) => void;
  query: string; onQuery: (query: string) => void; disabled: boolean; loading: boolean;
}) {
  const deferred = useDeferredValue(query);
  const resultsRef = useRef<HTMLDivElement>(null);
  const results = deferred.trim() ? students.filter((student) =>
    `${student.nom} ${student.postnom} ${student.prenom} ${student.matricule} ${student.className}`.toLocaleLowerCase("fr").includes(deferred.trim().toLocaleLowerCase("fr")),
  ).slice(0, 30) : [];
  const pending = loading || deferred !== query;
  return <div className="grid min-w-0 gap-2">
    <input aria-label="Rechercher un élève" role="combobox" aria-expanded={!!query.trim()} aria-controls="support-student-results" aria-autocomplete="list"
      className="input" value={query} disabled={disabled} placeholder="Nom, prénom, matricule ou classe"
      onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); resultsRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus(); }
        if (event.key === "Escape") onQuery("");
      }} />
    <Notice tone="info" role="status">{countLabel(selectedIds.length, "élève sélectionné", "élèves sélectionnés")}</Notice>
    {/* 30/11/2026 : tous les élèves choisis en liste, chacun avec sa croix pour le retirer. */}
    {selectedIds.length > 0 && <ul aria-label="Élèves sélectionnés" className="grid min-w-0 rounded border">
      {selectedIds.map((id) => {
        const student = students.find((item) => item.id === id);
        const name = student ? [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ") : "Élève indisponible";
        return <li key={id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_2rem] items-center gap-2 border-b px-3 py-2 last:border-b-0">
          <span className="min-w-0 break-words">
            <b className="text-ink">{name}</b>
            {student && <span className="block text-xs text-slate-500">{classLabel(student)} · <Matricule value={student.matricule} /></span>}
          </span>
          <button type="button" disabled={disabled} aria-label={`Retirer ${name}`} title="Retirer"
            className="flex h-8 w-8 items-center justify-center rounded border border-red-200 bg-red-50 font-bold text-red-700"
            onClick={() => onChange(selectedIds.filter((item) => item !== id))}>✕</button>
        </li>;
      })}
    </ul>}
    <div id="support-student-results" role="listbox" aria-label="Résultats élèves" aria-multiselectable="true" ref={resultsRef} className="max-h-64 overflow-y-auto">
      {pending ? <LoadingSkeleton label="Recherche des élèves…" shape="rows" count={3} /> : query.trim() && !results.length ? <p>Aucun élève trouvé.</p> : !pending && results.map((student) => <button
        type="button" role="option" aria-selected={selectedIds.includes(student.id)} key={student.id} disabled={disabled}
        className="block w-full break-words rounded border p-2 text-left text-sm"
        onKeyDown={(event) => {
          const buttons = [...(resultsRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
          const index = buttons.indexOf(event.currentTarget);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); buttons[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus(); }
          if (event.key === "Escape") onQuery("");
        }}
        onClick={() => { if (!selectedIds.includes(student.id)) onChange([...selectedIds, student.id]); }}>
        {student.nom} {student.postnom} {student.prenom} — {classLabel(student)} — <Matricule value={student.matricule} />{selectedIds.includes(student.id) ? " ✓" : ""}
      </button>)}
    </div>
  </div>;
}

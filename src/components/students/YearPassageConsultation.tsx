// Passage d'année 1.74.0, étape 6 : consultation en LECTURE SEULE (écran e9 de la maquette validée).
// Administrateur et Secrétaire : qui et quand, résumé par classe, élèves avec recherche et filtres, PDF.
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { requestYearPassages, type YearPassageOutcome, type YearPassageRecord } from "../../services/provisioning";
import type { School, SchoolYear } from "../../types";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { pdfInfoGrid, pdfSection, pdfTable, renderAcadPdfPreview, type PdfTableColumn } from "../../utils/pdf";
import { traceLabel } from "./yearPassageTrace";
import { StickyScrollGroup, StickyScrollTable } from "../../modules/menu/StickyScrollTable";
import { Matricule } from "../ui/Matricule";
import { ButtonBar } from "../ui/ButtonBar";

export const OUTCOME_LABELS: Record<YearPassageOutcome["outcome"], string> = {
  promoted: "Passe", repeated: "Redouble", left: "Quitte l'école", pending: "En attente de l'Examen d'État", kept: "Inchangé",
};
const FILTERS = [["all", "Tous"], ["promoted", "Passent"], ["repeated", "Redoublent"], ["left", "Quittent"], ["pending", "En attente"]] as const;
type Filter = (typeof FILTERS)[number][0];

const searchKey = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Élèves montrés : recherche (nom, matricule, classe), sort choisi et classe de départ. */
export function filterOutcomes(outcomes: YearPassageOutcome[], query: string, filter: Filter, from: string) {
  const key = searchKey(query);
  return outcomes.filter((item) => (filter === "all" || item.outcome === filter) && (!from || item.from === from)
    && (!key || searchKey(`${item.name} ${item.matricule} ${item.from} ${item.to ?? ""}`).includes(key)));
}

export const yearPassageLabel = (passage: YearPassageRecord, years: SchoolYear[]) => {
  const name = (id: string) => years.find((year) => year.id === id)?.name ?? id;
  return `${name(passage.sourceYearId)} → ${name(passage.schoolYearId)}`;
};

/** Largeurs fixes : sans elles, « MATRICULE » était coupé en deux dans l'en-tête du PDF. */
export const PASSAGE_PDF_STUDENT_COLUMNS: PdfTableColumn<YearPassageOutcome>[] = [
  { header: "N°", render: (_row, index) => index + 1, align: "center", weight: 6 }, { header: "Élève", render: (row) => row.name, weight: 25 },
  { header: "Matricule", render: (row) => row.matricule || "—", weight: 19 }, { header: "Classe", render: (row) => row.from, weight: 18 },
  { header: "Sort", render: (row) => OUTCOME_LABELS[row.outcome], weight: 13 }, { header: "Vers / motif", render: (row) => row.to ?? row.reason ?? "—", weight: 19 },
];

/** Passages déjà lus, par école : l'onglet « Consulter » s'affiche tout de suite et se met à jour discrètement (16/12/2026). */
const passagesBySchool = new Map<string, YearPassageRecord[]>();

export function YearPassageConsultation({ school, years }: { school: School; years: SchoolYear[] }) {
  const [passages, setPassages] = useState<YearPassageRecord[] | undefined>(() => passagesBySchool.get(school.id));
  const [selected, setSelected] = useState(() => passagesBySchool.get(school.id)?.[0]?.schoolYearId ?? "");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [from, setFrom] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let alive = true;
    setError("");
    setPassages(passagesBySchool.get(school.id));
    requestYearPassages({ schoolId: school.id })
      .then((result) => {
        if (!alive) return;
        const list = [...result.passages].sort((a, b) => b.schoolYearId.localeCompare(a.schoolYearId));
        passagesBySchool.set(school.id, list);
        setPassages(list); setSelected((current) => current || list[0]?.schoolYearId || "");
      })
      .catch((caught) => { if (alive) setError(userFacingError(caught, "Consultation des passages d'année impossible.")); });
    return () => { alive = false; };
  }, [school.id, attempt]);

  const passage = passages?.find((item) => item.schoolYearId === selected);
  const shown = passage ? filterOutcomes(passage.outcomes, query, filter, from) : [];
  const classes = passage ? [...new Set(passage.outcomes.map((item) => item.from))] : [];

  async function exportPdf() {
    if (!passage || printing) return;
    setPrinting(true);
    try {
      const year = years.find((item) => item.id === passage.schoolYearId);
      await renderAcadPdfPreview({ vectorText: true,
        filename: `passage-annee-${yearPassageLabel(passage, years).replace(/[^0-9-]+/g, "-")}.pdf`, title: "Passage d'année", school, year,
        subtitle: yearPassageLabel(passage, years),
        sections: [
          pdfInfoGrid([
            { label: "Commencé par", value: traceLabel(passage.startedBy) || "—" },
            { label: "Confirmé par", value: traceLabel(passage.completedBy) || "Pas encore confirmé" },
            { label: "Passent", value: passage.counts.promotedCount }, { label: "Redoublent", value: passage.counts.repeatedCount },
            { label: "Quittent l'école", value: passage.counts.archivedCount }, { label: "En attente", value: passage.classSummary.reduce((sum, row) => sum + row.pending, 0) },
          ]),
          pdfSection("Résumé par classe", pdfTable([
            { header: "Classe", render: (row) => row.label }, { header: "Passent", render: (row) => row.promoted, align: "center" },
            { header: "Redoublent", render: (row) => row.repeated, align: "center" }, { header: "Quittent", render: (row) => row.left, align: "center" },
            { header: "En attente", render: (row) => row.pending, align: "center" },
          ], passage.classSummary, "Aucune classe.", { fitContent: true })),
          pdfSection("Élèves", pdfTable(PASSAGE_PDF_STUDENT_COLUMNS, shown, "Aucun élève.", { fitContent: true })),
        ],
      });
    } catch (caught) { setError(userFacingError(caught, "PDF impossible pour le moment.")); }
    finally { setPrinting(false); }
  }

  return <div className="grid min-w-0 gap-3 text-sm" aria-label="Consultation des passages d'année">
    <p className="rounded border border-slate-200 bg-slate-50 p-2 text-xs">Consultation, sans modification possible.</p>
    {!passages && !error && <p role="status">Chargement des passages d'année…</p>}
    {passages?.length === 0 && <p>Aucun passage d'année n'a encore été fait.</p>}
    {passages && passages.length > 0 && <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
      <label className="grid min-w-0 gap-1 font-semibold">Année consultée
        <select className="input" value={selected} onChange={(event) => { setSelected(event.target.value); setFrom(""); }}>
          {passages.map((item) => <option key={item.schoolYearId} value={item.schoolYearId}>{yearPassageLabel(item, years)}</option>)}
        </select>
      </label>
      <button type="button" className="pdf-export-button" disabled={!passage || printing} onClick={() => void exportPdf()}><Download className="h-4 w-4" />{printing ? "PDF en cours…" : "PDF"}</button>
    </ButtonBar>}
    {passage && <>
      <section className="grid min-w-0 gap-1 rounded border border-slate-200 p-3" aria-label="Qui et quand">
        <p className="font-semibold">Qui et quand</p>
        {passage.startedBy && <p className="break-words">Commencé par {traceLabel(passage.startedBy)}</p>}
        {passage.history.filter((entry) => entry.action === "saved" && entry.uid !== passage.startedBy?.uid).slice(-3).map((entry) => <p key={`${entry.uid}-${entry.at}`} className="break-words">Repris par {traceLabel(entry)}</p>)}
        <p className="break-words">{passage.completedBy ? `Confirmé par ${traceLabel(passage.completedBy)}` : "Pas encore confirmé."}</p>
      </section>
      <section className="grid min-w-0 gap-1" aria-label="Résumé par classe de la consultation">
        <p className="font-semibold">Résumé par classe</p>
        <div className="min-w-0 max-w-full rounded border border-slate-200" data-year-passage-table>
          <StickyScrollGroup><StickyScrollTable>
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="bg-slate-50"><tr><th className="p-2">Classe</th><th className="p-2">Passent</th><th className="p-2">Redoublent</th><th className="p-2">Quittent</th><th className="p-2">En attente</th></tr></thead>
            <tbody>{passage.classSummary.map((row) => <tr key={row.label} className="border-t border-slate-100">
              <td className="p-2">{row.label}</td><td className="p-2">{row.promoted || "—"}</td><td className="p-2">{row.repeated || "—"}</td><td className="p-2">{row.left || "—"}</td><td className="p-2">{row.pending || "—"}</td>
            </tr>)}</tbody>
          </table>
          </StickyScrollTable></StickyScrollGroup>
        </div>
      </section>
      <section className="grid min-w-0 gap-2" aria-label="Élèves du passage">
        <p className="font-semibold">Élèves ({shown.length})</p>
        <input className="input" type="search" placeholder="Rechercher un élève (nom, matricule, classe)" aria-label="Rechercher un élève du passage" value={query} onChange={(event) => setQuery(event.target.value)} />
        <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-2">
          <select className="input" aria-label="Filtrer par sort" value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
            {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select className="input" aria-label="Filtrer par classe" value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value="">Toutes les classes</option>
            {classes.map((label) => <option key={label} value={label}>{label}</option>)}
          </select>
        </ButtonBar>
        {shown.length === 0 ? <p>Aucun élève ne correspond.</p> : <ul className="grid gap-1">{shown.map((item) => <li key={item.id} className="min-w-0 break-words rounded border border-slate-100 p-2">
          <span className="font-semibold">{item.name}</span> <span className="text-xs text-slate-500"><Matricule value={item.matricule} /></span>
          <br /><span className="text-xs">{item.from} : {OUTCOME_LABELS[item.outcome]}{item.to ? ` → ${item.to}` : ""}{item.reason ? ` (${item.reason})` : ""}</span>
        </li>)}</ul>}
      </section>
    </>}
    <ErrorNotice error={error} onRetry={() => { setPassages(undefined); setAttempt((value) => value + 1); }} load="Les passages d'année n'ont pas pu être chargés" />
  </div>;
}

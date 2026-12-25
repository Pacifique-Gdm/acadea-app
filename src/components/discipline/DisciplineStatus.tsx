import { countLabel } from "../../utils/plural";
import { Download, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { DisciplineSanction, Student } from "../../types";
import { useAsyncAction } from "../../hooks/useAsyncAction";
import { ErrorNotice } from "../ui/ErrorNotice";
import { ButtonLoading } from "../ui";
import { useCompactControls, usePhone } from "../../hooks/useSmallPhone";
import { ButtonBar } from "../ui/ButtonBar";

type DisciplineStatusProps = {
  sanctions: DisciplineSanction[];
  students: Student[];
  onNewSanction: () => void;
  onOpenStudent: (studentId: string) => void;
  onExportPdf: (sanctions: DisciplineSanction[]) => Promise<void>;
};

function statusLabel(status: DisciplineSanction["status"]) {
  return status === "completed" ? "Purgée" : "Sanction en cours";
}

function sanctionDateKey(sanction: DisciplineSanction) {
  return sanction.createdAt || sanction.startDate || "";
}

export function DisciplineStatus({ sanctions, students, onNewSanction, onOpenStudent, onExportPdf }: DisciplineStatusProps) {
  const [status, setStatus] = useState<"all" | DisciplineSanction["status"]>("all");
  const [className, setClassName] = useState("all");
  const [search, setSearch] = useState("");
  const pdf = useAsyncAction();
  const compact = useCompactControls();
  const phone = usePhone();
  const studentsById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const normalizedSearch = search.trim().toLowerCase();
  const classChoices = useMemo(() => Array.from(new Set(sanctions.map((sanction) => sanction.className).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fr")), [sanctions]);
  const { sanctionedStudents, filteredSanctions } = useMemo(() => {
    const filteredSanctions = sanctions.filter((sanction) => {
      const student = studentsById.get(sanction.studentId);
      const fullName = `${student?.nom ?? ""} ${student?.postnom ?? ""} ${student?.prenom ?? ""}`.replace(/\s+/g, " ").trim();
      const searchText = [
        sanction.studentName,
        student?.nom,
        student?.postnom,
        student?.prenom,
        fullName,
        student?.matricule,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const matchesSearch = !normalizedSearch || searchText.includes(normalizedSearch);
      const matchesStatus = status === "all" || sanction.status === status;
      const matchesClass = className === "all" || sanction.className === className;
      return matchesSearch && matchesStatus && matchesClass;
    });
    const groups = new Map<string, DisciplineSanction[]>();
    filteredSanctions.forEach((sanction) => {
      const current = groups.get(sanction.studentId) ?? [];
      current.push(sanction);
      groups.set(sanction.studentId, current);
    });

    const sanctionedStudents = Array.from(groups.entries())
      .map(([studentId, studentSanctions]) => {
        const sortedSanctions = [...studentSanctions].sort((first, second) => sanctionDateKey(second).localeCompare(sanctionDateKey(first)));
        const latestSanction = sortedSanctions[0];
        const student = studentsById.get(studentId);
        const fullName = `${student?.nom ?? ""} ${student?.postnom ?? ""} ${student?.prenom ?? ""}`.replace(/\s+/g, " ").trim();
        const studentName = latestSanction?.studentName ?? fullName ?? "Élève";
        const searchText = [
          studentName,
          student?.nom,
          student?.postnom,
          student?.prenom,
          fullName,
          student?.matricule,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const hasActive = studentSanctions.some((sanction) => sanction.status === "active");
        const hasCompleted = studentSanctions.some((sanction) => sanction.status === "completed");
        return {
          studentId,
          studentName,
          className: latestSanction?.className ?? "",
          latestDate: latestSanction ? sanctionDateKey(latestSanction) : "",
          hasActive,
          hasCompleted,
          status: hasActive ? "active" as const : "completed" as const,
          sanctionsCount: studentSanctions.length,
          searchText,
        };
      })
      .sort((first, second) => second.latestDate.localeCompare(first.latestDate) || first.studentName.localeCompare(second.studentName, "fr"));

    return { sanctionedStudents, filteredSanctions };
  }, [className, normalizedSearch, sanctions, status, studentsById]);

  return (
    // Point E (22/12/2026) : « content-start » : la zone ne s'étire plus sur toute la hauteur de l'écran
    // (c'était le grand vide sous le titre et les boutons trop hauts).
    <section className="grid min-w-0 content-start gap-3" data-discipline-sanctions>
      <div className="grid min-w-0 content-start gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-mint">Sanctions</p>
          <h1 className="break-words text-xl font-bold text-ink">Discipline</h1>
          <p className="mt-1 break-words text-sm text-slate-500">Élèves sanctionnés et suivi disciplinaire.</p>
        </div>
        {/* 23/12/2026 (Pacifique) : « Nouvelle sanction » seul sur sa ligne, pleine largeur ; puis la recherche, « Tous »,
            « Toutes les classes » et « PDF » sur UNE ligne.
            Téléphone (24/12/2026) : la recherche seule sur sa ligne, puis la barre commune ; « PDF » écrit. */}
        <button onClick={onNewSanction} className="primary-button w-full justify-center whitespace-nowrap" type="button" data-sanctions-nouvelle>
          <Plus className="h-4 w-4" /> Nouvelle sanction
        </button>
        <div className="grid min-w-0 grid-cols-1 items-stretch gap-2 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,0.85fr)_minmax(0,1.25fr)_auto] sm:gap-1 md:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,12rem)_auto] md:gap-2" data-sanctions-barre>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="input min-w-0 sm:max-md:px-1.5 sm:max-md:text-xs"
            placeholder={phone ? "Nom ou matricule" : compact ? "Nom" : "Rechercher nom ou matricule"}
            aria-label="Rechercher nom ou matricule"
          />
          <ButtonBar phoneOnly>
          <select value={status} onChange={(event) => setStatus(event.target.value as "all" | DisciplineSanction["status"])} className="input min-w-0 truncate max-md:appearance-none max-md:px-1 max-md:text-center sm:max-md:text-xs" aria-label="Statut de la sanction">
            <option value="all">Tous</option>
            <option value="active">{compact ? "En cours" : "Sanction en cours"}</option>
            <option value="completed">Purgée</option>
          </select>
          <select value={className} onChange={(event) => setClassName(event.target.value)} className="input min-w-0 truncate max-md:appearance-none max-md:px-1 max-md:text-center sm:max-md:text-xs" aria-label="Classe">
            <option value="all">{compact ? "Classes" : "Toutes les classes"}</option>
            {classChoices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </select>
          <button onClick={() => void pdf.run("export", () => onExportPdf(filteredSanctions))} disabled={pdf.isPending("export")} className="pdf-export-button shrink-0" type="button" title="PDF">
            <Download className="h-4 w-4" /> <ButtonLoading busy={pdf.isPending("export")} label="Génération du PDF…" shortLabel="PDF…">{"PDF"}</ButtonLoading>
          </button>
          </ButtonBar>
        </div>
      </div>

      <ErrorNotice error={pdf.error} />
      <div className="grid min-w-0 gap-3">
        {sanctionedStudents.length === 0 && (
          <p className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-500">Aucun élève ne correspond aux filtres.</p>
        )}
        {sanctionedStudents.map((student) => (
          <article key={student.studentId} className="min-w-0 rounded border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <button onClick={() => onOpenStudent(student.studentId)} className="break-words text-left font-bold text-ink transition hover:text-mint" type="button">
                  {student.studentName}
                </button>
                <p className="mt-1 break-words text-sm font-semibold text-slate-500">{student.className}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-1 text-xs font-bold ${student.status === "completed" ? "bg-mint/10 text-mint" : "bg-amber-100 text-amber-700"}`}>
                  {statusLabel(student.status)}
                </span>
                <span className="rounded bg-slate-50 px-2 py-1 text-xs font-bold text-slate-600">
                  {countLabel(student.sanctionsCount, "sanction")}
                </span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

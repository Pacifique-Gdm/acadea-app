import { countLabel } from "../../utils/plural";
import { useDrawerLevel } from "../ui/drawerLevel";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Edit3, Mail, Phone, Plus, Search, Trash2, UsersRound } from "lucide-react";
import type { ParentProfile, School, SchoolYear, Student } from "../../types";
import {
  buildParentsDirectory,
  buildParentsDirectoryClassChoices,
  fallbackText,
  filterParentsDirectory,
  noChildrenMessage,
} from "../../utils/parentsDirectory";
import { printParentsDirectoryPdf } from "../../utils/parentsDirectoryPdf";
import { ErrorNotice } from "../ui/ErrorNotice";
import { usePhone } from "../../hooks/useSmallPhone";
import { activeParentCount } from "../../utils/dashboardPopulationStats";
import { formatCount } from "../../utils/numberFormat";
import { ButtonLoading } from "../ui";
import { ButtonBar } from "../ui/ButtonBar";

/** Lot 2 (16/12/2026) : toute la fenêtre défile ; on garde la position de la zone qui défile autour de la liste. */
function scrollParentOf(element: HTMLElement | null): HTMLElement | null {
  for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

type ParentsDirectoryDrawerProps = {
  parents: ParentProfile[];
  students: Student[];
  school: School;
  year: SchoolYear;
  schoolId: string;
  schoolYearId: string;
  onCreateParent?: () => void;
  onEditParent?: (parent: ParentProfile) => void;
  onDeleteParent?: () => void;
};

export function ParentsDirectoryDrawer({ parents, students, school, year, schoolId, schoolYearId, onCreateParent, onEditParent, onDeleteParent }: ParentsDirectoryDrawerProps) {
  const phone = usePhone();
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [selectedParentId, setSelectedParentId] = useState("");
  const [listScrollTop, setListScrollTop] = useState(0);
  const [printError, setPrintError] = useState("");
  const [printing, setPrinting] = useState(false);
  const listScrollRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(
    () => buildParentsDirectory(parents, students, { schoolId, schoolYearId }),
    [parents, schoolId, schoolYearId, students],
  );
  const classChoices = useMemo(() => buildParentsDirectoryClassChoices(entries), [entries]);
  const filteredEntries = useMemo(() => filterParentsDirectory(entries, query, classFilter), [classFilter, entries, query]);
  // Règle unique « Parents actifs » (comme l'Accueil) : compte non désactivé ET au moins un élève actif de cette année.
  const activeCount = useMemo(() => activeParentCount(
    entries.map((entry) => entry.parent),
    students.filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId),
  ), [entries, schoolId, schoolYearId, students]);
  const selectedEntry = entries.find((entry) => entry.parent.id === selectedParentId);
  useDrawerLevel({ back: selectedEntry ? () => setSelectedParentId("") : undefined });

  useEffect(() => {
    if (selectedParentId) return;
    window.requestAnimationFrame(() => {
      const scroller = scrollParentOf(listScrollRef.current);
      if (scroller) scroller.scrollTop = listScrollTop;
    });
  }, [listScrollTop, selectedParentId]);

  function openParent(parentId: string) {
    const scroller = scrollParentOf(listScrollRef.current);
    setListScrollTop(scroller?.scrollTop ?? 0);
    setSelectedParentId(parentId);
    if (scroller) scroller.scrollTop = 0;
  }

  async function printDirectory() {
    setPrintError("");
    if (filteredEntries.length === 0) {
      setPrintError("Aucun parent ou tuteur à imprimer pour les filtres actuels.");
      return;
    }
    setPrinting(true);
    try {
      await printParentsDirectoryPdf({
        school,
        year,
        entries: filteredEntries,
        classFilterLabel: classFilter || undefined,
      });
    } catch (error) {
      console.warn("Impression de l'annuaire Parents / Tuteurs impossible.", error);
      setPrintError("Impossible de générer le PDF. Veuillez réessayer.");
    } finally {
      setPrinting(false);
    }
  }

  if (selectedEntry) {
    return (
      <div className="grid min-w-0 gap-4">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <div className="flex min-w-0 flex-wrap gap-2">
            {onEditParent && (
              <button onClick={() => onEditParent(selectedEntry.parent)} type="button" className="primary-button w-full justify-center sm:w-auto">
                <Edit3 className="h-4 w-4" /> Modifier le parent
              </button>
            )}
          </div>
        </div>

        <section className="grid min-w-0 gap-4 rounded border border-slate-200 bg-white p-4">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="break-words text-lg font-bold text-ink">{fallbackText(selectedEntry.parent.fullName)}</p>
              <p className="mt-1 text-sm text-slate-500">{countLabel(selectedEntry.children.length, "enfant lié", "enfants liés")}</p>
            </div>
            <span className="w-fit rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">
              {selectedEntry.parent.status === "active" ? "Compte actif" : "Compte inactif"}
            </span>
          </div>

          <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded bg-slate-50 p-3">
              <dt className="text-xs font-semibold uppercase text-slate-500">Téléphone</dt>
              <dd className="mt-1 break-words font-semibold text-ink">{fallbackText(selectedEntry.parent.phone)}</dd>
            </div>
            <div className="min-w-0 rounded bg-slate-50 p-3">
              <dt className="text-xs font-semibold uppercase text-slate-500">Adresse e-mail de connexion</dt>
              <dd className="mt-1 break-words font-semibold text-ink">{fallbackText(selectedEntry.parent.email)}</dd>
            </div>
            <div className="min-w-0 rounded bg-slate-50 p-3 sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-slate-500">Adresse physique</dt>
              <dd className="mt-1 break-words font-semibold text-ink">{fallbackText(selectedEntry.parent.address)}</dd>
            </div>
          </dl>
        </section>

        <section className="grid min-w-0 gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <UsersRound className="h-5 w-5 text-slate-500" />
            <h3 className="font-bold text-ink">Enfants liés</h3>
          </div>
          {selectedEntry.children.length === 0 && (
            <p className="rounded border border-slate-200 bg-slate-50 p-3 text-sm font-semibold text-slate-500">
              {noChildrenMessage(selectedEntry.parent)}
            </p>
          )}
          <div className="grid min-w-0 gap-2">
            {selectedEntry.children.map((child) => (
              <article key={child.id} className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3">
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words font-bold text-ink">{child.displayName}</p>
                    <p className="break-words text-sm text-slate-500">{fallbackText(child.matricule)}</p>
                  </div>
                  <span className={`w-fit rounded px-2 py-1 text-xs font-semibold ${child.statusLabel === "Actif" ? "bg-mint/10 text-mint" : "bg-slate-100 text-slate-600"}`}>
                    {child.statusLabel}
                  </span>
                </div>
                <p className="break-words text-sm font-semibold text-slate-700">{child.classLabel}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-parents-annuaire>
      <div className="space-y-3 border-b border-slate-100 bg-white pb-3">
        {/* Ordinateur : toutes les commandes sur une seule ligne (data-drawer-line, styles.css). Téléphone : inchangé. */}
        <div className="space-y-3" data-drawer-line="tight">
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" data-drawer-line-group data-parents-ligne>
          <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700" data-line="search">
            <span className={phone ? "sr-only" : undefined}>
              Recherche
            </span>
            <span className="relative block min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPrintError("");
                }}
                className="input pl-9"
                placeholder={phone ? "Rechercher" : "Nom, téléphone ou enfant…"}
              />
            </span>
          </label>
          {(onCreateParent || onDeleteParent) && (
            <ButtonBar className="flex min-w-0 flex-col gap-2 self-end sm:flex-row sm:items-center sm:justify-end" data-drawer-line-group data-parents-boutons>
              {onCreateParent && (
                <button onClick={onCreateParent} aria-label="Créer un parent" data-line="button" type="button" className="primary-button w-full justify-center whitespace-nowrap sm:w-auto">
                  <Plus className="h-4 w-4" /> {phone ? "Créer" : "Créer un parent"}
                </button>
              )}
              {onDeleteParent && (
                <button onClick={onDeleteParent} aria-label="Supprimer un parent" data-line="button" type="button" className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 sm:w-auto">
                  <Trash2 className="h-4 w-4" /> {phone ? "Supp." : "Supprimer un parent"}
                </button>
              )}
            </ButtonBar>
          )}
        </div>

        <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" data-drawer-line-group data-parents-ligne>
          <label className="grid min-w-0 gap-1 text-sm font-semibold text-slate-700" data-line="list">
            <span className={phone ? "sr-only" : undefined}>
              Classe
            </span>
            <select
              value={classFilter}
              onChange={(event) => {
                setClassFilter(event.target.value);
                setPrintError("");
              }}
              className="input"
            >
              <option value="">Toutes les classes</option>
              {classChoices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={printDirectory}
            data-line="button"
            disabled={printing || filteredEntries.length === 0}
            type="button"
            className="primary-button button-text w-full justify-center self-end disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            <Download className="h-4 w-4" /> <ButtonLoading busy={printing} label="Génération du PDF des parents…" shortLabel="PDF…"><span className="pdf-word-off">Imprimer</span><span className="pdf-word">PDF</span></ButtonLoading>
          </button>
        </ButtonBar>
        </div>

        <ErrorNotice error={printError} onRetry={() => void printDirectory()} />

        <div className="flex min-w-0 items-center justify-between gap-3 rounded bg-slate-50 p-3">
          <p className="text-sm font-semibold text-slate-700">{countLabel(filteredEntries.length, "parent / tuteur", "parents / tuteurs")}</p>
          <p className="text-right text-xs font-medium text-slate-500">{formatCount(entries.length)} au total, dont {formatCount(activeCount)} {activeCount > 1 ? "actifs" : "actif"}</p>
        </div>
      </div>

      <div ref={listScrollRef} className="grid min-w-0 content-start gap-2">
        {filteredEntries.length === 0 && (
          <p className="rounded border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-500">
            Aucun parent ou tuteur ne correspond à cette recherche.
          </p>
        )}
        {filteredEntries.map((entry) => (
          <article key={entry.parent.id} className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3 shadow-sm">
            <div className="min-w-0">
              <button
                onClick={() => openParent(entry.parent.id)}
                type="button"
                className="break-words text-left font-bold text-ink underline-offset-2 hover:text-blue-700 hover:underline"
              >
                {fallbackText(entry.parent.fullName)}
              </button>
              <p className="mt-1 text-sm text-slate-500">{countLabel(entry.children.length, "enfant lié", "enfants liés")}</p>
            </div>
            <div className="grid min-w-0 gap-2 text-sm text-slate-600 sm:grid-cols-2">
              <p className="flex min-w-0 items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 break-words">{fallbackText(entry.parent.phone)}</span>
              </p>
              <p className="flex min-w-0 items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 break-words">{fallbackText(entry.parent.email)}</span>
              </p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { ArrowRight, GraduationCap, Hourglass } from "lucide-react";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { hasStudentsToPass } from "../../services/yearPassageSource";
import { yearPassageCard, yearPassageSources, type YearPassageCardState } from "../../utils/yearPassageCard";
import { ArchivedStudentsImportDrawer } from "./ArchivedStudentsImportDrawer";

/** Carte du modèle accepté par Pacifique le 14/12/2026 : bleue « à faire », jaune « commencé ». */
export function YearPassageCard({ card, onOpen }: { card: YearPassageCardState; onOpen: () => void }) {
  const todo = card.state === "todo";
  const Icon = todo ? GraduationCap : Hourglass;
  const title = todo ? `Nouvelle année ${card.yearName} ouverte : faites le passage d'année de vos élèves`
    : card.state === "started" ? "Passage d'année commencé, pas encore confirmé" : "Passage d'année confirmé, pas encore terminé";
  return (
    <section data-year-passage-card={card.state} aria-label="Passage d'année"
      className={`mb-4 grid min-w-0 gap-3 rounded-lg border border-l-[6px] p-3 text-left text-ink lg:flex lg:items-center lg:p-4 ${todo ? "border-blue-200 border-l-blue-600 bg-blue-50" : "border-amber-300 border-l-amber-500 bg-amber-50"}`}>
      <div className="flex min-w-0 items-start gap-3 lg:flex-1 lg:items-center">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-white ${todo ? "bg-blue-600" : "bg-amber-500"}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold">{title.replace(" :", " :")}</p>
          <p className={`mt-0.5 break-words text-sm ${todo ? "text-blue-900" : "text-amber-900"}`}>Année {card.yearName} ouverte par {card.openedBy}.{!todo && " Vos choix sont gardés."}</p>
        </div>
      </div>
      <button type="button" onClick={onOpen} className="primary-button w-full justify-center lg:w-auto lg:shrink-0 lg:px-6">
        {todo ? "Faire le passage d'année" : "Continuer"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </section>
  );
}

/** Accueil (Administrateur) et écran « Élèves » (Secrétaire) : la carte, puis l'outil « Passage d'année » existant.
 * L'outil reste ouvert quand la carte disparaît, pour montrer le message de fin. */
export function YearPassageCardEntry({ user, data, school, year, updateData }: {
  user: AppUser; data: AppData; school: School; year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
}) {
  const [open, setOpen] = useState(false);
  const card = yearPassageCard({ user, school, year, schoolYears: data.schoolYears, students: data.students });
  // Rien de commencé : la carte n'apparaît que si une ancienne année a au moins un élève à faire passer.
  const sourceKey = card?.state === "todo" ? yearPassageSources(school, year, data.schoolYears).map((item) => item.id).sort().join("|") : "";
  const [checked, setChecked] = useState({ key: "", hasStudents: false });
  useEffect(() => {
    if (!sourceKey) return;
    let active = true;
    void hasStudentsToPass(school.id, sourceKey.split("|")).then((hasStudents) => { if (active) setChecked({ key: sourceKey, hasStudents }); });
    return () => { active = false; };
  }, [school.id, sourceKey]);
  const visible = Boolean(card) && (!sourceKey || (checked.key === sourceKey && checked.hasStudents));
  if (!visible && !open) return null;
  return <>
    {card && visible && <YearPassageCard card={card} onOpen={() => setOpen(true)} />}
    {open && <ArchivedStudentsImportDrawer open onClose={() => setOpen(false)} user={user} data={data} school={school} year={year} updateData={updateData} />}
  </>;
}

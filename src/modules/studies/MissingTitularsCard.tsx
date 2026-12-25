import { useMemo, useRef, useState } from "react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { Notice } from "../../components/ui/Notice";
import type { School, SchoolYear } from "../../types";
import { TitularChoice } from "./GradePublicationClasses";
import { classesWithoutTitular, missingTitularsTitle, type TitularData } from "./missingTitulars";

// Accueil du Directeur et du Préfet (décision de Pacifique, choix B, 15/12/2026) : « X classes sans titulaire »,
// avec la liste et un bouton pour nommer le titulaire. La carte disparaît quand toutes les classes en ont un.
// Aucune lecture de plus : les classes (sections du compte), cours et titulaires sont déjà chargés par le portail.
export function MissingTitularsCard({ school, year, data }: { school: School; year: SchoolYear; data: TitularData & { titularsReady: boolean } }) {
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState("");
  // 25/12/2026 : pendant une relecture, l'alerte garde ce qu'elle disait ; elle ne disparaît plus un instant.
  const scope = `${school.id}:${year.id}`;
  const known = useRef<{ scope: string; missing: ReturnType<typeof classesWithoutTitular> }>({ scope, missing: [] });
  const current = useMemo(() => data.titularsReady ? classesWithoutTitular(data) : undefined, [data]);
  if (current) known.current = { scope, missing: current };
  const missing = current ?? (known.current.scope === scope ? known.current.missing : []);
  const selected = missing.find((item) => item.id === classId);
  if (year.status !== "active" || (!missing.length && !open)) return null;
  return <>
    {missing.length > 0 && <Notice tone="wait" data-missing-titulars={missing.length} action={<button type="button" className="secondary-button" onClick={() => setOpen(true)}>Nommer les titulaires</button>}>
      <p className="font-bold">{missingTitularsTitle(missing.length)}</p>
      <p className="font-normal">{missing.slice(0, 3).map((item) => item.name).join(", ")}{missing.length > 3 ? ` et ${missing.length - 3} autre${missing.length > 4 ? "s" : ""}` : ""}</p>
    </Notice>}
    {open && <AdminDrawer title={selected ? "Titulaire de la classe" : "Classes sans titulaire"} closeLabel={selected ? "Revenir à la liste" : "Fermer la liste"} onClose={() => { if (selected) setClassId(""); else setOpen(false); }}>
      {selected ? <TitularChoice school={school} year={year} schoolClass={selected} onCancel={() => setClassId("")} onDone={() => setClassId("")} />
        : missing.length ? <div className="grid gap-3">
          <p className="text-sm text-slate-600">Sans titulaire, la Direction des études valide les cotes à sa place.</p>
          <ul className="grid gap-2">{missing.map((item) => <li key={item.id} className="grid gap-2 rounded border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <span className="min-w-0 break-words text-sm font-bold">{item.name}{item.section && <span className="block text-xs font-normal text-slate-500">{item.section}</span>}</span>
            <button type="button" className="secondary-button w-full justify-center sm:w-auto" aria-label={`Désigner le titulaire de ${item.name}`} onClick={() => setClassId(item.id)}>Désigner le titulaire</button>
          </li>)}</ul>
        </div>
        : <Notice tone="info" role="status">Toutes les classes ont un titulaire.</Notice>}
    </AdminDrawer>}
  </>;
}

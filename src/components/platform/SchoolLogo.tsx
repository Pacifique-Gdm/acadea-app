import type { School } from "../../types";
import { useSchoolLogo } from "../../hooks/useSchoolLogo";

function buildAcronym(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 3)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join("");
}

export function SchoolLogo({ school }: { school: School }) {
  const logoUrl = useSchoolLogo(school);
  const acronym = school.acronym ?? buildAcronym(school.name);
  // Sigle de 5 lettres ou plus : caractères plus petits, pour tenir dans le carré.
  return (
    <div className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50 font-bold text-ink ${!logoUrl && acronym.length > 4 ? "text-[10px]" : "text-sm"}`}>
      {logoUrl ? <img src={logoUrl} alt="" className="h-full w-full object-cover" /> : acronym}
    </div>
  );
}

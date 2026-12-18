import { useState } from "react";
import { ModifiedBy } from "../../components/ui/ModifiedBy";
import type { AppUser, School, SchoolYear } from "../../types";
import { resolveAllAttendanceSchoolDays } from "../../utils/attendance";
import { resolveSectionAuthority } from "../../utils/sectionAuthority";
import { BlockedHoursDrawer } from "./BlockedHoursDrawer";
import { useHourBlocks } from "./hourBlocksClient";
import type { useStudyData } from "./useStudyData";
import { ButtonLoading } from "../../components/ui";

/** Heures réservées (récréation…), réglées dans « Périodes & tranches horaires » avec les mêmes droits par section. */
export function ReservedHoursSection({ user, school, year, data, refreshToken, onChanged }: {
  user: AppUser; school: School; year: SchoolYear; data: ReturnType<typeof useStudyData>; refreshToken?: number; onChanged: () => void;
}) {
  const hourBlocks = useHourBlocks({ schoolId: school.id, schoolYearId: year.id, userId: user.id, refreshToken });
  const authority = resolveSectionAuthority(user, school);
  const [open, setOpen] = useState(false);
  const classes = [...new Map([...data.sourceClasses, ...data.classes].map((item) => [item.id, item])).values()];
  // 17/12/2026 : « Modifié par [nom, fonction], le [date] » : dernière heure réservée changée parmi celles que ce compte voit.
  const lastChange = hourBlocks.blocks.filter((item) => item.updatedBy && item.updatedAt).sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""))[0];
  return <div className="mb-4 grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3 text-left">
    <h2 className="font-bold">Heures réservées</h2>
    <p className="text-sm text-slate-600">Heures fixes de chaque semaine, sans cours : la récréation.</p>
    {hourBlocks.error && <p role="alert" className="text-sm text-red-700">{hourBlocks.error}</p>}
    <button type="button" className="secondary-button w-full justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={!hourBlocks.ready} onClick={() => setOpen(true)}><ButtonLoading busy={!(hourBlocks.ready || hourBlocks.error)} label="Chargement des heures réservées…" shortLabel="Chargement…">{`Heures réservées${hourBlocks.blocks.length ? ` (${hourBlocks.blocks.length})` : ""}`}</ButtonLoading></button>
    {lastChange?.updatedBy && <ModifiedBy userId={lastChange.updatedBy} schoolId={school.id} at={lastChange.updatedAt} />}
    {open && <BlockedHoursDrawer schoolId={school.id} schoolYearId={year.id} blocks={hourBlocks.blocks} onBlocks={(blocks) => { hourBlocks.setBlocks(blocks); onChanged(); }} authority={authority} periods={data.periods} classes={classes} days={resolveAllAttendanceSchoolDays(data.attendanceSettings)} onClose={() => setOpen(false)} />}
  </div>;
}

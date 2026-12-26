// H3 et H6 (Pacifique, 25/12/2026) : la limite de retard contredit les heures de cours, ou n'est pas réglée. Le même texte, venu du
// serveur, pour le Directeur de discipline et le Directeur des études. Rien à signaler : rien à l'écran.
import { useEffect, useState } from "react";
import { attendanceSchoolDayLabels, attendanceSchoolDays } from "../../utils/attendance";
import { loadAttendanceLimits, type LateLimitClass, type LateLimitIssue, type LateLimitReport } from "../../services/attendanceSettingsScope";
import type { AttendanceSchoolDay } from "../../types";
import { hourText } from "../../utils/schoolTime.js";
import { Notice } from "../ui/Notice";

/** Lu à l'ouverture, puis après chaque changement (`version`). En échec : les réglages restent utilisables, sans ces informations. */
export function useLateLimits(schoolId: string, schoolYearId: string, version?: string) {
  const [report, setReport] = useState<LateLimitReport | null>(null);
  useEffect(() => {
    let active = true;
    loadAttendanceLimits({ schoolId, schoolYearId }).then((value) => { if (active) setReport(value); }).catch(() => { if (active) setReport(null); });
    return () => { active = false; };
  }, [schoolId, schoolYearId, version]);
  return report;
}

/** « Cours : 07 h 30 – 12 h 30 » ; plusieurs horaires : « avant-midi …, après-midi … ». */
export function courseHours(report: LateLimitReport | null, day: AttendanceSchoolDay, keep: (item: LateLimitClass) => boolean = () => true) {
  if (!report) return "";
  const days = report.classes.filter(keep).map((item) => item.days[day]).filter((item) => item !== undefined);
  if (!days.length) return "";
  const known = days.filter((item) => item.start && item.end);
  if (!known.length) return "Heures de cours pas encore réglées";
  const span = (rows: typeof known) => `${hourText(rows.map((item) => item.start!).sort()[0])} – ${hourText(rows.map((item) => item.end!).sort().at(-1)!)}`;
  const afternoon = known.filter((item) => item.vacation === "afternoon"), morning = known.filter((item) => item.vacation !== "afternoon");
  return morning.length && afternoon.length ? `Cours : avant-midi ${span(morning)}, après-midi ${span(afternoon)}` : `Cours : ${span(known)}`;
}

const SHOWN = 6;
export function LateLimitAlerts({ issues }: { issues?: LateLimitIssue[] }) {
  if (!issues?.length) return null;
  return <div className="grid min-w-0 gap-2" data-late-limit-alerts>
    {issues.map((issue) => <Notice key={issue.text} tone="wait">
      <p>{issue.text}</p>
      {/* Étiquette courte « classe · jours » : à gauche, jamais étirée. */}
      <p data-texte-non className="mt-1 text-left font-normal">{issue.classes.slice(0, SHOWN).join(", ")}{issue.classes.length > SHOWN ? ` et ${issue.classes.length - SHOWN} autres classes` : ""} · {attendanceSchoolDays.filter((day) => issue.days.includes(day)).map((day) => attendanceSchoolDayLabels[day].toLowerCase()).join(", ")}</p>
    </Notice>)}
  </div>;
}

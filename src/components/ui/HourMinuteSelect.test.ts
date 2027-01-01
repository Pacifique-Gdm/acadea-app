// L'heure en deux listes dans tous les écrans (01/01/2027) : plus aucune horloge d'Android.
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HourMinuteSelect } from "./HourMinuteSelect";

const show = (props: Partial<Parameters<typeof HourMinuteSelect>[0]>) => renderToStaticMarkup(createElement(HourMinuteSelect, { legend: "Heure limite", value: "", onChange: () => undefined, ...props }));
const chosen = (html: string) => [...html.matchAll(/<option([^>]*)selected=""[^>]*>([^<]*)/g)].map((found) => found[2]);
afterEach(() => vi.useRealTimers());

describe("heure en deux listes", () => {
  it("heure facultative et absente : « -- » des deux côtés, jamais l'heure actuelle", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2027-01-01T10:40:00"));
    expect(chosen(show({ optional: true }))).toEqual(["--", "--"]);
  });
  it("départ anticipé inchangé : l'heure actuelle est proposée, sans choix vide", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2027-01-01T10:40:00"));
    expect(chosen(show({}))).toEqual(["10", "40"]);
    expect(show({})).not.toContain("--");
  });
  it("une heure enregistrée s'affiche exactement, même écrite « 7:05 » ou avec des secondes", () => {
    for (const value of ["07:05", "7:05", "07:05:00"]) expect(chosen(show({ optional: true, value }))).toEqual(["07", "05"]);
    expect(chosen(show({ optional: true, value: "23:59" }))).toEqual(["23", "59"]);
  });
  it("propose 24 heures et 60 minutes", () => {
    expect(show({ value: "10:40" }).match(/<option/g)).toHaveLength(84);
    expect(show({ value: "10:40", optional: true }).match(/<option/g)).toHaveLength(86);
  });
  it("désactivé : les deux listes le sont, sans rien demander", () => {
    expect(show({ optional: true, disabled: true }).match(/<select[^>]*disabled=""/g)).toHaveLength(2);
  });
  it("aucun écran n'utilise encore l'horloge du téléphone", () => {
    const root = new URL("../../", import.meta.url);
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8").includes('type="time"'))).toEqual([]);
  }, 60_000);
  it("hors du départ anticipé, l'heure peut toujours manquer ; la lecture seule est gardée", () => {
    const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const screens = { "components/discipline/AttendanceSettingsDrawer.tsx": 1, "modules/biometrics/StaffSchedulePage.tsx": 2, "modules/meetings/MeetingForm.tsx": 2, "modules/secretary/SecretaryReportsModule.tsx": 2, "modules/studies/StudyPeriodsModule.tsx": 4, "modules/studies/TeacherAvailabilityDrawer.tsx": 2, "modules/teacher/TeacherAvailabilityRequestsDrawer.tsx": 2 };
    for (const [file, count] of Object.entries(screens)) {
      expect(read(file).match(/<HourMinuteSelect /g), file).toHaveLength(count);
      expect(read(file).match(/<HourMinuteSelect optional /g), file).toHaveLength(count);
    }
    expect(read("modules/secretary/SecretaryReportsModule.tsx").match(/<HourMinuteSelect [^>]*disabled=\{readOnly\}/g)).toHaveLength(2);
    expect(read("modules/studies/StudyPeriodsModule.tsx").match(/<HourMinuteSelect [^>]*disabled=\{commonHour\}/g)).toHaveLength(2);
    expect(read("components/discipline/AttendanceSettingsDrawer.tsx")).toContain("disabled={readOnly} onChange={(value) => onChange(day, \"lateAfter\", value)}");
  });
});

// « jj/mm/aaaa » dans toute l'application (Pacifique, 01/01/2027) : la valeur enregistrée reste « aaaa-mm-jj ».
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatStudentBirthDateInput, guideStudentBirthDateInput } from "../../utils/studentBirthDate";
import { FrenchDateField, FRENCH_DATE_ERROR, INCOMPLETE_DATE_ERROR, readFrenchDate } from "./FrenchDateField";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const show = (props: Partial<Parameters<typeof FrenchDateField>[0]>) => renderToStaticMarkup(createElement(FrenchDateField, { value: "", onChange: () => undefined, ...props }));

describe("champ de date « jj/mm/aaaa »", () => {
  it("la même date donne exactement la même valeur qu'avant, pour chaque jour de 2020 à 2032", () => {
    let days = 0;
    for (let time = Date.UTC(2020, 0, 1); time <= Date.UTC(2032, 11, 31); time += 86_400_000) {
      const saved = new Date(time).toISOString().slice(0, 10), typed = guideStudentBirthDateInput(saved.split("-").reverse().join(""));
      if (readFrenchDate(typed).value !== saved || formatStudentBirthDateInput(saved) !== typed) throw new Error(saved);
      days += 1;
    }
    expect(days).toBe(4749);
  });
  it("une date incomplète ou impossible n'est jamais une valeur, et le dit", () => {
    for (const text of ["1", "12/", "31/12/20", "31/12/202"]) expect(readFrenchDate(text)).toEqual({ value: "", problem: INCOMPLETE_DATE_ERROR });
    for (const text of ["31/02/2027", "00/01/2027", "12/13/2027"]) expect(readFrenchDate(text)).toEqual({ value: "", problem: FRENCH_DATE_ERROR });
    expect(readFrenchDate("")).toEqual({ value: "", problem: "" });
  });
  it("garde la date minimum et la date maximum, bornes comprises", () => {
    expect(readFrenchDate("01/01/2027", "2027-01-01", "2027-01-31").value).toBe("2027-01-01");
    expect(readFrenchDate("31/01/2027", "2027-01-01", "2027-01-31").value).toBe("2027-01-31");
    expect(readFrenchDate("31/12/2026", "2027-01-01").problem).toBe("Choisissez une date à partir du 01/01/2027.");
    expect(readFrenchDate("01/02/2027", undefined, "2027-01-31").problem).toBe("Choisissez une date jusqu'au 31/01/2027.");
  });
  it("montre la date en français, garde le nom lu à voix haute, l'état désactivé et l'ouverture du calendrier", () => {
    const html = show({ value: "2027-01-05", "aria-label": "Date de début", disabled: true, required: true });
    expect(html).toContain('value="05/01/2027"');
    expect(html).toContain('aria-label="Date de début"');
    expect(html).toContain('required=""');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain('title="Ouvrir le calendrier"');
    expect(show({})).toContain('placeholder="jj/mm/aaaa"');
  });
  it("plus aucun écran n'a le champ de date du navigateur", () => {
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/")).filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => read(file).includes('type="date"'))).toEqual(["components/ui/FrenchDateField.tsx"]);
  }, 60_000);
  it("écrans d'argent : la valeur reçue va telle quelle là où elle allait ; une date vide y reste refusée", () => {
    const money: [string, string[]][] = [
      ["components/finance/OtherCashInflowForm.tsx", ["value={entryDate} onChange={(value) => setEntryDate(value)}", "if (!entryDate ||"]],
      ["components/personnel/PersonnelPaymentForm.tsx", ["value={paidAt} onChange={(value) => setPaidAt(value)}", "|| !paidAt ||"]],
      ["components/personnel/PersonnelPayrollHistory.tsx", ["value={paidAt} onChange={(value) => setPaidAt(value)}", "|| !paidAt ||"]],
      ["modules/control/ControlModule.tsx", ["value={warningDeadline} onChange={setWarningDeadline}", "|| !warningDeadline)"]],
      ["modules/reports/ReportsModule.tsx", ["filter value={startDate} onChange={setStartDate}", "filter value={endDate} onChange={setEndDate}", "payment.paidAt >= startDate && payment.paidAt <= endDate"]],
      ["modules/menu/FeeAllocationDrawer.tsx", ["filter value={filter.from} onChange={(value) => setFilter({ ...filter, from: value })}", "filter value={filter.to} onChange={(value) => setFilter({ ...filter, to: value })}"]],
    ];
    for (const [file, parts] of money) for (const part of parts) expect(read(file), file).toContain(part);
  });
});

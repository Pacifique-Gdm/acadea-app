// Alertes du téléphone pour les présences (26/12/2026) : panne du terminal, liste, verdict, relance.
import { describe, expect, it, vi } from "vitest";
import { handlePersonalNotification, personalEvent, personalText } from "./personalNotification.js";
import { isOperationalNotification } from "./resolveOperationalRecipients.js";

const base = { type: "attendance", schoolId: "a", recipientUserId: "compte", title: "Présence", body: "Mireille est présente aujourd'hui (arrivée à 7 h 22)." };
describe("alertes des présences", () => {
  it("2, 4, 5.8 et 6 — chaque message part au seul compte écrit dessus ; un ancien message d'absence n'est pas envoyé deux fois", () => {
    for (const event of ["attendance_verdict", "terminal_down", "terminal_back", "arrival_time_missing", "roll_call_list", "roll_call_reminder", "student_early_departure"]) {
      expect(personalEvent({ ...base, event })).toBe("presence");
      // Une seule des deux fonctions d'envoi s'en occupe : jamais deux alertes.
      expect(isOperationalNotification({ ...base, id: "n", module: "attendance", event, parentId: "p", studentId: "s", attendanceId: "x", schoolYearId: "y" })).toBe(false);
    }
    expect(personalEvent({ ...base, event: "attendance_verdict", recipientUserId: undefined })).toBeNull();
    expect(personalEvent({ ...base, event: "student_late", recipientUserId: undefined })).toBeNull();
  });
  it("6.3 — le texte exact, avec le nom de l'école ; 4.1 — jamais le nom d'un élève de la liste", () => {
    expect(personalText("presence", null, { schoolName: "C.S Fictif" } as never, base)).toEqual({ title: "C.S Fictif — Présence", body: base.body });
    expect(personalText("presence", null, {} as never, { ...base, title: "Élèves sans passage", body: "FICTIF Jonathan", pushBody: "1 élève sans passage au terminal." })).toEqual({ title: "Acadéa — Élèves sans passage", body: "1 élève sans passage au terminal." });
  });
  it("6 — « aujourd'hui » n'est jamais envoyé après minuit", async () => {
    const send = vi.fn();
    expect(await handlePersonalNotification("n", { ...base, event: "attendance_verdict", sendBefore: new Date(Date.now() - 1000).toISOString() }, {} as never, { sendEachForMulticast: send } as never)).toEqual({ status: "ignored" });
    expect(send).not.toHaveBeenCalled();
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DirectionMeeting, DirectionMeetings, MyMeeting } from "../../services/staffMeetings";
import { MeetingForm, MeetingWarning } from "./MeetingForm";
import { MyMeetingsList } from "./MyMeetingsCard";
import { audienceText, busyText, dayKeyOf, meetingTrace } from "./meetingView";

const plain = (text: string) => text.replace(/\u00a0/g, " ");
describe("textes de l'écran « Réunions »", () => {
  it("dit qui est concerné", () => {
    const base = { sections: ["Primaire"], wholeSchool: false, teacherCount: 8 };
    expect(plain(audienceText({ ...base, audience: "all", wholeSchool: true }))).toBe("Toute l'école (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "section" }))).toBe("Section Primaire (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "all", sections: ["Maternelle", "Primaire"] }))).toBe("Sections Maternelle et Primaire (8 enseignants)");
    expect(plain(audienceText({ ...base, audience: "chosen", teacherCount: 1 }))).toBe("1 enseignant choisi");
  });
  it("dit qui a créé, avec la fonction et l'heure de l'école", () => {
    expect(plain(meetingTrace("Créée", { uid: "x", name: "Mukendi Alain", function: "Préfet d'études" }, "2026-12-15T09:30:00Z", "Africa/Kinshasa"))).toBe("Créée par Mukendi Alain, Préfet d'études, le 15/12/2026 à 10 h 30");
    expect(meetingTrace("Modifiée", null, null)).toBe("");
  });
  it("avertit sans bloquer, au singulier et au pluriel", () => {
    expect(plain(busyText(1))).toMatch(/^1 enseignant a cours à cette heure\. Vous pouvez quand même enregistrer/);
    expect(plain(busyText(3))).toMatch(/^3 enseignants ont cours/);
    expect(dayKeyOf("2026-12-17")).toBe("thursday");
  });
});

describe("l'avertissement de cours informe seulement (Pacifique, 29/12/2026)", () => {
  const same = "Vous pouvez quand même enregistrer : l'horaire des cours ne change pas.";
  const meeting = { id: "r", title: "Conseil", place: "", date: "2026-12-17", startTime: "10:20", endTime: "11:10", status: "planned", previous: null, audience: "chosen", sections: ["Primaire"], wholeSchool: false, teacherCount: 1, teacherUserIds: ["d"], version: 1, canEdit: true, over: false } as unknown as DirectionMeeting;
  const view = { today: "2026-12-14", sections: ["Primaire"], wholeSchool: true, meetings: [meeting], people: [{ userId: "d", name: "Daniel Fictif", sections: ["Primaire"] }] } as DirectionMeetings;
  const courses = [{ id: "1", teacherName: "Daniel Fictif", subject: "Mathématiques", className: "3ème année primaire", startTime: "10:20", endTime: "11:10" }];
  const noop = () => undefined;
  const text = (html: string) => plain(html).replace(/&#x27;/g, "'").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const form = (editing: DirectionMeeting | undefined) => renderToStaticMarkup(createElement(MeetingForm, { meeting: editing, view, busy: false, error: null, onCancel: noop, onChange: noop, onCourses: async () => ({ teachers: 0, courses: [] }), onSave: noop }));
  it("phrase exacte pour un enseignant et pour plusieurs", () => {
    expect(plain(busyText(1))).toBe(`1 enseignant a cours à cette heure. ${same}`);
    expect(plain(busyText(4))).toBe(`4 enseignants ont cours à cette heure. ${same}`);
  });
  it("l'avertissement montre la phrase et les cours, sans aucun bouton", () => {
    for (const teachers of [1, 4]) {
      const html = renderToStaticMarkup(createElement(MeetingWarning, { warning: { teachers, courses } }));
      expect(text(html)).toContain(plain(busyText(teachers)));
      expect(text(html)).toContain("Daniel Fictif Mathématiques, 3ème année primaire 10 h 20 – 11 h 10");
      expect(html).not.toContain("<button");
    }
  });
  it.each([["création", undefined], ["modification", meeting]])("%s : « Enregistrer » est actif et enregistre dès le premier appui", (_name, editing) => {
    const save = form(editing).match(/<button type="submit"[^>]*>/)?.[0];
    expect(save).toContain("primary-button");
    expect(save).not.toContain("disabled=");
  });
  it("l'enseignant invité lit ses propres cours ; rien pour une réunion annulée", () => {
    const seen = (status: MyMeeting["status"]) => text(renderToStaticMarkup(createElement(MyMeetingsList, { meetings: [{ ...meeting, status }], courses: () => ["Mathématiques, 3ème année primaire", "Français, 4ème année primaire"] })));
    expect(seen("planned")).toContain("Vous avez cours à cette heure : Mathématiques, 3ème année primaire ; Français, 4ème année primaire.");
    expect(seen("cancelled")).not.toContain("Vous avez cours");
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { emptyStudent } from "../../utils/studentUtils";
import { StudentForm } from "./StudentForm";

// Dans la première seconde, les sous-classes ne sont pas encore connues : le bouton attend au lieu d'affirmer
// « Cette classe n'a pas de sous-classe ».
const button = (structuredClassesLoaded: boolean) => /<button[^>]*>Supprimer sous-classe<\/button>/.exec(renderToStaticMarkup(createElement(StudentForm, {
  form: { ...emptyStudent("school-a", "year-a"), classId: "cteb", className: "7ème CTEB" }, setForm: () => undefined, parents: [],
  quickParent: { fullName: "", phone: "", email: "", password: "" }, setQuickParent: () => undefined, classChoices: ["7ème CTEB"], optionChoices: [],
  onAddOption: async () => true, onCreateParent: () => undefined, onSave: () => undefined, onReset: () => undefined,
  structuredClasses: [{ id: "cteb", schoolId: "school-a", schoolYearId: "year-a", name: "7ème CTEB", active: true }], structuredClassesLoaded,
  onAddSubclasses: async () => undefined, onDeleteSubclass: async () => undefined,
})))?.[0] ?? "";

it("« Supprimer sous-classe » est bloqué pendant le chargement, puis utilisable", () => {
  expect(button(false)).toMatch(/ disabled=""/);
  expect(button(false)).toContain("Chargement des sous-classes…");
  expect(button(true)).not.toMatch(/ disabled=""/);
});

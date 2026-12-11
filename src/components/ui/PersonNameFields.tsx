// 10/12/2026 (tableau validé par Pacifique) : « Nom », « Post-nom », « Prénom » et « Sexe » (Masculin / Féminin),
// partout où un compte ou une fiche de personne (hors élèves) est créé ou modifié. Obligatoires : Nom, Post-nom ou
// Prénom, et Sexe. Le nom enregistré reste « Nom Post-nom Prénom ». Une ancienne fiche dont le sexe vaut autre chose
// (« Autre ») garde sa valeur : elle reste proposée dans la liste.
import { PERSON_GENDER_LABELS } from "../../../api/_lib/personName.js";
import type { ReactElement } from "react";
import type { PersonNameDraft } from "./personNameDraft";

/**
 * compactFor : forme compacte (texte indicatif dans la case, sans titre au-dessus), pour un formulaire qui a déjà ses
 * propres cases Nom et Prénom (fiche élève : « Créer un parent sans quitter la fiche »). Ex. compactFor="du parent".
 */
export function PersonNameFields({ value, onChange, disabled = false, compactFor }: { value: PersonNameDraft; onChange: (next: PersonNameDraft) => void; disabled?: boolean; compactFor?: string }) {
  const set = (key: keyof PersonNameDraft) => (next: string) => onChange({ ...value, [key]: next });
  const keptOldGender = value.gender && !(value.gender in PERSON_GENDER_LABELS) ? value.gender : "";
  const control = (label: string, key: keyof PersonNameDraft, element: (props: { "aria-label"?: string }) => ReactElement) => compactFor
    ? <div className="min-w-0">{element({ "aria-label": `${label} ${compactFor}` })}</div>
    : <label className="grid min-w-0 gap-1 text-sm font-medium text-slate-700">{label}{element({})}</label>;
  const input = (label: string, key: "lastName" | "middleName" | "firstName") => control(label, key, (extra) => (
    <input {...extra} value={value[key]} placeholder={compactFor ? label : undefined} onChange={(event) => set(key)(event.target.value)} disabled={disabled} className="input min-w-0 w-full disabled:bg-slate-100" data-person-name={key} />
  ));
  return (
    <div className={compactFor ? "grid min-w-0 gap-2" : "grid min-w-0 gap-3 sm:grid-cols-2"} data-person-name-fields>
      {input("Nom", "lastName")}
      {input("Post-nom", "middleName")}
      {input("Prénom", "firstName")}
      {control("Sexe", "gender", (extra) => (
        // Nom propre « Sexe » : une liste placée dans son étiquette prend sinon aussi le texte du choix affiché
        // (« Sexe Choisir »), et les lecteurs d'écran comme les essais ne la trouvent plus sous le nom « Sexe ».
        <select aria-label="Sexe" {...extra} value={value.gender} onChange={(event) => set("gender")(event.target.value)} disabled={disabled} className="input min-w-0 w-full disabled:bg-slate-100" data-person-name="gender">
          {!value.gender && <option value="">{compactFor ? "Sexe" : "Choisir"}</option>}
          <option value="M">{PERSON_GENDER_LABELS.M}</option>
          <option value="F">{PERSON_GENDER_LABELS.F}</option>
          {keptOldGender && <option value={keptOldGender}>{keptOldGender}</option>}
        </select>
      ))}
    </div>
  );
}

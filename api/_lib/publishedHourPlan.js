import { baseStudyClassId, blockConcernsClass, classOptionId, normalizedAssignmentScope, parseFreeHour, studyClassSection, timetableSection } from "./timetableValidationBundle.js";

// Heures réservées et heures libres de l'horaire publié (14/12/2026).
// Tout vient de la copie figée avec l'horaire (`hourPlan`) : un blocage changé plus tard ne change
// pas l'horaire publié, et un ancien horaire (sans copie) est rendu exactement comme avant.

/** Publications qui portent leur copie figée. */
export function publishedHourPlans(published) {
  return published.filter((item) => Array.isArray(item.hourPlan?.blocks) && Array.isArray(item.hourPlan?.free));
}

/** Classes dont les élèves suivent ce créneau (options du cours, sinon la classe et toutes ses options). */
export function entryClasses(entry, classes) {
  const { baseClassId, optionIds } = normalizedAssignmentScope(entry, classes);
  return classes.filter((item) => {
    if (item.active === false || baseStudyClassId(item) !== baseClassId) return false;
    return optionIds?.length ? optionIds.includes(classOptionId(item)) : true;
  });
}

/** Heures libres visibles : une publication de section remplace celles de l'horaire de l'école pour sa section. */
export function publishedFreeHours({ plans, published, classes, allowed }) {
  const ownSections = new Set(published.map(timetableSection).filter(Boolean));
  const classById = new Map(classes.map((item) => [item.id, item]));
  return plans.flatMap((plan) => plan.hourPlan.free.flatMap((key) => {
    const hour = typeof key === "string" ? parseFreeHour(key) : undefined;
    const schoolClass = hour && classById.get(hour.classId);
    if (!schoolClass || !allowed(schoolClass)) return [];
    const section = studyClassSection(schoolClass), own = timetableSection(plan);
    return (own ? own === section : !ownSections.has(section)) ? [{ ...hour, schoolClass, planId: plan.id }] : [];
  }));
}

/** Une ligne par blocage, jour et heure, avec les classes concernées parmi celles que le compte voit. */
export function publishedBlockedHours({ plans, published, classesByPlan }) {
  const ownSections = [...new Set(published.map(timetableSection).filter(Boolean))];
  const merged = new Map();
  for (const plan of plans) {
    const planSection = timetableSection(plan);
    for (const block of plan.hourPlan.blocks) for (const day of block.days) {
      const concerned = (classesByPlan.get(plan.id) ?? []).filter((item) => blockConcernsClass(block, item, day));
      if (!concerned.length) continue;
      for (const { startTime, endTime } of block.ranges) {
        const key = [block.label, day, startTime, endTime].join("|");
        const row = merged.get(key) ?? { label: block.label, dayOfWeek: day, startTime, endTime, sections: new Set(), classes: new Map() };
        row.sections.add(planSection ?? block.section ?? "");
        concerned.forEach((item) => row.classes.set(item.id, item));
        merged.set(key, row);
      }
    }
  }
  return [...merged.values()].map(({ sections, classes, ...row }) => {
    const named = [...sections].filter(Boolean).sort();
    const missing = ownSections.filter((section) => !named.includes(section)).sort();
    const scopeLabel = sections.has("") ? missing.length ? `Toute l’école sauf ${missing.join(", ")}` : "Toute l’école"
      : `${named.length > 1 ? "Sections" : "Section"} ${named.join(", ")}`;
    return { ...row, scopeLabel, classes: [...classes.values()] };
  });
}

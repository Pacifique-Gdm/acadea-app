/** Complète une fiche Parent incomplète à la lecture (rien n'est réécrit en base) : jamais d'écran blanc. */
export function completeParentProfile<T extends Record<string, unknown>>(value: T) {
  const text = (field: unknown) => (typeof field === "string" ? field : "");
  return {
    ...value,
    studentIds: Array.isArray(value.studentIds) ? (value.studentIds as string[]) : [],
    fullName: text(value.fullName),
    phone: text(value.phone),
    email: text(value.email),
    address: text(value.address),
  };
}

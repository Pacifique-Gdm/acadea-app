// 25/12/2026 (demande de Pacifique) : une valeur déjà connue ne disparaît JAMAIS de l'Accueil.
// Dernier chiffre affiché par chaque carte, gardé en mémoire de l'onglet du navigateur : si la donnée est relue,
// la carte garde ce chiffre au lieu d'une barre grise ; il change en silence quand le nouveau arrive.
// `memory` nomme ce que montre la carte (compte, école, année, filtre) : jamais le chiffre d'une autre école ou année.
// Vidé à chaque fin de session (deviceCleanup).
export type SphereValue = number | string | undefined;

const store = new Map<string, Exclude<SphereValue, undefined>>();

export function rememberedSphereValue(memory: string | undefined, label: string, value: SphereValue): SphereValue {
  if (!memory) return value;
  const key = `${memory}\u0000${label}`;
  if (value === undefined) return store.get(key);
  store.set(key, value);
  return value;
}

export function clearSphereMemory() {
  store.clear();
}

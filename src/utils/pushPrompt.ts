/** Lot 24 : règles du bandeau d'activation des notifications. */
export const PUSH_PROMPT_SNOOZE_KEY = "acadea:push-prompt-snoozed-at";
export const PUSH_PROMPT_DELAY_MS = 3 * 24 * 60 * 60 * 1000;

/** « Plus tard » : on redemande à la prochaine connexion, au plus une fois tous les 3 jours. */
export function pushPromptDue(snoozedAt: string | null, now = Date.now()) {
  const last = snoozedAt ? Date.parse(snoozedAt) : NaN;
  return !Number.isFinite(last) || now - last >= PUSH_PROMPT_DELAY_MS;
}

export type PushDevice = { ios: boolean; android: boolean; standalone: boolean };

export function detectPushDevice(userAgent: string, standalone: boolean): PushDevice {
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && /Mobile/i.test(userAgent));
  return { ios, android: /Android/i.test(userAgent), standalone };
}

/** Sur iPhone, aucune notification n'arrive tant qu'Acadéa n'est pas installée sur l'écran d'accueil. */
export function needsIosInstall(device: PushDevice) {
  return device.ios && !device.standalone;
}

export const IOS_INSTALL_STEPS = [
  "Ouvrez Acadéa dans Safari.",
  "Touchez le bouton Partager (carré avec une flèche vers le haut).",
  "Choisissez « Sur l'écran d'accueil », puis « Ajouter ».",
  "Ouvrez Acadéa depuis la nouvelle icône, puis touchez « Activer ».",
];
export const ANDROID_BLOCKED_STEPS = [
  "Ouvrez Chrome, touchez les trois points en haut à droite, puis « Paramètres ».",
  "Choisissez « Paramètres des sites », puis « Notifications ».",
  "Trouvez Acadéa dans « Bloqué » et choisissez « Autoriser ».",
  "Revenez dans Acadéa et touchez « Activer ».",
];
/** Lot « attente » (6/12/2026) : sur ordinateur (ni iPhone ni Android), étapes du navigateur, pas du téléphone. */
export function isComputerDevice(device: PushDevice) {
  return !device.ios && !device.android;
}
export const COMPUTER_BLOCKED_STEPS = [
  "Cliquez sur le cadenas (ou l'icône des réglages) à gauche de l'adresse du site.",
  "Choisissez « Paramètres du site » (ou « Autorisations »).",
  "À la ligne « Notifications », choisissez « Autoriser ».",
  "Revenez dans Acadéa et cliquez sur « Activer ».",
];
export const IOS_BLOCKED_STEPS = [
  "Ouvrez l'application Réglages de l'iPhone.",
  "Touchez « Notifications », puis « Acadéa ».",
  "Activez « Autoriser les notifications ».",
  "Revenez dans Acadéa et touchez « Activer ».",
];

/** Lot 26 : le réglage « Notifications » du Menu disparaît quand elles sont actives sur cet appareil
 * (et pendant la vérification, pour éviter un clignotement) ; il revient dès qu'elles ne le sont plus. */
export function pushSettingsVisible(status: string) {
  return status !== "enabled" && status !== "loading";
}

/** Lot 26 : même logique pour le bandeau, qui respecte en plus « Plus tard » et les cas sans notification possible. */
export function pushPromptVisible(status: string, device: PushDevice, snoozeDue: boolean) {
  if (!snoozeDue || status === "loading" || status === "enabled" || status === "unauthorized" || status === "not_configured") return false;
  return status !== "unsupported" || needsIosInstall(device);
}

/** Lot 26 : intervalle de revérification automatique (autorisation retirée, jeton invalide supprimé par le serveur…). */
export const PUSH_STATUS_RECHECK_MS = 60 * 1000;

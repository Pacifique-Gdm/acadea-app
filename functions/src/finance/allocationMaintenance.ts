import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { GoogleAuth } from "google-auth-library";

/** Lot 27a-bis — tâches programmées de la répartition des frais (décision du propriétaire, 17/11/2026).
 * Économes : chaque passage commence par UNE lecture ; le serveur Acadéa n'est appelé que s'il y a du travail.
 * Appel authentifié par le jeton d'identité Google du compte de service des fonctions (aucun mot de passe). */
const TARGETS: Record<string, string> = {
  "acadea-production": "https://acadea-app.vercel.app",
  "acadea-staging": "https://acadea-staging.vercel.app",
};

export async function callMaintenance(action: "fee-allocation-maintenance" | "fee-allocation-nightly-check" | "first-course-reminders" | "presence-rounds" | "staff-meeting-reminders", options: { extra?: boolean } = {}) {
  const project = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT ?? "";
  const target = TARGETS[project];
  if (!target) { logger.warn("Projet sans serveur Acadéa connu : maintenance ignorée.", { project }); return null; }
  const client = await new GoogleAuth().getIdTokenClient(target);
  const response = await client.request({ url: `${target}/api/manage-financial-transaction`, method: "POST",
    headers: { "Content-Type": "application/json", "X-Acadea-Maintenance": "1" }, data: { action, ...options }, timeout: 50_000 });
  logger.info("Maintenance de la répartition terminée.", { action, result: response.data });
  return response.data;
}

/** Rappel du premier cours des enseignants (25/12/2026), en même temps que le travail du programme de 10 minutes. Le serveur
 * n'est appelé que si une école a un horaire publié. Son échec ne gêne jamais la répartition, et l'inverse non plus.
 * 26/12/2026 (« 31 et 16, rattrapage ») : aux minutes finissant en 4 et 9, SEULEMENT ce rappel, jamais le reste. */
export const withFirstCourseReminder = (work: () => Promise<void>) => async (event?: { scheduleTime?: string }) => {
  const minute = new Date(event?.scheduleTime ?? NaN).getUTCMinutes(), extra = [4, 9].includes(minute % 10);
  const remind = async () => {
    const published = await getFirestore().collection("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).limit(1).get();
    if (!published.empty) await callMaintenance("first-course-reminders", Number.isNaN(minute) ? {} : { extra });
  };
  // 26/12/2026 : panne du terminal, liste après la récréation, verdict des présences. Seulement si une école a un terminal.
  const presence = async () => {
    const terminals = await getFirestore().collection("biometricTerminals").limit(1).get();
    if (!terminals.empty) await callMaintenance("presence-rounds");
  };
  // F2 : rappels des réunions (18 h la veille, 6 h 30 le matin) et messages gardés la nuit. Seulement si une réunion est proche ou un message attend.
  const meetings = async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10), rows = getFirestore().collection("staffMeetings");
    const [near, waiting] = await Promise.all([rows.where("date", "in", [day(0), day(1), day(2)]).limit(1).get(), rows.where("hasWaiting", "==", true).limit(1).get()]);
    if (!near.empty || !waiting.empty) await callMaintenance("staff-meeting-reminders");
  };
  const reminders = remind().catch((error: unknown) => logger.error("Rappel du premier cours non envoyé.", { error: String(error) }));
  if (extra) { await reminders; return; }
  const rounds = presence().catch((error: unknown) => logger.error("Tour des présences non lancé.", { error: String(error) }));
  const meetingReminders = meetings().catch((error: unknown) => logger.error("Rappels des réunions non lancés.", { error: String(error) }));
  try { await work(); } finally { await Promise.all([reminders, rounds, meetingReminders]); }
};

/** Toutes les 10 minutes : reprend les paiements en attente de répartition et alerte après une heure. Les minutes en 4 et 9 : le rappel seul. */
export const allocationMaintenanceEvery10Minutes = onSchedule({ schedule: "0,4,9,10,14,19,20,24,29,30,34,39,40,44,49,50,54,59 * * * *", region: "europe-west1", timeZone: "Africa/Kinshasa", retryCount: 1 }, withFirstCourseReminder(async () => {
  const pending = await getFirestore().collection("feeAllocationPending").where("status", "==", "pending").limit(1).get();
  if (pending.empty) return; // une seule lecture quand tout est réparti
  await callMaintenance("fee-allocation-maintenance");
}));

/** Chaque nuit à 2 h 30 (Kinshasa) : tout l'encaissé doit être réparti, au centime près. */
export const allocationNightlyCheck = onSchedule({ schedule: "every day 02:30", region: "europe-west1", timeZone: "Africa/Kinshasa", retryCount: 1 }, async () => {
  const active = await getFirestore().collection("feeAllocationStates").where("status", "in", ["ACTIVE", "PAUSED"]).limit(1).get();
  if (active.empty) return; // aucune école avec répartition active
  await callMaintenance("fee-allocation-nightly-check");
});

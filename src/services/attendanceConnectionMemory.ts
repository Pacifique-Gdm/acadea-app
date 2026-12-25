// 24/12/2026 (Pacifique) : dernière réponse « école connectée à un terminal ? » gardée sur l'appareil, pour les brouillons
// hors connexion. Rien de personnel : vrai ou faux et un jour. Inconnue ou illisible = école non connectée (aucune absence).
import { NOT_CONNECTED, type AttendanceConnection } from "../../api/_lib/attendanceConnection.js";

const key = (schoolId: string) => `acadea.presence-connexion.${schoolId}`;

export function rememberAttendanceConnection(schoolId: string, connection: AttendanceConnection) {
  try { localStorage.setItem(key(schoolId), JSON.stringify({ connected: connection.connected === true, since: connection.since ?? null })); } catch { /* stockage refusé */ }
}

/** Dernier état lu pour cette école ; `undefined` s'il n'a jamais été lu : on ne dit alors ni « active » ni « pas encore active ». */
export function knownAttendanceConnection(schoolId: string): AttendanceConnection | undefined {
  try { return localStorage.getItem(key(schoolId)) ? rememberedAttendanceConnection(schoolId) : undefined; } catch { return undefined; }
}

export function rememberedAttendanceConnection(schoolId: string): AttendanceConnection {
  try {
    const value = JSON.parse(localStorage.getItem(key(schoolId)) ?? "null") as AttendanceConnection | null;
    return value && value.connected === true && typeof value.since === "string" ? { connected: true, since: value.since } : NOT_CONNECTED;
  } catch { return NOT_CONNECTED; }
}

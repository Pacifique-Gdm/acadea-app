import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { arrivalTimeText, familyVerdictText, missingListText, reminderText, terminalBackText, terminalDownText } from "../api/_lib/presenceVerdict.js";

// 29/12/2026 (Pacifique) : dans la messagerie, le terminal et l'argent ont chacun leur style. Vrais écrans, messages fictifs,
// pour chaque rôle qui reçoit ces messages. 320 et 1440, clair et sombre.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.ACADEA_E2E_BASE_URL ?? ""), "Page d'essai Vite locale uniquement.");
const OUT = join(process.env.ACADEA_CAPTURES_DIR || "captures", "messagerie-styles");
type Row = Record<string, unknown>;
let minute = 0;
const note = (type: string, title: string, body: string, extra: Row = {}): Row => ({ id: `n${minute}`, schoolId: "a", schoolYearId: "y", type, title, body, read: minute % 2 === 1, createdAt: new Date(Date.parse("2026-12-17T14:00:00Z") - 60_000 * minute++).toISOString(), ...extra });
const one = [{ name: "2ème année primaire", total: 3, missing: ["Ilunga Kabeya Merveille"] }];

const down = () => note("attendance", "Terminal à vérifier", terminalDownText({ time: "07:40" }), { event: "terminal_down" });
const back = () => note("attendance", "Terminal rétabli", terminalBackText("10:12"), { event: "terminal_back" });
const paid = () => note("payment", "Paiement enregistré", "Élève : Kasongo Mwamba David\nType de frais : Minerval\nMontant payé : $50.00\nReste à payer : $100.00", { event: "payment_recorded" });
const leave = () => note("school_leave", "Vacances et congés", "Kabongo Ilunga Marie (Secrétaire) a ajouté : Vacances de Noël, du 21/12/2026 au 04/01/2027.");
const visit = () => note("class_visit", "Nouvelle fiche de visite", "Une fiche de visite vous a été envoyée.", { visitId: "v" });
const first = () => note("first_course", "Votre premier cours", "Votre premier cours commence à 7 h 30 en 1ère Humanité Scientifique, Mathématiques.");
const salary = () => note("financial_correction", "Modification de votre salaire", "Votre salaire a été modifié.\nAncien montant : 200 USD\nNouveau montant : 220 USD\nRaison : erreur de saisie", { event: "personnel_payment_corrected" });
const support = () => note("payment", "Prise en charge enregistrée", "Élève : Mbuyi Tshibanda Grâce\nClasse : 1ère année primaire", { event: "support_recorded" });

const FEEDS: Record<string, Row[]> = {
  parent: [
    note("attendance", "Présence", familyVerdictText([{ firstName: "Mireille", sex: "F", verdict: "present", time: "07:22" }]), { event: "attendance_verdict" }),
    note("attendance", "Retard", "Votre enfant Kasongo Mwamba David est arrivé en retard à l'école le 17/12/2026 à 7 h 58.", { event: "student_late" }),
    paid(),
    note("payment", "Avertissement de paiement", "Cher Parent,\n\nNous vous informons que le paiement de Minerval relatif à votre enfant Kasongo Mwamba David n'a pas encore atteint le montant requis par l'établissement.\n\nMontant requis : $150.00"),
    note("financial_correction", "Annulation d'un paiement", "Un paiement (reçu R-000123) a été annulé le 2026-12-17 par Kabongo Ilunga Marie.\nRaison : payé deux fois", { event: "payment_cancelled" }),
    note("grade_publication", "Publication des cotes", "Les cotes de votre enfant Kasongo Mwamba David sont désormais disponibles. Vous pouvez parler d'un paiement au Caissier.", { studentId: "e", slot: "period_1" }),
    note("observation", "Nouvelle observation pédagogique", "Une nouvelle observation pédagogique concernant Kasongo Mwamba David a été enregistrée par son enseignant."),
  ],
  discipline_director: [down(), back(), note("attendance", "Élèves sans passage", missingListText(one).body, { event: "roll_call_list", unregistered: 2 }), note("attendance", "Présence manuelle à faire", reminderText(one).body, { event: "roll_call_reminder" }), note("attendance", "Heure d'arrivée à régler", arrivalTimeText(["1ère Humanité Scientifique"]), { event: "arrival_time_missing" }), paid(), leave()],
  school_admin: [down(), back(), note("allocation_alert", "Répartition des frais : paiements en attente", "2 paiements de École Fictive sont encaissés mais pas encore répartis depuis plus d'une heure. Ouvrez « Répartition des frais » pour le détail."), paid(), leave()],
  secretary: [down(), back(), paid(), salary(), leave()],
  study_director: [down(), back(), salary(), note("availability", "Demande d’indisponibilité", "Mwamba Kabongo Jean-Pierre demande à être indisponible le 18/12/2026."), leave()],
  teacher: [paid(), support(), salary(), visit(), first()],
  cashier: [paid(), support(), salary(), leave()],
};
const messages = [
  { id: "m1", schoolId: "a", schoolYearId: "y", senderId: "autre", senderName: "Kabongo Ilunga Marie", senderRole: "secretary", participantIds: ["moi", "autre"], recipientParentId: "school", subject: "Réunion de vendredi", body: "La réunion commence à 10 h 00 dans la grande salle. Merci de prévenir vos collègues.", createdAt: "2026-12-17T14:30:00.000Z" },
  { id: "m2", schoolId: "a", schoolYearId: "y", senderId: "moi", senderName: "Compte Fictif", participantIds: ["moi", "autre"], recipientParentId: "school", subject: "Réunion de vendredi", body: "Bien reçu, merci.", createdAt: "2026-12-17T14:20:00.000Z" },
];
const categoryOf = (type: unknown) => type === "attendance" ? "terminal" : ["payment", "financial_correction", "allocation_alert"].includes(String(type)) ? "argent" : "ordinaire";

for (const [role, notifications] of Object.entries(FEEDS)) {
  test(`Messagerie, ${role}`, async ({ page }) => {
    test.setTimeout(120_000);
    await mkdir(OUT, { recursive: true });
    await page.addInitScript((data) => { (window as unknown as { __fil: unknown }).__fil = data; }, { notifications, messages });
    await page.goto(`/e2e/fixtures/messagerie-styles.html?role=${role}`);
    for (const [width, height, theme] of [[320, 780, "clair"], [1440, 900, "clair"], [320, 780, "sombre"], [1440, 900, "sombre"]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate((dark) => { document.documentElement.classList.toggle("dark", dark); document.documentElement.style.colorScheme = dark ? "dark" : "light"; }, theme === "sombre");
      const cards = page.locator("[data-notification-category]");
      await expect(cards).toHaveCount(notifications.length, { timeout: 60_000 });
      expect(await cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-notification-category")))).toEqual(notifications.map((item) => categoryOf(item.type)));
      // « Non lu » : une seule apparence, quelle que soit la catégorie.
      expect(await page.locator(".msg-badge-non-lu").evaluateAll((items) => new Set(items.map((item) => { const style = getComputedStyle(item); return `${style.backgroundColor} ${style.color} ${style.fontSize}`; })).size)).toBe(1);
      expect(await cards.locator("p.leading-6").evaluateAll((items) => [...new Set(items.map((item) => { const style = getComputedStyle(item); return `${style.textAlign} ${style.hyphens}`; }))])).toEqual([expect.stringMatching(/^justify (manual|none)$/)]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      // La liste défile dans le tiroir : fenêtre agrandie pour tout voir sur une seule image.
      const extra = await page.evaluate(() => { const list = document.querySelector("[data-notification-category]")!.parentElement!.parentElement!; return list.scrollHeight - list.clientHeight; });
      await page.setViewportSize({ width, height: height + extra + 8 });
      await expect.poll(() => page.evaluate(() => { const list = document.querySelector("[data-notification-category]")!.parentElement!.parentElement!; return list.scrollHeight - list.clientHeight; })).toBeLessThanOrEqual(1);
      await page.waitForTimeout(250);
      await page.screenshot({ path: join(OUT, `${role}-${width}-${theme}.png`) });
    }
  });
}

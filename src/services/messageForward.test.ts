import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error Le point d'entrée Vercel est écrit en JavaScript.
import { createForwardDocument, nextForwardChain, FORWARD_SENDER_ROLES as SERVER_SENDERS, FORWARD_TARGET_ROLES as SERVER_TARGETS, replyOnlyRecipientRoles, resolveForward, resolveRecipients } from "../../api/send-school-message.js";
// @ts-expect-error Le module serveur est écrit en JavaScript.
import { allowedRecipientRoles } from "../../api/_lib/messageRecipients.js";
import { canForwardMessage, canReplyToMessage, FORWARD_SENDER_ROLES, FORWARD_TARGET_ROLES, forwardSubject, replyRouteFor, replySubject, SCHOOL_RECIPIENTS_BY_ROLE } from "../utils/messageReplies";

/*
 * 17/12/2026 (demande de Pacifique) : « Répondre » et « Transférer » dans la Boîte à Messagerie.
 * Protections du transfert vérifiées par le SERVEUR (resolveForward), pas seulement par l'écran.
 */
const users: Record<string, Record<string, unknown>> = {
  adminA: { name: "Admin A", role: "school_admin", schoolId: "school-a", status: "active" },
  cashierA: { name: "Caissier A", role: "cashier", schoolId: "school-a", status: "active" },
  teacherA: { name: "Enseignant A", role: "teacher", schoolId: "school-a", status: "active" },
  secretaryA: { name: "Secrétaire A", role: "secretary", schoolId: "school-a", status: "active" },
  parentA: { name: "Parent A", role: "parent", parentId: "pA", schoolId: "school-a", status: "active" },
  superAdmin: { name: "Super", role: "super_admin", status: "active" },
  coordinator: { name: "Coordinateur", role: "coordination_admin", coordinationId: "coord-1", status: "active" },
  teacherB: { name: "Enseignant B", role: "teacher", schoolId: "school-b", status: "active" },
  studentA: { name: "Élève A", role: "student", schoolId: "school-a", status: "active" },
  advisorA: { name: "Conseiller A", role: "pedagogical_advisor", schoolId: "school-a", status: "active" },
};

const messages: Record<string, Record<string, unknown>> = {
  // Message de finances : arriérés d'un élève, du Caissier à l'Administrateur.
  finance: { schoolId: "school-a", senderId: "cashierA", senderName: "Caissier A", senderRole: "cashier", recipientIds: ["adminA"], participantIds: ["cashierA", "adminA"], subject: "Arriérés", body: "Arriérés de 150 000 FC pour l'élève X.", createdAt: "2026-12-10T08:00:00.000Z" },
  // Réclamation d'un parent, reçue par l'Administrateur.
  complaint: { schoolId: "school-a", senderId: "parentA", senderName: "Parent A", senderRole: "parent", recipientIds: ["adminA"], participantIds: ["parentA", "adminA"], threadParentId: "pA", subject: "Réclamation", body: "Mon enfant a été puni.", createdAt: "2026-12-11T08:00:00.000Z" },
  otherSchool: { schoolId: "school-b", senderId: "teacherB", senderRole: "teacher", recipientIds: ["adminA"], subject: "x", body: "y" },
  toAdvisor: { schoolId: "school-a", senderId: "adminA", senderName: "Admin A", senderRole: "school_admin", recipientIds: ["advisorA"], participantIds: ["adminA", "advisorA"], subject: "Programme", body: "Programme du trimestre.", createdAt: "2026-12-12T08:00:00.000Z" },
  fromAdvisor: { schoolId: "school-a", senderId: "advisorA", senderName: "Conseiller A", senderRole: "pedagogical_advisor", recipientIds: ["teacherA"], participantIds: ["advisorA", "teacherA"], subject: "Visite", body: "Visite de classe jeudi.", createdAt: "2026-12-13T08:00:00.000Z" },
  advisorOtherSchool: { schoolId: "school-b", senderId: "advisorA", senderRole: "pedagogical_advisor", recipientIds: ["teacherA"], subject: "x", body: "y" },
  notMine: { schoolId: "school-a", senderId: "teacherA", senderRole: "teacher", recipientIds: ["secretaryA"], participantIds: ["teacherA", "secretaryA"], subject: "x", body: "y" },
};

function database() {
  return {
    doc: (path: string) => {
      const [collection, id] = path.split("/");
      return {
        id,
        get: vi.fn(async () => {
          const value = collection === "messages" ? messages[id] : collection === "users" ? users[id] : undefined;
          return { exists: Boolean(value), id, data: () => value };
        }),
      };
    },
    getAll: vi.fn(async (...references: Array<{ id: string }>) => references.map((reference) => ({ id: reference.id, exists: Boolean(users[reference.id]), data: () => users[reference.id] }))),
    collection: vi.fn(() => ({ where: vi.fn().mockReturnThis(), get: vi.fn(async () => ({ docs: [] })) })),
  };
}

const admin = { uid: "adminA", role: "school_admin", schoolId: "school-a", profile: users.adminA };
const forward = (caller: typeof admin, forwardMessageId: string, recipientRoles: string[], recipientIds: string[]) =>
  resolveForward(database(), caller, { forwardMessageId, recipientRoles, recipientIds, schoolYearId: "year-a" });

describe("Transférer : protections vérifiées par le serveur", () => {
  it("(i) le Super administrateur ne reçoit JAMAIS un message transféré (finances d'école comprises)", async () => {
    await expect(forward(admin, "finance", ["super_admin"], ["superAdmin"])).rejects.toMatchObject({ code: "forward-forbidden", statusCode: 403 });
    // Même en se faisant passer pour un autre rôle, le compte réel est revérifié.
    await expect(forward(admin, "finance", ["teacher"], ["superAdmin"])).rejects.toMatchObject({ statusCode: 403 });
    await expect(forward(admin, "finance", ["school_admin"], ["superAdmin"])).rejects.toMatchObject({ statusCode: 403 });
  });

  it("(ii) jamais vers un parent (ni réclamation, ni finances, ni message d'un autre)", async () => {
    await expect(forward(admin, "complaint", ["parent"], ["parentA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward(admin, "finance", ["parent"], ["parentA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward(admin, "finance", ["teacher"], ["parentA"])).rejects.toMatchObject({ statusCode: 403 });
  });

  it("(ii) les parents, la Coordination et le Super admin ne transfèrent pas ; les conseillers oui (oui de Pacifique)", async () => {
    await expect(forward({ ...admin, uid: "parentA", role: "parent" }, "complaint", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward({ ...admin, uid: "coordinator", role: "coordination_admin" }, "complaint", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward({ ...admin, uid: "superAdmin", role: "super_admin" }, "complaint", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    const advisor = { uid: "advisorA", role: "pedagogical_advisor", schoolId: "school-a", profile: users.advisorA };
    await expect(forward(advisor, "toAdvisor", ["teacher"], ["teacherA"])).resolves.toMatchObject({ recipients: [{ id: "teacherA" }] });
    // Un conseiller ne voit pas un message de finances qui ne lui est pas adressé.
    await expect(forward(advisor, "finance", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
  });

  it("refuse l'élève et le transfert à soi-même", async () => {
    await expect(forward(admin, "complaint", ["student"], ["studentA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward(admin, "complaint", ["teacher"], ["studentA"])).rejects.toMatchObject({ statusCode: 403 });
    await expect(forward(admin, "complaint", ["school_admin"], ["adminA"])).rejects.toMatchObject({ code: "forward-forbidden" });
  });

  it("(iii) réclamations de parents et informations d'élèves ne sortent pas de l'école", async () => {
    await expect(forward(admin, "complaint", ["coordination_admin"], ["coordinator"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward(admin, "complaint", ["teacher"], ["teacherB"])).rejects.toMatchObject({ statusCode: 403 });
    await expect(forward(admin, "otherSchool", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
  });

  it("refuse un message que l'appelant ne voit pas", async () => {
    await expect(forward(admin, "notMine", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
    await expect(forward(admin, "inconnu", ["teacher"], ["teacherA"])).rejects.toMatchObject({ code: "forward-forbidden" });
  });

  it("accepte un transfert au personnel de la même école et garde l'auteur d'origine", async () => {
    const { original, recipients } = await forward(admin, "complaint", ["teacher", "secretary"], ["teacherA", "secretaryA"]);
    expect(recipients.map((item: { id: string }) => item.id)).toEqual(["teacherA", "secretaryA"]);
    const document = createForwardDocument({ messageId: "fwd-1", caller: admin, schoolYearId: "year-a", recipients, original, createdAt: "2026-12-17T10:00:00.000Z" });
    expect(document).toMatchObject({
      schoolId: "school-a", senderId: "adminA", senderRole: "school_admin", recipientIds: ["teacherA", "secretaryA"],
      participantIds: ["adminA", "teacherA", "secretaryA"], subject: "Tr : Réclamation", body: "Mon enfant a été puni.", attachments: [],
      forwardedFromMessageId: "complaint", forwardedOriginalSenderName: "Parent A", forwardedOriginalSenderRole: "parent",
    });
    // Un nouveau transfert garde le tout premier auteur et n'empile pas « Tr : ».
    const again = createForwardDocument({ messageId: "fwd-2", caller: admin, schoolYearId: "year-a", recipients, original: { ...document, id: "fwd-1" }, createdAt: "2026-12-17T11:00:00.000Z" });
    expect(again).toMatchObject({ subject: "Tr : Réclamation", forwardedFromMessageId: "complaint", forwardedOriginalSenderName: "Parent A" });
  });

  it("transfert en chaîne : le serveur garde la chaîne complète et l'auteur d'origine", () => {
    const step1 = createForwardDocument({ messageId: "f1", caller: admin, schoolYearId: "year-a", recipients: [{ id: "teacherA", role: "teacher", name: "Enseignant A" }], original: { id: "complaint", ...messages.complaint }, createdAt: "2026-12-17T10:00:00.000Z" });
    const teacher = { uid: "teacherA", role: "teacher", schoolId: "school-a", profile: users.teacherA };
    const step2 = createForwardDocument({ messageId: "f2", caller: teacher, schoolYearId: "year-a", recipients: [{ id: "adminA", role: "school_admin", name: "Admin A" }], original: { ...step1, id: "f1" }, createdAt: "2026-12-17T11:00:00.000Z" });
    // Renvoyer à quelqu'un déjà dans la chaîne est permis (geste manuel, pas de boucle automatique).
    const step3 = createForwardDocument({ messageId: "f3", caller: admin, schoolYearId: "year-a", recipients: [{ id: "teacherA", role: "teacher", name: "Enseignant A" }], original: { ...step2, id: "f2" }, createdAt: "2026-12-17T12:00:00.000Z" });
    expect(step3.forwardChain).toEqual([
      { userId: "adminA", name: "Admin A", role: "school_admin", forwardedAt: "2026-12-17T10:00:00.000Z" },
      { userId: "teacherA", name: "Enseignant A", role: "teacher", forwardedAt: "2026-12-17T11:00:00.000Z" },
      { userId: "adminA", name: "Admin A", role: "school_admin", forwardedAt: "2026-12-17T12:00:00.000Z" },
    ]);
    expect(step3).toMatchObject({ forwardedFromMessageId: "complaint", forwardedOriginalSenderName: "Parent A", forwardedOriginalSenderRole: "parent", subject: "Tr : Réclamation" });
  });

  it("une chaîne envoyée par le client est ignorée : le serveur la reconstruit depuis le message enregistré", async () => {
    const fausse = [{ userId: "superAdmin", name: "Faux", role: "super_admin", forwardedAt: "2020-01-01" }];
    const { original } = await resolveForward(database(), admin, { forwardMessageId: "complaint", recipientRoles: ["teacher"], recipientIds: ["teacherA"], schoolYearId: "year-a", forwardChain: fausse, forwardedOriginalSenderName: "Faux auteur" });
    const document = createForwardDocument({ messageId: "f9", caller: admin, schoolYearId: "year-a", recipients: [{ id: "teacherA", role: "teacher" }], original, createdAt: "2026-12-17T10:00:00.000Z" });
    expect(document.forwardChain).toEqual([{ userId: "adminA", name: "Admin A", role: "school_admin", forwardedAt: "2026-12-17T10:00:00.000Z" }]);
    expect(document.forwardedOriginalSenderName).toBe("Parent A");
    expect(nextForwardChain({}, admin, "t")).toHaveLength(1);
    const source = readFileSync(new URL("../../api/send-school-message.js", import.meta.url), "utf8");
    expect(source).not.toMatch(/input\.forwardChain|body\.forwardChain/);
  });

  it("l'écran et le serveur ont les mêmes listes", () => {
    expect([...FORWARD_TARGET_ROLES].sort()).toEqual([...SERVER_TARGETS].sort());
    expect([...FORWARD_SENDER_ROLES].sort()).toEqual([...SERVER_SENDERS].sort());
    expect(FORWARD_TARGET_ROLES.has("parent") || FORWARD_TARGET_ROLES.has("super_admin") || FORWARD_TARGET_ROLES.has("coordination_admin")).toBe(false);
  });
});

describe("Répondre : tous les messages reçus d'une vraie personne, selon les règles existantes", () => {
  it("la copie écran de « qui écrit à qui » est identique au serveur", () => {
    for (const role of Object.keys(SCHOOL_RECIPIENTS_BY_ROLE)) {
      expect([...SCHOOL_RECIPIENTS_BY_ROLE[role]].sort()).toEqual([...allowedRecipientRoles(role)].sort());
    }
  });

  const school = "school-a";
  const fromCashier = { senderId: "cashierA", senderRole: "cashier" as const, recipientIds: ["adminA", "teacherA", "parentUser"], schoolId: school };
  it("message d'un caissier : l'Administrateur, l'Enseignant et le parent peuvent répondre", () => {
    expect(replyRouteFor(fromCashier, { id: "adminA", role: "school_admin", schoolId: school })).toBe("school");
    expect(replyRouteFor(fromCashier, { id: "teacherA", role: "teacher", schoolId: school })).toBe("school");
    expect(replyRouteFor(fromCashier, { id: "parentUser", role: "parent", schoolId: school })).toBe("parent");
  });

  it("message d'un parent : le personnel répond ; un conseiller ne peut pas écrire aux parents", () => {
    const fromParent = { senderId: "parentA", senderRole: "parent" as const, recipientIds: ["adminA", "adviser"], schoolId: school };
    expect(replyRouteFor(fromParent, { id: "adminA", role: "school_admin", schoolId: school })).toBe("school");
    expect(replyRouteFor(fromParent, { id: "adviser", role: "pedagogical_advisor", schoolId: school })).toBeNull();
  });

  it("pas de bouton : son propre message, une autre école, une copie d'envoi groupé, sans expéditeur, ou pas destinataire", () => {
    const adminUser = { id: "adminA", role: "school_admin" as const, schoolId: school };
    expect(canReplyToMessage({ ...fromCashier, senderId: "adminA" }, adminUser)).toBe(false);
    expect(canReplyToMessage(fromCashier, { ...adminUser, schoolId: "school-b" })).toBe(false);
    expect(canReplyToMessage({ ...fromCashier, senderCopy: true }, adminUser)).toBe(false);
    expect(canReplyToMessage({ ...fromCashier, senderId: "" }, adminUser)).toBe(false);
    expect(canReplyToMessage({ ...fromCashier, recipientIds: ["autre"] }, adminUser)).toBe(false);
  });

  it("trou 2 : un parent qui reçoit un message de la Coordination n'a pas de bouton (ni Répondre, ni Transférer)", () => {
    const fromCoordination = { senderId: "c", senderRole: "coordination_admin" as const, recipientIds: ["p"], schoolId: school };
    expect(replyRouteFor(fromCoordination, { id: "p", role: "parent", schoolId: school })).toBeNull();
    expect(canForwardMessage(fromCoordination, { id: "p", role: "parent", schoolId: school })).toBe(false);
  });

  it("trou 1 : l'Enseignant répond au conseiller qui lui a écrit, mais ne lui écrit pas de lui-même", () => {
    expect(replyRouteFor({ senderId: "a", recipientIds: ["t"], schoolId: school }, { id: "t", role: "teacher", schoolId: school }, "pedagogical_advisor")).toBe("school");
    expect(replyRouteFor({ senderId: "a", recipientIds: ["t"], schoolId: school }, { id: "t", role: "teacher", schoolId: school }, "orientation_advisor")).toBe("school");
    expect(replyRouteFor({ senderId: "a", recipientIds: ["t"], schoolId: "school-b" }, { id: "t", role: "teacher", schoolId: school }, "pedagogical_advisor")).toBeNull();
    expect(SCHOOL_RECIPIENTS_BY_ROLE.teacher.has("pedagogical_advisor")).toBe(false);
  });

  it("la Coordination répond au personnel de ses écoles ; le personnel garde sa réponse à la Coordination et au Super admin", () => {
    expect(replyRouteFor({ senderId: "adminA", senderRole: "school_admin", recipientIds: ["coord"], schoolId: school }, { id: "coord", role: "coordination_admin" })).toBe("coordination-to-school");
    expect(replyRouteFor({ senderId: "coord", senderRole: "coordination_admin", recipientIds: ["cashierA"], schoolId: school }, { id: "cashierA", role: "cashier", schoolId: school })).toBe("coordination");
    expect(replyRouteFor({ senderId: "sa", senderRole: "super_admin", recipientIds: ["adminA"], schoolId: school }, { id: "adminA", role: "school_admin", schoolId: school })).toBe("platform");
    expect(replyRouteFor({ senderId: "sa", senderRole: "super_admin", recipientIds: ["cashierA"], schoolId: school }, { id: "cashierA", role: "cashier", schoolId: school })).toBeNull();
  });

  it("objet « Re : … » et « Tr : … » sans empiler", () => {
    expect(replySubject("Arriérés")).toBe("Re : Arriérés");
    expect(replySubject("Re : Re :Arriérés")).toBe("Re : Arriérés");
    expect(forwardSubject("Tr : Tr : Arriérés")).toBe("Tr : Arriérés");
    expect(replySubject("")).toBe("Re : Sans objet");
  });

  it("Transférer : personnel de la même école seulement", () => {
    const message = { senderId: "cashierA", schoolId: school };
    expect(canForwardMessage(message, { id: "adminA", role: "school_admin", schoolId: school })).toBe(true);
    expect(canForwardMessage(message, { id: "p", role: "parent", schoolId: school })).toBe(false);
    expect(canForwardMessage(message, { id: "cp", role: "pedagogical_advisor", schoolId: school })).toBe(true);
    expect(canForwardMessage(message, { id: "c", role: "coordination_admin" })).toBe(false);
    expect(canForwardMessage(message, { id: "adminB", role: "school_admin", schoolId: "school-b" })).toBe(false);
  });
});

describe("Boîte à Messagerie : couleurs et boutons", () => {
  const content = readFileSync(new URL("../components/messages/MessageDrawerContent.tsx", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../components/messages/MessageReplyBox.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/messages/messagerie.css", import.meta.url), "utf8");
  it("plus de carte foncée pour les parents : reçu bleu clair, envoyé gris clair, discipline rouge, en clair et en sombre", () => {
    expect(content).not.toContain("bg-slate-800");
    expect(content).toContain('parentDisciplineMessage ? "msg-carte-discipline" : sent ? "msg-carte-envoyee" : "msg-carte-recue"');
    for (const name of ["msg-carte-recue", "msg-carte-envoyee", "msg-carte-discipline", "msg-badge-recu", "msg-badge-envoye"]) {
      expect(css).toContain(`.${name} {`);
      expect(css).toContain(`html.dark .${name} {`);
    }
  });
  it("Répondre et Transférer côte à côte (50/50), un seul bouton prend toute la largeur", () => {
    expect(actions).toContain('route && canForward ? "grid-cols-2" : "grid-cols-1"');
  });
  it("« celui qui transfère assume » : écrit dans la fenêtre Transférer et sur la carte reçue", () => {
    expect(actions).toContain("En transférant, vous assumez la responsabilité de ce message.");
    expect(content).toContain("qui en assume le transfert");
  });
  it("écran de chargement officiel avec description", () => {
    expect(content).toContain('<LoadingSkeleton label="Chargement des messages…"');
    expect(actions).toContain('<LoadingSkeleton label="Chargement des destinataires…"');
    expect(actions).toContain('<ButtonLoading busy={sending} label="Envoi de la réponse…" shortLabel="Envoi…">');
    expect(actions).toContain('<ButtonLoading busy={sending} label="Transfert du message…" shortLabel="Transfert…">');
  });
});

describe("Trou 1 : réponse de l'Enseignant au conseiller, vérifiée par le serveur", () => {
  const teacher = { uid: "teacherA", role: "teacher", schoolId: "school-a", profile: users.teacherA };
  const send = (caller: typeof teacher, replyTo: string | undefined, ids: string[]) => (async () => {
    const extra = replyTo ? await replyOnlyRecipientRoles(database(), caller, replyTo, ids) : new Set();
    return resolveRecipients(database(), caller, ["pedagogical_advisor"], ids, "year-a", extra);
  })();

  it("accepte la réponse au conseiller qui a écrit à l'Enseignant", async () => {
    await expect(send(teacher, "fromAdvisor", ["advisorA"])).resolves.toMatchObject([{ id: "advisorA" }]);
  });

  it("refuse un message de l'Enseignant au conseiller sans réponse", async () => {
    await expect(send(teacher, undefined, ["advisorA"])).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("refuse une réponse à un message qui ne vient pas d'un conseiller", async () => {
    await expect(send(teacher, "finance", ["advisorA"])).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("refuse une réponse à un message qui n'était pas adressé à l'Enseignant", async () => {
    await expect(send(teacher, "toAdvisor", ["advisorA"])).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("refuse une réponse envoyée à quelqu'un d'autre que l'expéditeur, ou à plusieurs", async () => {
    await expect(send(teacher, "fromAdvisor", ["adminA"])).rejects.toMatchObject({ code: "invalid-recipient" });
    await expect(send(teacher, "fromAdvisor", ["advisorA", "adminA"])).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("refuse une réponse à un message d'une autre école", async () => {
    await expect(send(teacher, "advisorOtherSchool", ["advisorA"])).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("seul l'Enseignant profite de ce chemin (un Caissier ne répond pas ainsi à un conseiller)", async () => {
    const cashier = { uid: "cashierA", role: "cashier", schoolId: "school-a", profile: users.cashierA };
    await expect(replyOnlyRecipientRoles(database(), cashier, "fromAdvisor", ["advisorA"])).resolves.toEqual(new Set());
  });
});

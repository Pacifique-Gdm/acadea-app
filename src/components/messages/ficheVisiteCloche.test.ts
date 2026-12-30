import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MessageDrawerContent } from "./MessageDrawerContent";
import { mergeRealtimeNotifications } from "../../hooks/usePaginatedNotifications";
import type { AppNotification, AppUser, School } from "../../types";

// 28/12/2026 (chantier F5) : message « Nouvelle fiche de visite » de la cloche, qui ouvre la fiche.
const notice: AppNotification = { id: "class_visit_sent_v1", schoolId: "s1", schoolYearId: "y1", recipientUserId: "u1", visitId: "v1", type: "class_visit", title: "Nouvelle fiche de visite", body: "Une fiche de visite vous a été envoyée.", createdAt: "2026-12-28T09:00:00.000Z", read: false };
const person = (id: string, role: AppUser["role"]) => ({ id, role, schoolId: "s1", name: "Personne" }) as AppUser;
const yearData = { auditLogs: [], messages: [], notifications: [], parents: [], students: [], users: [] };
const render = (user: AppUser, onOpenClassVisit?: (visitId: string) => void) => renderToStaticMarkup(createElement(MessageDrawerContent, {
  user, data: { users: [] }, yearData, school: { id: "s1" } as School, notifications: [notice], roleLabels: {} as Record<AppUser["role"], string>, onOpenClassVisit,
}));

describe("cloche : fiche de visite reçue", () => {
  it("l'enseignant voit le message, « Non lu », avec le bouton qui ouvre la fiche", () => {
    const html = render(person("u1", "teacher"), vi.fn());
    expect(html).toContain("Nouvelle fiche de visite");
    expect(html).toContain("Non lu");
    expect(html).toContain("Ouvrir la fiche de visite");
    expect(html).toContain("cursor-pointer");
  });
  it("aucun bouton pour un autre rôle ou sans écran pour l'ouvrir", () => {
    expect(render(person("u1", "parent"), vi.fn())).not.toContain("Ouvrir la fiche de visite");
    expect(render(person("u1", "teacher"))).not.toContain("Ouvrir la fiche de visite");
  });
  it("la cloche d'un autre enseignant, de l'Administrateur ou du Caissier n'affiche pas ce message", () => {
    expect(mergeRealtimeNotifications(person("u1", "teacher"), [], [[notice]])).toHaveLength(1);
    for (const role of ["teacher", "school_admin", "cashier", "secretary"] as const) expect(mergeRealtimeNotifications(person("u2", role), [], [[notice]])).toHaveLength(0);
  });
});

import { Component, type ReactNode } from "react";
import type { FeeType, SchoolYear } from "../../types";
import type { SupportDecision } from "../../services/socialSupport";
import { formatCurrencyMoney } from "../../utils/currency";
import { supportNatureLabel, supportReasonLabel, supportResponsibleLabel, type SupportPerson } from "./socialSupportRows";

/**
 * 01/12/2026 (correction 1.52.1) : « Voir le détail » et « Anciennes valeurs » de l'Historique des Cas sociaux.
 * Le serveur enregistre l'instantané « après » d'une création ou d'une modification AVANT d'y ajouter la date de
 * fin (validUntil), la version et la date de mise à jour : ces champs manquent dans toutes ces lignes, anciennes
 * comme nouvelles. L'écran lisait validUntil.slice(...) sans garde : erreur, puis page blanche.
 * Ici, chaque champ est lu prudemment ; un champ manquant devient un texte clair. Affichage seulement :
 * aucune donnée, aucun montant n'est écrit ni recalculé.
 */

export const SUPPORT_DETAIL_UNREADABLE = "Le détail de cette ligne ancienne ne peut pas être affiché. Les montants et l’historique enregistrés ne sont pas modifiés.";

type Ctx = {
  schools: { id: string; name?: string }[];
  years: Pick<SchoolYear, "id" | "name" | "status">[];
  feeTypes: Pick<FeeType, "id" | "name">[];
  people: SupportPerson[] | null;
  /** Devise de la décision actuelle, si l'instantané n'en a pas. */
  fallbackCurrency?: unknown;
  now?: number;
};

export type SupportDetailView =
  | { readable: true; title: string; place: string; reasonNature: string; responsible: string; status: string; observation: string; fees: string[] }
  | { readable: false; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * Statut d'une décision (ou d'un instantané d'historique). Sans date de fin enregistrée, seule l'année archivée
 * ou le statut enregistré comptent : plus d'erreur.
 */
export function supportStatusLabel(
  decision: Partial<Pick<SupportDecision, "status" | "schoolYearId" | "validUntil">>,
  years: Pick<SchoolYear, "id" | "status">[],
  now = Date.now(),
) {
  if (decision.status === "cancelled") return "Annulée";
  if (decision.status === "expired") return "Expirée";
  if (years.find((y) => y.id === decision.schoolYearId)?.status === "archived") return "Expirée";
  const end = typeof decision.validUntil === "string" ? Date.parse(`${decision.validUntil.slice(0, 10)}T23:59:59Z`) : NaN;
  return Number.isFinite(end) && end < now ? "Expirée" : "Active";
}

export function supportHistoryDetailView(snapshot: unknown, ctx: Ctx): SupportDetailView {
  if (!isRecord(snapshot)) return { readable: false, message: SUPPORT_DETAIL_UNREADABLE };
  const d = snapshot as Partial<SupportDecision> & Record<string, unknown>;
  const currencyOf = (value: unknown) => (value === "USD" || value === "CDF" ? value : null);
  const currency = currencyOf(d.currency) ?? currencyOf(ctx.fallbackCurrency);
  const lines = isRecord(d.lines) ? Object.entries(d.lines) : [];
  const fees = lines.map(([id, raw]) => {
    const line = isRecord(raw) ? raw : {};
    const name = ctx.feeTypes.find((fee) => fee.id === id)?.name || text(line.feeName) || "Frais historique";
    const minor = line.reductionMinor;
    const amount = typeof minor === "number" && Number.isFinite(minor)
      ? currency ? formatCurrencyMoney(minor / 100, currency) : `${(minor / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} (devise non renseignée)`
      : "montant non renseigné";
    return `${name} : réduction ${amount}`;
  });
  const safeReason = { reason: text(d.reason), otherReasonText: d.otherReasonText };
  return {
    readable: true,
    title: `${text(d.studentName) || "Élève non renseigné"} — ${text(d.className) || "Classe non renseignée"}`,
    place: `${ctx.schools.find((item) => item.id === d.schoolId)?.name || "Établissement non renseigné"} · ${ctx.years.find((item) => item.id === d.schoolYearId)?.name || "Année non renseignée"}`,
    reasonNature: `${supportReasonLabel(safeReason)} · ${supportNatureLabel({ nature: text(d.nature), lines: isRecord(d.lines) ? (d.lines as SupportDecision["lines"]) : {} })}`,
    responsible: supportResponsibleLabel({ reason: text(d.reason), personnelId: typeof d.personnelId === "string" ? d.personnelId : null, className: text(d.className) }, ctx.people),
    status: supportStatusLabel({ status: d.status, schoolYearId: d.schoolYearId, validUntil: typeof d.validUntil === "string" ? d.validUntil : undefined }, ctx.years, ctx.now),
    observation: text(d.observation),
    fees: fees.length ? fees : ["Aucun frais enregistré dans cette ligne."],
  };
}

/** Protection locale : une erreur dans le détail n'efface jamais tout l'écran, elle affiche un message clair. */
export class SupportDetailGuard extends Component<{ children: ReactNode; onClose: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("Détail de l’historique des Cas sociaux illisible", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="rounded border p-4" role="alert" data-testid="support-history-detail">
        <p>{SUPPORT_DETAIL_UNREADABLE}</p>
        <button className="secondary-button" onClick={this.props.onClose}>Fermer les détails</button>
      </section>
    );
  }
}

export function SupportHistoryDetail({ snapshot, ctx, onClose }: { snapshot: unknown; ctx: Ctx; onClose: () => void }) {
  const view = supportHistoryDetailView(snapshot, ctx);
  return (
    <section className="rounded border p-4" data-testid="support-history-detail">
      {view.readable ? (
        <>
          <h3 className="font-bold">{view.title}</h3>
          <p>{view.place}</p>
          <p>{view.reasonNature}</p>
          <p>Responsable : {view.responsible}</p>
          <p>{view.status}</p>
          {view.observation && <p className="whitespace-pre-wrap">{view.observation}</p>}
          {view.fees.map((line, index) => <p key={index}>{line}</p>)}
        </>
      ) : (
        <p role="alert">{view.message}</p>
      )}
      <button className="secondary-button" onClick={onClose}>
        Fermer les détails
      </button>
    </section>
  );
}

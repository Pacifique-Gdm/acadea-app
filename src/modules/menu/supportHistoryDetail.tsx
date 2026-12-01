import { Component, type ReactNode } from "react";
import { SUPPORT_DETAIL_UNREADABLE, supportHistoryDetailView, type SupportDetailCtx } from "./supportHistoryDetailView";

// 01/12/2026 (correction 1.52.1) : détail d'une ligne de l'Historique des Cas sociaux (lecture dans supportHistoryDetailView.ts).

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

export function SupportHistoryDetail({ snapshot, ctx, onClose }: { snapshot: unknown; ctx: SupportDetailCtx; onClose: () => void }) {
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

import { Component, type ReactNode } from "react";
import { SUPPORT_DETAIL_UNREADABLE, supportHistoryDetailView, type SupportDetailCtx } from "./supportHistoryDetailView";
import { Notice } from "../../components/ui/Notice";

// 01/12/2026 (correction 1.52.1) : détail d'une ligne de l'Historique des Cas sociaux (lecture dans supportHistoryDetailView.ts).
// 01/12/2026 (maquette validée par Pacifique) : le détail s'ouvre dans un drawer superposé ; la croix du drawer
// (ou Échap) le ferme. Plus de bouton « Fermer les détails » : c'était un doublon de la croix.

/** Titre et libellé de la croix du drawer de détail. */
export const SUPPORT_DETAIL_TITLE = "Détail de l’historique";
export const SUPPORT_BEFORE_TITLE = "Anciennes valeurs";
export const SUPPORT_DETAIL_CLOSE_LABEL = "Fermer le détail de l’historique";

const detailClassName = "grid min-w-0 gap-2 break-words text-sm";

/** Protection locale : une erreur dans le détail n'efface jamais tout l'écran, elle affiche un message clair. */
export class SupportDetailGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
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
      <section className={detailClassName} role="alert" data-testid="support-history-detail">
        <p>{SUPPORT_DETAIL_UNREADABLE}</p>
      </section>
    );
  }
}

export function SupportHistoryDetail({ snapshot, ctx }: { snapshot: unknown; ctx: SupportDetailCtx }) {
  const view = supportHistoryDetailView(snapshot, ctx);
  return (
    <section className={detailClassName} data-testid="support-history-detail">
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
        <Notice tone="error" role="alert">{view.message}</Notice>
      )}
    </section>
  );
}

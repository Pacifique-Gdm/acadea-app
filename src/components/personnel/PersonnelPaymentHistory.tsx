import { useEffect, useState } from "react";
import { AdminDrawer, LoadingSkeleton } from "../ui";
import { listPersonnelPayments } from "../../services/personnelPayroll";
import { printPersonnelPaymentPdf } from "../../utils/personnelPayrollPdf";
import { formatCurrencyMoney } from "../../utils/currency";
import { historyDay } from "../../utils/auditLabels";
import type { PersonnelPayment, School } from "../../types";
import { ErrorNotice } from "../ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";

export function PersonnelPaymentHistory({ beneficiaryId, school, onClose }: { beneficiaryId: string; school: School; onClose: () => void }) {
  const [payments, setPayments] = useState<PersonnelPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const errorRetry = useLoadRetry(Boolean(error), () => setError(""));
  useEffect(() => {
    let active = true;
    void listPersonnelPayments(beneficiaryId).then((items) => { if (active) { setPayments(items); setError(""); } }).catch((cause) => { if (active) setError(loadErrorMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [beneficiaryId, errorRetry.token]);
  return <AdminDrawer title="Paiements du personnel" closeLabel="Fermer l'historique de paie" onClose={onClose}>
    {loading && <LoadingSkeleton label="Chargement des paiements du personnel…" shape="rows" />}
    <ErrorNotice error={error} onRetry={errorRetry.retry} load="Les paiements du personnel n'ont pas pu être chargés" />
    {!loading && !error && payments.length === 0 && <p>Aucun paiement personnel enregistré.</p>}
    <div className="grid gap-2">{payments.map((payment) => <article key={payment.id} className="grid gap-2 rounded border border-slate-200 p-3 text-sm">
      <strong>{payment.kind === "advance" ? "Avance sur salaire" : payment.kind === "salary" ? "Salaire" : "Prime"} {payment.kind === "advance" ? "" : `${String(payment.periodMonth).padStart(2, "0")}/${payment.periodYear}`}</strong>
      <span>Payé le {historyDay(payment.paidAt)} · {payment.reference} · Net : {formatCurrencyMoney(payment.netPaid, payment.currency)}</span>
      <button type="button" className="secondary-button justify-center" onClick={() => void printPersonnelPaymentPdf(payment, school)}>{payment.kind === "advance" ? "Télécharger le justificatif" : "Télécharger le bulletin"}</button>
    </article>)}</div>
  </AdminDrawer>;
}

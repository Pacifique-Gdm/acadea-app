import { X } from "lucide-react";
import { closeButtonClass } from "../../components/ui/closeButton";
import { ReportsModule } from "./ReportsModule";
import type { Expense, FeeType, ParentProfile, Payment, School, SchoolYear, Student } from "../../types";
import { usePhoneBack } from "../../components/ui/phoneBack";

type FinancialReportYearData = {
  students: Student[];
  parents: ParentProfile[];
  feeTypes: FeeType[];
  payments: Payment[];
  expenses: Expense[];
};

type FinancialReportPageProps = {
  yearData: FinancialReportYearData;
  school: School;
  year: SchoolYear;
  onBack: () => void;
  refreshing?: boolean;
  refreshError?: string;
};

export function FinancialReportPage({ yearData, school, year, onBack, refreshing, refreshError }: FinancialReportPageProps) {
  usePhoneBack(true, onBack, "fiche");
  return (
    <section className="grid min-w-0 gap-4">
      <div className="mb-4 min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={onBack} className={`order-last shrink-0 ${closeButtonClass}`} aria-label="Retour au menu" title="Retour au menu" type="button">
            <X className="h-4 w-4" />
          </button>
          <h1 className="min-w-0 flex-1 break-words text-2xl font-bold text-ink">Rapport financier</h1>
        </div>
        <p className="mt-1 break-words text-sm text-slate-500">Rapports financiers dédiés à l'année scolaire sélectionnée.</p>
      </div>
      <ReportsModule yearData={yearData} school={school} year={year} refreshing={refreshing} refreshError={refreshError} />
    </section>
  );
}

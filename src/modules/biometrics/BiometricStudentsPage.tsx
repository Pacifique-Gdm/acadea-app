import { useDrawerLevel } from "../../components/ui/drawerLevel";
import { ReliefTable } from "../dashboard/AccueilRelief";
import { useMemo, useState } from "react";
import { Ban, FileText, Fingerprint, Radio, RefreshCw } from "lucide-react";
import { ActionSnackbar, AdminDrawer, FormPanel, SectionTitle, LoadingSkeleton } from "../../components/ui";
import { cardStatusLabels, fingerprintStatusLabels, formatBiometricDate, hasAssignedCard, hasEnrolledFingerprint, maskCardUid, resolveStudentBiometric, SHOW_CARD_UID } from "../../utils/biometrics";
import { studentClassLabel } from "../../utils/studentClassLabel";
import { useSchoolClasses } from "../../hooks/useSchoolClasses";
import type { School, Student } from "../../types";
import { Notice } from "../../components/ui/Notice";
import { Matricule } from "../../components/ui/Matricule";
import { ButtonBar } from "../../components/ui/ButtonBar";

type BiometricMode = "fingerprints" | "cards";

export function BiometricStudentsPage({ mode, school, schoolYearId, students, loading, error, onBack }: { mode: BiometricMode; school: School; schoolYearId: string; students: Student[]; loading: boolean; error: string; onBack: () => void }) {
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [message, setMessage] = useState("");
  const schoolClasses = useSchoolClasses(school.id, schoolYearId);
  const isFingerprintMode = mode === "fingerprints";
  useDrawerLevel({ back: onBack });
  const visibleStudents = useMemo(
    () => students.filter((student) => isFingerprintMode ? hasEnrolledFingerprint(student) : hasAssignedCard(student)),
    [isFingerprintMode, students],
  );
  const selectedStudent = visibleStudents.find((student) => student.id === selectedStudentId);
  const unavailable = () => setMessage("Bientôt disponible : l’empreinte et la carte s’enregistrent sur le terminal de l’école.");

  return (
    <section className="grid min-w-0 gap-4">
      <SectionTitle
        title={isFingerprintMode ? "Empreintes" : "Cartes"}
        subtitle={isFingerprintMode ? "Élèves disposant d’une empreinte enregistrée." : "Élèves disposant d’une carte associée."}
      />
      {loading && <LoadingSkeleton label="Chargement des données biométriques…" shape="rows" />}
      {error && <Notice tone="error">{error}</Notice>}
      {!loading && !error && visibleStudents.length === 0 && (
        <FormPanel title={isFingerprintMode ? "Aucune empreinte enregistrée" : "Aucune carte associée"}>
          <p className="text-sm text-slate-500">Aucun élève ne correspond encore à cette catégorie.</p>
        </FormPanel>
      )}
      {!loading && !error && visibleStudents.length > 0 && (
        <ReliefTable simple><div className="max-w-full overflow-x-auto rounded border border-slate-200 bg-white">
          <table className={`${isFingerprintMode ? "min-w-[720px]" : "min-w-[840px]"} w-full text-left text-sm`}>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-3">Nom</th>
                <th className="px-3 py-3">Prénom</th>
                <th className="px-3 py-3">Classe</th>
                {!isFingerprintMode && SHOW_CARD_UID && <th className="px-3 py-3">UID</th>}
                <th className="px-3 py-3">Statut</th>
                <th className="px-3 py-3">Dernière mise à jour</th>
              </tr>
            </thead>
            <tbody>
              {visibleStudents.map((student) => {
                const biometric = resolveStudentBiometric(student);
                return (
                  <tr key={student.id} className="cursor-pointer border-t border-slate-100 transition hover:bg-slate-50" onClick={() => setSelectedStudentId(student.id)}>
                    <td className="px-3 py-3 font-semibold text-ink">{student.nom} {student.postnom}</td>
                    <td className="px-3 py-3">{student.prenom}</td>
                    <td className="px-3 py-3">{studentClassLabel(student, school, schoolClasses)}</td>
                    {!isFingerprintMode && SHOW_CARD_UID && <td className="px-3 py-3 font-mono" title="UID masqué">{maskCardUid(biometric.cardUid)}</td>}
                    <td className="px-3 py-3">{isFingerprintMode ? fingerprintStatusLabels[biometric.fingerprintStatus] : cardStatusLabels[biometric.cardStatus]}</td>
                    <td className="px-3 py-3">{formatBiometricDate(isFingerprintMode ? biometric.fingerprintUpdatedAt : biometric.cardUpdatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div></ReliefTable>
      )}
      {selectedStudent && (
        <AdminDrawer title={`${selectedStudent.nom} ${selectedStudent.postnom} ${selectedStudent.prenom}`} onClose={() => { setHistoryOpen(false); setSelectedStudentId(null); }} closeLabel="Fermer le détail biométrique">
          <div className="grid min-w-0 gap-4">
            <FormPanel title="Élève">
              <p className="font-semibold text-ink"><Matricule value={selectedStudent.matricule} /></p>
              <p className="text-sm text-slate-500">{studentClassLabel(selectedStudent, school, schoolClasses)}</p>
            </FormPanel>
            <ButtonBar className="grid gap-2" data-drawer-line>
              <button type="button" onClick={unavailable} className="secondary-button justify-center" data-line="button-wide">{isFingerprintMode ? <Fingerprint className="h-4 w-4" /> : <Radio className="h-4 w-4" />} {isFingerprintMode ? "Ajouter une empreinte" : "Associer une carte"}</button>
              <button type="button" onClick={unavailable} className="secondary-button justify-center" data-line="button-wide"><RefreshCw className="h-4 w-4" /> {isFingerprintMode ? "Remplacer l’empreinte" : "Remplacer la carte"}</button>
              <button type="button" onClick={unavailable} className="secondary-button justify-center" data-line="button-wide"><Ban className="h-4 w-4" /> {isFingerprintMode ? "Désactiver l’empreinte" : "Désactiver la carte"}</button>
              <button type="button" onClick={() => setHistoryOpen(true)} className="secondary-button justify-center" data-line="button-wide"><FileText className="h-4 w-4" /> {isFingerprintMode ? "Historique des empreintes" : "Historique des cartes"}</button>
            </ButtonBar>
          </div>
        </AdminDrawer>
      )}
      {historyOpen && selectedStudent && (
        <AdminDrawer title={isFingerprintMode ? "Historique des empreintes" : "Historique des cartes"} onClose={() => setHistoryOpen(false)} closeLabel="Fermer l’historique">
          <div className="grid min-w-0 gap-4">
            <ReliefTable simple><div className="max-w-full overflow-x-auto rounded border border-slate-200 bg-white">
              <table className="min-w-[620px] w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-3">Date</th>{!isFingerprintMode && SHOW_CARD_UID && <th className="px-3 py-3">UID</th>}<th className="px-3 py-3">Action</th><th className="px-3 py-3">Utilisateur</th><th className="px-3 py-3">Terminal</th></tr></thead>
                <tbody><tr className="border-t border-slate-100"><td colSpan={isFingerprintMode || !SHOW_CARD_UID ? 4 : 5} className="px-3 py-8 text-center text-slate-500">Aucun historique disponible.</td></tr></tbody>
              </table>
            </div></ReliefTable>
          </div>
        </AdminDrawer>
      )}
      <ActionSnackbar message={message} onClose={() => setMessage("")} />
    </section>
  );
}

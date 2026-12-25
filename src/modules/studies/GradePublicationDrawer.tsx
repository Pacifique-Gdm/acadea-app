import { countLabel } from "../../utils/plural";
import { useEffect, useState } from "react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import type { School, SchoolYear } from "../../types";
import { formatMoneyInput, parseMoneyInput } from "../../utils/currency";
import { alreadyDoneText, dateHourText } from "../../utils/schoolTime.js";
import { toMoneyMinor } from "../../utils/money";
import { userFacingError } from "../../utils/userFacingError";
import { ConsolidatedGradesView } from "../teacher/ConsolidatedGradesView";
import { editableGradingSlots, gradingSlotLabels, type EditableGradingSlot } from "../teacher/teacherGrading";
import { loadDirectorConsolidatedReport, GradeRequestError, loadGradePublicationOptions, publishGrades, withdrawGradePublication, type PublicationComparison } from "../teacher/gradePublicationService";
import type { ConsolidatedClassReport } from "../teacher/consolidatedGrades";
import { GradePublicationClasses, TitularChoice, type PublicationPlace } from "./GradePublicationClasses";
import { GradeNotice, GradeValidationContent } from "./GradeValidationContent";
import type { StudyClass, StudySubject } from "./studyTypes";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { LoadingSkeleton } from "../../components/ui";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

type Options = Awaited<ReturnType<typeof loadGradePublicationOptions>>;
type Screen = "classes" | "report" | "options" | "titular" | "validation";
const screenTitles: Record<Screen, string> = { classes: "Publication des cotes", report: "Fiche consolidée", options: "Option de publication", titular: "Titulaire de la classe", validation: "Validation des cotes" };
type Published = { publicationId: string; publishedCount: number; notificationCount: number };
const choiceValue = (id: string, operator: PublicationComparison) => JSON.stringify([id, operator]);

export function GradePublicationDrawer({ school, year, classes, subjects, onClose }: { school: School; year: SchoolYear; classes: StudyClass[]; subjects: StudySubject[]; onClose: () => void }) {
  const [screen, setScreen] = useState<Screen>("classes");
  const [classId, setClassId] = useState("");
  const [options, setOptions] = useState<Options>();
  /** Relit les publications après « une autre personne a déjà publié ». */
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [report, setReport] = useState<ConsolidatedClassReport>();
  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [published, setPublished] = useState<Published>();
  const [withdrawText, setWithdrawText] = useState("");
  const [place, setPlace] = useState<PublicationPlace>({ slot: "period_1" });
  const slot = place.slot;
  /** Publication d'une autre personne pour laquelle « Continuer » a été choisi. */
  const [acceptedPublicationId, setAcceptedPublicationId] = useState("");
  const [percentageOperator, setPercentageOperator] = useState<"" | PublicationComparison>("");
  const [percentageValue, setPercentageValue] = useState("");
  const [feeChoice, setFeeChoice] = useState("");
  const [amount, setAmount] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const selectedClass = classes.find((item) => item.id === classId);
  const currentPublication = options?.publications?.[slot];
  const alreadyPublished = currentPublication && currentPublication.own === false && currentPublication.publicationId !== acceptedPublicationId ? currentPublication : undefined;
  const validation = options?.validations?.[slot];
  const slotHistory = options?.history?.filter((item) => item.slot === slot) ?? [];

  useEffect(() => {
    if (screen !== "options" || !classId) return;
    let active = true;
    setOptions(undefined);
    loadGradePublicationOptions(school.id, year.id, classId).then((value) => { if (active) setOptions(value); })
      .catch((cause: unknown) => { if (active) setErrorLoad(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [school.id, year.id, classId, screen, optionsAttempt, errorLoadRetry.token]);

  function changeCriteria() { setPublished(undefined); setRequestId(crypto.randomUUID()); setError(""); }
  async function showReport(nextClassId: string) {
    setClassId(nextClassId); setScreen("report"); setReport(undefined); setError(""); setLoading(true);
    try { setReport((await loadDirectorConsolidatedReport(school.id, year.id, nextClassId)).report); }
    catch (cause) { setError(loadErrorMessage(cause)); }
    finally { setLoading(false); }
  }
  function openOptions(nextClassId: string) {
    setClassId(nextClassId); setScreen("options"); setOptions(undefined); setError(""); setPublished(undefined); setRequestId(crypto.randomUUID());
    setAcceptedPublicationId(""); setPercentageOperator(""); setPercentageValue(""); setFeeChoice(""); setAmount("");
  }
  async function submit() {
    if (publishing || !selectedClass || !options || year.status !== "active") return;
    let percentage: { operator: PublicationComparison; value: number } | undefined;
    let fee: { feeTypeId: string; operator: PublicationComparison; amountMinor: number } | undefined;
    if (percentageOperator) {
      if (!percentageValue.trim() || !Number.isFinite(Number(percentageValue)) || Number(percentageValue) < 0 || Number(percentageValue) > 100) {
        setError("Saisissez un pourcentage compris entre 0 et 100."); return;
      }
      percentage = { operator: percentageOperator, value: Number(percentageValue) };
    }
    if (feeChoice) {
      const [feeTypeId, operator] = JSON.parse(feeChoice) as [string, PublicationComparison];
      if (!options.feeTypes.some((item) => item.id === feeTypeId)) { setError("Ce type de frais n'est plus applicable à la classe sélectionnée."); return; }
      const normalized = parseMoneyInput(amount);
      if (!normalized || !/^\d+(?:\.\d{1,2})?$/.test(normalized)) { setError("Saisissez un montant valide, avec deux décimales au maximum."); return; }
      let amountMinor: number;
      try { amountMinor = toMoneyMinor(Number(normalized)); }
      catch { setError("Montant trop élevé ou précision invalide."); return; }
      fee = { feeTypeId, operator, amountMinor };
    }
    setPublishing(true); setError("");
    try {
      // Le serveur refuse si une autre personne a publié depuis cet affichage : l'écran montre alors « Déjà publié par… ».
      const result = await publishGrades({ schoolId: school.id, schoolYearId: year.id, classId, slot, requestId, expectedPublicationId: currentPublication?.publicationId ?? null, ...(currentPublication?.own === false ? { republish: true } : {}), ...(percentage ? { percentage } : {}), ...(fee ? { fee } : {}) });
      setPublished(result);
      setOptions((current) => current ? { ...current, publications: { ...current.publications, [slot]: { publicationId: result.publicationId, publishedAt: new Date().toISOString(), own: true } } } : current);
    } catch (cause) {
      if (cause instanceof GradeRequestError && cause.reason === "already-published") { setRequestId(crypto.randomUUID()); setOptionsAttempt((attempt) => attempt + 1); }
      else setError(userFacingError(cause, "Publication impossible. Réessayez sans modifier les critères."));
    }
    finally { setPublishing(false); }
  }
  async function withdraw() {
    if (!published || withdrawText !== "RETIRER CETTE PUBLICATION" || publishing) return;
    setPublishing(true); setError("");
    try {
      await withdrawGradePublication(school.id, year.id, published.publicationId);
      setPublished(undefined); setWithdrawText(""); setRequestId(crypto.randomUUID());
    } catch (cause) { setError(userFacingError(cause, "Retrait impossible.")); }
    finally { setPublishing(false); }
  }

  return <AdminDrawer width={screen === "report" ? "wide" : "default"} title={screenTitles[screen]} closeLabel={screen === "classes" ? "Revenir au Menu" : "Revenir aux classes"} onClose={() => { if (screen === "classes") onClose(); else { setScreen("classes"); setError(""); } }}>
    <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les choix de publication n'ont pas pu être chargés" /><ErrorNotice error={error} load={screen === "report" && !loading && !report ? "La fiche n'a pas pu être chargée" : undefined} />
    {screen === "classes" && <GradePublicationClasses school={school} year={year} classes={classes} subjects={subjects} place={place} onPlace={setPlace} onReport={(id) => void showReport(id)} onPublish={openOptions} onTitular={(id) => { setClassId(id); setError(""); setScreen("titular"); }} onValidate={(id) => { setClassId(id); setError(""); setScreen("validation"); }} />}
    {screen === "validation" && selectedClass && <GradeValidationContent school={school} year={year} direction={selectedClass} initialSlot={slot} />}
    {screen === "titular" && selectedClass && <TitularChoice school={school} year={year} schoolClass={selectedClass} onCancel={() => setScreen("classes")} onDone={() => setScreen("classes")} />}
    {screen === "report" && (loading ? <LoadingSkeleton label="Chargement du relevé des cotes…" shape="rows" /> : report ? <ConsolidatedGradesView report={report} school={school} year={year} className={selectedClass?.name ?? "Classe"} /> : !error ? <p>Aucune fiche disponible.</p> : null)}
    {screen === "options" && <div className="grid gap-4">
      <p className="font-bold">{selectedClass?.name ?? "Classe"} · <span className="whitespace-nowrap">{year.name}</span></p>
      <label className="grid gap-1 text-sm font-semibold">Période<select className="input" value={slot} onChange={(event) => { setPlace({ ...place, slot: event.target.value as EditableGradingSlot }); changeCriteria(); }}>{editableGradingSlots.map((item) => <option key={item} value={item}>{gradingSlotLabels[item]}</option>)}</select></label>
      {!options && !errorLoad && <LoadingSkeleton label="Chargement des classes…" shape="rows" />}
      {alreadyPublished ? <section role="status" className="grid gap-3 rounded border border-amber-400 bg-white p-4 text-sm" data-already-published="true">
        <p className="font-bold">{alreadyDoneText("publié", { name: alreadyPublished.publishedByName, functionLabel: alreadyPublished.publishedByFunction, at: alreadyPublished.publishedAt, timeZone: school.timeZone })}</p>
        <p>Si vous continuez, les cotes sont publiées à nouveau. Les deux publications restent dans l'historique.</p>
        <ButtonBar className="button-pair"><button type="button" className="secondary-button" onClick={() => setScreen("classes")}>Arrêter</button><button type="button" className="primary-button" onClick={() => setAcceptedPublicationId(alreadyPublished.publicationId)}>Continuer</button></ButtonBar>
      </section> : <>
      {options && (validation?.validated && validation.withoutTitular ? <GradeNotice tone="success" title="Cotes validées.">{`Validé sans titulaire, par ${validation.validatedByName ?? "la Direction des études"}, ${dateHourText(validation.validatedAt, school.timeZone)}.`}</GradeNotice>
        : options.titular === null ? <GradeNotice tone="warning" title={validation?.stale ? "Des cotes ont changé depuis la validation." : "Cette classe n'a pas de titulaire."}>Validez d'abord les cotes de cette période, ou désignez un titulaire.</GradeNotice>
        : validation?.validated ? <GradeNotice tone="success" title="Cotes validées.">{`Validé par ${validation.validatedByName ?? options.titular?.name ?? "le titulaire"}, titulaire, ${dateHourText(validation.validatedAt, school.timeZone)}.`}</GradeNotice>
        : <GradeNotice tone="warning" title={validation?.stale ? "Des cotes ont changé depuis la validation du titulaire." : "Le titulaire n'a pas encore validé ces cotes."}>La publication est possible après sa validation.</GradeNotice>)}
      {slotHistory.length > 0 && <section className="rounded border border-slate-200 bg-white p-3 text-xs text-slate-600"><h3 className="font-bold">Publications de cette période</h3><ul className="mt-1 grid gap-1">{slotHistory.map((item) => <li key={item.publicationId}>{item.publishedByName ? `${item.publishedByName}${item.publishedByFunction ? `, ${item.publishedByFunction}` : ""}, ` : ""}{dateHourText(item.publishedAt, school.timeZone)}{item.withdrawn ? " (retirée)" : ""}</li>)}</ul></section>}
      <fieldset className="grid gap-1"><legend className="text-sm font-semibold">Pourcentage</legend><div className="grid grid-cols-2 gap-2"><select className="input min-w-0" aria-label="Comparaison du pourcentage" value={percentageOperator} onChange={(event) => { setPercentageOperator(event.target.value as "" | PublicationComparison); changeCriteria(); }}><option value="">Aucun critère</option><option value="gte">Pourcentage ≥</option><option value="lt">Pourcentage &lt;</option></select><input className="input min-w-0" type="number" min="0" max="100" step="any" aria-label="Valeur du pourcentage" value={percentageValue} disabled={!percentageOperator} onChange={(event) => { setPercentageValue(event.target.value); changeCriteria(); }} /></div></fieldset>
      <fieldset className="grid gap-1"><legend className="text-sm font-semibold">Type de frais</legend><div className="grid grid-cols-2 gap-2"><select className="input min-w-0" aria-label="Type de frais et comparaison" value={feeChoice} onChange={(event) => { setFeeChoice(event.target.value); changeCriteria(); }}><option value="">Aucun critère</option>{options?.feeTypes.flatMap((item) => ([<option key={`${item.id}-gte`} value={choiceValue(item.id, "gte")}>{item.name} ≥</option>, <option key={`${item.id}-lt`} value={choiceValue(item.id, "lt")}>{item.name} &lt;</option>]))}</select><div className="relative min-w-0"><input className="input w-full pr-14" inputMode="decimal" aria-label="Montant payé" value={amount} disabled={!feeChoice} onChange={(event) => { setAmount(formatMoneyInput(event.target.value)); changeCriteria(); }} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">{options?.currency === "CDF" ? "CDF" : "USD"}</span></div></div></fieldset>
      {options && options.feeTypes.length === 0 && <Notice tone="info" role="status">Aucun type de frais applicable à cette classe n'est configuré.</Notice>}
      {published && <section role="status" className="rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800"><p>Publication confirmée : {countLabel(published.publishedCount, "élève")}, {countLabel(published.notificationCount, "notification")}.</p><label className="mt-3 grid gap-1">Pour retirer cette publication, saisissez RETIRER CETTE PUBLICATION<input className="input" value={withdrawText} onChange={(event) => setWithdrawText(event.target.value)} /></label><button className="secondary-button mt-2 w-full justify-center" type="button" disabled={publishing || withdrawText !== "RETIRER CETTE PUBLICATION"} onClick={() => void withdraw()}>Retirer cette publication</button></section>}
      <button type="button" className="primary-button w-full justify-center" disabled={publishing || !options || year.status !== "active" || !validation?.validated} onClick={() => void submit()}><ButtonLoading busy={publishing} label="Publication des cotes…" shortLabel="Publication…">{"Publier"}</ButtonLoading></button>
      {year.status !== "active" && <Notice tone="wait">Année archivée : consultation uniquement.</Notice>}
      </>}
    </div>}
  </AdminDrawer>;
}

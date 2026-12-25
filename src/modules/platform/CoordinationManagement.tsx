import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Check, ChevronRight, X } from "lucide-react";
import { collection, doc, getDoc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { addCoordinationSchool, removeCoordinationSchool } from "../../services/coordinationService";
import type { AppUser, Coordination, CoordinationSchool, School } from "../../types";
import { CoordinationAdminActions } from "./CoordinationAdminActions";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { formatDateAtHour } from "../../utils/roleLabels";
import { schoolChoiceLabel } from "../../utils/schoolChoiceLabel";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading, LoadingSkeleton } from "../../components/ui";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ButtonBar } from "../../components/ui/ButtonBar";

const ADD_CONFIRMATION = "AJOUTER CETTE ÉCOLE";
const REMOVE_CONFIRMATION = "RETIRER CETTE ÉCOLE";
type Props = { schools: School[]; coordinations: Coordination[]; coordinationsLoaded?: boolean; coordinationError?: string; onSchoolUpdated: (school: School) => void };

const coordinationStatusLabel = (status: Coordination["status"]) => status === "active" ? "Active" : status === "archived" ? "Archivée" : "Inactive";

function dateLabel(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatDateAtHour(date) : "—";
}

export function CoordinationManagement({ schools, coordinations, coordinationError = "", coordinationsLoaded = true, onSchoolUpdated }: Props) {
  const [relations, setRelations] = useState<CoordinationSchool[]>([]);
  const [coordinators, setCoordinators] = useState<AppUser[]>([]);
  // 18/12/2026 (chargement officiel partout) : « Aucun… » seulement une fois la liste reçue.
  const [coordinatorsLoaded, setCoordinatorsLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [pendingRelation, setPendingRelation] = useState<{ action: "add" | "remove"; school: Pick<School, "id" | "name"> } | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [message, setMessage] = useState("");
  const confirmationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pendingRelation) return;
    confirmationRef.current?.scrollIntoView({ block: "nearest" });
    confirmationRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [pendingRelation]);

  useEffect(() => {
    if (!pendingRelation || busy) return undefined;
    const onOutsidePointerDown = (event: PointerEvent) => {
      if (confirmationRef.current?.contains(event.target as Node)) return;
      // La croix ✕ du tiroir ferme cette confirmation par le chemin commun (un seul niveau), pas ici.
      if ((event.target as Element | null)?.closest?.("[data-drawer-head]")) return;
      setPendingRelation(null);
      setConfirmation("");
    };
    document.addEventListener("pointerdown", onOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", onOutsidePointerDown);
  }, [pendingRelation, busy]);

  useEffect(() => {
    if (!db) return undefined;
    const stopRelations = onSnapshot(collection(db, "coordinationSchools"), (snapshot) => setRelations(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as CoordinationSchool))), (cause) => setErrorLoad(loadErrorMessage(cause)));
    const stopCoordinators = onSnapshot(query(collection(db, "users"), where("role", "==", "coordination_admin")), (snapshot) => { setCoordinators(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as AppUser))); setCoordinatorsLoaded(true); }, (cause) => setErrorLoad(loadErrorMessage(cause)));
    return () => { stopRelations(); stopCoordinators(); };
  }, [errorLoadRetry.token]);

  const selected = coordinations.find((item) => item.id === selectedId) ?? null;
  const selectedRelations = useMemo(() => relations.filter((item) => item.coordinationId === selectedId), [relations, selectedId]);
  const activeRelations = selectedRelations.filter((item) => item.active);
  const availableSchools = schools.filter((school) => !school.activeCoordinationId && !relations.some((relation) => relation.schoolId === school.id && relation.active));
  const coordinator = selected ? coordinators.find((item) => item.id === selected.principalCoordinatorUserId || item.coordinationId === selected.id) : undefined;
  const schoolName = (schoolId: string) => schools.find((school) => school.id === schoolId)?.name ?? schoolId;

  function requestRelation(action: "add" | "remove", school: Pick<School, "id" | "name">) {
    setPendingRelation({ action, school }); setConfirmation(""); setError("");
  }

  function cancelRelation() {
    setPendingRelation(null);
    setConfirmation("");
  }

  function relationConfirmation() {
    if (!pendingRelation || !selected) return null;
    return <div ref={confirmationRef} className="grid min-w-0 gap-3 rounded border border-amber-200 bg-amber-50 p-3" role="alertdialog" aria-label="Confirmation de périmètre"><BackLevel close={() => { if (!busy) cancelRelation(); }} /><h4 className="font-bold">Confirmer {pendingRelation.action === "add" ? "le rattachement" : "le retrait"}</h4><p className="break-words text-sm">École : <b>{pendingRelation.school.name}</b><br />Coordination : <b>{selected.name}</b></p>{pendingRelation.action === "remove" && <p className="text-sm">L’école ne sera pas supprimée d’Acadéa. Ses données, utilisateurs, élèves, finances et années scolaires sont conservés ; seule la relation avec cette Coordination sera retirée.</p>}{pendingRelation.action === "add" && <p className="text-sm">L’école sera rattachée à cette Coordination selon le workflow de gouvernance existant.</p>}<input className="input min-w-0" aria-label="Texte de confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder={pendingRelation.action === "add" ? ADD_CONFIRMATION : REMOVE_CONFIRMATION} /><ButtonBar className="grid min-w-0 grid-cols-2 gap-2"><button type="button" className="secondary-button min-w-0 justify-center" disabled={busy} onClick={cancelRelation}>Annuler</button><button type="button" className="primary-button min-w-0 justify-center" disabled={busy || confirmation !== (pendingRelation.action === "add" ? ADD_CONFIRMATION : REMOVE_CONFIRMATION)} onClick={() => void confirmRelation()}><ButtonLoading busy={busy} label="Enregistrement du lien avec l'école…" shortLabel="Enregistrement…">{"Confirmer"}</ButtonLoading></button></ButtonBar></div>;
  }

  async function confirmRelation() {
    if (!selected || !pendingRelation) return;
    const expected = pendingRelation.action === "add" ? ADD_CONFIRMATION : REMOVE_CONFIRMATION;
    if (!confirmationMatches(confirmation, expected) || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (pendingRelation.action === "add") await addCoordinationSchool(selected.id, pendingRelation.school.id);
      else await removeCoordinationSchool(selected.id, pendingRelation.school.id);
      if (db) {
        const updatedSchool = await getDoc(doc(db, "schools", pendingRelation.school.id));
        if (updatedSchool.exists()) onSchoolUpdated({ ...updatedSchool.data(), id: updatedSchool.id } as School);
      }
      setPendingRelation(null); setConfirmation(""); setMessage(pendingRelation.action === "add" ? "École rattachée." : "École retirée du périmètre. L’école et ses données sont conservées.");
    } catch (cause) { setError(userFacingError(cause, "Modification impossible.")); }
    finally { setBusy(false); }
  }

  return <section className="grid min-w-0 gap-4">
    {(error || coordinationError) && <Notice tone="error" role="alert">{error || coordinationError}</Notice>}
    {message && <Notice tone="info" role="status">{message}</Notice>}
    <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-blue-100 bg-blue-50 p-4"><div><h2 className="text-lg font-bold">Coordinations</h2><p className="text-sm text-slate-600">Périmètres multi-écoles administrés exclusivement par le Super Administrateur.</p></div></div>
    <div className="grid min-w-0 gap-4"><div className="grid content-start gap-2 rounded border bg-white p-3 shadow-sm">
      {!coordinationsLoaded ? !coordinationError && <LoadingSkeleton label="Chargement des Coordinations…" shape="rows" count={3} /> : coordinations.length === 0 && <p className="p-4 text-sm text-slate-500">Aucune Coordination.</p>}
      {coordinations.map((item) => { const count = relations.filter((relation) => relation.coordinationId === item.id && relation.active).length; return <button key={item.id} type="button" onClick={() => { setSelectedId(item.id); cancelRelation(); }} className="flex min-w-0 items-center justify-between gap-3 rounded border border-slate-200 bg-white p-3 text-left hover:border-blue-400 hover:bg-blue-50"><span className="min-w-0"><strong className="block break-words">{item.name}</strong><span className="text-xs text-slate-500">{coordinationStatusLabel(item.status)} · {count} école{count > 1 ? "s" : ""}</span></span><ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /></button>; })}
    </div></div>
    {selected && <CoordinationAdminActions key={selected.id} coordination={selected} coordinators={coordinators} coordinatorsLoaded={coordinatorsLoaded} onClose={() => { setSelectedId(""); cancelRelation(); }}><div className="grid min-w-0 gap-4">
      <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Les écoles des Coordinations n'ont pas pu être chargées" /><ErrorNotice error={error} />
      {message && <Notice tone="info" role="status">{message}</Notice>}
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3">{selected.logoUrl && <img src={selected.logoUrl} alt={`Logo ${selected.name}`} className="h-12 w-12 rounded object-contain" />}<div><h3 className="text-xl font-bold">{selected.name}</h3><p className="text-sm text-slate-500">{selected.code || "Sans sigle"} · {coordinationStatusLabel(selected.status)}</p></div></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{coordinator?.name || selected.principalCoordinatorUserId || "Coordinateur non chargé"}</span></div>
      <div className="grid gap-2 text-sm" data-coordination-fields><p><b>E-mail :</b> {selected.email || "—"}</p><p><b>Téléphone :</b> {selected.phone || "—"}</p><p><b>Adresse :</b> {selected.address || "—"}</p><p><b>Créée le :</b> {dateLabel(selected.createdAt)}</p></div>
      <div><h4 className="mb-2 font-semibold">Écoles rattachées ({activeRelations.length})</h4><div className="grid gap-2">{selectedRelations.map((relation) => { const school = schools.find((item) => item.id === relation.schoolId); const status = !relation.active ? `Retirée le ${dateLabel(relation.removedAt)}` : school?.status === "suspended" ? "Suspendue" : school?.status === "active" ? "Active" : "État indisponible"; return <div key={relation.id} className="grid min-w-0 gap-2 rounded border border-slate-200 p-2 text-sm"><div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span className="inline-flex min-w-0 flex-wrap items-center gap-2"><Building2 className="h-4 w-4 shrink-0 text-blue-600" /><span className="break-words">{schoolName(relation.schoolId)}</span><span className={`rounded px-2 py-0.5 text-xs ${status === "Active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{status}</span></span>{relation.active && <button type="button" title="Retirer cette école de la coordination" aria-label={`Retirer ${schoolName(relation.schoolId)} de la coordination`} disabled={busy} onClick={() => requestRelation("remove", school ?? { id: relation.schoolId, name: schoolName(relation.schoolId) })} className="inline-flex shrink-0 items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs font-semibold text-red-700"><X className="h-3 w-3" />Retirer</button>}</div>{pendingRelation?.action === "remove" && pendingRelation.school.id === relation.schoolId && relationConfirmation()}</div>; })}</div></div>
      <div><h4 className="mb-2 font-semibold">Ajouter une école</h4><div className="grid gap-2">{availableSchools.map((school) => <div key={school.id} className="grid min-w-0 gap-2"><button type="button" disabled={busy} onClick={() => requestRelation("add", school)} className="inline-flex min-w-0 items-center gap-2 rounded border border-blue-200 px-3 py-2 text-left text-sm text-blue-700"><Check className="h-4 w-4 shrink-0" />{schoolChoiceLabel(school, availableSchools)}</button>{pendingRelation?.action === "add" && pendingRelation.school.id === school.id && relationConfirmation()}</div>)}{availableSchools.length === 0 && <p className="text-sm text-slate-500">Aucune école disponible.</p>}</div></div>
    </div></CoordinationAdminActions>}
  </section>;
}

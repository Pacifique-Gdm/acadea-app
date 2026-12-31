import { useTrackLoading } from "../components/ui/loadFailures";
import { useEffect, useMemo, useRef, useState } from "react";
import { db } from "../firebase";
import type { Student } from "../types";
import { reportClientFailure } from "../services/clientFailureTelemetry";
import { failureKind } from "../services/requestFailure";
import { refreshErrorMessage } from "../utils/refreshErrors";
import { useAutoRetry } from "./useAutoRetry";
import {
  STUDENT_SOURCE_PAGE_SIZE,
  countStudentResults,
  filterStudentFallback,
  studentQueryKey,
  subscribeStudentPage,
  type StudentPageCursor,
  type StudentQueryFilters,
} from "../services/studentPagination";

/** Un seul message à la fois (Pacifique, 30/12/2026) : le chargement, ou un nouvel essai VRAIMENT prévu (useAutoRetry : trois
 * au plus, après 3, 10 puis 30 secondes), ou l'erreur quand plus aucun essai n'est prévu. Jamais deux ensemble. */
export type StudentListPhase = "ready" | "loading" | "retrying" | "error";
export function studentListPhase({ loading, error, retrying }: { loading: boolean; error: string; retrying: boolean }): StudentListPhase {
  if (retrying) return "retrying";
  if (error) return "error";
  return loading ? "loading" : "ready";
}

export function useStudentPage(filters: StudentQueryFilters, fallbackStudents: Student[]) {
  const key = studentQueryKey(filters);
  const cursors = useRef(new Map<number, StudentPageCursor | undefined>([[1, undefined]]));
  const [page, setPage] = useState(1);
  const [remoteStudents, setRemoteStudents] = useState<Student[]>([]);
  const [hasRemoteSnapshot, setHasRemoteSnapshot] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(Boolean(db));
  const [error, setError] = useState("");
  const [manualRetry, setManualRetry] = useState(0);
  // Un essai automatique est programmé ou en cours, pour le nombre d'élèves ou pour la liste.
  const [countRetrying, setCountRetrying] = useState(false);
  const [pageRetrying, setPageRetrying] = useState(false);
  useTrackLoading(loading);
  const fallback = useMemo(() => filterStudentFallback(fallbackStudents, filters), [fallbackStudents, filters]);
  // Une écoute ou un comptage refusé (quota, réseau) est relancé après un délai
  // et au retour du réseau, au lieu de rester bloqué jusqu'au changement d'onglet.
  const countRetry = useAutoRetry();
  const pageRetry = useAutoRetry();
  const { token: countRetryToken, schedule: scheduleCountRetry, succeeded: countSucceeded } = countRetry;
  const { token: pageRetryToken, schedule: schedulePageRetry, succeeded: pageSucceeded } = pageRetry;

  useEffect(() => {
    cursors.current = new Map([[1, undefined]]);
    setHasRemoteSnapshot(false);
    setPage(1);
    setCountRetrying(false);
    setPageRetrying(false);
  }, [filters, key]);

  useEffect(() => {
    if (!db) return;
    let active = true;
    setLoading(true);
    setError("");
    const startedAt = Date.now();
    void countStudentResults(filters).then((count) => { if (active) { countSucceeded(); setCountRetrying(false); setTotal(count); } }).catch((cause) => {
      if (active) {
        const kind = failureKind(cause);
        setCountRetrying(scheduleCountRetry(kind));
        setError(refreshErrorMessage(cause));
        void reportClientFailure("students.count", cause, startedAt);
      }
    });
    return () => { active = false; };
  }, [countRetryToken, countSucceeded, filters, key, manualRetry, scheduleCountRetry]);

  useEffect(() => {
    if (!db) return;
    setLoading(true);
    setError("");
    const startedAt = Date.now();
    const cursor = cursors.current.get(page);
    return subscribeStudentPage(filters, cursor, (items, nextCursor) => {
      setRemoteStudents(items);
      setHasRemoteSnapshot(true);
      if (nextCursor) cursors.current.set(page + 1, nextCursor);
      pageSucceeded();
      setPageRetrying(false);
      setLoading(false);
    }, (cause) => {
      const kind = failureKind(cause);
      setPageRetrying(schedulePageRetry(kind));
      setError(refreshErrorMessage(cause));
      setLoading(false);
      void reportClientFailure("students.page", cause, startedAt);
    });
  }, [filters, key, manualRetry, page, pageRetryToken, pageSucceeded, schedulePageRetry]);

  const students = db && hasRemoteSnapshot ? remoteStudents : fallback.slice((page - 1) * STUDENT_SOURCE_PAGE_SIZE, page * STUDENT_SOURCE_PAGE_SIZE);
  const resultTotal = db && hasRemoteSnapshot ? total : fallback.length;
  const pageCount = Math.max(1, Math.ceil(resultTotal / STUDENT_SOURCE_PAGE_SIZE));
  const previous = () => setPage((current) => Math.max(1, current - 1));
  const next = () => setPage((current) => Math.min(pageCount, current + 1));

  const retry = () => setManualRetry((value) => value + 1);
  const phase = studentListPhase({ loading, error, retrying: countRetrying || pageRetrying });

  return { students, total: resultTotal, page, pageCount, loading: phase === "loading", error, phase, retry, previous, next, setPage };
}

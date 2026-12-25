import { availabilityRequestLabels, type AvailabilityRequestStatus } from "./teacherAvailabilityRequests";

const TONES: Record<AvailabilityRequestStatus, string> = { APPROVED: "bg-green-100 text-green-800", REJECTED: "bg-red-100 text-red-800", PENDING: "bg-amber-100 text-amber-800" };
export function AvailabilityStatusPill({ status }: { status: AvailabilityRequestStatus }) {
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ${TONES[status]}`}>{availabilityRequestLabels[status]}</span>;
}

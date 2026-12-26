export type AttendanceConnection = { connected: boolean; since: string | null };
export declare const NOT_CONNECTED: Readonly<AttendanceConnection>;
export declare const NOT_CONNECTED_MESSAGE: string;
export declare const ABSENCE_STATUSES: readonly string[];
export declare function absenceCountedOn(connection: AttendanceConnection | null | undefined, date: string): boolean;
export declare function shownAttendanceRecord<T extends { status: string; attendanceDate: string }>(record: T | undefined, connection: AttendanceConnection | null | undefined): T | undefined;
export declare function sureTime(passage: { flags?: unknown } | null | undefined): boolean;
export declare function firstSyncOf(db: unknown, terminal: Record<string, unknown>): Promise<string | null>;
export declare function readAttendanceConnection(input: { db: unknown; schoolId: string; timeZone: string }): Promise<AttendanceConnection>;

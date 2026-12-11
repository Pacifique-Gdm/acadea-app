export declare const STOP_CARRY_PHRASE: string;
export declare const CARRY_PHRASE: string;
export declare function feeCarriesArrears(fee: { carryArrears?: boolean } | null | undefined): boolean;
export declare function describeArrearsHistory(entries: Array<{ kind?: string; previous?: boolean; carryArrears?: boolean; actorName?: string; createdAt?: string }> | null | undefined): string[];
export declare function carryArrearsPhrase(nextCarry: boolean): string;

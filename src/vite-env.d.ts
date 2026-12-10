/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_ENV?: "development" | "staging" | "preview" | "production";
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_STAGING_BANNER?: string;
  readonly VITE_STAGING_LABEL?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_VAPID_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __ACADEA_BUILD_ID__: string;
declare const __ACADEA_APP_VERSION__: string;

declare module "jspdf" {
  export default class jsPDF {
    internal: {
      pageSize: {
        getWidth(): number;
        getHeight(): number;
      };
    };

    constructor(options?: Record<string, unknown>);
    html(
      source: HTMLElement,
      options: {
        callback: (doc: jsPDF) => void;
        margin: [number, number, number, number];
        autoPaging: "text" | "slice";
        width: number;
        windowWidth: number;
        html2canvas?: { scale?: number; useCORS?: boolean; backgroundColor?: string };
      },
    ): void;
    setProperties(properties: { title?: string; subject?: string; author?: string; keywords?: string; creator?: string }): jsPDF;
    viewerPreferences(options: { DisplayDocTitle?: boolean }): jsPDF;
    setFillColor(r: number, g: number, b: number): void;
    rect(x: number, y: number, width: number, height: number, style?: string): void;
    circle(x: number, y: number, radius: number, style?: string): void;
    setTextColor(r: number, g: number, b: number): void;
    setFont(fontName: string, fontStyle?: string): void;
    setFontSize(size: number): void;
    text(text: string | string[], x: number, y: number): void;
    setDrawColor(r: number, g: number, b: number): void;
    roundedRect(x: number, y: number, width: number, height: number, rx: number, ry: number, style?: string): void;
    line(x1: number, y1: number, x2: number, y2: number): void;
    addPage(): void;
    addImage(imageData: string, format: string, x: number, y: number, width: number, height: number, alias?: string, compression?: "NONE" | "FAST" | "MEDIUM" | "SLOW"): void;
    output(type: "bloburl" | "blob"): URL | string | Blob;
    getNumberOfPages(): number;
    setPage(pageNumber: number): void;
    save(filename: string): void;
  }
}

declare module "firebase/auth" {
  export type FirebaseAuth = { currentUser?: { uid: string; email: string | null } | null };
  export function getAuth(app?: unknown): FirebaseAuth;
  export const indexedDBLocalPersistence: unknown;
  export const inMemoryPersistence: unknown;
  export function initializeAuth(app: unknown, options: { persistence: unknown }): FirebaseAuth;
  export function connectAuthEmulator(auth: FirebaseAuth, url: string, options?: { disableWarnings?: boolean }): void;
  export function getIdToken(user: unknown, forceRefresh?: boolean): Promise<string>;
  export function signInWithEmailAndPassword(auth: unknown, email: string, password: string): Promise<{ user: { uid: string; email: string | null } }>;
  export function createUserWithEmailAndPassword(auth: unknown, email: string, password: string): Promise<{ user: { uid: string; email: string | null } }>;
  export function onAuthStateChanged(
    auth: unknown,
    next: (user: { uid: string; email: string | null } | null) => void,
    error?: (error: unknown) => void,
  ): () => void;
  export function sendPasswordResetEmail(auth: unknown, email: string): Promise<void>;
  export function signOut(auth: unknown): Promise<void>;
  export const EmailAuthProvider: { credential(email: string, password: string): unknown };
  export function reauthenticateWithCredential(user: unknown, credential: unknown): Promise<unknown>;
  export function updatePassword(user: unknown, newPassword: string): Promise<void>;
}

declare module "firebase/firestore" {
  interface DocumentReference { readonly __documentReference: true }
  interface DocumentSnapshot { id: string; exists(): boolean; data(): Record<string, unknown>; metadata: { fromCache: boolean; hasPendingWrites?: boolean } }
  export function getFirestore(app?: unknown): unknown;
  export function connectFirestoreEmulator(db: unknown, host: string, port: number): void;
  export function doc(db: unknown, collectionName: string, id: string): DocumentReference;
  export function doc(collectionRef: unknown): { id: string };
  export function collection(db: unknown, collectionName: string): unknown;
  export function query(ref: unknown, ...constraints: unknown[]): unknown;
  export function where(field: string, operator: "==" | "in" | "array-contains", value: unknown): unknown;
  export function setDoc(ref: unknown, data: unknown, options?: { merge?: boolean }): Promise<void>;
  export function deleteDoc(ref: unknown): Promise<void>;
  export function writeBatch(db: unknown): {
    delete(ref: unknown): void;
    set(ref: unknown, data: unknown, options?: { merge?: boolean }): void;
    commit(): Promise<void>;
  };
  export function getDoc(ref: unknown): Promise<{ id: string; exists(): boolean; data(): Record<string, unknown> }>;
  export function getDocs(ref: unknown): Promise<{ size: number; docs: Array<{ id: string; ref: unknown; data(): Record<string, unknown> }>; metadata?: { fromCache: boolean; hasPendingWrites?: boolean } }>;
  export function onSnapshot(ref: DocumentReference, next: (snapshot: DocumentSnapshot) => void, error?: (error: Error) => void): () => void;
  export function onSnapshot(ref: unknown, next: (snapshot: { docs: Array<{ id: string; data(): Record<string, unknown> }> }) => void, error?: (error: Error) => void): () => void;
  export function onSnapshot(ref: unknown, options: { includeMetadataChanges: boolean }, next: (snapshot: { docs: Array<{ id: string; data(): Record<string, unknown> }>; metadata: { fromCache: boolean; hasPendingWrites: boolean } }) => void, error?: (error: Error) => void): () => void;
  export function runTransaction<T>(db: unknown, operation: (transaction: {
    get(ref: unknown): Promise<{ exists(): boolean; data(): Record<string, unknown> | undefined }>;
    set(ref: unknown, data: unknown, options?: { merge?: boolean }): void;
    update(ref: unknown, data: Record<string, unknown>): void;
    delete(ref: unknown): void;
  }) => Promise<T>): Promise<T>;
  export function deleteField(): unknown;
}

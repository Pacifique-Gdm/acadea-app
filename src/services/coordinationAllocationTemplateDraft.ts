import { saveAllocationTemplateDraft, type TemplateForm } from "./coordinationAllocationTemplate";

/** Enregistrement automatique du brouillon du modèle : une seule demande à la fois, la dernière saisie gagne.
 * La file survit à la fermeture du panneau : la réouverture attend la fin de l'enregistrement en cours. */
export const DRAFT_SAVE_DELAY_MS = 2000;
export type DraftSaved = { revision: number; updatedAt: string };

export function createDraftSaver(save: (form: TemplateForm, revision: number) => Promise<DraftSaved> = saveAllocationTemplateDraft, delay = DRAFT_SAVE_DELAY_MS) {
  let revision = 0;
  let waiting: TemplateForm | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();
  let onSaved: (saved: DraftSaved) => void = () => {};
  let onError: (cause: unknown) => void = () => {};

  const flush = () => {
    clearTimeout(timer);
    queue = queue.then(async () => {
      const form = waiting;
      if (!form) return;
      waiting = null;
      try { const saved = await save(form, revision); revision = saved.revision; onSaved(saved); }
      // La saisie non enregistrée est reprise à la prochaine modification.
      catch (cause) { waiting ??= form; onError(cause); }
    });
    return queue;
  };
  return {
    listen(saved: typeof onSaved, error: typeof onError) { onSaved = saved; onError = error; },
    schedule(form: TemplateForm) { waiting = form; clearTimeout(timer); timer = setTimeout(() => void flush(), delay); },
    flush,
    /** Oublie la saisie en attente (abandon ou publication) et attend la demande en cours. */
    cancel() { clearTimeout(timer); waiting = null; return queue.then(() => { waiting = null; }); },
    reset(next: number) { revision = next; },
    revision: () => revision,
    /** Attend la demande en cours avant de relire le serveur. */
    settled: () => queue,
  };
}

export const allocationTemplateDraftSaver = createDraftSaver();

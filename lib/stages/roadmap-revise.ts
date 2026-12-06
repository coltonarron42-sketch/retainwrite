import { retryPapersSave } from "@/lib/stages/open-papers";

export type RoadmapReviseHooks<S, Section> = {
  jobsFromModel: (built: Section[], previous: Section[]) => Promise<Section[]>;
  commit: (session: S) => void;
  save: (session: S) => Promise<boolean>;
  onPending: (pending: boolean) => void;
  persist: boolean;
};

/**
 * Show the student's revised titles immediately, then hydrate job lines and persist
 * after /section-job returns (QA #239: ~7.6 s off the critical path).
 */
export function startRoadmapRevise<S extends { sections: Section[] }, Section>(
  optimistic: S,
  built: Section[],
  previous: Section[],
  hooks: RoadmapReviseHooks<S, Section>,
): void {
  hooks.commit(optimistic);
  hooks.onPending(true);
  void (async () => {
    try {
      const sections = await hooks.jobsFromModel(built, previous);
      const hydrated = { ...optimistic, sections };
      hooks.commit(hydrated);
      if (hooks.persist) {
        const run = () => hooks.save(hydrated);
        const ok = await run();
        if (!ok) void retryPapersSave(run);
      }
    } finally {
      hooks.onPending(false);
    }
  })();
}
/**
 * Notices answers that overlap. A store that puts the answer of a change in
 * place, instead of loading its list again, holds one of these for its list.
 */
export interface ChangeOverlap {
  /** Sends one change and tells whether another one was under way with it. */
  readonly sendChange: <T>(
    request: () => Promise<T>,
  ) => Promise<{ data: T; overlapped: boolean }>;
  /**
   * Starts a list request. The result tells whether a change finished since,
   * so that the list may have been read before it.
   */
  readonly startList: () => () => boolean;
}

export function createChangeOverlap(): ChangeOverlap {
  let started = 0;
  let finished = 0;
  return {
    async sendChange(request) {
      const alone = started === finished;
      const turn = ++started;
      try {
        const data = await request();
        return { data, overlapped: !alone || started !== turn };
      } finally {
        finished++;
      }
    },
    startList() {
      const finishedBefore = finished;
      return () => finished !== finishedBefore;
    },
  };
}

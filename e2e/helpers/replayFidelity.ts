/**
 * @spec openspec/specs/replay-library/spec.md
 * The stored-log reader maximum an E2E GET of `/api/matches/:id` or
 * `/api/replay-library/:source/:gameId` must send. E2E modules cannot import
 * app code, so this mirrors `REPLAY_FIDELITY_READER_MAX_QUERY` from
 * `packages/engine/src/types/gameplay/ReplayFidelityVersion.ts`;
 * `scripts/__tests__/replay-fidelity-reader-max-callers.test.ts` pins the two
 * equal.
 */
const READER_MAX_VERSION = 4;

export const REPLAY_FIDELITY_READER_MAX_QUERY = `replayFidelityReaderMax=${READER_MAX_VERSION}`;

/**
 * Public API barrel for the replay-library module. Per add-replay-library
 * (PR 1 introduces types only; PR 2 adds index reader/writer; PR 3 adds
 * backfill scan; subsequent PRs wire writers + UI).
 */

export { readReplayIndex } from './index-reader';

export { appendManifestEntry } from './index-writer';

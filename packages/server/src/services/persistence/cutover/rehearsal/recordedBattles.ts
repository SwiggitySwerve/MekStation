/**
 * Join histories by their original entries, including the opening. A
 * matching final board does not identify the history that produced it.
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { MatchStatus } from '@/types/multiplayer/MatchStatus';

import type { IFileHistoryReport } from '../files';
import type { ISqliteLinkInventory } from '../links';
import type { IBrowserLinkReconciliation } from '../reconcile';

import {
  SqliteHistoryKind,
  SqliteHistoryState,
  type ISqliteHistoryReport,
} from '../histories';

export interface IRehearsalBlocker {
  readonly code: string;
  readonly id?: string;
  readonly reason?: string;
}

interface IRecording {
  readonly eventsSha256: string;
  readonly openingDigest: string;
  readonly finished: boolean;
  readonly browser: boolean;
}

/** A closed match is not evidence of a completed battle by itself. */
const expectedHostState = new Map<string, SqliteHistoryState>(
  Object.entries({
    lobby: SqliteHistoryState.Lobby,
    active: SqliteHistoryState.Suspended,
    completed: SqliteHistoryState.Completed,
  } satisfies Record<MatchStatus, SqliteHistoryState>),
);

export function checkRecordedBattles(
  links: ISqliteLinkInventory,
  histories: ISqliteHistoryReport,
  files: IFileHistoryReport | null,
  browser: IBrowserLinkReconciliation | null,
): IRehearsalBlocker[] {
  const issues: IRehearsalBlocker[] = [];
  const recordings = new Map<string, IRecording>();
  function register(id: string, recording: IRecording) {
    const prior = recordings.get(id);
    if (
      prior &&
      (prior.eventsSha256 !== recording.eventsSha256 ||
        prior.openingDigest !== recording.openingDigest ||
        prior.finished !== recording.finished)
    )
      issues.push({ code: 'recording-conflict', id });
    // Only browser storage can resume an ordinary interactive encounter.
    if (!prior || recording.browser) recordings.set(id, recording);
  }
  for (const file of files?.records ?? []) {
    if (!('stream' in file) || !file.stream || !file.outcome) continue;
    const { matchId, eventsSha256, openingDigest } = file.stream;
    register(matchId, {
      eventsSha256,
      openingDigest,
      finished: file.outcome.state === 'finished',
      browser: false,
    });
  }
  for (const match of browser?.matches ?? []) {
    const { matchId, eventsSha256, openingDigest, state } = match;
    if (eventsSha256 && openingDigest && state)
      register(matchId, {
        eventsSha256,
        openingDigest,
        finished: state === 'finished',
        browser: true,
      });
  }
  const hosts = new Map<string, SqliteHistoryState>();
  const solo = new Set<string>();
  for (const history of histories.histories) {
    if (history.kind === SqliteHistoryKind.JournalStream) continue;
    const id = history.streamId;
    if (history.kind === SqliteHistoryKind.HostedMatch)
      hosts.set(id, history.state);
    else solo.add(id);
    const recording = recordings.get(id);
    if (
      recording &&
      (history.eventsSha256 !== recording.eventsSha256 ||
        (history.state === SqliteHistoryState.Completed) !== recording.finished)
    )
      issues.push({ code: 'recording-conflict', id });
    if (history.state === SqliteHistoryState.Suspended && !history.resumable)
      issues.push({ code: 'cannot-resume', id });
  }
  for (const battle of links.battles) {
    const {
      matchId: id,
      encounterOpening: opening,
      hostedEncounterLink: hosted,
    } = battle;
    if (
      (battle.soloBattle && !solo.has(id)) ||
      (battle.hostedMatch && !hosts.has(id))
    )
      issues.push({ code: 'missing-sqlite-history', id });
    if (
      battle.hostedMatch &&
      hosts.has(id) &&
      expectedHostState.get(battle.hostedStatus ?? '') !== hosts.get(id)
    )
      issues.push({ code: 'hosted-status-conflict', id });
    if (hosted?.encounterCompleted === false && !battle.hostedMatch)
      issues.push({ code: 'missing-hosted-match', id });
    if (
      hosted &&
      battle.hostedMatch &&
      hosted.encounterCompleted !== null &&
      hosted.encounterCompleted !== (battle.hostedStatus === 'completed')
    )
      issues.push({ code: 'encounter-status-conflict', id });
    if (!opening) continue;
    const recording = recordings.get(id);
    if (!recording) {
      if (opening.encounterCompleted !== null)
        issues.push({ code: 'missing-ordinary-history', id });
      continue;
    }
    if (recording.openingDigest !== opening.openingDigest)
      issues.push({ code: 'opening-conflict', id });
    if (
      opening.encounterCompleted !== null &&
      opening.encounterCompleted !== recording.finished
    )
      issues.push({ code: 'encounter-status-conflict', id });
    if (opening.encounterCompleted === false && !recording.browser)
      issues.push({ code: 'missing-browser-session', id });
  }
  return issues;
}

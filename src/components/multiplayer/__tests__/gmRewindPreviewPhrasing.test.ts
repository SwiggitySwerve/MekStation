/**
 * The refusal sweep is derived from the closed union, so a new refusal reason
 * needs its own sentence.
 */

import type { IAffectedArtifact } from '@/lib/events/journal/EventHistoryArtifactTypes';
import type { GmCombatRewindPreviewResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import { GM_COMBAT_REWIND_COMMIT_REFUSALS } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import {
  CONFIRM_NEEDS_PREVIEW_REASON,
  describeRewindBlastRadius,
  describeRewindRefusal,
  GM_REWIND_REFUSAL_REASONS,
  PREVIEW_UNBUILT_REASON,
  rewindConfirmArm,
  rewindPreviewArm,
} from '../gmRewindPreviewPhrasing';

type PreviewOk = Extract<GmCombatRewindPreviewResult, { kind: 'preview' }>;

function artifact(
  overrides: Partial<IAffectedArtifact> = {},
): IAffectedArtifact {
  return {
    artifactKind: 'checkpoint',
    artifactId: 'artifact-a',
    sourceRevision: 6,
    ...overrides,
  };
}

function preview(overrides: Partial<PreviewOk> = {}): PreviewOk {
  return {
    kind: 'preview',
    matchId: 'match-1',
    targetRevision: 3,
    priorHead: { branchId: 'root', revision: 7, effectiveGeneration: 1 },
    changedViewerIds: ['pid_host', 'pid_guest'],
    entries: [artifact()],
    ...overrides,
  };
}

describe('rewind refusal phrasing', () => {
  it('sweeps every member of the closed refusal union', () => {
    expect([...GM_REWIND_REFUSAL_REASONS].sort()).toEqual(
      [...GM_COMBAT_REWIND_COMMIT_REFUSALS].sort(),
    );
    for (const reason of GM_REWIND_REFUSAL_REASONS) {
      const phrasing = describeRewindRefusal({
        kind: 'refused',
        reason,
        detail: 'raw server detail that a GM must never be handed',
      });
      expect(phrasing.length).toBeGreaterThan(20);
    }
  });

  it('explains an empty history without asking the GM to finish a round', () => {
    expect(
      describeRewindRefusal({
        kind: 'refused',
        reason: 'no-authoritative-history',
        detail: 'x',
      }),
    ).toBe(
      'There is no battle history to rewind yet. Try again after the first order.',
    );
  });

  it('gives every refusal its own sentence', () => {
    const sentences = GM_REWIND_REFUSAL_REASONS.map((reason) =>
      describeRewindRefusal({ kind: 'refused', reason, detail: 'x' }),
    );
    expect(new Set(sentences).size).toBe(sentences.length);
  });

  it('never hands the server detail to the GM', () => {
    const detail =
      "Revision 3 precedes branch 'root' base revision 5 (raw operator text)";
    for (const reason of GM_REWIND_REFUSAL_REASONS) {
      expect(
        describeRewindRefusal({ kind: 'refused', reason, detail }),
      ).not.toContain(detail);
    }
  });
});

describe('rewind blast radius', () => {
  const PLACE = 'Turn 2, Movement';

  it('counts the records that go out of date', () => {
    const radius = describeRewindBlastRadius(
      preview({
        entries: [
          artifact({ artifactId: 'a', sourceRevision: 6 }),
          artifact({
            artifactId: 'b',
            artifactKind: 'replay',
            sourceRevision: 4,
          }),
        ],
      }),
      PLACE,
    );
    expect(radius).toContain('2 saved records');
  });

  it.each([
    [[], [], 'Nobody will see a difference.', 'No saved record'],
    [['pid_guest'], [], 'Players may see a change.', 'No saved record'],
    [
      ['host', 'guest', 'observer'],
      [],
      'Players may see a change.',
      'No saved record',
    ],
    [[], [artifact()], 'Nobody will see a difference.', '1 saved record of'],
  ])(
    'tells people (%j) and records (%j) apart',
    (changedViewerIds, entries, people, records) => {
      const summary = describeRewindBlastRadius(
        preview({ changedViewerIds, entries }),
        PLACE,
      );
      expect(summary).toContain(people);
      expect(summary).not.toMatch(/\d+ (?:people|person)/);
      expect(summary).toContain(records);
    },
  );
});

describe('rewind confirm arm', () => {
  it('is disabled while the preview is still in flight', () => {
    const arm = rewindConfirmArm(null, true);
    expect(arm.enabled).toBe(false);
    expect(arm.disabledReason).toBe(CONFIRM_NEEDS_PREVIEW_REASON);
  });

  it('is disabled on a refusal, producer or not', () => {
    const refused: GmCombatRewindPreviewResult = {
      kind: 'refused',
      reason: 'STALE_REVISION',
      detail: 'stale',
    };
    expect(rewindConfirmArm(refused, true).enabled).toBe(false);
    expect(rewindConfirmArm({ kind: 'unavailable' }, true).enabled).toBe(false);
  });

  it('arms the preview request only when a producer can answer it', () => {
    expect(rewindPreviewArm(true, false)).toEqual({
      enabled: true,
      disabledReason: null,
    });
    const unarmed = rewindPreviewArm(false, false);
    expect(unarmed.enabled).toBe(false);
    expect(unarmed.disabledReason).toBe(PREVIEW_UNBUILT_REASON);
  });

  it('arms a preview answer only when a producer can apply it', () => {
    expect(rewindConfirmArm(preview(), false).enabled).toBe(false);
    expect(rewindConfirmArm(preview(), true).enabled).toBe(true);
  });
});

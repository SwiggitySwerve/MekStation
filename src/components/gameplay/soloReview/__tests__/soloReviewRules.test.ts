/**
 * The review reads rules from the player's copy of the opening, which has
 * the server-held seed removed. Historical and published openings keep
 * their limits: nothing is filled in and private fields stay refused.
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { readReplayBattleRules } from '@/components/audit/replay/replayBattleRules';
import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';

import { readSoloReviewRules } from '../soloReviewRules';

const houseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
} as const;

function withoutSeed(events: readonly IGameEvent[]): IGameEvent[] {
  const [first, ...rest] = events;
  const payload = first.payload as IGameCreatedPayload;
  const { seed: _seed, ...config } = payload.config;
  return [{ ...first, payload: { ...payload, config } }, ...rest];
}

function historicalOpening(
  config: Partial<IGameCreatedPayload['config']>,
): IGameEvent[] {
  return [
    historicalBattleOpening(
      'old-solo',
      {
        mapRadius: 6,
        turnLimit: 30,
        victoryConditions: ['destruction'],
        optionalRules: [],
        seed: 91,
        ...config,
      },
      [],
    ),
  ];
}

describe('readSoloReviewRules', () => {
  it("reads the recorded rules from the player's seedless opening", () => {
    const { session } = soloPlayerView(open());
    expect(readSoloReviewRules(session.events)).toEqual({
      kind: 'recorded',
      rules: houseRules,
    });
  });

  it('agrees with the shared replay reader when the seed is present', () => {
    const { session } = open();
    expect(readSoloReviewRules(session.events)).toEqual(
      readReplayBattleRules(session.events),
    );
  });

  it('shows a historical campaign battle as not recorded', () => {
    const events = withoutSeed(historicalOpening({ campaignId: 'c-1' }));
    expect(readSoloReviewRules(events)).toEqual({ kind: 'not-recorded' });
  });

  it('refuses rules attached to a historical opening', () => {
    const [first, ...rest] = withoutSeed(
      historicalOpening({ campaignId: 'c-1' }),
    );
    const payload = first.payload as IGameCreatedPayload;
    const forged = {
      ...first,
      payload: { ...payload, config: { ...payload.config, houseRules } },
    };
    expect(readSoloReviewRules([forged, ...rest])).toEqual({
      kind: 'unreadable',
    });
  });

  it('refuses a recorded opening that lost its rules record', () => {
    const [first, ...rest] = soloPlayerView(open()).session.events;
    const payload = first.payload as IGameCreatedPayload;
    const { houseRules: _rules, ...config } = payload.config;
    const stripped = { ...first, payload: { ...payload, config } };
    expect(readSoloReviewRules([stripped, ...rest])).toEqual({
      kind: 'unreadable',
    });
  });

  it('shows nothing without an opening', () => {
    expect(readSoloReviewRules([])).toBeUndefined();
  });
});

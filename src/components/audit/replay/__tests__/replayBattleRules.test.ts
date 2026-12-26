import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

import { readReplayBattleRules } from '../replayBattleRules';

const config = {
  mapRadius: 6,
  turnLimit: 30,
  victoryConditions: ['destruction'],
  optionalRules: [],
  seed: 91,
};
const houseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 13,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
} as const;

function opening(
  payload: Partial<IGameCreatedPayload['config']>,
): IGameEvent[] {
  const settings = { ...config, ...payload };
  return payload.houseRules
    ? [...createGameSession(settings, []).events]
    : [historicalBattleOpening('old-replay', settings)];
}

describe('readReplayBattleRules', () => {
  it('reads the rules frozen in a recorded opening', () => {
    const events = opening({ houseRules, campaignId: 'campaign-1' });
    expect(readReplayBattleRules(events)).toEqual({
      kind: 'recorded',
      rules: houseRules,
    });
  });

  it('names the optional rules the battle was played under', () => {
    const events = opening({ houseRules, optionalRules: ['core_seatbelt'] });
    expect(readReplayBattleRules(events)).toEqual({
      kind: 'recorded',
      rules: houseRules,
      chosen: ['core_seatbelt'],
    });
  });

  it('marks a historical campaign battle as not recorded without inventing values', () => {
    expect(
      readReplayBattleRules(opening({ campaignId: 'campaign-1' })),
    ).toEqual({ kind: 'not-recorded' });
  });

  it('shows nothing for a historical battle outside any campaign', () => {
    expect(readReplayBattleRules(opening({}))).toBeUndefined();
    expect(
      readReplayBattleRules(opening({ campaignId: null, contractId: null })),
    ).toBeUndefined();
  });

  it('shows the recorded defaults for new standalone battles', () => {
    const session = createGameSession(config, []);
    expect(readReplayBattleRules(session.events)).toEqual({
      kind: 'recorded',
      rules: session.config.houseRules,
    });
  });

  it('shows nothing when the log does not start with an opening', () => {
    const events = opening({ campaignId: 'campaign-1' });
    expect(readReplayBattleRules([])).toBeUndefined();
    expect(
      readReplayBattleRules([{ ...events[0], type: 'turn_started' as never }]),
    ).toBeUndefined();
  });

  it('refuses rules attached to a historical opening instead of trusting them', () => {
    const [first, ...rest] = opening({ campaignId: 'campaign-1' });
    const payload = first.payload as IGameCreatedPayload;
    const forged = {
      ...first,
      payload: { ...payload, config: { ...payload.config, houseRules } },
    };
    expect(readReplayBattleRules([forged, ...rest])).toEqual({
      kind: 'unreadable',
    });
  });

  it('refuses a recorded opening whose rules were altered after sealing', () => {
    const [first] = opening({ houseRules, campaignId: 'campaign-1' });
    const altered = JSON.parse(JSON.stringify(first)) as IGameEvent;
    (
      altered.payload as {
        config: { houseRules: { values: { rangedPenaltyPerWound: number } } };
      }
    ).config.houseRules.values.rangedPenaltyPerWound = 9;
    expect(readReplayBattleRules([altered])).toEqual({ kind: 'unreadable' });
  });
});

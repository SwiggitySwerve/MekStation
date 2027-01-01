import { TerrainPreset } from '@/types/encounter';

import {
  missionGroundKey,
  readMissionGround,
  readMissionHidden,
  saveMissionGround,
  saveMissionHidden,
} from '../missionGroundDraft';

const battle = missionGroundKey('campaign', 'mission', 'battle-1');
const board = {
  name: 'Twin Lakes',
  radius: 5,
  width: 16,
  height: 17,
  hexesOutside: 0,
  hexes: [{ coordinate: { q: 0, r: 0 }, elevation: 1, features: [] }],
  leftOut: [],
  simplified: [],
} as const;

describe('the ground kept for a co-op battle', () => {
  beforeEach(() => sessionStorage.clear());

  it.each([
    { terrain: TerrainPreset.HeavyWoods, mapNumber: 7 },
    { board },
    { climate: 'frozen' as const },
  ])('comes back for its own battle only', (ground) => {
    saveMissionGround(battle, ground);
    expect(readMissionGround(battle)).toEqual(ground);
    expect(
      readMissionGround(missionGroundKey('campaign', 'mission', 'battle-2')),
    ).toBeNull();
    saveMissionGround(battle, null);
    expect(readMissionGround(battle)).toBeNull();
  });

  it('does not fall back to an older choice when the new one does not fit', () => {
    saveMissionGround(battle, { terrain: TerrainPreset.HeavyWoods });
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
    saveMissionGround(battle, { board });
    full.mockRestore();
    expect(readMissionGround(battle)).toBeNull();
  });

  it('is nothing when the stored text cannot be used', () => {
    saveMissionGround(battle, { board: { ...board, name: '' } });
    expect(readMissionGround(battle)).toBeNull();
    for (const ground of [
      { climate: 'balmy' },
      { climate: 'frozen', terrain: 'clear' },
      { planet: 'terra' },
    ]) {
      saveMissionGround(battle, ground as never);
      expect(readMissionGround(battle)).toBeNull();
    }
    sessionStorage.setItem('mekstation.campaign.missionGround', '{');
    expect(readMissionGround(battle)).toBeNull();
  });
});

describe('what a co-op battle was chosen to hide', () => {
  beforeEach(() => sessionStorage.clear());

  it('comes back for its own battle only, beside the ground', () => {
    saveMissionGround(battle, { terrain: TerrainPreset.HeavyWoods });
    saveMissionHidden(battle, 'identified');
    expect(readMissionHidden(battle)).toBe('identified');
    expect(
      readMissionHidden(missionGroundKey('campaign', 'mission', 'battle-2')),
    ).toBe('');
    saveMissionHidden(battle, '');
    expect(readMissionHidden(battle)).toBe('');
    expect(readMissionGround(battle)).not.toBeNull();
  });

  it.each(['{', JSON.stringify({ battle, hidden: 'everything' })])(
    'is nothing when %s is stored',
    (stored) => {
      sessionStorage.setItem('mekstation.campaign.missionHidden', stored);
      expect(readMissionHidden(battle)).toBe('');
    },
  );
});

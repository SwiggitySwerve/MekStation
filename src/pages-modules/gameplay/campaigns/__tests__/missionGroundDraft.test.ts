import { TerrainPreset } from '@/types/encounter';

import {
  missionGroundKey,
  readMissionGround,
  saveMissionGround,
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

  it.each([{ terrain: TerrainPreset.HeavyWoods }, { board }])(
    'comes back for its own battle only',
    (ground) => {
      saveMissionGround(battle, ground);
      expect(readMissionGround(battle)).toEqual(ground);
      expect(
        readMissionGround(missionGroundKey('campaign', 'mission', 'battle-2')),
      ).toBeNull();
      saveMissionGround(battle, null);
      expect(readMissionGround(battle)).toBeNull();
    },
  );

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
    sessionStorage.setItem('mekstation.campaign.missionGround', '{');
    expect(readMissionGround(battle)).toBeNull();
  });
});

/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { judgeRackPlates, readRecords } from '../rackPlates';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

// Fitted seats, rewritten by `rackPlates.ts --write`. Fitting them takes
// minutes and the model files; judging them takes neither.
const records = readRecords();

it('gives the fitted Orion LRM-15 an armor plate', () => {
  const orion = records.filter(
    (r) => r.chassis === 'Orion' && r.seat.id === 'lt-front',
  );
  expect(orion.map((r) => r.level)).toEqual(LEVELS);
  for (const { seat, level } of orion) {
    const [rack] = seatHardware(
      seat,
      ['missile.lrm.s2.r15'],
      level,
      SIZING,
    ).weapons;
    expect(rack.some((p) => p.material === M.Armor)).toBe(true);
  }
});

it('keeps every classic launcher plate out of the gap around one third', () => {
  const { checked, failures } = judgeRackPlates(records);
  expect(failures).toEqual([]);
  // Racks per chassis: plates x launcher styles x levels.
  expect(checked).toEqual({
    Archer: 172,
    Assassin: 172,
    Atlas: 86,
    Dervish: 172,
    Orion: 172,
    Scorpion: 86,
    Thunderbolt: 172,
    Victor: 86,
    Whitworth: 172,
  });
  expect(Object.values(checked).reduce((sum, n) => sum + n)).toBe(1290);
});

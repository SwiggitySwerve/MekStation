/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import { GameSide, MovementType } from '@/types/gameplay';

import {
  BRAMBLE,
  CINDER,
  DemoWeapon,
  GRAVEL,
  HALYARD,
  LANTERN,
  SORREL,
  THISTLE,
  WICKER,
} from './scenario.cast';
import { hexPath, type Fielded, type IDemoLedger } from './scenario.script';
import { DemoImpact } from './types';

const { Walk, Run } = MovementType;
const { Miss, Armor, Internal, Engine } = DemoImpact;

/** Turn 2 starts with a fresh allied win. This time Lantern chooses to lead. */
export function scriptDecisiveTurn(
  ledger: IDemoLedger,
  fielded: Fielded,
): void {
  const { initiative, move, shot, heat } = ledger;
  initiative(
    2,
    [5, 3],
    [3, 2],
    GameSide.Player,
    'Roll each turn. Moving first means declaring shots first.',
  );
  move(
    LANTERN,
    Walk,
    hexPath([0, -1], [-1, -1]),
    BRAMBLE,
    'Lantern steps back to get a clear line down the pass.',
  );
  move(
    BRAMBLE,
    Run,
    hexPath([1, -1], [1, 0], [0, 1], [0, 2], [-1, 3]),
    LANTERN,
    'Bramble runs down the road for the south woods, hoping the trees will spoil Lantern’s aim.',
  );
  if (fielded(GRAVEL)) {
    move(
      WICKER,
      Walk,
      hexPath([1, 2], [1, 1], [1, 0]),
      GRAVEL,
      'Wicker circles north of Gravel to keep its laser on target.',
    );
    move(
      GRAVEL,
      Walk,
      hexPath([2, 1], [1, 2]),
      LANTERN,
      'Gravel turns toward Lantern, the bigger threat.',
    );
  }
  if (fielded(SORREL)) {
    move(
      CINDER,
      Walk,
      hexPath([-4, 0], [-3, 0]),
      SORREL,
      'Cinder edges out of the woods for a laser shot at the ridge.',
    );
    move(
      SORREL,
      Walk,
      hexPath([0, -4], [1, -4], [1, -3]),
      HALYARD,
      'Sorrel steps down the switchback to keep Halyard in front of it.',
    );
    move(
      HALYARD,
      Walk,
      hexPath([-1, -3], [-1, -2]),
      SORREL,
      'Halyard sidesteps off the road to keep Sorrel in its sights.',
    );
    move(
      THISTLE,
      Run,
      hexPath([3, 0], [3, -1], [3, -2], [3, -3]),
      WICKER,
      'Thistle runs back to the east woods for cover.',
    );
  }

  ledger.lockMovement();
  ledger.melee(
    'early',
    'No early attacks',
    'Charge after a run, Death From Above after a jump, or use Street Fighter. No one finished beside an enemy this time.',
  );
  shot(
    BRAMBLE,
    LANTERN,
    DemoWeapon.LRM10,
    {
      toHit: 8,
      dice: [5, 3],
      cluster: [1, 3],
      location: [2, 4],
      at: 'right_torso',
      expect: Armor,
    },
    'Bramble’s return fire still counts, even though it was destroyed in the same volley.',
  );
  if (fielded(GRAVEL)) {
    shot(
      GRAVEL,
      LANTERN,
      DemoWeapon.AC20,
      {
        toHit: 8,
        dice: [6, 3],
        location: [5, 3],
        at: 'left_torso',
        expect: Internal,
      },
      'Gravel’s autocannon finds Lantern, and twenty damage is more than one torso’s armor can hold.',
    );
    shot(
      WICKER,
      GRAVEL,
      DemoWeapon.MediumLaser,
      {
        toHit: 8,
        dice: [5, 4],
        location: [6, 4],
        at: 'left_arm',
        expect: Armor,
      },
      'Wicker keeps chipping at Gravel from the flank.',
    );
  }
  if (fielded(SORREL)) {
    shot(
      SORREL,
      HALYARD,
      DemoWeapon.SRM4,
      {
        toHit: 7,
        dice: [3, 5],
        cluster: [1, 1],
        location: [4, 5],
        at: 'left_leg',
        expect: Armor,
      },
      'Sorrel fires a short-range missile salvo, but only one missile connects.',
    );
    shot(
      HALYARD,
      SORREL,
      DemoWeapon.AC10,
      {
        toHit: 7,
        dice: [6, 2],
        location: [3, 4],
        at: 'center_torso',
        expect: Internal,
      },
      'Halyard hits Sorrel’s center torso again, where the armor is already thin.',
    );
    shot(
      CINDER,
      SORREL,
      DemoWeapon.LargeLaser,
      {
        toHit: 8,
        dice: [4, 6],
        location: [5, 1],
        at: 'right_torso',
        expect: Internal,
      },
      'Cinder’s large laser burns into the right torso its missiles weakened.',
    );
    shot(
      THISTLE,
      WICKER,
      DemoWeapon.SmallLaser,
      { toHit: 10, dice: [4, 4], expect: Miss },
      'Thistle snaps off a small laser shot from the trees and misses.',
    );
  }
  shot(
    LANTERN,
    BRAMBLE,
    DemoWeapon.MediumLaser,
    {
      toHit: 9,
      dice: [6, 3],
      location: [2, 5],
      at: 'center_torso',
      expect: Internal,
    },
    'Lantern fires its medium laser at the center torso its PPC already scarred.',
  );
  shot(
    LANTERN,
    BRAMBLE,
    DemoWeapon.PPC,
    {
      toHit: 8,
      dice: [5, 5],
      location: [6, 1],
      at: 'center_torso',
      expect: Engine,
    },
    'Lantern’s PPC ends the fight.',
  );
  ledger.lockShooting();
  ledger.melee(
    'regular',
    'No one in reach',
    'No adjacent enemies. Continue to heat.',
  );
  heat('Surviving units cool down.');
}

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

const { Walk, Run, Jump } = MovementType;
const { Miss, Armor } = DemoImpact;

/** Turn 1: the opposing lance loses initiative and must show its moves first. */
export function scriptOpeningTurn(ledger: IDemoLedger, fielded: Fielded): void {
  const { initiative, move, shot, heat } = ledger;
  initiative(
    1,
    [4, 5],
    [2, 4],
    GameSide.Opponent,
    'High roll chooses who moves first. Alternate one unit at a time. Target numbers are scripted.',
  );
  move(
    BRAMBLE,
    Walk,
    hexPath([4, -1], [3, -1], [2, -1], [1, -1]),
    LANTERN,
    'Bramble moves first. The starting ring and arrow stay on the ground while the allies answer.',
  );
  move(
    LANTERN,
    Jump,
    hexPath([-4, 2], [-3, 1], [-2, 0], [-1, -1], [0, -1]),
    BRAMBLE,
    'Lantern jumps next to Bramble. The dashed route marks a jump.',
  );
  if (fielded(GRAVEL)) {
    move(
      GRAVEL,
      Run,
      hexPath([3, 0], [2, 0], [2, 1]),
      WICKER,
      'The enemy moves again. Gravel runs toward the creek.',
    );
    move(
      WICKER,
      Run,
      hexPath([-4, 4], [-3, 3], [-2, 2], [-1, 2], [0, 2], [1, 2]),
      GRAVEL,
      'Wicker closes the gap on the creek bank.',
    );
  }
  if (fielded(SORREL)) {
    move(
      SORREL,
      Walk,
      hexPath([3, -5], [2, -4], [1, -4], [0, -4]),
      HALYARD,
      'Sorrel steps onto the switchback road.',
    );
    move(
      CINDER,
      Walk,
      hexPath([-5, 0], [-4, 0]),
      SORREL,
      'Cinder takes cover at the edge of the woods.',
    );
    move(
      THISTLE,
      Run,
      hexPath([5, -3], [4, -2], [3, -1], [3, 0]),
      WICKER,
      'Thistle runs down the ridge to cover Gravel.',
    );
    move(
      HALYARD,
      Jump,
      hexPath([-2, -3], [-1, -3]),
      SORREL,
      'Halyard lands beside Sorrel on the ridge.',
    );
  }
  ledger.lockMovement();
  ledger.melee(
    'early',
    'Bramble punches early',
    'Street Fighter allows one early attack. This demo skips melee to-hit rolls, piloting checks and displacement.',
    BRAMBLE,
    LANTERN,
    'punch',
  );
  ledger.melee(
    'early',
    'Lantern saves its melee',
    'Lantern skips Death From Above after jumping, keeping its melee attack for after shooting.',
    LANTERN,
    BRAMBLE,
  );
  if (fielded(GRAVEL)) {
    ledger.melee(
      'early',
      'Gravel charges Wicker',
      'Gravel ran. Wicker moved alongside, allowing a charge before shooting.',
      GRAVEL,
      WICKER,
      'charge',
    );
    ledger.melee(
      'early',
      'Wicker declines a charge',
      'Wicker ran into reach but saves its melee attack for after shooting.',
      WICKER,
      GRAVEL,
    );
  }
  if (fielded(HALYARD)) {
    ledger.melee(
      'early',
      'Halyard uses Death From Above',
      'Halyard’s melee is spent.',
      HALYARD,
      SORREL,
      'dfa',
    );
  }
  shot(
    LANTERN,
    BRAMBLE,
    DemoWeapon.PPC,
    {
      toHit: 9,
      dice: [4, 5],
      location: [3, 4],
      at: 'center_torso',
      expect: Armor,
    },
    'Lantern opens with its PPC, a bolt of charged particles.',
  );
  shot(
    BRAMBLE,
    LANTERN,
    DemoWeapon.AC5,
    { toHit: 9, dice: [2, 3], expect: Miss },
    'Bramble answers with its autocannon, but Lantern just jumped and is hard to track.',
  );
  if (fielded(GRAVEL)) {
    shot(
      WICKER,
      GRAVEL,
      DemoWeapon.MediumLaser,
      {
        toHit: 8,
        dice: [4, 5],
        location: [4, 4],
        at: 'left_torso',
        expect: Armor,
      },
      'Wicker fires its medium laser into Gravel’s thick armor.',
    );
    shot(
      GRAVEL,
      WICKER,
      DemoWeapon.AC20,
      { toHit: 9, dice: [3, 3], expect: Miss },
      'Gravel swings its huge autocannon at the running scout and misses.',
    );
  }
  if (fielded(SORREL)) {
    shot(
      CINDER,
      SORREL,
      DemoWeapon.LRM15,
      {
        toHit: 8,
        dice: [6, 3],
        cluster: [1, 1],
        location: [3, 3],
        at: 'right_torso',
        expect: Armor,
      },
      'Cinder arcs fifteen long-range missiles over the trees.',
    );
    shot(
      HALYARD,
      SORREL,
      DemoWeapon.AC10,
      {
        toHit: 7,
        dice: [4, 4],
        location: [2, 5],
        at: 'center_torso',
        expect: Armor,
      },
      'Halyard hammers Sorrel at close range with its autocannon.',
    );
    shot(
      SORREL,
      HALYARD,
      DemoWeapon.LargeLaser,
      {
        toHit: 7,
        dice: [5, 2],
        location: [1, 3],
        at: 'right_arm',
        expect: Armor,
      },
      'Sorrel fires back with a large laser.',
    );
    shot(
      THISTLE,
      WICKER,
      DemoWeapon.MachineGun,
      { toHit: 9, dice: [1, 4], expect: Miss },
      'Thistle sprays machine-gun fire at Wicker, but both scouts are moving fast.',
    );
  }
  ledger.lockShooting();
  if (fielded(SORREL))
    ledger.melee(
      'regular',
      'Sorrel passes',
      'Sorrel skips its chance to strike. Halyard already attacked on landing.',
      SORREL,
      HALYARD,
    );
  ledger.melee(
    'regular',
    'Lantern kicks Bramble',
    'Adjacent survivors can now fight. Lantern waited. Bramble already used its melee.',
    LANTERN,
    BRAMBLE,
    'kick',
  );
  if (fielded(GRAVEL))
    ledger.melee(
      'regular',
      'Wicker passes',
      'Wicker can still fight, but holds position. Gravel spent its melee on the charge.',
      WICKER,
      GRAVEL,
    );
  heat('Weapons and movement build heat. Heat sinks cool each unit.');
}

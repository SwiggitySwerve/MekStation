import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameCreatedPayload,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import {
  filterLiveLegalWeaponAttacks,
  getLiveWeaponLegality,
} from '@/utils/gameplay/attackLegality';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
  resolveAllAttacks,
} from '@/utils/gameplay/gameSession';

import { declareInteractiveSessionAttackGroup } from '../InteractiveSession.actions.attack';
import {
  makeGrid,
  makeLrm10,
  makeMediumLaser,
  makeStandardCombatSession,
  newEvents,
} from './attackSessionFixtures';

// MegaMek 48fcb2f64 TWGameManager.java:20885-20906, Mounted.java:763-771.
// Each hit disables one installation. Old saves sometimes recorded only its name.
const lasers = [
  makeMediumLaser('first'),
  makeMediumLaser('second', { location: 'left_arm' }),
];
const ams = ['ams-1', 'ams-2'].map((id) =>
  makeMediumLaser(id, {
    name: 'Anti-Missile System',
    ammoPerTon: 12,
    damage: 0,
    heat: 1,
    location: 'center_torso',
  }),
);
const incoming = makeLrm10('lrm-10-1', { name: 'LRM-10', minRange: 0 });
const weapons = new Map<string, readonly IWeapon[]>([
  ['p1', [...lasers, incoming]],
  ['e1', ams],
]);
const grid = makeGrid(8);

function setup(manifest?: IGameUnit['criticalSlotManifest']) {
  const original = makeStandardCombatSession();
  const [created, ...events] = original.events;
  const payload = created.payload as IGameCreatedPayload;
  const units = payload.units.map((unit) => {
    const active = unit.id === 'p1';
    if (!active && unit.id !== 'e1') return unit;
    return {
      ...unit,
      ...(active && manifest ? { criticalSlotManifest: manifest } : {}),
      ammoConstruction: [
        {
          binId: active ? 'lrm-bin' : 'ams-bin',
          weaponType: active ? 'LRM-10' : 'ams',
          location: 'center_torso',
          maxRounds: 12,
          isExplosive: true,
          damagePerRound: 1,
        },
      ],
    };
  });
  return hydrateGameSessionFromEvents(original.id, [
    { ...created, payload: { ...payload, units } },
    ...events,
  ]);
}

function damage(session: IGameSession, unitId: string, name: string) {
  return appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId,
      location: 'right_arm',
      damage: 1,
      armorRemaining: 8,
      structureRemaining: 6,
      locationDestroyed: false,
      criticals: [name],
    }),
  );
}

function declare(
  session: IGameSession,
  ids: string[],
  selectedAMS?: string,
  weaponsByUnit = weapons,
) {
  return declareInteractiveSessionAttackGroup({
    session,
    weaponsByUnit,
    attackerId: 'p1',
    targetId: 'e1',
    weaponIds: ids,
    grid,
    ...(selectedAMS
      ? { selectedAMSWeaponIds: { [incoming.id]: selectedAMS } }
      : {}),
  });
}

const roll = () => ({
  dice: [4, 4],
  total: 8,
  isSnakeEyes: false,
  isBoxcars: false,
});

it('uses the full roster through builder, range check and final declaration', () => {
  const session = damage(setup(), 'p1', lasers[0].name);
  for (const selection of [
    ['second'],
    ['second', 'first'],
    ['first', 'second'],
  ]) {
    expect(newEvents(session, declare(session, selection))).toContainEqual(
      expect.objectContaining({
        type: GameEventType.AttackDeclared,
        payload: expect.objectContaining({ weapons: ['second'] }),
      }),
    );
  }
  expect(declare(session, ['first']).events.at(-1)).toMatchObject({
    type: GameEventType.AttackInvalid,
    payload: { reason: 'WeaponDestroyed', weaponId: 'first' },
  });
});

it('respects exact installation damage regardless of roster order', () => {
  const session = damage(setup(), 'p1', 'second');
  expect(declare(session, ['first', 'second']).events.at(-1)).toMatchObject({
    type: GameEventType.AttackDeclared,
    payload: { weapons: ['first'] },
  });
});

it('cannot shadow a complete manifest with an empty or selection-only inventory', () => {
  const session = damage(
    setup({
      right_arm: [
        {
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'first',
          destroyed: false,
          slotIndex: 0,
        },
      ],
      left_arm: [
        {
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'second',
          destroyed: false,
          slotIndex: 0,
        },
      ],
    }),
    'p1',
    'Medium Laser',
  );
  for (const roster of [[], [lasers[1]]]) {
    const unit = session.currentState.units.p1;
    expect(getLiveWeaponLegality(lasers[1], unit, { roster }).legal).toBe(true);
    expect(filterLiveLegalWeaponAttacks([lasers[1]], unit, { roster })).toEqual(
      [lasers[1]],
    );
  }
  expect(
    declare(
      session,
      ['second'],
      undefined,
      new Map([['p1', [lasers[1]]]]),
    ).events.at(-1),
  ).toMatchObject({
    type: GameEventType.AttackDeclared,
    payload: { weapons: ['second'] },
  });
});

it('preserves a selected surviving defense through declaration, reload and resolution exactly once', () => {
  const session = damage(setup(), 'e1', ams[0].name);
  expect(declare(session, [incoming.id], ams[0].id).events.at(-1)?.type).toBe(
    GameEventType.AttackInvalid,
  );
  const pending = declare(session, [incoming.id], ams[1].id);
  expect(pending.events.at(-1)).toMatchObject({
    type: GameEventType.AttackDeclared,
    payload: { selectedAMSWeaponIds: { [incoming.id]: ams[1].id } },
  });
  const reopened = hydrateGameSessionFromEvents(
    pending.id,
    JSON.parse(JSON.stringify(pending.events)),
  );
  const resolved = resolveAllAttacks(reopened, roll, weapons);
  expect(
    resolved.currentState.units.e1.ammoState?.['ams-bin'].remainingRounds,
  ).toBe(11);
  expect(
    resolved.currentState.units.p1.ammoState?.['lrm-bin'].remainingRounds,
  ).toBe(11);
  expect(resolved.currentState.units.e1.weaponsFiredThisTurn).toEqual([
    ams[1].id,
  ]);
  expect(resolveAllAttacks(resolved, roll, weapons).events).toEqual(
    resolved.events,
  );
  const laterDamage = damage(reopened, 'e1', ams[1].id);
  const disabled = resolveAllAttacks(laterDamage, roll, weapons);
  expect(
    disabled.currentState.units.e1.ammoState?.['ams-bin'].remainingRounds,
  ).toBe(12);
  expect(disabled.currentState.units.e1.weaponsFiredThisTurn).toEqual([]);
});

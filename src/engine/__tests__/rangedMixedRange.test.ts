/**
 * Same-category direct mounts with different range profiles, minimum ranges
 * or C3 benefit are priced one weapon at a time, on every declaration path.
 * MegaMek 48fcb2f64a1b, Compute.java:1311-1314,1480 (bracket from the weapon's
 * ranges), 1570 (C3 bracket) and 1670-1672 (minimum range per weapon).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameSession,
  IWeaponAttack,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GameSide,
  RangeBracket,
} from '@/types/gameplay';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import {
  declareAttack,
  hydrateGameSessionFromEvents,
  resolveAllAttacks,
} from '@/utils/gameplay/gameSession';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeLrm10,
  makeMediumLaser,
  newEvents,
  playerC3Network,
} from './attackSessionFixtures';
import {
  inputFor,
  plan,
  resolveRecoveredPhase,
  simulate,
} from './rangedAttackAgreementFixtures';

const grid = makeGrid(8);
const ml = makeMediumLaser('ml');
const lrm = makeLrm10('lrm-10-1');
const ll = makeMediumLaser('ll', {
  name: 'Large Laser',
  shortRange: 5,
  mediumRange: 10,
  longRange: 15,
  damage: 8,
  heat: 8,
  location: 'left_arm',
});
// Hypothetical minimum-range laser: same category, so only range differs.
const minimumLaser = makeMediumLaser('min', {
  minRange: 3,
  location: 'left_arm',
});

function battle(distance: number, spotterQ?: number): IGameSession {
  const session = buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
        details: {
          ammoConstruction: [
            {
              binId: 'lrm',
              weaponType: 'lrm-10',
              location: 'left_torso',
              maxRounds: 12,
              damagePerRound: 10,
              isExplosive: true,
            },
          ],
        },
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -distance },
        facing: Facing.South,
      },
      ...(spotterQ === undefined
        ? []
        : [
            {
              id: 'p2',
              side: GameSide.Player,
              position: { q: spotterQ, r: -distance },
              facing: Facing.Southwest,
              details: {
                c3Equipment: [
                  {
                    role: 'c3i' as const,
                    sourceEquipmentId: 'C3i Computer',
                    sourceLocation: 'LEFT_TORSO',
                  },
                ],
              },
            },
          ]),
    ],
    setup: {
      hexTerrain: seedHexTerrainFromGrid(grid),
      ...(spotterQ === undefined ? {} : { c3Network: playerC3Network() }),
    },
  });
  return hydrateGameSessionFromEvents(session.id, session.events);
}

function declared(events: readonly IGameEvent[]): IAttackDeclaredPayload {
  const shots = events.filter((e) => e.type === GameEventType.AttackDeclared);
  expect(shots).toHaveLength(1);
  return shots[0].payload as IAttackDeclaredPayload;
}

function perMount(payload: IAttackDeclaredPayload): Record<string, number> {
  if (!payload.weaponAttacks)
    return Object.fromEntries(
      payload.weapons.map((id) => [id, payload.toHitNumber]),
    );
  return Object.fromEntries(
    payload.weaponAttacks.map((attack) => [
      attack.weaponId,
      attack.toHitNumber ?? payload.toHitNumber,
    ]),
  );
}

/** The runner may declare a volley as one declaration per weapon. */
function perMountAcross(events: readonly IGameEvent[]): Record<string, number> {
  return Object.assign(
    {},
    ...events
      .filter((e) => e.type === GameEventType.AttackDeclared)
      .map((e) => perMount(e.payload as IAttackDeclaredPayload)),
  );
}

function resolved(events: readonly IGameEvent[]): Record<string, number> {
  return Object.fromEntries(
    events
      .filter((e) => e.type === GameEventType.AttackResolved)
      .map((e) => {
        const p = e.payload as { weaponId: string; toHitNumber: number };
        return [p.weaponId, p.toHitNumber];
      }),
  );
}

const sorted = (weapons: readonly IWeapon[]) =>
  [...weapons].sort((a, b) => a.id.localeCompare(b.id));

describe.each([
  {
    label: 'ML + LL + LRM at 7 hexes across energy and missile categories',
    weapons: [ml, ll, lrm],
    distance: 7,
    bracket: RangeBracket.Short,
    expected: { ml: 8, ll: 6, [lrm.id]: 4 },
  },
  {
    label: 'only the LRM takes a minimum-range penalty at 2 hexes',
    weapons: [ml, lrm],
    distance: 2,
    bracket: RangeBracket.Short,
    expected: { ml: 4, [lrm.id]: 9 },
  },
  {
    label: 'ML (3/6/9) + LL (5/10/15) at 7 hexes, no C3',
    weapons: [ml, ll],
    distance: 7,
    bracket: RangeBracket.Medium,
    expected: { ml: 8, ll: 6 },
  },
  {
    label: 'ML + LL at 7 hexes, C3 spotter 4 hexes from the target',
    weapons: [ml, ll],
    distance: 7,
    spotter: 4,
    bracket: RangeBracket.Medium,
    expected: { ml: 6, ll: 4 },
  },
  {
    label: 'ML + minimum-range 3 laser at 2 hexes',
    weapons: [ml, minimumLaser],
    distance: 2,
    bracket: RangeBracket.Short,
    expected: { ml: 4, min: 6 },
  },
])('$label', ({ weapons, distance, spotter, bracket, expected }) => {
  describe.each([
    ['declared order', weapons],
    ['reversed order', [...weapons].reverse()],
  ])('%s', (_order, volley) => {
    it('agrees across interactive, runner, recovery, raw and gridless', () => {
      const session = battle(distance, spotter);
      const input = inputFor(session, volley, grid);

      const live = applyInteractiveSessionAttack(input);
      expect(perMount(declared(newEvents(session, live)))).toEqual(expected);

      const proposal = plan(volley[0]);
      const runner = simulate(
        session,
        volley[0],
        {
          ...proposal,
          payload: { ...proposal.payload, weapons: input.weaponIds },
        },
        1,
        grid,
        sorted(volley),
      );
      expect(perMountAcross(runner.events)).toEqual(expected);

      const { engine } = resolveRecoveredPhase(
        live,
        volley.flatMap(() => [1, 1]),
      );
      expect(resolved(engine.getSession().events)).toEqual(expected);

      const gridless = applyInteractiveSessionAttack({
        ...input,
        grid: undefined,
      });
      const gridlessPayload = declared(newEvents(session, gridless));
      expect(perMount(gridlessPayload)).toEqual(expected);

      const rawAttacks = buildWeaponAttacks(input.weaponIds, volley);
      const raw = declareAttack(
        session,
        'p1',
        'e1',
        rawAttacks,
        distance,
        bracket,
      );
      const rawPayload = declared(newEvents(session, raw));
      expect(perMount(rawPayload)).toEqual(expected);
      // The volley summary keeps its best-bracket semantics.
      expect(rawPayload.toHitNumber).toBe(gridlessPayload.toHitNumber);

      const rawResolved = resolveAllAttacks(
        raw,
        () => roll2d6(() => 1),
        input.weaponsByUnit,
        grid,
      );
      expect(resolved(newEvents(raw, rawResolved))).toEqual(expected);
    });
  });
});

describe('raw declareAttack edge cases', () => {
  it('keeps a compact payload when every mount prices the same', () => {
    const twin = makeMediumLaser('ml2', { location: 'left_arm' });
    const session = battle(2);
    const raw = declareAttack(
      session,
      'p1',
      'e1',
      buildWeaponAttacks(['ml', 'ml2'], [ml, twin]),
      2,
      RangeBracket.Short,
    );
    const payload = declared(newEvents(session, raw));
    expect(payload.toHitNumber).toBe(4);
    expect(
      payload.weaponAttacks?.every((a) => a.toHitNumber === undefined),
    ).toBe(true);
  });

  it('keeps the caller bracket for an older mount without a range profile', () => {
    const session = battle(7);
    const legacy: IWeaponAttack = {
      ...buildWeaponAttacks(['ll'], [ll])[0],
      shortRange: 0,
      mediumRange: 0,
      longRange: 0,
    };
    const raw = declareAttack(
      session,
      'p1',
      'e1',
      [...buildWeaponAttacks(['ml'], [ml]), legacy],
      7,
      RangeBracket.Medium,
    );
    expect(perMount(declared(newEvents(session, raw)))).toEqual({
      ml: 8,
      ll: 6,
    });
  });
});

/** Which melee attacks a building keeps from the units inside it, for every kind
 * of attack (`../buildingOccupants.RULES.md`). */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type {
  IPhysicalAttackInput,
  PhysicalAttackType,
} from '../physicalAttacks';

import { createHexGrid, setTerrain } from '../hexGrid';
import { calculatePhysicalToHit } from '../physicalAttacks';
import { buildPhysicalTerrainContext } from '../physicalAttacks/terrain';
import { SUPPORTED_PHYSICAL_ATTACK_TYPES } from '../physicalAttacks/types';
import { terrainStringFromFeatures } from '../terrainEncoding';
import {
  makeInput,
  makePhysicalProjectionUnit,
} from './physicalAttacks.test-helpers';

const HERE = { q: 0, r: 0 };
const NEXT = { q: 0, r: 1 };

interface IBlock {
  readonly id?: string;
  readonly level?: number;
  readonly cf?: number | null;
}

/** A board with a building on the attacker's hex, the target's, or both. */
function board(attacker?: IBlock, target?: IBlock): IHexGrid {
  return (
    [
      [HERE, attacker],
      [NEXT, target],
    ] as const
  ).reduce(
    (grid, [hex, block]) =>
      block
        ? setTerrain(
            grid,
            hex,
            terrainStringFromFeatures([
              {
                type: TerrainType.Building,
                level: block.level ?? 2,
                ...(block.cf === null
                  ? {}
                  : { constructionFactor: block.cf ?? 40 }),
                ...(block.id ? { buildingId: block.id } : {}),
              },
            ]),
          )
        : grid,
    createHexGrid({ radius: 2 }),
  );
}

/** Why the blow is refused, if it is, by all the rules of its kind. */
function refusal(
  attackType: PhysicalAttackType,
  grid: IHexGrid,
  {
    attacker = {},
    target = {},
    input = {},
  }: {
    readonly attacker?: Partial<IUnitGameState>;
    readonly target?: Partial<IUnitGameState>;
    readonly input?: Partial<IPhysicalAttackInput>;
  } = {},
): string | undefined {
  const from = makePhysicalProjectionUnit(
    'attacker',
    GameSide.Player,
    HERE,
    attacker,
  );
  const to = makePhysicalProjectionUnit(
    'target',
    GameSide.Opponent,
    NEXT,
    target,
  );
  return calculatePhysicalToHit(
    makeInput({
      attackType,
      attackerRanThisTurn: attackType === 'charge',
      attackerJumpedThisTurn: attackType === 'dfa',
      hexesMoved: 3,
      terrainContext: buildPhysicalTerrainContext(from, to, grid),
      ...input,
    }),
  ).restrictionReasonCode;
}

const CLOSED = 'TargetInsideBuilding';
const DEPOT = { id: 'depot' };

/** PhysicalAttackAction.java:145-158 is not asked for these. */
const NEVER_ASKED: readonly PhysicalAttackType[] = [
  'brush-off',
  'thrash',
  'frenzy',
  'leg-attack',
  'swarm',
  'stop-swarm',
  'toxin-gas',
  'pheromone-gas',
  'find-club',
];
const ASKED = SUPPORTED_PHYSICAL_ATTACK_TYPES.filter(
  (type) => !NEVER_ASKED.includes(type),
);

it('covers the attacks named on the rules page', () => {
  expect(ASKED).toEqual(
    expect.arrayContaining([
      'punch',
      'kick',
      'push',
      'charge',
      'dfa',
      'trip',
      'grapple',
      'break-grapple',
      'jump-jet-attack',
      'club',
      'hatchet',
    ]),
  );
});

describe.each(ASKED)('%s', (type) => {
  const inTheOpen = refusal(type, board());

  it('does not reach a unit inside from outside', () => {
    expect(inTheOpen).not.toBe(CLOSED);
    expect(refusal(type, board(undefined, DEPOT))).toBe(CLOSED);
  });

  it('does not reach into another building', () => {
    expect(refusal(type, board({ id: 'barn' }, DEPOT))).toBe(CLOSED);
  });

  it('reaches out of a building', () => {
    expect(refusal(type, board(DEPOT))).toBe(inTheOpen);
  });

  // DfaAttackAction.java:310-313 makes no exception.
  it(`${type === 'dfa' ? 'does not reach' : 'reaches'} a unit in the same building`, () => {
    expect(refusal(type, board(DEPOT, DEPOT))).toBe(
      type === 'dfa' ? CLOSED : inTheOpen,
    );
  });
});

it.each(NEVER_ASKED)('%s is not asked', (type) => {
  expect(refusal(type, board(undefined, DEPOT))).toBe(refusal(type, board()));
});

// "Locked in Grapple" is answered first, and bars no one from breaking free
// (PhysicalAttackAction.java:142-145, BreakGrappleAttackAction.java:96-99).
it('does not stop a unit locked in a grapple from breaking free', () => {
  const breaksFree = (chainWhip: boolean) =>
    refusal('break-grapple', board(undefined, DEPOT), {
      input: {
        targetId: 'target',
        attackerGrappledTargetId: 'target',
        attackerChainWhipGrappled: chainWhip,
        tacOpsGrapplingEnabled: true,
      },
    });
  expect(breaksFree(false)).toBeUndefined();
  expect(breaksFree(true)).toBe(CLOSED);
});

describe('who is inside', () => {
  it("is a standing 'Mech in a one-story building, by its feet", () => {
    const low = { ...DEPOT, level: 1 };
    expect(refusal('kick', board(undefined, low))).toBe(CLOSED);
    expect(refusal('kick', board(low, low))).toBeUndefined();
  });

  it('is nobody above the roof', () => {
    const above = { lamAirMekAltitude: 2 };
    expect(
      refusal('kick', board(undefined, DEPOT), { target: above }),
    ).toBeUndefined();
    expect(refusal('kick', board(DEPOT, DEPOT), { attacker: above })).toBe(
      CLOSED,
    );
  });

  it('is nobody in a building without a construction factor', () => {
    expect(refusal('kick', board(undefined, { cf: null }))).toBeUndefined();
  });

  it('is in one building where the hexes name none', () => {
    expect(refusal('kick', board({}, {}))).toBeUndefined();
  });
});

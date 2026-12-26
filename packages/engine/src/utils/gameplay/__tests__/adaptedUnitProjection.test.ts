/**
 * Movement capability and represented tonnage have one owner. The engine's
 * session-start unit maps read it, and so does the solo battle board's roster.
 */
import {
  projectAdaptedUnits,
  toMovementCapability,
  type IAdaptedMovementFacts,
} from '../adaptedUnitProjection';

const bare = { walkMP: 4, runMP: 6, jumpMP: 0 };

describe('toMovementCapability', () => {
  it('copies walk, run and jump when the unit carries no other movement fact', () => {
    expect(toMovementCapability(bare)).toStrictEqual(bare);
  });

  it('keeps a ground-level unit height but drops other unset or false facts', () => {
    expect(
      toMovementCapability({
        ...bare,
        movementMode: undefined,
        turnsAreFree: false,
        unitHeight: 0,
      }),
    ).toStrictEqual({ ...bare, unitHeight: 0 });
  });

  it('copies every movement fact the unit carries', () => {
    const facts = {
      walkMP: 3,
      runMP: 4,
      hardenedLegArmor: true,
      jumpMP: 3,
      movementMode: 'tracked',
      landMP: 1,
      landedMP: 1,
      movementHeatProfile: 'none',
      movementTerrainProfile: 'infantry',
      turnsAreFree: true,
      pavementRoadBonusProfile: 'tacops_infantry',
      unitHeight: 2,
      unitHeightProfile: { kind: 'quadvee', standingHeight: 2 },
      waterCapability: { fullyAmphibious: true },
      standUpCapability: { standUpLegProfile: 'quad' },
      infantryTraits: { legs: true },
    } satisfies Required<IAdaptedMovementFacts>;
    expect(toMovementCapability(facts)).toStrictEqual(facts);
  });
});

describe('projectAdaptedUnits', () => {
  it('represents catalog tonnage, or the 65t stand-in when it is unusable', () => {
    const tonnages = [80, 35.5, undefined, Number.NaN, 0, -10, Infinity];
    const { tonnageByUnit } = projectAdaptedUnits(
      tonnages.map((tonnage, index) => ({ ...bare, id: `u${index}`, tonnage })),
    );
    expect([...tonnageByUnit.values()]).toEqual([80, 35.5, 65, 65, 65, 65, 65]);
  });

  it('keys each unit’s capability and tonnage by id in roster order', () => {
    const { movementByUnit, tonnageByUnit } = projectAdaptedUnits([
      { ...bare, id: 'second', tonnage: 20 },
      { ...bare, id: 'first', walkMP: 5, runMP: 8, tonnage: 100 },
    ]);
    expect([...movementByUnit]).toEqual([
      ['second', bare],
      ['first', { ...bare, walkMP: 5, runMP: 8 }],
    ]);
    expect([...tonnageByUnit]).toEqual([
      ['second', 20],
      ['first', 100],
    ]);
  });
});

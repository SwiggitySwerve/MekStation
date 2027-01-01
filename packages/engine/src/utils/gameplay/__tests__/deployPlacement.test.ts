/**
 * deployPlacementsFor: the one GameCreated deploy rule shared by the
 * engine reducer (applyGameCreated) and the replay hex-map projection.
 */

import {
  Facing,
  GameSide,
  type IGameCreatedPayload,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { battleRadiusSchema } from '@/types/gameplay/BattleLimits';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { battleRuleEnabled } from '../battleOpening';
import { hexagonOf } from '../boardShape';
import { deployPlacementsFor, readBattleDeployment } from '../deployPlacement';
import { createGameSession } from '../gameSessionCore';
import { coordToKey, hexDistance } from '../hexMath';
import { hiddenDeployRow } from '../hiddenDeployRow';
import { groundedDropShipFootprint } from '../unitFootprint';
import { DEFAULT_SENSOR_RANGE } from '../visibility';

describe('the rows of a battle with hidden information', () => {
  it('keeps the sides out of sensor range, each unit on its own hex', () => {
    for (let radius = 1; radius <= battleRadiusSchema.maxValue!; radius += 1)
      for (let perSide = 1; perSide <= 4; perSide += 1) {
        // Half of a radius 1 map is two hexes.
        if (radius === 1 && perSide > 2) continue;
        const units = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
          Array.from({ length: perSide }, () => ({ side })),
        );
        const hexes = deployPlacementsFor(
          units,
          hexagonOf(radius),
          undefined,
          hiddenDeployRow(radius),
        ).map(({ position }) => position);

        expect(new Set(hexes.map(coordToKey)).size).toBe(units.length);
        for (const hex of hexes)
          expect(hexDistance({ q: 0, r: 0 }, hex)).toBeLessThanOrEqual(radius);
        if (2 * radius <= DEFAULT_SENSOR_RANGE) continue;
        for (const player of hexes.slice(0, perSide))
          for (const opponent of hexes.slice(perSide))
            expect(hexDistance(player, opponent)).toBeGreaterThan(
              DEFAULT_SENSOR_RANGE,
            );
      }
  });
});

describe('deployPlacementsFor', () => {
  it('places three Player units at q=-2,-1,0 on r=5 facing North', () => {
    const placements = deployPlacementsFor([
      { side: GameSide.Player },
      { side: GameSide.Player },
      { side: GameSide.Player },
    ]);

    expect(placements).toEqual([
      { position: { q: -2, r: 5 }, facing: Facing.North },
      { position: { q: -1, r: 5 }, facing: Facing.North },
      { position: { q: 0, r: 5 }, facing: Facing.North },
    ]);
  });

  it('counts q per side when the sides interleave', () => {
    const placements = deployPlacementsFor([
      { side: GameSide.Opponent },
      { side: GameSide.Player },
      { side: GameSide.Opponent },
      { side: GameSide.Player },
    ]);

    expect(placements).toEqual([
      { position: { q: -2, r: -5 }, facing: Facing.South },
      { position: { q: -2, r: 5 }, facing: Facing.North },
      { position: { q: -1, r: -5 }, facing: Facing.South },
      { position: { q: -1, r: 5 }, facing: Facing.North },
    ]);
  });

  it('returns no placements for no units', () => {
    expect(deployPlacementsFor([])).toEqual([]);
  });

  it('fits new battles on a small board without overlapping or moving published deployments', () => {
    const sides = [
      GameSide.Player,
      GameSide.Opponent,
      GameSide.Player,
      GameSide.Opponent,
    ];
    const units = sides.map((side, index) => ({
      side,
      id: String(index),
      name: 'Mech',
      unitRef: 'design',
      pilotRef: 'pilot',
      gunnery: 4,
      piloting: 5,
    }));
    const historical = deployPlacementsFor(units);
    expect(
      readBattleDeployment({
        units,
        config: {
          mapRadius: 1,
          turnLimit: 0,
          victoryConditions: [],
          optionalRules: [],
        },
      }).placements,
    ).toEqual(historical);
    expect(deployPlacementsFor(units, hexagonOf(8))).toEqual(historical);
    const placements = deployPlacementsFor(units, hexagonOf(1));
    expect(new Set(placements.map((p) => coordToKey(p.position))).size).toBe(
      units.length,
    );
    placements.forEach(({ position }, i) => {
      expect(hexDistance(position, { q: 0, r: 0 })).toBeLessThanOrEqual(1);
      expect(Math.sign(position.r)).toBe(sides[i] === GameSide.Player ? 1 : -1);
    });
    expect(() =>
      deployPlacementsFor([...units, ...units], hexagonOf(1)),
    ).toThrow(/deployment/);
  });
});

const SIDE_OF: Record<string, GameSide> = {
  p: GameSide.Player,
  o: GameSide.Opponent,
};
function rosterUnit(id: string, overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id,
    name: id,
    unitRef: id,
    pilotRef: id,
    side: SIDE_OF[id[0]],
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}
/** Historical sight-only DropShip: no aerospace damage model, grounded. */
const dropShip = (id: string, overrides: Partial<IGameUnit> = {}) =>
  rosterUnit(id, { unitType: UnitType.DROPSHIP, ...overrides });

function launch(
  units: readonly IGameUnit[],
  mapRadius: number,
  sequencedTurns = true,
) {
  return createGameSession(
    {
      mapRadius,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 12,
    },
    units,
    { id: 'deploy-footprint', ...(sequencedTurns ? { sequencedTurns } : {}) },
  );
}
const openingOf = (session: IGameSession) =>
  session.events[0].payload as IGameCreatedPayload;

function expectDisjointFootprints(
  units: readonly IGameUnit[],
  placements: readonly { position: IHexCoordinate }[],
  radius: number,
) {
  const seen = new Map<string, string>();
  units.forEach((unit, index) => {
    const { position } = placements[index];
    const hexes =
      unit.unitType === UnitType.DROPSHIP && unit.isAirborne !== true
        ? groundedDropShipFootprint(position)
        : [position];
    const sign = unit.side === GameSide.Player ? 1 : -1;
    for (const hex of hexes) {
      expect(hexDistance(hex, { q: 0, r: 0 })).toBeLessThanOrEqual(radius);
      expect(Math.sign(hex.r)).toBe(sign);
      const key = coordToKey(hex);
      expect(seen.get(key)).toBeUndefined();
      seen.set(key, unit.id);
    }
  });
}

describe('grounded DropShip deployment footprints (producer 4 sequenced turns)', () => {
  const mixed = [
    rosterUnit('p1'),
    dropShip('p2'),
    rosterUnit('p3'),
    rosterUnit('o1'),
    dropShip('o2'),
    rosterUnit('o3'),
  ];

  it('keeps the whole seven-hex footprint off every other grounded unit', () => {
    const session = launch(mixed, 8);
    const opening = openingOf(session);
    expect(battleRuleEnabled(opening, 'sequencedTurns')).toBe(true);
    const { placements } = readBattleDeployment(opening);
    expectDisjointFootprints(mixed, placements, 8);
    // The reducer, the replay projection and the fog view read one rule.
    mixed.forEach(({ id }, index) => {
      expect(session.currentState.units[id].position).toEqual(
        placements[index].position,
      );
      expect(session.currentState.units[id].facing).toBe(
        placements[index].facing,
      );
    });
    // Single-hex units that a footprint never needed keep their hex.
    const historical = deployPlacementsFor(mixed, hexagonOf(8));
    [0, 2, 3, 5].forEach((index) =>
      expect(placements[index]).toEqual(historical[index]),
    );
  });

  it('leaves producer 3 placements exactly as recorded, overlap included', () => {
    const opening = openingOf(launch(mixed, 8, false));
    expect(battleRuleEnabled(opening, 'sequencedTurns')).toBe(false);
    const historical = deployPlacementsFor(mixed, hexagonOf(8));
    expect(readBattleDeployment(opening).placements).toEqual(historical);
    expect(
      groundedDropShipFootprint(historical[1].position).map(coordToKey),
    ).toContain(coordToKey(historical[0].position));
  });

  it('places single-hex-only and airborne-DropShip groups exactly as before', () => {
    const singles = mixed.map(({ unitType: _unitType, ...unit }) => unit);
    expect(
      readBattleDeployment(openingOf(launch(singles, 8))).placements,
    ).toEqual(deployPlacementsFor(singles, hexagonOf(8)));
    const airborne = mixed.map((unit) =>
      unit.unitType === UnitType.DROPSHIP
        ? { ...unit, isAirborne: true }
        : unit,
    );
    expect(
      readBattleDeployment(openingOf(launch(airborne, 8))).placements,
    ).toEqual(deployPlacementsFor(airborne, hexagonOf(8)));
    expect(
      readBattleDeployment(openingOf(launch(singles, 7))).placements,
    ).toEqual(deployPlacementsFor(singles, hexagonOf(7)));
  });

  it('fits narrow maps or refuses with the deployment-zone error', () => {
    const pair = [dropShip('p1'), dropShip('o1')];
    expect(() => launch(pair, 2)).toThrow(/deployment zone/);
    const fitted = readBattleDeployment(openingOf(launch(pair, 3))).placements;
    expectDisjointFootprints(pair, fitted, 3);
    const crowded = [
      dropShip('p1'),
      rosterUnit('p2'),
      rosterUnit('p3'),
      dropShip('o1'),
    ];
    const placements = readBattleDeployment(
      openingOf(launch(crowded, 3)),
    ).placements;
    expectDisjointFootprints(crowded, placements, 3);
    expect(() =>
      launch([dropShip('p1'), dropShip('p2'), dropShip('o1')], 3),
    ).toThrow(/deployment zone/);
  });

  it('moves a blocking single-hex unit only when no ship centre avoids it', () => {
    const occupancy = [
      'footprint',
      'ground',
      'footprint',
      'footprint',
      'footprint',
      'footprint',
    ] as const;
    const units = occupancy.map(() => ({ side: GameSide.Player }));
    const historical = deployPlacementsFor(units, hexagonOf(6));
    const placements = deployPlacementsFor(units, hexagonOf(6), occupancy);
    expect(placements[1].position).not.toEqual(historical[1].position);
    const cells = placements.flatMap(({ position }, index) =>
      occupancy[index] === 'footprint'
        ? groundedDropShipFootprint(position)
        : [position],
    );
    expect(new Set(cells.map(coordToKey)).size).toBe(cells.length);
    cells.forEach((cell) => {
      expect(hexDistance(cell, { q: 0, r: 0 })).toBeLessThanOrEqual(6);
      expect(cell.r).toBeGreaterThan(0);
    });
  });

  it('lets a unit off the ground share an outer footprint hex, never the centre', () => {
    const units = [{ side: GameSide.Player }, { side: GameSide.Player }];
    expect(
      deployPlacementsFor(units, hexagonOf(8), ['footprint', 'clear']).map(
        ({ position }) => position,
      ),
    ).toEqual([
      { q: -2, r: 5 },
      { q: -1, r: 5 },
    ]);
    // The roster's own initial state supplies the airborne identity.
    const airborne = [dropShip('p1'), dropShip('p2', { isAirborne: true })];
    expect(
      readBattleDeployment(openingOf(launch(airborne, 8))).placements.map(
        ({ position }) => position,
      ),
    ).toEqual([
      { q: -2, r: 5 },
      { q: -1, r: 5 },
    ]);
    const grounded = deployPlacementsFor(units, hexagonOf(8), [
      'footprint',
      'ground',
    ]);
    expect(
      groundedDropShipFootprint(grounded[0].position).map(coordToKey),
    ).not.toContain(coordToKey(grounded[1].position));
  });
});

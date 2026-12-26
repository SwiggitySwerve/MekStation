/**
 * Heat takes no thrust from an aircraft, so none from its taxiing on the ground
 * either (MegaMek 48fcb2f64 Aero.java:471-520), nor from a Land-Air 'Mech in
 * fighter mode (LandAirMek.java:408-475) or cruising as an AirMek
 * (LandAirMek.java:368-382). It slows a 'Mech, and a QuadVee that
 * drives as a vehicle (QuadVee.java:210-227).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { adapted } from '@/engine/__tests__/catalogBattle';
import { GameSide, MovementType } from '@/types/gameplay';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';

import { getMaxMP, resolveRuntimeMovementCapability } from '..';

const HEAT_LOSS = 2;

it('taxis a hot fighter at half its thrust', () => {
  const fighter = adapted('aerospace/Ahab AHB-443', GameSide.Player, 'a');
  const landed = {
    ...fighter,
    combatState: {
      kind: 'aero',
      state: createAerospaceCombatState({
        maxSI: 10,
        armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
        heatSinks: 10,
        fuelPoints: 100,
        safeThrust: fighter.walkMP,
        maxThrust: fighter.runMP,
        altitude: 0,
      }),
    },
  } as unknown as IUnitGameState;
  const capability = resolveRuntimeMovementCapability(landed, {
    walkMP: fighter.walkMP,
    runMP: fighter.runMP,
    jumpMP: 0,
    movementHeatProfile: fighter.movementHeatProfile,
  })!;
  const taxi = Math.floor(fighter.walkMP / 2);

  expect(taxi).toBeGreaterThan(0);
  expect(getMaxMP(capability, MovementType.Walk, HEAT_LOSS)).toBe(taxi);
});

it("slows a hot 'Mech", () => {
  const capability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    movementHeatProfile: 'mek' as const,
  };
  expect(getMaxMP(capability, MovementType.Walk, HEAT_LOSS)).toBe(2);
  expect(getMaxMP(capability, MovementType.Run, HEAT_LOSS)).toBe(3);
});

/** Walking MP when cool and when hot, in another mode. */
function walkIn(
  conversionMode: 'vehicle' | 'fighter' | 'airmek',
  file: string,
  movementType = MovementType.Walk,
) {
  const unit = adapted(`battlemechs/${file}`, GameSide.Player, 'a');
  const capability = resolveRuntimeMovementCapability(
    { ...unit, conversionMode } as unknown as IUnitGameState,
    toMovementCapability(unit),
  )!;
  return [0, HEAT_LOSS].map((loss) => getMaxMP(capability, movementType, loss));
}

it.each(['Harpagos Unknown', 'Notos Prime'])(
  'slows a hot %s driving as a vehicle',
  (name) => {
    const [cool, hot] = walkIn('vehicle', `6-dark-age/experimental/${name}`);
    expect(hot).toBe(cool - HEAT_LOSS);
  },
);

const LAM = '2-star-league/experimental/Phoenix Hawk LAM Mk I PHX-HK1';

it("does not slow a hot Land-Air 'Mech cruising or flanking as an AirMek", () => {
  const { jumpMP } = adapted(`battlemechs/${LAM}`, GameSide.Player, 'a');
  const cruise = jumpMP * 3;
  expect(cruise).toBeGreaterThan(0);
  expect(walkIn('airmek', LAM)).toEqual([cruise, cruise]);
  const flank = Math.ceil(cruise * 1.5);
  expect(walkIn('airmek', LAM, MovementType.Run)).toEqual([flank, flank]);
});

it("does not slow a hot Land-Air 'Mech taxiing as a fighter", () => {
  const [cool, hot] = walkIn('fighter', LAM);
  expect(cool).toBeGreaterThan(0);
  expect(hot).toBe(cool);
});

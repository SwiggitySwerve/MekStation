/**
 * Focused tests for live AI target selection planning-legality parity
 * (shared single-owner mount/arc/hull-down/water/LOS-or-indirect legality
 * across `AttackAIWeaponSelection`, `AITargetToHitEstimate`,
 * `AttackAITargetScoring`, `AttackAI.selectTarget`, `BotPlayer.playAttackPhase`,
 * and `BotPlayerAttackDecision.selectCoordinatedTarget`).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/client/bot/princess/FireControl.java:221,945-962`
 *   (weapons failing prone/arc legality return `IMPOSSIBLE` / `TH_WEAPON_NO_ARC`)
 * - `megamek/src/megamek/client/bot/princess/FireControl.java:3345-3390`
 *   (target ranking evaluates legal firing plans per enemy rather than
 *   unusable mounts)
 */

import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay';

import {
  Facing,
  FiringArc,
  GameEventType,
  MovementType,
} from '@/types/gameplay';

import type {
  IAIStructureState,
  IAIUnitState,
  IBotBehavior,
  IWeapon,
} from '../types';

import { SeededRandom } from '../../core/SeededRandom';
import { estimateAIAttackToHit } from '../AITargetToHitEstimate';
import { AttackAI, scoreTarget } from '../AttackAI';
import { BotPlayer } from '../BotPlayer';

function makeWeapon(overrides: Partial<IWeapon> & { id: string }): IWeapon {
  return {
    name: overrides.id,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

function makeGrid(
  radius: number,
  overrides: Readonly<
    Record<string, Partial<Pick<IHex, 'elevation' | 'terrain'>>>
  > = {},
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const key = `${q},${r}`;
      const patch = overrides[key];
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: patch?.terrain ?? 'clear',
        elevation: patch?.elevation ?? 0,
      });
    }
  }
  return { config: { radius }, hexes };
}

function makeUnit(
  overrides: Partial<IAIUnitState> & { unitId: string },
): IAIUnitState {
  return {
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    weapons: [makeWeapon({ id: 'ml-1', name: 'Medium Laser' })],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    unitType: 'BattleMech',
    ...overrides,
  };
}

const ATLAS_LIKE_WEAPONS: readonly IWeapon[] = [
  makeWeapon({
    id: 'medium-laser-0',
    name: 'Medium Laser',
    location: 'LEFT_ARM',
    mountingArcs: [FiringArc.Front, FiringArc.Left],
    damage: 5,
    heat: 3,
  }),
  makeWeapon({
    id: 'medium-laser-1',
    name: 'Medium Laser',
    location: 'RIGHT_ARM',
    mountingArcs: [FiringArc.Front, FiringArc.Right],
    damage: 5,
    heat: 3,
  }),
  makeWeapon({
    id: 'lrm-20-2',
    name: 'LRM 20',
    location: 'LEFT_TORSO',
    mountingArc: FiringArc.Front,
    mountingArcs: [FiringArc.Front],
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    minRange: 6,
    damage: 20,
    heat: 6,
    ammoPerTon: 6,
  }),
];

const OPEN_TORSO_STRUCTURE: IAIStructureState = {
  armorByLocation: { center_torso: 20, left_torso: 0, right_torso: 15 },
  armorMaxByLocation: { center_torso: 20, left_torso: 15, right_torso: 15 },
  internalByLocation: { center_torso: 15, left_torso: 4, right_torso: 10 },
  internalMaxByLocation: { center_torso: 15, left_torso: 10, right_torso: 10 },
};

const VETERAN_BEHAVIOR: IBotBehavior = {
  retreatThreshold: 0.3,
  retreatEdge: 'nearest',
  safeHeatThreshold: 13,
  tier: 'Veteran',
};

describe('Live AI target selection planning legality', () => {
  it('reproduces Seed-8-like Atlas arc mismatch: skips rear-arc unplannable target and fires on legal right-arc alternative (with and without grid)', () => {
    const grid = makeGrid(8);
    // Exact geometry from 2v2 Atlas seed 8 turn 1:
    // opponent-2 at (-1,4) facing Southwest (4), walked 1.
    // player-1 at (-1,0) is dist 4 in RIGHT arc (medium-laser-1 legal; TMM +1 -> TN 9).
    // player-2 at (1,-4) is dist 8 in REAR arc (NO weapons can fire, though front LRM-20 TN would be 8!).
    const attacker = makeUnit({
      unitId: 'opponent-2',
      position: { q: -1, r: 4 },
      facing: Facing.Southwest,
      movementType: MovementType.Walk,
      hexesMoved: 1,
      weapons: ATLAS_LIKE_WEAPONS,
      ammo: { 'lrm-20-2': 12 },
    });
    const legalRightTarget = makeUnit({
      unitId: 'player-1',
      position: { q: -1, r: 0 },
      movementType: MovementType.Run,
      hexesMoved: 3,
      weapons: [makeWeapon({ id: 'e-big-1', damage: 72 })],
    });
    const unplannableRearTarget = makeUnit({
      unitId: 'player-2',
      position: { q: 1, r: -4 },
      movementType: MovementType.Run,
      hexesMoved: 1,
      weapons: [makeWeapon({ id: 'e-big-2', damage: 72 })],
    });

    const botWithGrid = new BotPlayer(new SeededRandom(8));
    const eventWithGrid = botWithGrid.playAttackPhase(
      attacker,
      [legalRightTarget, unplannableRearTarget],
      undefined,
      grid,
    );
    expect(eventWithGrid).not.toBeNull();
    expect(eventWithGrid?.payload.targetId).toBe('player-1');
    expect(eventWithGrid?.payload.weapons).toEqual(['medium-laser-1']);

    // Boardless playAttackPhase must also respect mount/arc planning legality.
    const botBoardless = new BotPlayer(new SeededRandom(8));
    const eventBoardless = botBoardless.playAttackPhase(attacker, [
      legalRightTarget,
      unplannableRearTarget,
    ]);
    expect(eventBoardless).not.toBeNull();
    expect(eventBoardless?.payload.targetId).toBe('player-1');
    expect(eventBoardless?.payload.weapons).toEqual(['medium-laser-1']);
  });

  it('scores a target using only mounts that can legally fire into its arc rather than a lower-TN out-of-arc weapon', () => {
    const grid = makeGrid(8);
    // Attacker facing North at (0,0):
    // - leftTarget at (-7, 4) (Left arc, dist 7): only left-arm ML can fire (Long +4 -> TN 8).
    //   Out-of-arc Front LRM-20 would be Short +0 -> TN 4 if illegally considered!
    // - frontTarget at (0, -5) (North/Front arc, dist 5): ML at Medium +2 -> TN 6.
    const attacker = makeUnit({
      unitId: 'a1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      weapons: ATLAS_LIKE_WEAPONS,
      ammo: { 'lrm-20-2': 12 },
    });
    const leftTarget = makeUnit({
      unitId: 'left-target',
      position: { q: -7, r: 4 },
      weapons: [makeWeapon({ id: 'e1', damage: 20 })],
    });
    const frontTarget = makeUnit({
      unitId: 'front-target',
      position: { q: 0, r: -5 },
      weapons: [makeWeapon({ id: 'e2', damage: 20 })],
    });

    const leftEst = estimateAIAttackToHit(attacker, leftTarget, {
      grid,
      enforceWeaponPlanningLegality: true,
    });
    const frontEst = estimateAIAttackToHit(attacker, frontTarget, {
      grid,
      enforceWeaponPlanningLegality: true,
    });
    expect(leftEst.finalToHit).toBe(8);
    expect(frontEst.finalToHit).toBe(6);

    const bot = new BotPlayer(new SeededRandom(12));
    const evt = bot.playAttackPhase(
      attacker,
      [leftTarget, frontTarget],
      undefined,
      grid,
    );
    expect(evt?.payload.targetId).toBe('front-target');
  });

  it('skips targets blocked by hull-down leg mounts or underwater restrictions when a legal alternative exists', () => {
    // 1. Hull-down leg weapon blocked: leg laser reaches farTarget (dist 5),
    //    arm small laser only reaches nearTarget (dist 2).
    const hullDownAttacker = makeUnit({
      unitId: 'hd-1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      hullDown: true,
      weapons: [
        makeWeapon({
          id: 'leg-ml',
          name: 'Medium Laser',
          location: 'LEFT_LEG',
          mountingArc: FiringArc.Front,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          damage: 5,
        }),
        makeWeapon({
          id: 'ra-sl',
          name: 'Small Laser',
          location: 'RIGHT_ARM',
          mountingArcs: [FiringArc.Front, FiringArc.Right],
          shortRange: 1,
          mediumRange: 2,
          longRange: 3,
          damage: 3,
          heat: 1,
        }),
      ],
    });
    const farBlockedTarget = makeUnit({
      unitId: 'far-blocked',
      position: { q: 0, r: -5 },
      weapons: [makeWeapon({ id: 'big', damage: 40 })],
    });
    const nearLegalTarget = makeUnit({
      unitId: 'near-legal',
      position: { q: 0, r: -2 },
      weapons: [makeWeapon({ id: 'small', damage: 5 })],
    });
    const hdBot = new BotPlayer(new SeededRandom(3));
    const hdEvt = hdBot.playAttackPhase(hullDownAttacker, [
      farBlockedTarget,
      nearLegalTarget,
    ]);
    expect(hdEvt?.payload.targetId).toBe('near-legal');
    expect(hdEvt?.payload.weapons).toEqual(['ra-sl']);

    // 2. Underwater restriction with grid: target in depth-2 water cannot be
    //    hit by a surface laser, while dry target is legal.
    const waterGrid = makeGrid(6, { '0,-2': { terrain: 'water:2' } });
    const dryAttacker = makeUnit({
      unitId: 'dry-1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      weapons: [
        makeWeapon({
          id: 'ml',
          name: 'Medium Laser',
          mountingArc: FiringArc.Front,
        }),
      ],
    });
    const submergedThreat = makeUnit({
      unitId: 'submerged',
      position: { q: 0, r: -2 },
      weapons: [makeWeapon({ id: 'huge', damage: 50 })],
    });
    const dryTarget = makeUnit({
      unitId: 'dry',
      position: { q: 1, r: -2 },
      weapons: [makeWeapon({ id: 'tiny', damage: 5 })],
    });
    const waterBot = new BotPlayer(new SeededRandom(4));
    const waterEvt = waterBot.playAttackPhase(
      dryAttacker,
      [submergedThreat, dryTarget],
      undefined,
      waterGrid,
    );
    expect(waterEvt?.payload.targetId).toBe('dry');
    expect(waterEvt?.payload.weapons).toEqual(['ml']);
  });

  it('uses retreating arcAttacker (no torso twist) during target selection so retreating bots pick legal rear-arc shots', () => {
    const retreating = makeUnit({
      unitId: 'retreater',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      torsoTwist: 'right',
      secondaryFacing: Facing.Northeast,
      isRetreating: true,
      weapons: [
        makeWeapon({
          id: 'front-ppc',
          name: 'PPC',
          location: 'RIGHT_TORSO',
          mountingArc: FiringArc.Front,
          shortRange: 6,
          mediumRange: 12,
          longRange: 18,
          damage: 10,
          heat: 10,
        }),
        makeWeapon({
          id: 'rear-ml',
          name: 'Medium Laser',
          location: 'CENTER_TORSO',
          mountingArc: FiringArc.Rear,
          damage: 5,
          heat: 3,
        }),
      ],
    });
    // Southeast (2,0) is in Front arc ONLY if torso twist (+1 -> Northeast) were honored;
    // with retreat suppressing torso twist, Southeast is in Right arc (neither front-ppc nor rear-ml covers it).
    const twistOnlyTarget = makeUnit({
      unitId: 'twist-only',
      position: { q: 2, r: 0 },
      weapons: [makeWeapon({ id: 'huge', damage: 50 })],
    });
    // South (0,2) is directly Rear -> covered by rear-ml.
    const rearTarget = makeUnit({
      unitId: 'rear-legal',
      position: { q: 0, r: 2 },
      weapons: [makeWeapon({ id: 'small', damage: 5 })],
    });

    const bot = new BotPlayer(new SeededRandom(5));
    const evt = bot.playAttackPhase(retreating, [twistOnlyTarget, rearTarget]);
    expect(evt?.payload.targetId).toBe('rear-legal');
    expect(evt?.payload.weapons).toEqual(['rear-ml']);
  });

  it('prevents Veteran crit-seeking and 0-score ties from choosing an unplannable target over a legal alternative', () => {
    const grid = makeGrid(6);
    const attacker = makeUnit({
      unitId: 'vet-1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      weapons: [
        makeWeapon({
          id: 'front-ml',
          name: 'Medium Laser',
          mountingArc: FiringArc.Front,
        }),
      ],
    });
    const exposedRearTarget = makeUnit({
      unitId: 'exposed-rear',
      position: { q: 0, r: 2 },
      structureState: OPEN_TORSO_STRUCTURE,
      weapons: [makeWeapon({ id: 'e-big', damage: 30 })],
    });
    const freshFrontTarget = makeUnit({
      unitId: 'fresh-front',
      position: { q: 0, r: -2 },
      weapons: [makeWeapon({ id: 'e-small', damage: 5 })],
    });
    const disarmedFrontTarget = makeUnit({
      unitId: 'disarmed-front',
      position: { q: 0, r: -2 },
      weapons: [],
    });

    // Veteran crit-seeking must score impossible unplannable target as 0.
    expect(
      scoreTarget(
        attacker,
        exposedRearTarget,
        {
          heatLookaheadTurns: 1,
          ammoConservationWeight: 0.5,
          weaponModeSelection: true,
          critSeekingWeight: 25,
        },
        { grid, enforceWeaponPlanningLegality: true },
      ),
    ).toBe(0);

    const vetBot = new BotPlayer(new SeededRandom(9), VETERAN_BEHAVIOR);
    const vetEvt = vetBot.playAttackPhase(
      attacker,
      [exposedRearTarget, freshFrontTarget],
      undefined,
      grid,
    );
    expect(vetEvt?.payload.targetId).toBe('fresh-front');

    // Even when the legal target has threat 0 (disarmed), it must still beat
    // an unplannable target instead of tying at 0 and picking the unplannable one.
    const attackAI = new AttackAI();
    for (let seed = 1; seed <= 10; seed++) {
      const picked = attackAI.selectTarget(
        [exposedRearTarget, disarmedFrontTarget],
        new SeededRandom(seed),
        attacker,
        undefined,
        { grid, enforceWeaponPlanningLegality: true },
      );
      expect(picked?.unitId).toBe('disarmed-front');
    }
  });

  it('preserves real legal indirect fire while still excluding out-of-arc indirect mounts behind cover', () => {
    const grid = makeGrid(12, {
      '0,-2': { elevation: 3 },
      '0,2': { elevation: 3 },
    });
    const lrmAttacker = makeUnit({
      unitId: 'lrm-1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      weapons: [
        makeWeapon({
          id: 'lrm-20',
          name: 'LRM-20',
          location: 'LEFT_TORSO',
          mountingArc: FiringArc.Front,
          shortRange: 7,
          mediumRange: 14,
          longRange: 21,
          minRange: 6,
          damage: 20,
          heat: 6,
          ammoPerTon: 6,
        }),
      ],
      ammo: { 'lrm-20': 6 },
    });
    const frontIndirectTarget = makeUnit({
      unitId: 'front-behind-hill',
      position: { q: 0, r: -7 },
      weapons: [makeWeapon({ id: 'e1', damage: 25 })],
    });
    const rearIndirectTarget = makeUnit({
      unitId: 'rear-behind-hill',
      position: { q: 0, r: 7 },
      weapons: [makeWeapon({ id: 'e2', damage: 40 })],
    });
    const directLowThreat = makeUnit({
      unitId: 'front-open-low',
      position: { q: 3, r: -7 },
      weapons: [makeWeapon({ id: 'e3', damage: 5 })],
    });

    const bot = new BotPlayer(new SeededRandom(11));
    const evt = bot.playAttackPhase(
      lrmAttacker,
      [rearIndirectTarget, directLowThreat, frontIndirectTarget],
      undefined,
      grid,
    );
    expect(evt?.payload.targetId).toBe('front-behind-hill');
    expect(evt?.payload.weapons).toEqual(['lrm-20']);
  });

  it('keeps boardless coarse fallback, physical attack priority free of ranged-only arc penalties, reach-only getValidTargets, and 1-draw RNG cadence', () => {
    const attacker = makeUnit({
      unitId: 'a1',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      weapons: [
        makeWeapon({
          id: 'front-ml',
          name: 'Medium Laser',
          mountingArc: FiringArc.Front,
        }),
      ],
    });
    const rearHeavy = makeUnit({
      unitId: 'rear-heavy',
      position: { q: 0, r: 1 },
      weapons: [makeWeapon({ id: 'ac20', damage: 20 })],
    });
    const frontLight = makeUnit({
      unitId: 'front-light',
      position: { q: 0, r: -1 },
      weapons: [makeWeapon({ id: 'sl', damage: 3 })],
    });

    // 1. Coarse boardless scoreTarget still gives positive score without planning legality.
    expect(scoreTarget(attacker, rearHeavy)).toBeGreaterThan(
      scoreTarget(attacker, frontLight),
    );

    // 2. Physical attack priority ignores ranged-only front mountingArc and picks rearHeavy.
    const meleeBot = new BotPlayer(new SeededRandom(15));
    const meleeEvt = meleeBot.playPhysicalAttackPhase(attacker, [
      frontLight,
      rearHeavy,
    ]);
    expect(meleeEvt?.type).toBe(GameEventType.PhysicalAttackDeclared);
    expect(meleeEvt?.payload.targetId).toBe('rear-heavy');

    // 3. getValidTargets stays reach-only (includes rear target even when out of arc).
    const attackAI = new AttackAI();
    expect(
      attackAI
        .getValidTargets(attacker, [rearHeavy, frontLight])
        .map((u) => u.unitId),
    ).toEqual(['rear-heavy', 'front-light']);

    // 4. 1-draw SeededRandom cadence is preserved even when 0 targets are plannable.
    const rngEnforced = new SeededRandom(77);
    const rngLegacy = new SeededRandom(77);
    attackAI.selectTarget([rearHeavy], rngEnforced, attacker, undefined, {
      enforceWeaponPlanningLegality: true,
    });
    attackAI.selectTarget([rearHeavy], rngLegacy, attacker);
    expect(rngEnforced.next()).toBe(rngLegacy.next());
  });
});

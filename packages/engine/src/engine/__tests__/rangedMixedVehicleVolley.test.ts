/**
 * Mixed vehicle chin-turret + body/side volley to-hit agreement tests.
 *
 * Local rule, in `weaponAttackBuilder.RULES.md`: charges +1
 * (`Chin Turret Pivot`) only on weapons mounted in a pivoted `TurretType.CHIN`
 * turret, never on body or sponson weapons, unpivoted turrets, or non-chin
 * turrets.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:79-87`
 *   evaluates ranged to-hit per weapon (`weaponId`), not once per volley.
 * - `megamek/src/megamek/common/units/Tank.java:1246-1308` separates turret
 *   mounts (`LOC_TURRET`/`LOC_TURRET_2`, secondary arc) from chassis body
 *   mounts (`LOC_FRONT`/`LOC_LEFT`/`LOC_RIGHT`/`LOC_REAR`).
 * - `megamek/src/megamek/common/units/VTOL.java:80-86` places the VTOL chin
 *   turret on `LOC_TURRET`.
 * Note: the +1 chin-turret pivot to-hit penalty is a local MekStation
 * rule, not a MegaMek Java to-hit modifier.
 */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IToHitModifier,
} from '@/types/gameplay';

import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GameSide,
  RangeBracket,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import {
  declareAttack,
  advancePhase,
  hydrateGameSessionFromEvents,
  pivotVehicleTurret,
  isOwnedGameSession,
  resolveAttack,
} from '@/utils/gameplay/gameSession';
import { buildDeclaredAttackToHit } from '@/utils/gameplay/gameSessionCore.attackToHit';
import { markTurretPivoted } from '@/utils/gameplay/vehicleTurretLifecycle';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import {
  buildWeaponAttackSession,
  makeGrid,
  newEvents,
} from './attackSessionFixtures';
import {
  declaration,
  forecast,
  plan,
  simulate,
} from './rangedAttackAgreementFixtures';
import { chinVehicleInit, makeVehicleLaser } from './rangedVehicleFixtures';

const CHIN_PIVOT_MODIFIER = 'Chin Turret Pivot';
const grid = makeGrid(8);

interface IVehicleVolleyContext {
  readonly name: string;
  readonly attacker: Partial<IGameUnit>;
  readonly targetPosition: IHexCoordinate;
  readonly targetFacing: Facing;
  /** Where the chin turret turns to bring the target into its arc. */
  readonly turretFacing: Facing;
  readonly chinWeapon: IWeapon;
  readonly bodyWeapon: IWeapon;
}

const CONTEXTS: readonly IVehicleVolleyContext[] = [
  {
    name: 'tracked front hull + chin turret (front arc)',
    attacker: {
      unitType: UnitType.VEHICLE,
      vehicleInit: chinVehicleInit(GroundMotionType.TRACKED),
    },
    targetPosition: { q: 0, r: -2 },
    targetFacing: Facing.South,
    turretFacing: Facing.Northeast,
    chinWeapon: makeVehicleLaser(
      'chin-front-laser',
      VehicleLocation.TURRET,
      true,
      TurretType.CHIN,
    ),
    bodyWeapon: makeVehicleLaser(
      'body-front-laser',
      VehicleLocation.FRONT,
      false,
    ),
  },
  {
    name: 'grounded VTOL left side + chin turret (left arc)',
    attacker: {
      unitType: UnitType.VTOL,
      vehicleInit: chinVehicleInit(GroundMotionType.VTOL),
    },
    targetPosition: { q: -2, r: 2 },
    targetFacing: Facing.Northeast,
    turretFacing: Facing.Southwest,
    chinWeapon: makeVehicleLaser(
      'chin-vtol-laser',
      VTOLLocation.TURRET,
      true,
      TurretType.CHIN,
    ),
    bodyWeapon: makeVehicleLaser('body-left-laser', VTOLLocation.LEFT, false),
  },
];

const MOUNT_ORDERS = ['turret-first', 'body-first'] as const;
type MountOrder = (typeof MOUNT_ORDERS)[number];

function orderWeapons(
  ctx: IVehicleVolleyContext,
  order: MountOrder,
): readonly IWeapon[] {
  return order === 'turret-first'
    ? [ctx.chinWeapon, ctx.bodyWeapon]
    : [ctx.bodyWeapon, ctx.chinWeapon];
}

function buildContextSession(
  ctx: IVehicleVolleyContext,
  options: {
    readonly pivoted?: boolean;
    readonly turretType?: TurretType;
  } = {},
): IGameSession {
  const vehicleInit = ctx.attacker.vehicleInit!;
  const session = buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
        details: {
          ...ctx.attacker,
          vehicleInit: {
            ...vehicleInit,
            ...(options.turretType !== undefined
              ? { turretType: options.turretType }
              : {}),
          },
        },
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: ctx.targetPosition,
        facing: ctx.targetFacing,
      },
    ],
  });

  if (!options.pivoted) return session;

  const combat = session.currentState.units.p1.combatState;
  if (combat?.kind !== 'vehicle') throw new Error('Missing vehicle fixture');
  if (combat.state.turretType !== TurretType.NONE) {
    return pivotVehicleTurret(session, 'p1', ctx.turretFacing);
  }
  // A turretless vehicle cannot pivot. Exercise corrupted input on pure paths only.
  const p1 = {
    ...session.currentState.units.p1,
    combatState: { ...combat, state: markTurretPivoted(combat.state) },
  };
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: { ...session.currentState.units, p1 },
    },
  };
}

describe('recorded vehicle pivot', () => {
  const ctx = CONTEXTS[0];
  it('preserves the chassis facing and the current turn pivot through a round trip', () => {
    const initial = buildContextSession(ctx);
    const pivoted = pivotVehicleTurret(initial, 'p1', Facing.Northeast);
    expect(isOwnedGameSession(pivoted)).toBe(true);
    expect(newEvents(initial, pivoted)).toMatchObject([
      {
        type: GameEventType.FacingChanged,
        payload: { unitId: 'p1', secondaryFacing: Facing.Northeast },
      },
    ]);
    expect(pivoted.currentState.units.p1).toMatchObject({
      facing: Facing.North,
      secondaryFacing: Facing.Northeast,
    });
    const centered = pivotVehicleTurret(pivoted, 'p1', Facing.North);
    const recovered = hydrateGameSessionFromEvents(
      centered.id,
      JSON.parse(JSON.stringify(centered.events)),
    );
    expect(forecast(recovered, ctx.chinWeapon, grid)).toBe(5);
    expect(forecast(recovered, ctx.bodyWeapon, grid)).toBe(4);
    let next = recovered;
    for (let i = 0; i < 6; i++) next = advancePhase(next);
    expect(next.currentState.turn).toBe(recovered.currentState.turn + 1);
    expect(forecast(next, ctx.chinWeapon, grid)).toBe(4);
  });

  it('rejects no-ops, invalid facings, an unavailable turret and a late pivot without appending', () => {
    const initial = buildContextSession(ctx);
    for (const facing of [Facing.North, -1, 6, 1.5, NaN])
      expect(pivotVehicleTurret(initial, 'p1', facing)).toBe(initial);
    for (const id of ['e1', 'missing'])
      expect(pivotVehicleTurret(initial, id, Facing.South)).toBe(initial);
    const turretless = buildContextSession(ctx, {
      turretType: TurretType.NONE,
    });
    expect(pivotVehicleTurret(turretless, 'p1', Facing.South)).toBe(turretless);
    const physical = advancePhase(initial);
    expect(pivotVehicleTurret(physical, 'p1', Facing.South)).toBe(physical);
    const declared = declareAttack(
      initial,
      'p1',
      'e1',
      buildWeaponAttacks([ctx.bodyWeapon.id], [ctx.bodyWeapon]),
      2,
      RangeBracket.Short,
    );
    expect(pivotVehicleTurret(declared, 'p1', Facing.South)).toBe(declared);
  });
});

function volleyPlan(weapons: readonly IWeapon[]): IAttackEvent {
  const base = plan(weapons[0]);
  return {
    ...base,
    payload: {
      ...base.payload,
      weapons: weapons.map((w) => w.id),
    },
  };
}

function chinPivotValues(
  modifiers: readonly IToHitModifier[] | undefined,
): number[] {
  return (modifiers ?? [])
    .filter((m) => m.name === CHIN_PIVOT_MODIFIER)
    .map((m) => m.value);
}

function resolvedPayloads(
  events: readonly IGameEvent[],
): readonly IAttackResolvedPayload[] {
  return events
    .filter((e) => e.type === GameEventType.AttackResolved)
    .map((e) => e.payload as IAttackResolvedPayload);
}

function resolveDeclaredAtRoll(
  declaredSession: IGameSession,
  beforeCount: number,
  roster: readonly IWeapon[],
  die: number,
  board = grid,
) {
  const shotEvent = declaredSession.events
    .slice(beforeCount)
    .find((e) => e.type === GameEventType.AttackDeclared);
  if (!shotEvent) throw new Error('Expected AttackDeclared event');
  const d6 = jest.fn(() => die);
  const resolved = resolveAttack(
    declaredSession,
    shotEvent,
    () => roll2d6(d6),
    d6,
    new Map([['p1', roster]]),
    board,
  );
  return {
    declaredEvent: shotEvent,
    payload: shotEvent.payload as IAttackDeclaredPayload,
    resolved: resolvedPayloads(newEvents(declaredSession, resolved)),
  };
}

function expectMixedPivotedPayloadAndRoll(
  ctx: IVehicleVolleyContext,
  weapons: readonly IWeapon[],
  payload: IAttackDeclaredPayload,
  resolved: readonly IAttackResolvedPayload[],
): void {
  expect(payload.weapons).toEqual(weapons.map((w) => w.id));
  // Preserve existing volley-level summary meaning: mixed turret/body volleys
  // keep the unpenalized base summary without over-stamping Chin Turret Pivot.
  expect(payload.toHitNumber).toBe(4);
  expect(chinPivotValues(payload.modifiers)).toEqual([]);

  const byId = new Map(
    (payload.weaponAttacks ?? []).map((entry) => [entry.weaponId, entry]),
  );
  const chinEntry = byId.get(ctx.chinWeapon.id);
  const bodyEntry = byId.get(ctx.bodyWeapon.id);
  expect(chinEntry).toBeDefined();
  expect(bodyEntry).toBeDefined();
  expect(chinEntry?.toHitNumber ?? payload.toHitNumber).toBe(5);
  expect(chinPivotValues(chinEntry?.modifiers ?? payload.modifiers)).toEqual([
    1,
  ]);
  expect(bodyEntry?.toHitNumber ?? payload.toHitNumber).toBe(4);
  expect(chinPivotValues(bodyEntry?.modifiers ?? payload.modifiers)).toEqual(
    [],
  );

  // Actual 2d6 roll of 4 (2 + 2): chin turret (TN 5) misses, body (TN 4) hits.
  expect(resolved).toHaveLength(2);
  expect(resolved).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        weaponId: ctx.chinWeapon.id,
        roll: 4,
        toHitNumber: 5,
        hit: false,
      }),
      expect.objectContaining({
        weaponId: ctx.bodyWeapon.id,
        roll: 4,
        toHitNumber: 4,
        hit: true,
      }),
    ]),
  );
}

function expectCompactShortRangeUniformPayload(
  payload: IAttackDeclaredPayload,
  expectedToHit: number,
  expectChinModifier: boolean,
): void {
  expect(payload.range).toBeUndefined();
  expect(payload.toHitNumber).toBe(expectedToHit);
  expect(chinPivotValues(payload.modifiers)).toEqual(
    expectChinModifier ? [1] : [],
  );
  expect(payload.weaponAttacks?.length).toBeGreaterThan(0);
  for (const attack of payload.weaponAttacks ?? []) {
    expect(attack).not.toHaveProperty('toHitNumber');
    expect(attack).not.toHaveProperty('modifiers');
  }
}

describe.each(CONTEXTS)(
  'mixed vehicle chin-turret/body volley: $name',
  (ctx) => {
    describe.each(MOUNT_ORDERS)('mount order: %s', (order) => {
      const weapons = orderWeapons(ctx, order);

      it('projects per-weapon TN and modifiers while preserving base volley summary and AI forecast', () => {
        const pivoted = buildContextSession(ctx, { pivoted: true });
        const weaponAttacks = buildWeaponAttacks(
          weapons.map((w) => w.id),
          weapons,
          'p1',
        );
        const projected = deriveCommittedAttackProjection({
          input: {
            session: pivoted,
            attackerId: 'p1',
            targetId: 'e1',
            weaponIds: weapons.map((w) => w.id),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid,
          },
          weaponAttacks,
          targetHex: ctx.targetPosition,
        });

        expect(projected).toBeDefined();
        expect(projected?.attackable).toBe(true);
        expect(projected?.toHitNumber).toBe(4);
        expect(chinPivotValues(projected?.toHitModifiers)).toEqual([]);

        const optionById = new Map(
          (projected?.weaponRangeOptions ?? []).map((opt) => [
            opt.weaponId,
            opt,
          ]),
        );
        expect(optionById.get(ctx.chinWeapon.id)?.toHitNumber).toBe(5);
        expect(
          chinPivotValues(optionById.get(ctx.chinWeapon.id)?.toHitModifiers),
        ).toEqual([1]);
        expect(optionById.get(ctx.bodyWeapon.id)?.toHitNumber).toBe(4);
        expect(
          chinPivotValues(optionById.get(ctx.bodyWeapon.id)?.toHitModifiers),
        ).toEqual([]);

        expect(forecast(pivoted, ctx.chinWeapon, grid)).toBe(5);
        expect(forecast(pivoted, ctx.bodyWeapon, grid)).toBe(4);
      });

      it('computes per-weapon TN and modifiers in pure buildDeclaredAttackToHit while keeping base summary', () => {
        const pivoted = buildContextSession(ctx, { pivoted: true });
        const weaponAttacks = buildWeaponAttacks(
          weapons.map((w) => w.id),
          weapons,
          'p1',
        );
        const result = buildDeclaredAttackToHit(
          {
            session: pivoted,
            attackerId: 'p1',
            targetId: 'e1',
            weapons: weaponAttacks,
            range: 2,
            rangeBracket: RangeBracket.Short,
            indirectFireResolutionInput: undefined,
            targetHex: ctx.targetPosition,
            targetPartialCover: false,
            interveningTerrainEffects: [],
            targetTerrainModifier: null,
          },
          {
            attacker: pivoted.units[0],
            attackerUnit: pivoted.currentState.units.p1,
            targetUnit: pivoted.currentState.units.e1,
          },
        );

        expect(result.finalToHit).toBe(4);
        expect(chinPivotValues(result.modifiers)).toEqual([]);
        expect(result.weaponToHits).toHaveLength(2);

        const chinIndex = weapons.findIndex((w) => w.id === ctx.chinWeapon.id);
        const bodyIndex = weapons.findIndex((w) => w.id === ctx.bodyWeapon.id);
        expect(result.weaponToHits?.[chinIndex]?.toHitNumber).toBe(5);
        expect(
          chinPivotValues(result.weaponToHits?.[chinIndex]?.modifiers),
        ).toEqual([1]);
        expect(result.weaponToHits?.[bodyIndex]?.toHitNumber).toBe(4);
        expect(
          chinPivotValues(result.weaponToHits?.[bodyIndex]?.modifiers),
        ).toEqual([]);
      });

      it('resolves per-weapon TN, modifiers, and actual roll in the simulation runner', () => {
        const pivoted = buildContextSession(ctx, { pivoted: true });
        const run = simulate(
          pivoted,
          weapons[0],
          volleyPlan(weapons),
          2,
          grid,
          weapons,
        );
        const declared = run.events
          .filter((e) => e.type === GameEventType.AttackDeclared)
          .map((e) => e.payload as IAttackDeclaredPayload);
        const resolved = resolvedPayloads(run.events);

        expect(declared.map((d) => d.weapons)).toEqual(
          weapons.map((w) => [w.id]),
        );
        const byWeapon = new Map(declared.map((d) => [d.weapons[0], d]));
        expect(byWeapon.get(ctx.chinWeapon.id)?.toHitNumber).toBe(5);
        expect(
          chinPivotValues(byWeapon.get(ctx.chinWeapon.id)?.modifiers),
        ).toEqual([1]);
        expect(byWeapon.get(ctx.bodyWeapon.id)?.toHitNumber).toBe(4);
        expect(
          chinPivotValues(byWeapon.get(ctx.bodyWeapon.id)?.modifiers),
        ).toEqual([]);

        expect(resolved).toEqual([
          expect.objectContaining({
            weaponId: weapons[0].id,
            roll: 4,
            toHitNumber: weapons[0].id === ctx.chinWeapon.id ? 5 : 4,
            hit: weapons[0].id !== ctx.chinWeapon.id,
          }),
          expect.objectContaining({
            weaponId: weapons[1].id,
            roll: 4,
            toHitNumber: weapons[1].id === ctx.chinWeapon.id ? 5 : 4,
            hit: weapons[1].id !== ctx.chinWeapon.id,
          }),
        ]);
      });

      it.each(['with-grid', 'gridless'] as const)(
        'applies per-weapon TN, modifiers, and roll in interactive session (%s)',
        (mode) => {
          const pivoted = buildContextSession(ctx, { pivoted: true });
          const declared = applyInteractiveSessionAttack({
            session: pivoted,
            attackerId: 'p1',
            targetId: 'e1',
            weaponIds: weapons.map((w) => w.id),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid: mode === 'with-grid' ? grid : undefined,
          });
          const { payload, resolved } = resolveDeclaredAtRoll(
            declared,
            pivoted.events.length,
            weapons,
            2,
            mode === 'with-grid' ? grid : undefined,
          );
          expectMixedPivotedPayloadAndRoll(ctx, weapons, payload, resolved);
        },
      );

      it.each(['with-grid', 'gridless'] as const)(
        'applies per-weapon TN, modifiers, and roll in complete GameEngine AI declaration helper (%s)',
        (mode) => {
          const pivoted = buildContextSession(ctx, { pivoted: true });
          const declared = declareAuthoritativeAIAttack({
            session: pivoted,
            attackerId: 'p1',
            attackEvent: volleyPlan(weapons),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid: mode === 'with-grid' ? grid : undefined,
            compactRedundantEnrichment: true,
          });
          const { payload, resolved } = resolveDeclaredAtRoll(
            declared,
            pivoted.events.length,
            weapons,
            2,
            mode === 'with-grid' ? grid : undefined,
          );
          expectMixedPivotedPayloadAndRoll(ctx, weapons, payload, resolved);
        },
      );

      it('applies per-weapon TN, modifiers, and roll in plain raw declareAttack', () => {
        const pivoted = buildContextSession(ctx, { pivoted: true });
        const weaponAttacks = buildWeaponAttacks(
          weapons.map((w) => w.id),
          weapons,
          'p1',
        );
        const declared = declareAttack(
          pivoted,
          'p1',
          'e1',
          weaponAttacks,
          2,
          RangeBracket.Short,
          undefined,
          ctx.targetPosition,
        );
        const { payload, resolved } = resolveDeclaredAtRoll(
          declared,
          pivoted.events.length,
          weapons,
          2,
        );
        expectMixedPivotedPayloadAndRoll(ctx, weapons, payload, resolved);
      });
    });
  },
);

describe('mixed vehicle mounts combined with mixed weapon categories', () => {
  const ctx = CONTEXTS[0];
  const chinLaser = ctx.chinWeapon;
  // Controlled ballistic body weapon with identical 3/6/9 Short range and 0 minRange
  // so category differs without introducing any range/min-range difference.
  const bodyAutocannon: IWeapon = {
    ...ctx.bodyWeapon,
    id: 'body-front-ac',
    name: 'Autocannon/2',
    ammoPerTon: 45,
  };

  it.each([
    ['turret-first', [chinLaser, bodyAutocannon]],
    ['body-first', [bodyAutocannon, chinLaser]],
  ] as const)(
    'retains Chin Turret Pivot on the turret weapon when categories also differ (%s)',
    (_label, weapons) => {
      const pivoted = buildContextSession(ctx, { pivoted: true });
      const weaponAttacks = buildWeaponAttacks(
        weapons.map((w) => w.id),
        weapons,
        'p1',
      );
      const result = buildDeclaredAttackToHit(
        {
          session: pivoted,
          attackerId: 'p1',
          targetId: 'e1',
          weapons: weaponAttacks,
          range: 2,
          rangeBracket: RangeBracket.Short,
          indirectFireResolutionInput: undefined,
          targetHex: ctx.targetPosition,
          targetPartialCover: false,
          interveningTerrainEffects: [],
          targetTerrainModifier: null,
        },
        {
          attacker: pivoted.units[0],
          attackerUnit: pivoted.currentState.units.p1,
          targetUnit: pivoted.currentState.units.e1,
        },
      );

      expect(result.finalToHit).toBe(4);
      expect(chinPivotValues(result.modifiers)).toEqual([]);
      const chinIndex = weapons.findIndex((w) => w.id === chinLaser.id);
      const bodyIndex = weapons.findIndex((w) => w.id === bodyAutocannon.id);
      expect(result.weaponToHits?.[chinIndex]?.toHitNumber).toBe(5);
      expect(
        chinPivotValues(result.weaponToHits?.[chinIndex]?.modifiers),
      ).toEqual([1]);
      expect(result.weaponToHits?.[bodyIndex]?.toHitNumber).toBe(4);
      expect(
        chinPivotValues(result.weaponToHits?.[bodyIndex]?.modifiers),
      ).toEqual([]);
    },
  );
});

describe('homogeneous short-range compact declarations', () => {
  const ctx = CONTEXTS[0];
  const chinWeapons = [
    ctx.chinWeapon,
    makeVehicleLaser(
      'chin-front-laser-2',
      VehicleLocation.TURRET,
      true,
      TurretType.CHIN,
    ),
  ];
  const bodyWeapons = [
    ctx.bodyWeapon,
    makeVehicleLaser('body-front-laser-2', VehicleLocation.FRONT, false),
  ];

  it('keeps homogeneous pivoted chin-turret declarations compact in buildDeclaredAttackToHit and projection', () => {
    const pivoted = buildContextSession(ctx, { pivoted: true });
    const weaponAttacks = buildWeaponAttacks(
      chinWeapons.map((w) => w.id),
      chinWeapons,
      'p1',
    );
    const raw = buildDeclaredAttackToHit(
      {
        session: pivoted,
        attackerId: 'p1',
        targetId: 'e1',
        weapons: weaponAttacks,
        range: 2,
        rangeBracket: RangeBracket.Short,
        indirectFireResolutionInput: undefined,
        targetHex: ctx.targetPosition,
        targetPartialCover: false,
        interveningTerrainEffects: [],
        targetTerrainModifier: null,
      },
      {
        attacker: pivoted.units[0],
        attackerUnit: pivoted.currentState.units.p1,
        targetUnit: pivoted.currentState.units.e1,
      },
    );
    expect(raw.finalToHit).toBe(5);
    expect(chinPivotValues(raw.modifiers)).toEqual([1]);
    expect(raw.weaponToHits).toBeUndefined();

    const projected = deriveCommittedAttackProjection({
      input: {
        session: pivoted,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: chinWeapons.map((w) => w.id),
        weaponsByUnit: new Map([['p1', chinWeapons]]),
        grid,
      },
      weaponAttacks,
      targetHex: ctx.targetPosition,
    });
    expect(projected?.toHitNumber).toBe(5);
    expect(chinPivotValues(projected?.toHitModifiers)).toEqual([1]);
    expect(projected?.weaponRangeOptions.map((o) => o.toHitNumber)).toEqual([
      5, 5,
    ]);
  });

  it('keeps homogeneous pivoted chin-turret declarations compact in complete AI helper and raw declareAttack', () => {
    const pivoted = buildContextSession(ctx, { pivoted: true });
    const complete = declareAuthoritativeAIAttack({
      session: pivoted,
      attackerId: 'p1',
      attackEvent: volleyPlan(chinWeapons),
      weaponsByUnit: new Map([['p1', chinWeapons]]),
      grid,
      compactRedundantEnrichment: true,
    });
    const completeShot = declaration(newEvents(pivoted, complete));
    expectCompactShortRangeUniformPayload(completeShot, 5, true);

    const raw = declareAttack(
      pivoted,
      'p1',
      'e1',
      buildWeaponAttacks(
        chinWeapons.map((w) => w.id),
        chinWeapons,
        'p1',
      ),
      2,
      RangeBracket.Short,
      undefined,
      ctx.targetPosition,
    );
    const { payload, resolved } = resolveDeclaredAtRoll(
      raw,
      pivoted.events.length,
      chinWeapons,
      2,
    );
    expectCompactShortRangeUniformPayload(payload, 5, true);
    expect(resolved).toEqual([
      expect.objectContaining({
        weaponId: chinWeapons[0].id,
        toHitNumber: 5,
        hit: false,
      }),
      expect.objectContaining({
        weaponId: chinWeapons[1].id,
        toHitNumber: 5,
        hit: false,
      }),
    ]);
  });

  it('keeps homogeneous body-only short-range declarations compact on an owned session', () => {
    const owned = buildContextSession(ctx, { pivoted: false });
    expect(isOwnedGameSession(owned)).toBe(true);

    const complete = declareAuthoritativeAIAttack({
      session: owned,
      attackerId: 'p1',
      attackEvent: volleyPlan(bodyWeapons),
      weaponsByUnit: new Map([['p1', bodyWeapons]]),
      grid,
      compactRedundantEnrichment: true,
    });
    expectCompactShortRangeUniformPayload(
      declaration(newEvents(owned, complete)),
      4,
      false,
    );

    const raw = declareAttack(
      owned,
      'p1',
      'e1',
      buildWeaponAttacks(
        bodyWeapons.map((w) => w.id),
        bodyWeapons,
        'p1',
      ),
      2,
      RangeBracket.Short,
      undefined,
      ctx.targetPosition,
    );
    expectCompactShortRangeUniformPayload(
      declaration(newEvents(owned, raw)),
      4,
      false,
    );
  });
});

describe('negative controls: no pivot, non-chin turret, and no turret', () => {
  // Only a target ahead of the hull is in a chin turret's arc without a pivot.
  it.each(CONTEXTS.slice(0, 1))(
    'applies no pivot modifier and keeps compact declarations when chin turret did not pivot ($name)',
    (ctx) => {
      for (const order of MOUNT_ORDERS) {
        const weapons = orderWeapons(ctx, order);
        const owned = buildContextSession(ctx, { pivoted: false });
        expect(isOwnedGameSession(owned)).toBe(true);
        const weaponAttacks = buildWeaponAttacks(
          weapons.map((w) => w.id),
          weapons,
          'p1',
        );

        const projected = deriveCommittedAttackProjection({
          input: {
            session: owned,
            attackerId: 'p1',
            targetId: 'e1',
            weaponIds: weapons.map((w) => w.id),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid,
          },
          weaponAttacks,
          targetHex: ctx.targetPosition,
        });
        expect(projected?.toHitNumber).toBe(4);
        expect(chinPivotValues(projected?.toHitModifiers)).toEqual([]);
        expect(projected?.weaponRangeOptions.map((o) => o.toHitNumber)).toEqual(
          [4, 4],
        );

        const rawCalc = buildDeclaredAttackToHit(
          {
            session: owned,
            attackerId: 'p1',
            targetId: 'e1',
            weapons: weaponAttacks,
            range: 2,
            rangeBracket: RangeBracket.Short,
            indirectFireResolutionInput: undefined,
            targetHex: ctx.targetPosition,
            targetPartialCover: false,
            interveningTerrainEffects: [],
            targetTerrainModifier: null,
          },
          {
            attacker: owned.units[0],
            attackerUnit: owned.currentState.units.p1,
            targetUnit: owned.currentState.units.e1,
          },
        );
        expect(rawCalc.finalToHit).toBe(4);
        expect(chinPivotValues(rawCalc.modifiers)).toEqual([]);
        expect(rawCalc.weaponToHits).toBeUndefined();

        for (const mode of ['with-grid', 'gridless'] as const) {
          const board = mode === 'with-grid' ? grid : undefined;
          const interactive = applyInteractiveSessionAttack({
            session: owned,
            attackerId: 'p1',
            targetId: 'e1',
            weaponIds: weapons.map((w) => w.id),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid: board,
          });
          const interactiveResult = resolveDeclaredAtRoll(
            interactive,
            owned.events.length,
            weapons,
            2,
            board,
          );
          expect(interactiveResult.payload.toHitNumber).toBe(4);
          expect(chinPivotValues(interactiveResult.payload.modifiers)).toEqual(
            [],
          );
          expect(interactiveResult.resolved).toEqual(
            expect.arrayContaining(
              weapons.map((w) =>
                expect.objectContaining({
                  weaponId: w.id,
                  roll: 4,
                  toHitNumber: 4,
                  hit: true,
                }),
              ),
            ),
          );

          const complete = declareAuthoritativeAIAttack({
            session: owned,
            attackerId: 'p1',
            attackEvent: volleyPlan(weapons),
            weaponsByUnit: new Map([['p1', weapons]]),
            grid: board,
            compactRedundantEnrichment: true,
          });
          const completeResult = resolveDeclaredAtRoll(
            complete,
            owned.events.length,
            weapons,
            2,
            board,
          );
          expectCompactShortRangeUniformPayload(
            completeResult.payload,
            4,
            false,
          );
          expect(completeResult.resolved).toEqual(
            expect.arrayContaining(
              weapons.map((w) =>
                expect.objectContaining({
                  weaponId: w.id,
                  roll: 4,
                  toHitNumber: 4,
                  hit: true,
                }),
              ),
            ),
          );
        }

        const rawDeclared = declareAttack(
          owned,
          'p1',
          'e1',
          weaponAttacks,
          2,
          RangeBracket.Short,
          undefined,
          ctx.targetPosition,
        );
        const rawResult = resolveDeclaredAtRoll(
          rawDeclared,
          owned.events.length,
          weapons,
          2,
        );
        expectCompactShortRangeUniformPayload(rawResult.payload, 4, false);
        expect(
          rawResult.resolved.every((r) => r.toHitNumber === 4 && r.hit),
        ).toBe(true);

        const runner = simulate(
          owned,
          weapons[0],
          volleyPlan(weapons),
          2,
          grid,
          weapons,
        );
        const runnerResolved = resolvedPayloads(runner.events);
        expect(runnerResolved).toHaveLength(2);
        expect(runnerResolved.every((r) => r.toHitNumber === 4 && r.hit)).toBe(
          true,
        );
      }
    },
  );

  it('applies no chin-pivot modifier on a standard SINGLE turret vehicle even if pivoted', () => {
    const ctx = CONTEXTS[0];
    const singleTurretLaser = makeVehicleLaser(
      'single-turret-laser',
      VehicleLocation.TURRET,
      true,
      TurretType.SINGLE,
    );
    const weapons = [singleTurretLaser, ctx.bodyWeapon];
    const pivoted = buildContextSession(ctx, {
      pivoted: true,
      turretType: TurretType.SINGLE,
    });
    const weaponAttacks = buildWeaponAttacks(
      weapons.map((w) => w.id),
      weapons,
      'p1',
    );

    const projected = deriveCommittedAttackProjection({
      input: {
        session: pivoted,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: weapons.map((w) => w.id),
        weaponsByUnit: new Map([['p1', weapons]]),
        grid,
      },
      weaponAttacks,
      targetHex: ctx.targetPosition,
    });
    expect(projected?.toHitNumber).toBe(4);
    expect(chinPivotValues(projected?.toHitModifiers)).toEqual([]);
    expect(projected?.weaponRangeOptions.map((o) => o.toHitNumber)).toEqual([
      4, 4,
    ]);

    const rawCalc = buildDeclaredAttackToHit(
      {
        session: pivoted,
        attackerId: 'p1',
        targetId: 'e1',
        weapons: weaponAttacks,
        range: 2,
        rangeBracket: RangeBracket.Short,
        indirectFireResolutionInput: undefined,
        targetHex: ctx.targetPosition,
        targetPartialCover: false,
        interveningTerrainEffects: [],
        targetTerrainModifier: null,
      },
      {
        attacker: pivoted.units[0],
        attackerUnit: pivoted.currentState.units.p1,
        targetUnit: pivoted.currentState.units.e1,
      },
    );
    expect(rawCalc.finalToHit).toBe(4);
    expect(chinPivotValues(rawCalc.modifiers)).toEqual([]);
    expect(rawCalc.weaponToHits).toBeUndefined();

    expect(forecast(pivoted, singleTurretLaser, grid)).toBe(4);
    expect(forecast(pivoted, ctx.bodyWeapon, grid)).toBe(4);

    const runner = simulate(
      pivoted,
      weapons[0],
      volleyPlan(weapons),
      2,
      grid,
      weapons,
    );
    expect(
      resolvedPayloads(runner.events).every(
        (r) => r.toHitNumber === 4 && r.hit,
      ),
    ).toBe(true);
  });

  it('applies no chin-pivot modifier on a no-turret vehicle across live paths and represented pivot state', () => {
    const ctx = CONTEXTS[0];
    const bodyWeapons = [
      ctx.bodyWeapon,
      makeVehicleLaser('no-turret-front-2', VehicleLocation.FRONT, false),
    ];

    // Owned no-turret vehicle across live declaration paths + runner.
    const owned = buildContextSession(ctx, {
      pivoted: false,
      turretType: TurretType.NONE,
    });
    expect(isOwnedGameSession(owned)).toBe(true);
    const weaponAttacks = buildWeaponAttacks(
      bodyWeapons.map((w) => w.id),
      bodyWeapons,
      'p1',
    );

    for (const mode of ['with-grid', 'gridless'] as const) {
      const board = mode === 'with-grid' ? grid : undefined;
      const complete = declareAuthoritativeAIAttack({
        session: owned,
        attackerId: 'p1',
        attackEvent: volleyPlan(bodyWeapons),
        weaponsByUnit: new Map([['p1', bodyWeapons]]),
        grid: board,
        compactRedundantEnrichment: true,
      });
      const completeResult = resolveDeclaredAtRoll(
        complete,
        owned.events.length,
        bodyWeapons,
        2,
        board,
      );
      expectCompactShortRangeUniformPayload(completeResult.payload, 4, false);
      expect(
        completeResult.resolved.every((r) => r.toHitNumber === 4 && r.hit),
      ).toBe(true);
    }

    const raw = declareAttack(
      owned,
      'p1',
      'e1',
      weaponAttacks,
      2,
      RangeBracket.Short,
      undefined,
      ctx.targetPosition,
    );
    const rawResult = resolveDeclaredAtRoll(
      raw,
      owned.events.length,
      bodyWeapons,
      2,
    );
    expectCompactShortRangeUniformPayload(rawResult.payload, 4, false);
    expect(rawResult.resolved.every((r) => r.toHitNumber === 4 && r.hit)).toBe(
      true,
    );

    // Defensive check: even if turretPivotedThisTurn is forcibly set on a
    // TurretType.NONE state, pure projection, to-hit, forecast, and runner
    // never emit Chin Turret Pivot.
    const forcedPivot = buildContextSession(ctx, {
      pivoted: true,
      turretType: TurretType.NONE,
    });
    const projected = deriveCommittedAttackProjection({
      input: {
        session: forcedPivot,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: bodyWeapons.map((w) => w.id),
        weaponsByUnit: new Map([['p1', bodyWeapons]]),
        grid,
      },
      weaponAttacks,
      targetHex: ctx.targetPosition,
    });
    expect(projected?.toHitNumber).toBe(4);
    expect(chinPivotValues(projected?.toHitModifiers)).toEqual([]);

    const rawCalc = buildDeclaredAttackToHit(
      {
        session: forcedPivot,
        attackerId: 'p1',
        targetId: 'e1',
        weapons: weaponAttacks,
        range: 2,
        rangeBracket: RangeBracket.Short,
        indirectFireResolutionInput: undefined,
        targetHex: ctx.targetPosition,
        targetPartialCover: false,
        interveningTerrainEffects: [],
        targetTerrainModifier: null,
      },
      {
        attacker: forcedPivot.units[0],
        attackerUnit: forcedPivot.currentState.units.p1,
        targetUnit: forcedPivot.currentState.units.e1,
      },
    );
    expect(rawCalc.finalToHit).toBe(4);
    expect(chinPivotValues(rawCalc.modifiers)).toEqual([]);
    expect(rawCalc.weaponToHits).toBeUndefined();

    expect(forecast(forcedPivot, bodyWeapons[0], grid)).toBe(4);
    const runner = simulate(
      forcedPivot,
      bodyWeapons[0],
      volleyPlan(bodyWeapons),
      2,
      grid,
      bodyWeapons,
    );
    expect(
      resolvedPayloads(runner.events).every(
        (r) => r.toHitNumber === 4 && r.hit,
      ),
    ).toBe(true);
  });
});

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IPhysicalAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type {
  IGameSession,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';
import type { IPhysicalAttackContext } from '@/utils/gameplay/gameSessionPhysicalHelpers';

import { withRuntimePhysicalWeaponLocationById } from '@/engine/InteractiveSession.physicalAttackContext';
import { physicalContextByUnit } from '@/engine/InteractiveSession.resolvers';
import { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { commitPhysicalAttackSelection } from '../PhysicalAttackPanel.commit';
import { EMPTY_DAMAGE } from '../PhysicalAttackPanel.helpers';
import {
  buildPhysicalAttackForecastInput,
  buildPhysicalAttackOptions,
} from '../PhysicalAttackPanel.model';
import { buildLayoutPreviewInputs } from './GameplayLayout.commandPreview.test-helpers';

const UNIT_WEAPONS: readonly IWeaponStatus[] = [
  {
    id: 'ct-ml-1',
    name: 'Medium Laser',
    location: 'CENTER_TORSO',
    destroyed: false,
    firedThisTurn: true,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
  },
  {
    id: 'la-ml-1',
    name: 'Medium Laser',
    location: 'LEFT_ARM',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
  },
  {
    id: 'ra-ml-1',
    name: 'Medium Laser',
    location: 'RIGHT_ARM',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
  },
  {
    id: 'll-flamer-1',
    name: 'Flamer',
    location: 'LEFT_LEG',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 2,
    ranges: { short: 1, medium: 2, long: 3 },
  },
];

function makeUnitState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    unitType: UnitType.BATTLEMECH,
    side,
    position,
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    gunnery: 4,
    piloting: 5,
    armor: { center_torso: 20 },
    structure: { center_torso: 10 },
    startingInternalStructure: { center_torso: 10 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    damageThisPhase: 0,
    componentDamage: EMPTY_DAMAGE,
    prone: false,
    shutdown: false,
    pendingPSRs: [],
    weaponsFiredThisTurn: [],
    jammedWeapons: [],
    ...overrides,
  };
}

function makeSession(
  attackerOverrides: Partial<IUnitGameState> = {},
  targetOverrides: Partial<IUnitGameState> = {},
): IGameSession {
  const attacker = makeUnitState(
    'p1',
    GameSide.Player,
    { q: 0, r: 0 },
    attackerOverrides,
  );
  const target = makeUnitState(
    'e1',
    GameSide.Opponent,
    { q: 1, r: 0 },
    targetOverrides,
  );
  return {
    id: 'session-phys-ui',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    config: {
      victoryConditions: ['elimination'],
      turnLimit: 0,
      mapRadius: 5,
      optionalRules: ['tacops_jump_jet_attack', 'tacops_grappling'],
    },
    units: [
      {
        id: 'p1',
        name: 'Atlas AS7-D',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
        gunnery: 4,
        piloting: 5,
        unitRef: 'p1',
        pilotRef: 'p1-pilot',
      },
      {
        id: 'e1',
        name: 'Hunchback HBK-4G',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
        gunnery: 4,
        piloting: 5,
        unitRef: 'e1',
        pilotRef: 'e1-pilot',
      },
    ],
    events: [],
    currentState: {
      gameId: 'session-phys-ui',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.PhysicalAttack,
      activationIndex: 0,
      units: { p1: attacker, e1: target },
      turnEvents: [],
    },
  };
}

function makeSelected(session: IGameSession): ISelectedUnitProjection {
  return {
    id: 'p1',
    unit: session.units[0]!,
    state: session.currentState.units['p1']!,
  };
}

describe('physical UI/store/engine callers weapon/limb usage wiring', () => {
  beforeEach(() => {
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('uses the active loadout when a reopened unit has no location map', () => {
    const session = makeSession({ weaponsFiredThisTurn: ['ct-ml-1'] });
    const context = physicalContextByUnit(
      session,
      new Map(),
      new Map(),
      undefined,
      new Map([['p1', UNIT_WEAPONS]]),
    );
    expect(context.get('p1')?.weaponLocationById).toMatchObject({
      'ct-ml-1': 'CENTER_TORSO',
      'la-ml-1': 'LEFT_ARM',
    });
    expect(session.currentState.units.p1.weaponLocationById).toBeUndefined();
  });

  it.each([
    ['ct-ml-1', 'punch', 'leftArm', []],
    ['la-ml-1', 'punch', 'leftArm', ['WeaponFiredThisTurn']],
    ['la-ml-1', 'punch', 'rightArm', []],
    ['ll-flamer-1', 'kick', 'leftLeg', ['LegWeaponFiredThisTurn']],
    ['ll-flamer-1', 'kick', 'rightLeg', []],
  ] as const)(
    'previews %s then %s with %s',
    (fired, attack, limb, failures) => {
      const session = makeSession({ weaponsFiredThisTurn: [fired] });
      const preview = buildLayoutPreviewInputs({
        currentState: session.currentState,
        unitBindings: session.units,
        selectedUnitId: 'p1',
        activeTargetId: 'e1',
        tokens: [
          unitStateToToken('e1', session.currentState.units.e1, {
            name: 'e1',
            side: GameSide.Opponent,
          }),
        ],
        mapRadius: 5,
        grid: null,
        unitWeapons: { p1: UNIT_WEAPONS },
        hitChance: null,
        physicalAttackTargetId: 'e1',
        physicalAttackType: attack,
        physicalAttackLimb: limb,
      });
      expect(preview.physicalAttackOption?.restrictionsFailed).toEqual(
        failures,
      );
    },
  );

  it('physicalAttackOptions allows punch/push after CT shot and blocks only the firing arm', () => {
    const ctSession = makeSession({ weaponsFiredThisTurn: ['ct-ml-1'] });
    const ctOptions = buildPhysicalAttackOptionsByTargetId({
      currentState: ctSession.currentState,
      unitBindings: ctSession.units,
      selectedUnitId: 'p1',
      optionalRules: ctSession.config.optionalRules,
      combatGrid: null,
      unitWeapons: { p1: UNIT_WEAPONS },
    })['e1']!;

    expect(
      ctOptions.find((o) => o.attackType === 'punch' && o.limb === 'leftArm')
        ?.restrictionsFailed,
    ).toEqual([]);
    expect(
      ctOptions.find((o) => o.attackType === 'punch' && o.limb === 'rightArm')
        ?.restrictionsFailed,
    ).toEqual([]);
    expect(
      ctOptions.find((o) => o.attackType === 'push')?.restrictionsFailed,
    ).toEqual([]);
    // Grapple is still blocked by any weapon fire (including CT)
    expect(
      ctOptions.find((o) => o.attackType === 'grapple')?.restrictionsFailed,
    ).toContain('WeaponFiredThisTurn');

    // Left arm shot blocks left punch and push, but leaves right punch open
    const laSession = makeSession({ weaponsFiredThisTurn: ['la-ml-1'] });
    const laOptions = buildPhysicalAttackOptionsByTargetId({
      currentState: laSession.currentState,
      unitBindings: laSession.units,
      selectedUnitId: 'p1',
      optionalRules: laSession.config.optionalRules,
      combatGrid: null,
      unitWeapons: { p1: UNIT_WEAPONS },
    })['e1']!;

    expect(
      laOptions.find((o) => o.attackType === 'punch' && o.limb === 'leftArm')
        ?.restrictionsFailed,
    ).toContain('WeaponFiredThisTurn');
    expect(
      laOptions.find((o) => o.attackType === 'punch' && o.limb === 'rightArm')
        ?.restrictionsFailed,
    ).toEqual([]);
    expect(
      laOptions.find((o) => o.attackType === 'push')?.restrictionsFailed,
    ).toContain('WeaponFiredThisTurn');

    // Missing weapon mapping retains conservative legacy lockout of both arms
    const unmappedSession = makeSession({
      weaponsFiredThisTurn: ['mystery-laser'],
    });
    const unmappedOptions = buildPhysicalAttackOptionsByTargetId({
      currentState: unmappedSession.currentState,
      unitBindings: unmappedSession.units,
      selectedUnitId: 'p1',
      optionalRules: unmappedSession.config.optionalRules,
      combatGrid: null,
    })['e1']!;
    expect(
      unmappedOptions.find(
        (o) => o.attackType === 'punch' && o.limb === 'leftArm',
      )?.restrictionsFailed,
    ).toContain('WeaponFiredThisTurn');
    expect(
      unmappedOptions.find(
        (o) => o.attackType === 'punch' && o.limb === 'rightArm',
      )?.restrictionsFailed,
    ).toContain('WeaponFiredThisTurn');
  });

  it('PhysicalAttackPanel.model filters arm/leg usage for options and forecast input', () => {
    const ctSession = makeSession({
      weaponsFiredThisTurn: ['ct-ml-1'],
      weaponLocationById: {
        'ct-ml-1': 'CENTER_TORSO',
        'la-ml-1': 'LEFT_ARM',
        'll-flamer-1': 'LEFT_LEG',
      },
    });
    const plan: IPhysicalAttackPlan = {
      targetUnitId: 'e1',
      attackType: 'punch',
      limb: 'leftArm',
      twoHandedZweihander: false,
    };

    const ctOptions = buildPhysicalAttackOptions({
      selected: makeSelected(ctSession),
      targetState: ctSession.currentState.units['e1']!,
      session: ctSession,
      physicalAttackPlan: plan,
      selectedTargetIsINarcPod: false,
      attackerTonnage: 100,
      targetTonnage: 65,
      physicalGrid: null,
    });
    expect(
      ctOptions.find((o) => o.attackType === 'punch' && o.limb === 'leftArm')
        ?.restrictionsFailed,
    ).toEqual([]);

    const ctForecast = buildPhysicalAttackForecastInput({
      selected: makeSelected(ctSession),
      targetState: ctSession.currentState.units['e1']!,
      session: ctSession,
      physicalAttackPlan: plan,
      selectedTargetIsINarcPod: false,
      attackerTonnage: 100,
      targetTonnage: 65,
      physicalGrid: null,
    });
    expect(ctForecast?.weaponsFiredFromArm).toEqual([]);
    expect(ctForecast?.leftLegWeaponFiredThisTurn).toBe(false);
    expect(ctForecast?.rightLegWeaponFiredThisTurn).toBe(false);

    // Left arm shot blocks leftArm forecast but leaves rightArm forecast empty
    const laSession = makeSession({
      weaponsFiredThisTurn: ['la-ml-1'],
      weaponLocationById: { 'la-ml-1': 'LEFT_ARM', 'ra-ml-1': 'RIGHT_ARM' },
    });
    const laLeftForecast = buildPhysicalAttackForecastInput({
      selected: makeSelected(laSession),
      targetState: laSession.currentState.units['e1']!,
      session: laSession,
      physicalAttackPlan: { ...plan, limb: 'leftArm' },
      selectedTargetIsINarcPod: false,
      attackerTonnage: 100,
      targetTonnage: 65,
      physicalGrid: null,
    });
    const laRightForecast = buildPhysicalAttackForecastInput({
      selected: makeSelected(laSession),
      targetState: laSession.currentState.units['e1']!,
      session: laSession,
      physicalAttackPlan: { ...plan, limb: 'rightArm' },
      selectedTargetIsINarcPod: false,
      attackerTonnage: 100,
      targetTonnage: 65,
      physicalGrid: null,
    });
    expect(laLeftForecast?.arm).toBe('left');
    expect(laRightForecast?.arm).toBe('right');
    expect(laLeftForecast?.weaponsFiredFromArm).toEqual(['la-ml-1']);
    expect(laRightForecast?.weaponsFiredFromArm).toEqual([]);
  });

  it('PhysicalAttackPanel.commit and usePhysicalAttackPlanStore do not leak CT weapons into weaponsFiredFromArm', () => {
    const ctSession = makeSession({ weaponsFiredThisTurn: ['ct-ml-1'] });
    const applyPhysicalAttack = jest.fn();
    const fakeInteractive = {
      getSession: () => ctSession,
      getUnitWeapons: () => UNIT_WEAPONS,
      applyPhysicalAttack,
    } as unknown as InteractiveSession;

    usePhysicalAttackPlanStore.getState().setPhysicalAttackTarget('e1');
    usePhysicalAttackPlanStore
      .getState()
      .setPhysicalAttackType('punch', 'leftArm');

    commitPhysicalAttackSelection({
      selected: makeSelected(ctSession),
      session: ctSession,
      targetState: ctSession.currentState.units['e1']!,
      physicalGrid: null,
      physicalAttackPlan:
        usePhysicalAttackPlanStore.getState().physicalAttackPlan,
      interactiveSession: fakeInteractive,
      attackerTonnage: 100,
      targetTonnage: 65,
      commitPhysicalAttack:
        usePhysicalAttackPlanStore.getState().commitPhysicalAttack,
      selectedMeleeTarget: {
        id: 'e1',
        carrierUnitId: 'e1',
        name: 'Hunchback HBK-4G',
        position: { q: 1, r: 0 },
      },
    });

    expect(applyPhysicalAttack).toHaveBeenCalledTimes(1);
    const [, , attackType, limb, options] = applyPhysicalAttack.mock.calls[0]!;
    expect(attackType).toBe('punch');
    expect(limb).toBe('leftArm');
    expect(options.arm).toBe('left');
    expect(options.weaponsFiredFromArm).toEqual([]);

    // Push commit when CT fired must also receive [] (not raw ['ct-ml-1'])
    applyPhysicalAttack.mockClear();
    usePhysicalAttackPlanStore.getState().setPhysicalAttackTarget('e1');
    usePhysicalAttackPlanStore.getState().setPhysicalAttackType('push', null);
    usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: fakeInteractive,
      attackerId: 'p1',
      attackerPiloting: 5,
      attackerTonnage: 65,
      targetTonnage: 65,
    });
    expect(applyPhysicalAttack).toHaveBeenCalledTimes(1);
    expect(applyPhysicalAttack.mock.calls[0]![4].weaponsFiredFromArm).toEqual(
      [],
    );

    // Thrash commit when CT fired MUST still receive ['ct-ml-1']
    applyPhysicalAttack.mockClear();
    usePhysicalAttackPlanStore.getState().setPhysicalAttackTarget('e1');
    usePhysicalAttackPlanStore.getState().setPhysicalAttackType('thrash', null);
    usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: fakeInteractive,
      attackerId: 'p1',
      attackerPiloting: 5,
      attackerTonnage: 65,
      targetTonnage: 65,
    });
    expect(applyPhysicalAttack).toHaveBeenCalledTimes(1);
    expect(applyPhysicalAttack.mock.calls[0]![4].weaponsFiredFromArm).toEqual([
      'ct-ml-1',
    ]);
  });

  it('InteractiveSession.physicalAttackContext attaches weaponLocationById from runtime weapons without mutating baseContext', () => {
    const base: IPhysicalAttackContext = {
      attackerTonnage: 100,
      pilotingSkill: 4,
    };
    const enriched = withRuntimePhysicalWeaponLocationById(base, UNIT_WEAPONS);
    expect(base.weaponLocationById).toBeUndefined();
    expect(enriched.weaponLocationById).toEqual({
      'ct-ml-1': 'CENTER_TORSO',
      'la-ml-1': 'LEFT_ARM',
      'ra-ml-1': 'RIGHT_ARM',
      'll-flamer-1': 'LEFT_LEG',
    });

    // Empty weapons list leaves weaponLocationById undefined (conservative legacy preserved)
    expect(withRuntimePhysicalWeaponLocationById(base, [])).toBe(base);
  });
});

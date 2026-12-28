/** Fixtures for the SimulationRunner weapon attack legality suites. */

import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
} from '@/types/gameplay/GameSessionAttackEvents';

import {
  FiringArc,
  GameEventType,
  GamePhase,
  GameStatus,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import type {
  IAIPlayer,
  IAIUnitState,
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { IViolation } from '../../invariants/types';

import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases/weaponAttack';

export class CountingRandom extends SeededRandom {
  public rollsConsumed = 0;

  constructor(private readonly fixedDie = 6) {
    super(0);
  }

  override next(): number {
    this.rollsConsumed++;
    return (this.fixedDie - 0.5) / 6;
  }
}

export class ScriptedPayloadAI implements IAIPlayer {
  public readonly observedAttackers: IAIUnitState[] = [];
  public readonly observedEnemiesByAttacker = new Map<
    string,
    readonly IAIUnitState[]
  >();

  constructor(
    private readonly plans: Readonly<
      Record<
        string,
        Omit<IAttackEvent['payload'], 'attackerId'> & {
          readonly attackerId?: string;
        }
      >
    >,
  ) {}

  evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  playMovementPhase(
    _unit: IAIUnitState,
    _grid: IHexGrid,
    _capability: IMovementCapability,
  ): IMovementEvent | null {
    return null;
  }

  playAttackPhase(
    attacker: IAIUnitState,
    enemies: readonly IAIUnitState[],
  ): IAttackEvent | null {
    this.observedAttackers.push(attacker);
    this.observedEnemiesByAttacker.set(attacker.unitId, enemies);
    const plan = this.plans[attacker.unitId];
    if (!plan) return null;
    return {
      type: GameEventType.AttackDeclared,
      payload: {
        ...plan,
        attackerId: plan.attackerId ?? attacker.unitId,
      },
    };
  }

  playPhysicalAttackPhase(): IPhysicalAttackEvent | null {
    return null;
  }
}

export function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location: 'center_torso',
    mountingArc: FiringArc.Front,
    ...overrides,
  };
}

export function makeUltraAC5(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Ultra AC/5',
    shortRange: 6,
    mediumRange: 13,
    longRange: 20,
    damage: 5,
    heat: 1,
    minRange: 0,
    ammoPerTon: 20,
    destroyed: false,
    location: 'right_torso',
    mountingArc: FiringArc.Front,
    firingModes: {
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modes: [
        { id: 'single', damage: 5, heat: 1, shotsPerTurn: 1 },
        { id: 'double', damage: 10, heat: 2, shotsPerTurn: 2 },
      ],
    },
    ...overrides,
  };
}

export function makeState(
  units: Readonly<Record<string, IUnitGameState>>,
  turn = 1,
  gameId = 'runner-legal-test',
): IGameState {
  return {
    gameId,
    status: GameStatus.Active,
    turn,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units,
    turnEvents: [],
  };
}

export function runScenario(options: {
  readonly state: IGameState;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly plans: Readonly<
    Record<
      string,
      Omit<IAttackEvent['payload'], 'attackerId'> & {
        readonly attackerId?: string;
      }
    >
  >;
  readonly grid?: IHexGrid;
  readonly preExistingEvents?: readonly IGameEvent[];
  readonly fixedDie?: number;
}) {
  const random = new CountingRandom(options.fixedDie ?? 4);
  const botPlayer = new ScriptedPayloadAI(options.plans);
  const events: IGameEvent[] = [...(options.preExistingEvents ?? [])];
  const violations: IViolation[] = [];

  const result = runAttackPhase({
    state: options.state,
    botPlayer,
    grid: options.grid,
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: options.state.gameId,
    random,
    weaponsByUnit: options.weaponsByUnit,
  });

  const newEvents = events.slice(options.preExistingEvents?.length ?? 0);
  return {
    result,
    events: newEvents,
    allEvents: events,
    random,
    botPlayer,
    violations,
  };
}

export function invalidPayloads(
  events: readonly IGameEvent[],
): IAttackInvalidPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackInvalid)
    .map((event) => event.payload as IAttackInvalidPayload);
}

export function declaredPayloads(
  events: readonly IGameEvent[],
): IAttackDeclaredPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload);
}

export function resolvedPayloads(
  events: readonly IGameEvent[],
): IAttackResolvedPayload[] {
  return events
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload);
}

/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Roster, choices and production commands of the bounded casualty model.
 * Three mutually adjacent BattleMechs, p and p2 for the Player and o for the
 * Opponent, shoot and punch, and the host resolves each closed window with
 * real weapon and melee resolution under a fixed dice profile. Every
 * transition calls a production command; the model owns no turn rule.
 */
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  RangeBracket,
  WeaponCategory,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IWeaponAttack,
} from '@/types/gameplay';
import { resolveAllAttacks } from '@/utils/gameplay/gameSessionAttackResolution';
import {
  advancePhase,
  canAdvancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  getActivePhaseUnitId,
  lockMovement,
  passPhaseActivation,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '@/utils/gameplay/gameSessionPhysical';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import {
  chooseFirstMover,
  pendingInitiativeWinner,
} from '@/utils/gameplay/turnSequence';

import type { ITurnModelState } from './sequencedTurnModel.invariants.test-helpers';

import { windowsOf } from './sequencedCombatModel.oracle.test-helpers';
import { turnUnit } from './sequencedRoster';

/**
 * `miss` rolls 1+1 throughout; `hit` rolls 6+6, so every shot lands on the
 * head; `knockout` rolls 6+6 twice, then 1+1. A fresh roller serves each
 * resolution command, so a rebuilt session draws the same dice.
 */
export type DiceProfile = 'miss' | 'hit' | 'knockout';

export type CombatAction =
  | { readonly kind: 'roll' }
  | { readonly kind: 'choose'; readonly first: Side }
  | { readonly kind: 'move'; readonly mode: 'walk' | 'stay' }
  | { readonly kind: 'fire'; readonly target: string }
  | { readonly kind: 'melee'; readonly target: string }
  | { readonly kind: 'lock' }
  | { readonly kind: 'advance'; readonly dice?: DiceProfile };

export interface ICombatTurnBounds {
  readonly move: 'walk' | 'stay';
  readonly fire: boolean;
  readonly melee: boolean;
  /** Profiles offered when the closed window holds declarations. */
  readonly volleyDice: readonly DiceProfile[];
  readonly meleeDice: readonly DiceProfile[];
}

export interface ICombatModelBounds {
  /** Index 0 is turn 1. Exploration ends on entering Heat of the last turn. */
  readonly turns: readonly ICombatTurnBounds[];
  readonly maxStates: number;
  readonly maxDepth: number;
}

export const COMBAT_MODEL_ID = 'combat-model';
const SEED = 12;
const INITIATIVE_DIE = () => 4;
/** Roster order: the scheduler keeps each side's units in this order. */
const ROSTER = ['p', 'p2', 'o'] as const;
/** Fixed end hexes: every pair of the three units is adjacent. */
const END_HEX: Record<string, { q: number; r: number }> = {
  p: { q: 0, r: 0 },
  p2: { q: 1, r: -1 },
  o: { q: 0, r: -1 },
};
const TARGETS: Record<string, readonly string[]> = {
  p: ['o'],
  p2: ['o'],
  o: ['p', 'p2'],
};
const MELEE_CONTEXT = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};

/** p and o carry an AC/20 with one round; p2 carries a medium laser. */
function weapon(id: string): IWeaponAttack {
  const range = { minRange: 0, shortRange: 3, mediumRange: 6, longRange: 9 };
  return id === 'p2'
    ? {
        weaponId: 'p2-laser',
        weaponName: 'Medium Laser',
        damage: 5,
        heat: 3,
        category: WeaponCategory.ENERGY,
        isCluster: false,
        ...range,
      }
    : {
        weaponId: `${id}-ac20`,
        weaponName: 'AC/20',
        damage: 20,
        heat: 7,
        category: WeaponCategory.BALLISTIC,
        isCluster: false,
        ...range,
      };
}

export function profileRoller(profile: DiceProfile): DiceRoller {
  if (profile === 'miss') return () => createDiceRoll(1, 1);
  if (profile === 'hit') return () => createDiceRoll(6, 6);
  let draws = 0;
  return () => (draws++ < 2 ? createDiceRoll(6, 6) : createDiceRoll(1, 1));
}

export function initialCombatState(): ITurnModelState {
  const units: IGameUnit[] = ROSTER.map((id) =>
    turnUnit(id, {
      ammoConstruction:
        id === 'p2'
          ? []
          : [
              {
                binId: `${id}-bin`,
                weaponType: 'AC/20',
                location: 'right_torso',
                maxRounds: 1,
                damagePerRound: 20,
                isExplosive: true,
              },
            ],
    }),
  );
  const session = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: SEED,
      },
      units,
      { id: COMBAT_MODEL_ID, sequencedTurns: true },
    ),
    Side.Player,
  );
  return { streetFighter: 'none', session, checkpoints: [] };
}

export function isCombatTerminal(
  model: ICombatModelBounds,
  s: IGameSession,
): boolean {
  const { turn, phase } = s.currentState;
  return turn === model.turns.length && phase === Phase.Heat;
}

function currentWindowEvents(s: IGameSession): readonly IGameEvent[] {
  return windowsOf(s.events).at(-1)?.events ?? [];
}

/** Declarations in the open window that the host still has to resolve. */
function awaitingResolution(s: IGameSession): boolean {
  const { phase } = s.currentState;
  const declared =
    phase === Phase.WeaponAttack
      ? Event.AttackDeclared
      : phase === Phase.PhysicalAttack
        ? Event.PhysicalAttackDeclared
        : null;
  return !!declared && currentWindowEvents(s).some((e) => e.type === declared);
}

export function enabledCombatActions(
  model: ICombatModelBounds,
  s: IGameSession,
): CombatAction[] {
  if (isCombatTerminal(model, s)) return [];
  const bounds = model.turns[s.currentState.turn - 1];
  const { phase } = s.currentState;
  if (phase === Phase.Initiative)
    return [
      { kind: 'advance' },
      { kind: 'roll' },
      { kind: 'choose', first: Side.Player },
      { kind: 'choose', first: Side.Opponent },
    ];
  const dice =
    phase === Phase.WeaponAttack ? bounds.volleyDice : bounds.meleeDice;
  const actions: CombatAction[] = awaitingResolution(s)
    ? dice.map((profile): CombatAction => ({ kind: 'advance', dice: profile }))
    : [{ kind: 'advance' }];
  const active = getActivePhaseUnitId(s);
  if (!active) return actions;
  if (phase === Phase.Movement)
    actions.push({ kind: 'move', mode: bounds.move });
  if (phase === Phase.WeaponAttack && bounds.fire)
    for (const target of TARGETS[active])
      actions.push({ kind: 'fire', target });
  if (phase === Phase.PhysicalAttack && bounds.melee)
    for (const target of TARGETS[active])
      actions.push({ kind: 'melee', target });
  if (phase !== Phase.Movement) actions.push({ kind: 'lock' });
  return actions;
}

/** The host's resolution of a closed window, or null if refused. */
function resolveWindow(s: IGameSession, dice?: DiceProfile) {
  if (!awaitingResolution(s)) return dice === undefined ? s : null;
  if (dice === undefined) return null;
  const roller = profileRoller(dice);
  if (s.currentState.phase === Phase.WeaponAttack)
    return resolveAllAttacks(s, roller);
  const contexts = new Map(ROSTER.map((id) => [id, MELEE_CONTEXT]));
  return resolveAllPhysicalAttacks(s, contexts, roller);
}

/** Runs one action, returning each command-boundary session, or null if refused. */
export function runCombatAction(
  s: IGameSession,
  action: CombatAction,
): IGameSession[] | null {
  const active = getActivePhaseUnitId(s);
  switch (action.kind) {
    case 'roll':
      return s.currentState.initiativeWinner
        ? null
        : [rollInitiative(s, undefined, INITIATIVE_DIE)];
    case 'choose': {
      const winner = pendingInitiativeWinner(s);
      return winner ? [chooseFirstMover(s, winner, action.first)] : null;
    }
    case 'move': {
      if (!active) return null;
      if (action.mode === 'stay') return [lockMovement(s, active)];
      const declared = declareMovement(
        s,
        active,
        s.currentState.units[active].position,
        END_HEX[active],
        active[0] === 'p' ? Facing.North : Facing.South,
        Move.Walk,
        3,
        1,
      );
      return [declared, lockMovement(declared, active)];
    }
    case 'fire': {
      // One declaration per actor and turn bounds the search.
      if (
        !active ||
        currentWindowEvents(s).some(
          (e) =>
            e.actorId === active &&
            (e.type === Event.AttackDeclared || e.type === Event.AttackInvalid),
        )
      )
        return null;
      const next = declareAttack(
        s,
        active,
        action.target,
        [weapon(active)],
        1,
        RangeBracket.Short,
      );
      return next === s ? null : [next];
    }
    case 'melee': {
      if (!active) return null;
      // Repeats and destroyed targets are offered. The engine refuses them.
      const next = declarePhysicalAttack(
        s,
        active,
        action.target,
        'punch',
        MELEE_CONTEXT,
      );
      return next === s ? null : [next];
    }
    case 'lock':
      return active ? [passPhaseActivation(s, active)] : null;
    case 'advance': {
      if (!canAdvancePhase(s)) return null;
      const resolved = resolveWindow(s, action.dice);
      if (!resolved) return null;
      return resolved === s
        ? [advancePhase(s)]
        : [resolved, advancePhase(resolved)];
    }
  }
}

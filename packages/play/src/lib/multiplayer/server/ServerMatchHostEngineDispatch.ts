import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import {
  type DuelSide,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { type Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  COMMITTED_DECLARATION_REASON,
  GameplayActionRefused,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { ALL_AVAILABLE_WEAPONS } from '../gameIntentMap';
import { dispatchComposedAttack } from './dispatchComposedAttack';
import { isLobbyIntentKind, type EngineIntent } from './matchIntentKinds';

type EngineIntentHandler<K extends EngineIntent['kind']> = (
  session: InteractiveSession,
  intent: Extract<EngineIntent, { readonly kind: K }>,
) => void;

type EngineIntentHandlers = {
  readonly [K in EngineIntent['kind']]: EngineIntentHandler<K>;
};

const ENGINE_INTENT_HANDLERS: EngineIntentHandlers = {
  Move: (session, intent) => {
    const movementType = parseMovementType(intent.movementType);
    const facing = intent.facing as Facing;
    const hullDownEntryAttempt = parseHullDownEntryAttempt(
      intent.hullDownEntryAttempt,
    );
    if (hullDownEntryAttempt) {
      session.applyMovement(
        intent.unitId,
        { q: intent.to.q, r: intent.to.r },
        facing,
        movementType,
        intent.path,
        undefined,
        { hullDownEntryAttempt: true },
      );
      return;
    }
    if (
      intent.backward ||
      intent.backwardHexes ||
      intent.shakeOffSwarm ||
      intent.cargo ||
      intent.stayProne
    ) {
      session.applyMovement(
        intent.unitId,
        intent.to,
        facing,
        movementType,
        intent.path,
        undefined,
        {
          backward: intent.backward,
          backwardHexes: intent.backwardHexes,
          shakeOffSwarm: intent.shakeOffSwarm,
          cargo: intent.cargo,
          stayProne: intent.stayProne,
        },
      );
    } else if (intent.path) {
      session.applyMovement(
        intent.unitId,
        intent.to,
        facing,
        movementType,
        intent.path,
      );
    } else {
      session.applyMovement(intent.unitId, intent.to, facing, movementType);
    }
  },
  Stand: (session, intent) => {
    session.attemptStandUp(intent.unitId);
  },
  GoProne: (session, intent) => {
    session.goProne(intent.unitId);
  },
  ChangeAltitude: (session, intent) => {
    const before = session.getSession().events.length;
    session.changeAltitude(intent.unitId, intent.direction);
    // The engine records nothing for an order it does not accept.
    if (session.getSession().events.length === before) {
      throw new GameplayActionRefused(
        'This unit cannot change altitude that way now',
      );
    }
  },
  ActivateMovementEnhancement: (session, intent) => {
    session.activateMovementEnhancement(intent.unitId, intent.enhancement);
  },
  TorsoTwist: (session, intent) => {
    session.torsoTwist(intent.unitId, intent.secondaryFacing as Facing);
  },
  // The session ignores an order the unit may not give, and the host refuses
  // an order that recorded nothing.
  ClearTurretJam: (session, intent) => {
    session.clearTurretJam(intent.unitId);
  },
  ClearWeaponJam: (session, intent) => {
    session.clearWeaponJam(intent.unitId, intent.weaponId);
  },
  SwitchStealthArmor: (session, intent) => {
    session.switchStealthArmor(intent.unitId, intent.on);
  },
  SwitchEquipment: (session, intent) => {
    session.switchEquipment(intent.unitId, intent.on, intent.weaponId);
  },
  ChooseC3Network: (session, intent) => {
    session.chooseC3Network(intent.unitId, intent.peerId);
  },
  ChooseArrivalHex: (session, intent) => {
    session.chooseArrivalHex(intent.unitId, intent.hex);
  },
  UnitOrder: (session, intent) => {
    session.giveUnitOrder(intent.unitId, intent.order, intent.troopers);
  },
  Fly: (session, intent) => {
    session.fly(intent.unitId, intent.orders);
  },
  Attack: (session, intent) => {
    assertDeclarationOpen(session, intent.attackerId);
    if (
      intent.secondaryTargets ||
      intent.modesByWeaponId ||
      intent.aimedLocation ||
      intent.aimedLocationsByWeaponId ||
      intent.calledShots ||
      intent.secondaryFacing !== undefined ||
      intent.frontTurretFacing !== undefined
    ) {
      dispatchComposedAttack(session, intent);
      return;
    }
    const { attackerId, targetId, weaponIds } = intent;
    const sessionState = session.getSession();
    if (
      sessionState.currentState.sequencedTurns &&
      weaponIds.includes(ALL_AVAILABLE_WEAPONS)
    ) {
      const { units } = sessionState.currentState;
      const target = units[targetId];
      const attacker = units[attackerId];
      if (
        weaponIds.length !== 1 ||
        !attacker ||
        !target ||
        target.side === attacker.side ||
        !getUnitOperability(target).onField
      )
        throw new Error('Invalid target or selection');
      const available = weaponOptions(
        sessionState,
        session.getGrid(),
        { id: attackerId, weapons: session.getUnitWeapons(attackerId) },
        targetId,
      )
        .filter((w) => w.available)
        .map((w) => w.id);
      if (!available.length) throw new Error('No available shots');
      session.applyAttack(attackerId, targetId, available);
      return;
    }
    session.applyAttack(attackerId, targetId, weaponIds);
  },
  HexAttack: (session, intent) => {
    assertDeclarationOpen(session, intent.attackerId);
    // The engine checks the hex and every weapon, and throws on a refusal.
    session.applyHexAttack(intent);
  },
  Strafe: (session, intent) => {
    assertDeclarationOpen(session, intent.attackerId);
    session.strafe(intent);
  },
  Bomb: (session, intent) => {
    assertDeclarationOpen(session, intent.attackerId);
    session.bomb(intent);
  },
  Physical: (session, intent) => {
    assertDeclarationOpen(session, intent.attackerId);
    const before = session.getSession();
    session.applyPhysicalAttack(
      intent.attackerId,
      intent.targetId,
      intent.attackType,
      intent.limb,
      intent.twoHandedZweihander ? { twoHandedZweihander: true } : undefined,
    );
    if (
      before.currentState.sequencedTurns &&
      session.getSession().events.length === before.events.length
    ) {
      throw new GameplayActionRefused(
        'This unit cannot declare that melee attack now',
      );
    }
  },
  RequestSpot: (session, intent) => {
    session.requestSpot(intent.unitId, intent.targetId);
  },
  Pass: (session, intent) => {
    if (!session.getState().sequencedTurns)
      throw new Error('Pass requires alternating turns');
    session.passActivation(intent.unitId);
  },
  AdvancePhase: (session, intent) => {
    if (intent.firstMover === undefined) session.advancePhase();
    else session.advancePhase(intent.firstMover);
  },
  Eject: (session, intent) => {
    session.ejectUnit(intent.unitId);
  },
  Withdraw: (session, intent) => {
    session.declareWithdrawal(intent.unitId, intent.edge);
  },
  RevealUnit: (session, intent) => {
    session.revealUnit(intent.unitId, intent.detail, intent.toSide);
  },
  Concede: (session, intent) => {
    session.concede(intent.side as GameSide);
  },
  GmCorrection: (session, intent) => {
    session.applyGmCorrection(...[intent.correction].flat());
  },
  DeclareResult: (session, intent) => {
    session.declareResult(
      intent.side as GameSide | undefined,
      intent.winner as DuelSide | 'draw' | null,
    );
  },
};

function assertDeclarationOpen(
  session: InteractiveSession,
  unitId: string,
): void {
  const unit = session.getSession().currentState.units[unitId];
  if (unit && isActivationComplete(unit)) {
    throw new Error(COMMITTED_DECLARATION_REASON);
  }
}

export function dispatchToEngine(
  session: InteractiveSession,
  intent: IIntent['intent'],
): void {
  if (isLobbyIntentKind(intent.kind)) {
    throw new Error(
      `Lobby intent ${intent.kind} routed to engine dispatcher (bug)`,
    );
  }
  const handler = ENGINE_INTENT_HANDLERS[intent.kind as EngineIntent['kind']];
  if (!handler) {
    throw new Error(
      `Unknown intent kind: ${(intent as { kind: string }).kind}`,
    );
  }
  handler(session, intent as never);
}

const MOVEMENT_TYPES: Readonly<Record<string, MovementType>> = {
  walk: MovementType.Walk,
  Walk: MovementType.Walk,
  run: MovementType.Run,
  Run: MovementType.Run,
  sprint: MovementType.Sprint,
  Sprint: MovementType.Sprint,
  evade: MovementType.Evade,
  Evade: MovementType.Evade,
  jump: MovementType.Jump,
  Jump: MovementType.Jump,
  stationary: MovementType.Stationary,
  Stationary: MovementType.Stationary,
};

export function parseMovementType(kind: string): MovementType {
  const movementType = MOVEMENT_TYPES[kind];
  if (movementType === undefined) {
    throw new Error(`Unknown movement type: ${kind}`);
  }
  return movementType;
}

function parseHullDownEntryAttempt(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') {
    throw new Error('Invalid hullDownEntryAttempt flag');
  }
  return value;
}

export function drainNewEvents(
  events: readonly IGameEvent[],
  lastBroadcastSeq: number,
): {
  readonly events: readonly IGameEvent[];
  readonly lastBroadcastSeq: number;
} {
  const fresh: IGameEvent[] = [];
  for (const evt of events) {
    if (evt.sequence > lastBroadcastSeq) {
      fresh.push(evt);
    }
  }
  const lastFresh = fresh[fresh.length - 1];
  if (!lastFresh) {
    return { events: fresh, lastBroadcastSeq };
  }
  return {
    events: fresh,
    lastBroadcastSeq: lastFresh.sequence,
  };
}

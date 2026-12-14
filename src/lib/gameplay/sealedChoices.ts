/**
 * A declaration is public after its recorded phase closes. The engine and
 * the board both work in event sequence numbers, including sparse views.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';

/** Tactical choices that are withheld until their authoritative reveal. */
export const MATCH_WIRE_SEALED_DECLARATION_TYPES = new Set<GameEventType>([
  GameEventType.MovementDeclared,
  GameEventType.AttackDeclared,
  GameEventType.PhysicalAttackDeclared,
]);

type SealedDeclarationType =
  | GameEventType.MovementDeclared
  | GameEventType.AttackDeclared
  | GameEventType.PhysicalAttackDeclared;

interface IWireEvent {
  readonly type: string;
  readonly turn: number;
  readonly sequence: number;
  readonly actorId?: string;
  readonly payload: unknown;
}

export function isMatchWireSealedDeclaration(
  event: Pick<IGameEvent, 'type'> | { readonly type?: unknown },
): event is Pick<IGameEvent, 'type'> & {
  readonly type: SealedDeclarationType;
} {
  return (
    typeof event.type === 'string' &&
    MATCH_WIRE_SEALED_DECLARATION_TYPES.has(event.type as GameEventType)
  );
}

/** Filter declarations only. The source separately removes private dice,
 * seeds and combat profiles before it exposes a session to the player. */
export function filterSealedChoices(
  { events }: Pick<IGameSession, 'events'>,
  ownedIds: ReadonlySet<string>,
): readonly IGameEvent[] {
  const revealed = createSealedChoiceReveal(
    events,
    events.at(-1)?.sequence ?? -1,
  );
  return events.filter((event) => {
    if (!isMatchWireSealedDeclaration(event)) return true;
    const actor = declarationActorId(event);
    return (actor !== null && ownedIds.has(actor)) || revealed(event);
  });
}

export function createSealedChoiceReveal(
  events: readonly IGameEvent[],
  visibleThroughSequence: number,
) {
  const finalizedAt = finalizationSequences(events, visibleThroughSequence);
  return (event: unknown): boolean => {
    const declaration = readWireEvent(event);
    if (declaration === null || !isMatchWireSealedDeclaration(declaration)) {
      return false;
    }
    const declarationPhase = phaseForDeclaration(declaration.type);
    if (declarationPhase === null) return false;
    const finalization = finalizedAt.get(
      finalizationKey(declaration.turn, declarationPhase),
    );
    return finalization !== undefined && finalization > declaration.sequence;
  };
}

export function declarationActorId(event: unknown): string | null {
  const declaration = readWireEvent(event);
  if (!declaration) return null;
  return (
    declaration.actorId ??
    stringField(declaration.payload, 'attackerId') ??
    stringField(declaration.payload, 'unitId')
  );
}

export function sealedDeclarationsRevealedBy(
  events: readonly IGameEvent[],
  revealEvent: IGameEvent,
): readonly IGameEvent[] {
  const finalizedPhase = finalizedPhaseFor(revealEvent);
  if (finalizedPhase === null) return [];
  return events.filter(
    (event) =>
      event.sequence < revealEvent.sequence &&
      event.turn === revealEvent.turn &&
      event.phase === finalizedPhase &&
      isMatchWireSealedDeclaration(event),
  );
}

function finalizationSequences(
  events: readonly IGameEvent[],
  visibleThroughSequence: number,
): ReadonlyMap<string, number> {
  const finalizedAt = new Map<string, number>();
  for (const event of events) {
    if (event.sequence > visibleThroughSequence) continue;
    const finalizedPhase = finalizedPhaseFor(event);
    if (finalizedPhase === null) continue;
    finalizedAt.set(
      finalizationKey(event.turn, finalizedPhase),
      event.sequence,
    );
  }
  return finalizedAt;
}

function finalizedPhaseFor(event: IGameEvent): GamePhase | null {
  if (event.type === GameEventType.AttacksRevealed) {
    return GamePhase.WeaponAttack;
  }
  if (event.type !== GameEventType.PhaseChanged) return null;
  const fromPhase = stringField(event.payload, 'fromPhase');
  if (fromPhase === GamePhase.Movement) return GamePhase.Movement;
  if (fromPhase === GamePhase.WeaponAttack) return GamePhase.WeaponAttack;
  if (fromPhase === GamePhase.PhysicalAttack) return GamePhase.PhysicalAttack;
  return null;
}

function finalizationKey(turn: number, phase: string): string {
  return `${turn}:${phase}`;
}

function phaseForDeclaration(type: string): GamePhase | null {
  if (type === GameEventType.MovementDeclared) return GamePhase.Movement;
  if (type === GameEventType.AttackDeclared) return GamePhase.WeaponAttack;
  if (type === GameEventType.PhysicalAttackDeclared) {
    return GamePhase.PhysicalAttack;
  }
  return null;
}

function readWireEvent(value: unknown): IWireEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Readonly<Record<string, unknown>>;
  const type = record['type'];
  const turn = record['turn'];
  const sequence = record['sequence'];
  if (
    typeof type !== 'string' ||
    typeof turn !== 'number' ||
    typeof sequence !== 'number'
  ) {
    return null;
  }
  const actorId = record['actorId'];
  return {
    type,
    turn,
    sequence,
    ...(typeof actorId === 'string' ? { actorId } : {}),
    payload: record['payload'],
  };
}

function stringField(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const field = (value as Readonly<Record<string, unknown>>)[key];
  return typeof field === 'string' ? field : null;
}

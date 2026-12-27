/**
 * What each player reads while a teammate or the computer commands someone's
 * units.
 *
 * Built from the battle's own state and events, so a reload or a late join
 * shows the same sentence as the moment it happened.
 */
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  COMPUTER_CONTROLLER,
  GameEventType,
} from '@/types/gameplay/GameSessionInterfaces';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';

import { playerLabel } from './playerLabel';
import { fieldCommands, type UnitOwners } from './unitCommand';

/** Shown in place of orders while a teammate's unit is the active one. */
export const teammateActiveReason = (commander: string): string =>
  `${commander} commands the active unit.`;

/** Shown to an owner who is back but does not command their unit yet. */
export const COMMAND_RETURNS_REASON =
  'You can give orders again at the start of the next phase.';

/** The name on the player's seat. A co-op mission has no seats, so no names. */
export const seatedName = (
  seats: readonly IMatchSeat[],
  playerId: string,
): string | undefined => {
  const occupant = seats.find(
    (seat) => seat.occupant?.playerId === playerId,
  )?.occupant;
  return occupant ? playerLabel(occupant) : undefined;
};

/** Who commands a unit, as a teammate reads it; null is the computer. */
export const commanderName = (
  seats: readonly IMatchSeat[],
  commander: string | null,
  hostPlayerId?: string | null,
): string =>
  commander === null || commander === COMPUTER_CONTROLLER
    ? 'The computer'
    : (seatedName(seats, commander) ??
      (commander === hostPlayerId ? 'The host' : 'A teammate'));

interface IUnitControlNoticeInput {
  readonly session: Pick<IGameSession, 'currentState' | 'events'>;
  readonly owners: UnitOwners;
  readonly seats: readonly IMatchSeat[];
  readonly playerId: string;
  readonly hostPlayerId: string | null | undefined;
  readonly unitName: (unitId: string) => string;
  /** Whether this player counts as away although their page is connected. */
  readonly markedAway?: boolean | undefined;
}

const list = (names: readonly string[]): string =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const UNTIL_HANDOVER = 'until the next phase after they return.';

interface IUnitControlMessage {
  readonly text: string;
  readonly restored: boolean;
}

/** The latest handover of each player's units, by the player who owns them. */
export function lastControlChanges(
  events: IGameSession['events'],
): ReadonlyMap<string, IUnitControlChangedPayload> {
  const last = new Map<string, IUnitControlChangedPayload>();
  for (const event of events)
    if (event.type === GameEventType.UnitControlChanged) {
      const change = event.payload as IUnitControlChangedPayload;
      last.set(change.ownerPlayerId, change);
    }
  return last;
}

export function unitControlNotices(
  input: IUnitControlNoticeInput,
): readonly string[] {
  return unitControlMessages(input).map(({ text }) => text);
}

export function unitControlMessages({
  session,
  owners,
  seats,
  playerId,
  hostPlayerId,
  unitName,
  markedAway,
}: IUnitControlNoticeInput): readonly IUnitControlMessage[] {
  const { turn, phase } = session.currentState;
  const units = battleUnits(session.currentState);
  const returned = new Set(
    session.events
      .filter(
        (event) =>
          event.type === GameEventType.UnitControlChanged &&
          event.turn === turn &&
          event.phase === phase &&
          (event.payload as IUnitControlChangedPayload).reason ===
            'owner-returned',
      )
      .map((event) => (event.payload as IUnitControlChangedPayload).unitId),
  );
  const names = new Map<string, { units: string[]; restored: boolean }>();
  // A returning player needs their own handback before other crew news.
  // Keep the order of units within each group stable.
  const commands = [...fieldCommands(owners, units)].sort(
    (a, b) => Number(b.owner === playerId) - Number(a.owner === playerId),
  );
  // Other returns stay in history while this player has a handover of their
  // own. Keep active substitutions visible, including units they now command.
  const personal = commands.some(
    ({ owner, commander, unitId }) =>
      owner === playerId && (commander !== owner || returned.has(unitId)),
  );
  for (const { unitId, owner, commander } of commands) {
    if (personal && commander === owner && owner !== playerId) continue;
    const sentence =
      commander === owner
        ? returned.has(unitId) && backInCommand(owner)
        : standingIn(owner, commander);
    if (!sentence) continue;
    const group = names.get(sentence);
    if (group) group.units.push(unitName(unitId));
    else
      names.set(sentence, {
        units: [unitName(unitId)],
        restored: commander === owner,
      });
  }
  return [
    ...Array.from(names, ([sentence, { units, restored }]) => ({
      text: sentence.replace('{units}', () => list(units)),
      restored,
    })),
    ...(session.currentState.fogView ? othersOfHiddenBattle() : []),
  ];

  /** The other side of a hidden battle: its units do not say who plays them. */
  function othersOfHiddenBattle(): readonly IUnitControlMessage[] {
    const own = new Set(
      commands.flatMap(({ unitId, owner, commander }) =>
        commander !== owner || returned.has(unitId) ? [owner] : [],
      ),
    );
    return Array.from(lastControlChanges(session.events).values()).flatMap(
      ({ ownerPlayerId, controllerPlayerId }) => {
        if (own.has(ownerPlayerId) || controllerPlayerId === ownerPlayerId)
          return [];
        const who = commanderName(seats, controllerPlayerId, hostPlayerId);
        const owner = seatedName(seats, ownerPlayerId);
        return [
          {
            text: `${who} plays for ${owner ?? 'an absent player'}. ${owner ?? 'The player'} regains control next phase after returning.`,
            restored: false,
          },
        ];
      },
    );
  }

  function standingIn(owner: string, commander: string): string {
    if (commander === playerId)
      return `${seatedName(seats, owner) ?? 'A teammate'} is away. You now command {units} ${UNTIL_HANDOVER}`;
    const who = commanderName(seats, commander, hostPlayerId);
    if (owner === playerId && markedAway)
      return `${who} commands {units} while you are away.`;
    if (owner === playerId)
      return commander !== COMPUTER_CONTROLLER && seatedName(seats, commander)
        ? 'You regain {units} next phase.'
        : `${who} commands {units}. You regain control next phase.`;
    return `${seatedName(seats, owner) ?? 'A player'} is away. ${who} now commands {units} ${UNTIL_HANDOVER}`;
  }

  function backInCommand(owner: string): string {
    return owner === playerId
      ? 'Welcome back. You command {units} again.'
      : `${seatedName(seats, owner) ?? 'A player'} is back and commands {units} again.`;
  }
}

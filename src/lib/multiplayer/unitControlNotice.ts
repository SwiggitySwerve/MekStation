/**
 * What each player reads while a teammate commands someone's units.
 *
 * Built from the battle's own state and events, so a reload or a late join
 * shows the same sentence as the moment it happened.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import { fieldCommands, type UnitOwners } from './coopUnitControl';

/** Shown in place of orders while a teammate's unit is the active one. */
export const TEAMMATE_ACTIVE_REASON =
  'A teammate commands the active unit. You can give orders when one of your units is up.';

interface IUnitControlNoticeInput {
  readonly session: Pick<IGameSession, 'currentState' | 'events'>;
  readonly owners: UnitOwners;
  readonly playerId: string;
  readonly hostPlayerId: string | null | undefined;
  readonly unitName: (unitId: string) => string;
}

const list = (names: readonly string[]): string =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function unitControlNotices({
  session,
  owners,
  playerId,
  hostPlayerId,
  unitName,
}: IUnitControlNoticeInput): readonly string[] {
  const { units, turn, phase } = session.currentState;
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
  const names = new Map<string, string[]>();
  for (const { unitId, owner, commander } of fieldCommands(owners, units)) {
    const sentence =
      commander === owner
        ? returned.has(unitId) && backInCommand(owner === playerId)
        : standingIn(owner, commander);
    if (!sentence) continue;
    names.set(sentence, [...(names.get(sentence) ?? []), unitName(unitId)]);
  }
  return Array.from(names, ([sentence, group]) =>
    sentence.replace('{units}', () => list(group)),
  );

  function standingIn(owner: string, commander: string): string {
    if (commander === playerId)
      return 'A teammate lost connection. You now command {units} until they return.';
    const who = commander === hostPlayerId ? 'The host' : 'A teammate';
    if (owner === playerId)
      return `${who} commands {units} for now. You take over again at the start of the next phase.`;
    return `A player lost connection. ${who} now commands {units} until they return.`;
  }
}

const backInCommand = (mine: boolean): string =>
  mine
    ? 'Welcome back. You command {units} again.'
    : 'A player is back and commands {units} again.';

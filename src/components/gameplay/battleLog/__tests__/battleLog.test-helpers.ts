/** Fixtures the battle-log row suites share. */
import {
  GamePhase,
  type GameEventType,
  type IGameEvent,
} from '@/types/gameplay';

/** A turn-one weapon-phase event; the payload is not checked against its type. */
export const event = (
  sequence: number,
  type: GameEventType,
  payload: unknown,
) =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    type,
    payload,
  }) as IGameEvent;

/** What a reader sees: icons by name, and the words no icon replaced. */
export function seen(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  copy
    .querySelectorAll('[data-icon-name]')
    .forEach((node) =>
      node.replaceWith(`<${node.getAttribute('data-icon-name')}>`),
    );
  return copy.textContent!.replace(/\s+/g, ' ').trim();
}

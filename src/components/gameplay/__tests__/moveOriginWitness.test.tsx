// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import { renderHook } from '@testing-library/react';

import {
  Facing,
  GameSide,
  MovementType,
  type IGameEvent,
  type IUnitToken,
} from '@/types/gameplay';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';

import { useMoveOriginWitness } from '../fogVisibility';

const from = { q: 0, r: 2 },
  to = { q: 2, r: 0 };
const move = (index: number, unitId: string) =>
  createMovementDeclaredEvent(
    'game',
    index,
    1,
    unitId,
    from,
    to,
    Facing.North,
    MovementType.Walk,
    2,
    2,
    [from, to],
  );
const enemy = (fogStatus?: IUnitToken['fogStatus']) =>
  ({ unitId: 'enemy', side: GameSide.Opponent, fogStatus }) as IUnitToken;

type Props = {
  events: readonly IGameEvent[];
  tokens: readonly IUnitToken[];
  fog: boolean;
};

function mount(initial: Props) {
  return renderHook(
    ({ events, tokens, fog }: Props) =>
      useMoveOriginWitness(events, tokens, fog),
    { initialProps: initial },
  );
}

describe('useMoveOriginWitness', () => {
  it('rejects a move by an enemy that was hidden before it arrived', () => {
    const hook = mount({ events: [], tokens: [enemy('hidden')], fog: true });
    const arrived = move(1, 'enemy');
    hook.rerender({ events: [arrived], tokens: [enemy()], fog: true });
    expect(hook.result.current?.(arrived)).toBe(false);
    // The verdict sticks once the enemy is in view.
    hook.rerender({ events: [arrived], tokens: [enemy()], fog: true });
    expect(hook.result.current?.(arrived)).toBe(false);
  });

  it('accepts a move by an enemy the viewer could already see', () => {
    const hook = mount({ events: [], tokens: [enemy()], fog: true });
    const arrived = move(1, 'enemy');
    hook.rerender({ events: [arrived], tokens: [enemy()], fog: true });
    expect(hook.result.current?.(arrived)).toBe(true);
  });

  it('treats a last-known contact as an unseen origin', () => {
    const hook = mount({ events: [], tokens: [enemy('lastKnown')], fog: true });
    const arrived = move(1, 'enemy');
    hook.rerender({ events: [arrived], tokens: [enemy()], fog: true });
    expect(hook.result.current?.(arrived)).toBe(false);
  });

  it('has no origin evidence for moves already logged at mount', () => {
    const logged = move(1, 'enemy');
    const hook = mount({ events: [logged], tokens: [enemy()], fog: true });
    expect(hook.result.current?.(logged)).toBe(false);
  });

  it('applies no origin rule with fog off', () => {
    const hook = mount({ events: [], tokens: [enemy('hidden')], fog: false });
    expect(hook.result.current).toBeUndefined();
  });
});

/**
 * The local turn bar explains the early melee window (pass, or spend the
 * turn's one melee) and stays quiet in the ordinary melee window, while the
 * phase action the layout shows keeps the matching label.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createAttackResolvedEvent } from '@/utils/gameplay/gameEvents';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';

import { LocalTurnBar } from '../LocalTurnBar';
import { advanceLabel, EARLY_MELEE_GUIDANCE } from '../turnPresentation';
import { evadingActivation, inPhase } from './turnWindow.test-helpers';

const meleeFrom = (fromPhase: GamePhase): IGameSession =>
  inPhase('local-turn-bar-fixture', GamePhase.PhysicalAttack, fromPhase);

const EVADING_PASS = /Evading units cannot attack.*Pass/;

function renderBar(
  session: IGameSession,
  {
    viewer = GameSide.Player,
    activeUnitId = getActivePhaseUnitId(session),
    events = [],
    names = {},
  }: Partial<{
    viewer: GameSide;
    activeUnitId: string | null;
    events: readonly IGameEvent[];
    names: Readonly<Record<string, string>>;
  }> = {},
) {
  const onAction = jest.fn();
  const { container } = render(
    <LocalTurnBar
      session={session}
      activeUnitId={activeUnitId}
      events={events}
      viewer={viewer}
      busy={false}
      names={names}
      weaponNames={{}}
      onAction={onAction}
    />,
  );
  return { onAction, container };
}

describe('LocalTurnBar melee guidance', () => {
  it('offers pass or the one melee in early melee and keeps its resolve action', () => {
    const session = meleeFrom(GamePhase.Movement);
    expect(isEarlyPhysical(session.currentState)).toBe(true);
    const { onAction } = renderBar(session);

    const guidance = screen.getByText(EARLY_MELEE_GUIDANCE);
    expect(guidance).toBeVisible();
    expect(guidance).toHaveTextContent(/\bpass/i);
    expect(guidance).toHaveTextContent(/charge/i);
    // The bar explains; it neither takes over nor triggers the phase action.
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Initiative order' }),
    ).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
    expect(advanceLabel(session.currentState)).toBe('Resolve early melee');
  });

  it.each([
    [GamePhase.PhysicalAttack, GamePhase.Movement],
    [GamePhase.WeaponAttack, GamePhase.PhysicalAttack],
    [GamePhase.PhysicalAttack, GamePhase.WeaponAttack],
  ])('explains why the evading actor must pass %s after %s', (phase, from) => {
    const { onAction } = renderBar(evadingActivation(phase, from));
    expect(screen.getByText(EVADING_PASS)).toBeVisible();
    expect(screen.queryByText(EARLY_MELEE_GUIDANCE)).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('stays silent in ordinary melee and keeps the ordinary resolve action', () => {
    const session = meleeFrom(GamePhase.WeaponAttack);
    expect(isEarlyPhysical(session.currentState)).toBe(false);
    const { onAction } = renderBar(session);

    expect(screen.queryByText(EARLY_MELEE_GUIDANCE)).toBeNull();
    expect(screen.queryByText(/\bpass\b[^.]*melee/i)).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Initiative order' }),
    ).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
    expect(advanceLabel(session.currentState)).toBe('Resolve melee');
  });

  it('never tells the opposing seat that the enemy actor is evading', () => {
    const session = evadingActivation(
      GamePhase.PhysicalAttack,
      GamePhase.WeaponAttack,
    );
    const { onAction, container } = renderBar(session, {
      viewer: GameSide.Opponent,
      activeUnitId: 'player-1',
    });
    expect(screen.queryByText(EVADING_PASS)).toBeNull();
    expect(container).toBeEmptyDOMElement();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('keeps a producer-3 battle without sequenced turns silent', () => {
    const session = evadingActivation(
      GamePhase.PhysicalAttack,
      GamePhase.WeaponAttack,
    );
    const { container } = renderBar(
      {
        ...session,
        currentState: { ...session.currentState, sequencedTurns: undefined },
      },
      { activeUnitId: 'player-1' },
    );
    expect(screen.queryByText(EVADING_PASS)).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the locked volley readable beside the evading pass in ordinary melee', () => {
    const session = evadingActivation(
      GamePhase.PhysicalAttack,
      GamePhase.WeaponAttack,
    );
    const shot = createAttackResolvedEvent({
      gameId: session.id,
      sequence: 50,
      turn: session.currentState.turn,
      attackerId: 'opponent-1',
      targetId: 'player-1',
      weaponId: 'ppc',
      roll: 9,
      toHitNumber: 7,
      hit: true,
      location: 'left_torso',
      damage: 10,
    });
    renderBar(session, {
      activeUnitId: 'player-1',
      events: [shot],
      names: { 'player-1': 'Atlas', 'opponent-1': 'Marauder' },
    });

    expect(screen.getByText(EVADING_PASS)).toBeVisible();
    const volley = screen.getByRole('region', { name: 'Shooting results' });
    expect(volley).toBeVisible();
    expect(volley).toHaveTextContent('Shooting results · 1 of 1');
    expect(volley).toHaveTextContent(
      /Marauder.*hit Atlas \(rolled 9, needed 7\+\)/,
    );
  });
});

/**
 * Local and hosted turns share one early-melee explanation, and the hosted
 * shooting declaration says when declared shots take effect.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import {
  evadingActivation,
  inPhase as inFixturePhase,
} from '@/components/gameplay/turnSequence/__tests__/turnWindow.test-helpers';
import { LocalTurnBar } from '@/components/gameplay/turnSequence/LocalTurnBar';
import {
  EARLY_MELEE_GUIDANCE,
  SHOTS_LOCK_GUIDANCE,
} from '@/components/gameplay/turnSequence/turnPresentation';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';

const inPhase = (
  phase: GamePhase,
  fromPhase: GamePhase = GamePhase.Movement,
): IGameSession => inFixturePhase('turn-guidance-fixture', phase, fromPhase);

const ENEMY_TOKEN = {
  unitId: 'opponent-1',
  name: 'Marauder',
  side: GameSide.Opponent,
  position: { q: 0, r: 2 },
  facing: 0,
  isSelected: false,
  isValidTarget: true,
  isDestroyed: false,
  designation: 'M',
} as unknown as IUnitToken;

function renderHosted(session: IGameSession, targetUnitId: string | null) {
  render(
    <NetworkedActionBar
      session={session}
      ownership={deriveTurnOwnership(session, GameSide.Player)}
      selectedUnitId={null}
      selectedHex={{ q: 0, r: 1 }}
      targetUnitId={targetUnitId}
      tokens={[ENEMY_TOKEN]}
      paused={false}
      commandGate={{ available: true }}
      onSendIntent={jest.fn()}
    />,
  );
}

describe('shared early-melee guidance', () => {
  it('explains passing versus spending the one early attack locally', () => {
    const session = inPhase(GamePhase.PhysicalAttack);
    render(
      <LocalTurnBar
        session={session}
        activeUnitId={null}
        events={[]}
        viewer={GameSide.Player}
        busy={false}
        names={{}}
        weaponNames={{}}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByText(EARLY_MELEE_GUIDANCE)).toBeVisible();
  });

  it('gives the hosted early window the same guidance beside its pass', () => {
    renderHosted(inPhase(GamePhase.PhysicalAttack), null);
    expect(screen.getByText(EARLY_MELEE_GUIDANCE)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Resolve early melee' }),
    ).toBeEnabled();
  });

  it.each([
    [GamePhase.PhysicalAttack, GamePhase.Movement],
    [GamePhase.WeaponAttack, GamePhase.PhysicalAttack],
    [GamePhase.PhysicalAttack, GamePhase.WeaponAttack],
  ])('keeps only Pass for the evading actor in %s after %s', (phase, from) => {
    renderHosted(evadingActivation(phase, from), 'opponent-1');
    expect(
      screen.getByRole('button', { name: 'Pass activation' }),
    ).toBeEnabled();
    expect(screen.getByText(/Evading units cannot attack.*Pass/)).toBeVisible();
    expect(screen.queryByText(EARLY_MELEE_GUIDANCE)).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    expect(screen.queryByTestId('declare-attack-button')).toBeNull();
  });

  it('omits it in the regular melee window', () => {
    renderHosted(
      inPhase(GamePhase.PhysicalAttack, GamePhase.WeaponAttack),
      null,
    );
    expect(screen.queryByText(EARLY_MELEE_GUIDANCE)).toBeNull();
  });
});

describe('hosted shooting declaration', () => {
  it('says declared shots resolve together when shooting locks', () => {
    renderHosted(inPhase(GamePhase.WeaponAttack), 'opponent-1');
    expect(
      screen.getByRole('button', { name: 'Declare all available shots' }),
    ).toBeVisible();
    expect(screen.getByText(SHOTS_LOCK_GUIDANCE)).toBeVisible();
    expect(screen.queryByText(EARLY_MELEE_GUIDANCE)).toBeNull();
  });

  it('shows no shot timing before a target is chosen', () => {
    renderHosted(inPhase(GamePhase.WeaponAttack), null);
    expect(screen.queryByText(SHOTS_LOCK_GUIDANCE)).toBeNull();
  });
});

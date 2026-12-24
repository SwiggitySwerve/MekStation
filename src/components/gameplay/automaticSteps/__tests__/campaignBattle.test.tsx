/** A campaign battle stepped automatically, against the same one by hand. */
import '@testing-library/jest-dom';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';

import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';

import { SoloBattleBoard } from '@/components/gameplay/soloBattle/SoloBattleBoard';
import {
  open,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  chooseCampaignAction,
  stepCampaignAutomation,
} from '@/lib/campaign/battle/campaignAutomation';
import {
  CampaignActionRefused,
  resolveCampaignAction,
} from '@/lib/campaign/battle/campaignBattle';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { GameSide, GameStatus } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
// Drawing every hex on every step is slow and this test reads the log. The
// map still hosts the battle's buttons.
jest.mock('../../HexMapDisplay/HexMapDisplay', () => {
  const { useBattleSurface } = jest.requireActual<
    typeof import('../../compactBattle/BattleSurface')
  >('../../compactBattle/BattleSurface');
  return { HexMapDisplay: () => useBattleSurface()?.hud ?? null };
});

let battle: ICampaignBattle;
let show: (next: ICampaignBattle) => void;

function Campaign({ first }: { readonly first: ICampaignBattle }) {
  const [held, setHeld] = useState(first);
  battle = held;
  show = setHeld;
  return (
    <SoloBattleBoard
      {...soloPlayerView(held)}
      busy={false}
      onAction={(action) =>
        setHeld(resolveCampaignAction(held, action, GameSide.Player))
      }
      onOpponent={() => setHeld(stepCampaignAutomation(held))}
      onSimulate={() => {}}
    />
  );
}

const active = () => battle.session.currentState.status === GameStatus.Active;

function playersChoice(): boolean {
  const { activeUnitId } = soloPlayerView(battle);
  return (
    activeUnitId === playerId ||
    pendingInitiativeWinner(battle.session) === GameSide.Player
  );
}

/** Every choice comes from the same planner, so only the stepping differs. */
function choose(): void {
  const action = chooseCampaignAction(battle);
  let next: ICampaignBattle;
  try {
    next = resolveCampaignAction(battle, action, GameSide.Player);
  } catch (error) {
    if (!(error instanceof CampaignActionRefused)) throw error;
    next = resolveCampaignAction(
      battle,
      { kind: 'Pass', unitId: playerId },
      GameSide.Player,
    );
  }
  act(() => show(next));
}

function press(): void {
  const button =
    screen.queryByRole('button', { name: 'Resolve enemy choice' }) ??
    screen.getByTestId('sp-advance-phase-button');
  act(() => button.click());
}

/** Plays to the end: automatic steps do not stop between two turns. */
function play(seed: number, automatic: boolean) {
  useTacticalSettingsStore.getState().setAutomaticSteps(automatic);
  render(<Campaign first={open({ sequencedTurns: true, seed })} />);
  const stops: string[] = [];
  let presses = 0;
  while (active()) {
    if (playersChoice()) {
      choose();
      continue;
    }
    if (automatic)
      stops.push(
        screen.getByTestId('automatic-steps').querySelector('ul')
          ?.textContent ?? '',
      );
    presses += 1;
    press();
  }
  const played = battle;
  cleanup();
  return { played, presses, stops };
}

afterEach(() => useTacticalSettingsStore.getState().resetToDefaults());

it.each([10923, 7])(
  'records the same battle as stepping by hand (seed %i)',
  (seed) => {
    const byHand = play(seed, false);
    const automatic = play(seed, true);
    expect(automatic.played.commands).toEqual(byHand.played.commands);
    expect(automatic.played.session.events).toEqual(
      byHand.played.session.events,
    );
    expect(automatic.played.diceState).toEqual(byHand.played.diceState);

    // Without the setting every phase and enemy turn is a press. With it the
    // player presses only after a stop, and each stop names its reason.
    expect(byHand.presses).toBeGreaterThan(20);
    expect(automatic.presses).toBe(automatic.stops.length);
    expect(automatic.presses).toBeLessThan(byHand.presses / 4);
    for (const reason of automatic.stops)
      expect(reason).toMatch(/wounded|destroyed|lost|revealed/);
  },
);

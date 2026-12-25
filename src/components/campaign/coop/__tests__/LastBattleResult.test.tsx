import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICoopSession } from '@/types/campaign/CoopSession';
import type {
  IAppliedCombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { LastBattleResult } from '../LastBattleResult';

const unit = (
  unitId: string,
  finalStatus: UnitFinalStatus,
  pilot: PilotFinalStatus,
  more: Partial<IUnitCombatDelta> = {},
): IUnitCombatDelta => ({
  unitId,
  side: GameSide.Player,
  destroyed: finalStatus === UnitFinalStatus.Destroyed,
  finalStatus,
  armorRemaining: {},
  internalsRemaining: {},
  destroyedLocations: [],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: {},
  pilotState: {
    conscious: pilot === PilotFinalStatus.Active,
    wounds: pilot === PilotFinalStatus.Active ? 0 : 6,
    killed: pilot === PilotFinalStatus.KIA,
    finalStatus: pilot,
  },
  ...more,
});

const battle = (
  matchId: string,
  winner: GameSide | 'draw',
  unitDeltas: readonly IUnitCombatDelta[],
  contractId = 'raid',
): IAppliedCombatOutcome => ({
  version: COMBAT_OUTCOME_VERSION,
  matchId,
  contractId,
  scenarioId: null,
  endReason: CombatEndReason.Destruction,
  report: {
    version: 1,
    matchId,
    winner,
    reason: 'destruction',
    turnCount: 7,
    units: unitDeltas.map(({ unitId, side }) => ({
      unitId,
      side,
      designation: `Design of ${unitId}`,
      damageDealt: 0,
      damageReceived: 0,
      kills: 0,
      heatProblems: 0,
      physicalAttacks: 0,
      xpPending: true,
    })),
    mvpUnitId: null,
    log: [],
  },
  unitDeltas,
  capturedAt: '2026-12-25T00:00:00.000Z',
  appliedOn: '3025-01-01T00:00:00.000Z',
});

function show(
  outcomes: readonly IAppliedCombatOutcome[],
  coopSession?: ICoopSession,
): void {
  const campaign = {
    ...createCampaign('Shared', 'mercenary'),
    recentlyAppliedOutcomes: outcomes,
    coopSession,
  };
  render(<LastBattleResult campaign={campaign} missionId="raid" />);
}

beforeEach(() => useCampaignRosterStore.setState({ units: [], pilots: [] }));

it("tells the mission's last battle and how each of the company's units came back", () => {
  show([
    battle('first', GameSide.Player, [
      unit('early', UnitFinalStatus.Intact, PilotFinalStatus.Active),
    ]),
    battle('second', GameSide.Opponent, [
      unit('locust', UnitFinalStatus.Destroyed, PilotFinalStatus.KIA),
      unit('atlas', UnitFinalStatus.Intact, PilotFinalStatus.Active),
      unit('ally', UnitFinalStatus.Damaged, PilotFinalStatus.Active, {
        playedBy: 'computer',
      }),
      unit('enemy', UnitFinalStatus.Damaged, PilotFinalStatus.Active, {
        side: GameSide.Opponent,
      }),
    ]),
    battle('elsewhere', GameSide.Player, [], 'garrison'),
  ]);

  expect(
    screen.getByRole('heading', { name: 'Last Battle: Defeat in Turn 7' }),
  ).toBeVisible();
  const [locust, atlas, ...others] = screen.getAllByRole('listitem');
  expect(others).toEqual([]);
  expect(locust).toHaveTextContent('Design of locust');
  expect(within(locust).getByTitle('Destroyed')).toBeInTheDocument();
  expect(within(locust).getByTitle('KIA')).toBeInTheDocument();
  expect(atlas).toHaveTextContent('Design of atlas');
  expect(within(atlas).getByTitle('Intact')).toBeInTheDocument();
  expect(within(atlas).getByTitle('Active')).toBeInTheDocument();
});

it('draws nothing for a mission without a counted battle', () => {
  show([battle('elsewhere', GameSide.Player, [], 'garrison')]);
  expect(screen.queryByText(/Last Battle/)).not.toBeInTheDocument();
});

it("puts the reader's own units first, as the battle's match names them", async () => {
  storeCoopCampaignToken({
    matchId: 'session',
    wireToken: 'mine',
    playerId: 'pid_me',
    displayName: 'Kim',
  });
  const asked = jest.fn().mockResolvedValue({
    json: async () => ({
      meta: {
        unitBootstrap: [
          { unitId: 'theirs', ownerPlayerId: 'pid_other' },
          { unitId: 'own', ownerPlayerId: 'pid_me' },
          { unitId: 'enemy' },
        ],
      },
    }),
  });
  global.fetch = asked;
  show(
    [
      battle('fought', GameSide.Player, [
        unit('theirs', UnitFinalStatus.Intact, PilotFinalStatus.Active),
        unit('own', UnitFinalStatus.Damaged, PilotFinalStatus.Active),
      ]),
    ],
    { mode: 'guest', hostMatchId: 'session' },
  );

  expect(await screen.findByText('Your Units')).toBeVisible();
  const [first, second] = screen.getAllByRole('listitem');
  expect(first).toHaveTextContent('Design of own');
  expect(second).toHaveTextContent('Design of theirs');
  expect(asked).toHaveBeenCalledTimes(1);
  expect(asked).toHaveBeenCalledWith(
    '/api/multiplayer/matches/fought',
    expect.objectContaining({ headers: { Authorization: 'Bearer mine' } }),
  );
});

it('writes the word of a badge beside its icon after a tap', async () => {
  show([
    battle('fought', GameSide.Player, [
      unit('own', UnitFinalStatus.Destroyed, PilotFinalStatus.Active),
    ]),
  ]);
  const badge = screen.getByRole('button', { name: 'Destroyed' });
  const shown = '[&_.sr-only]:not-sr-only';
  expect(badge).not.toHaveClass(shown);
  await userEvent.click(badge);
  expect(badge).toHaveClass(shown);
  await userEvent.click(badge);
  expect(badge).not.toHaveClass(shown);
});

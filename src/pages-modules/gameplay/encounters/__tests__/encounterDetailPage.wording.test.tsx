/** What the encounter page says: a reason, words for stored settings, no dead link. */
import { render, screen } from '@testing-library/react';

import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { EncounterDetailHeaderActions } from '../encounterDetailPage.helpers';
import { EncounterBattleSettingsCard } from '../EncounterDetailPage.sections';

const nothing = () => undefined;

function header(canLaunch: boolean): React.ReactElement {
  return (
    <EncounterDetailHeaderActions
      encounterStatus={EncounterStatus.Draft}
      gameSessionId={undefined}
      canLaunch={canLaunch}
      isPreparingBattle={false}
      isBattleLocked={false}
      onOpenQuickResolve={async () => undefined}
      onLaunch={nothing}
      onCopy={nothing}
    />
  );
}

it('says beside the buttons why a battle cannot start yet', () => {
  const { rerender } = render(header(false));
  for (const id of ['launch-encounter-btn', 'quick-resolve-btn']) {
    expect(screen.getByTestId(id)).toBeDisabled();
    expect(screen.getByTestId(id)).toHaveAccessibleDescription(
      'Finish the setup below first.',
    );
  }

  rerender(header(true));
  expect(screen.getByTestId('launch-encounter-btn')).toBeEnabled();
  expect(
    screen.queryByText('Finish the setup below first.'),
  ).not.toBeInTheDocument();
});

it('puts Launch Battle first and Copy Encounter last', () => {
  render(header(true));
  expect(
    screen.getAllByRole('button').map((button) => button.textContent),
  ).toEqual(['Launch Battle', 'Quick Resolve', 'Copy Encounter']);
});

it.each([
  [
    'hosted mission still being fought',
    `coop-${'a'.repeat(64)}`,
    EncounterStatus.Launched,
    false,
  ],
  [
    'finished hosted mission',
    `coop-${'a'.repeat(64)}`,
    EncounterStatus.Completed,
    true,
  ],
  [
    'battle still being fought here',
    'session-1',
    EncounterStatus.Launched,
    false,
  ],
  ['finished battle', 'session-1', EncounterStatus.Completed, true],
])('the replay of a %s', (_name, gameSessionId, encounterStatus, offered) => {
  render(
    <EncounterDetailHeaderActions
      encounterStatus={encounterStatus}
      gameSessionId={gameSessionId}
      canLaunch={false}
      isPreparingBattle={false}
      isBattleLocked
      onOpenQuickResolve={async () => undefined}
      onLaunch={nothing}
      onCopy={nothing}
    />,
  );
  expect(screen.queryAllByTestId('encounter-watch-replay-link')).toHaveLength(
    offered ? 1 : 0,
  );
});

it('shows stored map settings as words', () => {
  const encounter: IEncounter = {
    id: 'enc-1',
    name: 'Night Raid',
    status: EncounterStatus.Draft,
    mapConfig: {
      radius: 6,
      terrain: TerrainPreset.LightWoods,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };
  render(
    <EncounterBattleSettingsCard
      encounter={encounter}
      template={null}
      preBattleHref="/pre-battle"
    />,
  );

  expect(screen.getByTestId('map-terrain')).toHaveTextContent('Light Woods');
  expect(screen.getByTestId('deployment-zones')).toHaveTextContent(
    'Player deploys: South • Opponent: North',
  );
});

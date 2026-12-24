/** What the encounter page says: a reason, words for stored settings, no dead link. */
import { render, screen } from '@testing-library/react';

import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

import { EncounterActionsFooter } from '../EncounterDetailPage.actions';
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
  render(<EncounterBattleSettingsCard encounter={encounter} template={null} />);

  expect(screen.getByTestId('map-terrain')).toHaveTextContent('Light Woods');
  expect(screen.getByTestId('deployment-zones')).toHaveTextContent(
    'Player deploys: South • Opponent: North',
  );
});

it('offers no link to a settings page that does not exist', () => {
  render(<EncounterActionsFooter onDelete={nothing} />);

  expect(screen.getByTestId('delete-encounter-btn')).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

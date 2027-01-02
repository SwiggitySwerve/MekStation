/**
 * What the encounter pages say of a stored board, and that a battle on an
 * unreadable one is not prepared.
 */
import { render, screen } from '@testing-library/react';

import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IMapConfiguration,
} from '@/types/encounter';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { EncounterBattleSettingsCard } from '../EncounterDetailPage.sections';
import { MapConfigEditor } from '../PreBattlePage.sections';
import { prepareEncounterBattle } from '../prepareEncounterBattle';
import { SkirmishLauncher } from '../SkirmishLauncher';

const { board, origin } = savedValley();
const MAP: IMapConfiguration = {
  radius: 17,
  terrain: TerrainPreset.Clear,
  playerDeploymentZone: 'south',
  opponentDeploymentZone: 'north',
};
const BROKEN = 'The board cannot be used (hexes: too many).';

function pages(mapConfig: IMapConfiguration) {
  const encounter: IEncounter = {
    id: 'enc-1',
    name: 'Valley',
    status: EncounterStatus.Ready,
    mapConfig,
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
  };
  return render(
    <>
      <MapConfigEditor mapConfig={mapConfig} onChange={jest.fn()} />
      <EncounterBattleSettingsCard
        encounter={encounter}
        template={null}
        preBattleHref="/gameplay/encounters/enc-1/pre-battle"
      />
    </>,
  );
}

it.each([
  [{ ...MAP, board, origin }, 'Generated Map 773832'],
  [{ ...MAP, board }, 'MegaMek Board Generated Map 773832'],
])('names the board on both pages', (mapConfig, words) => {
  pages(mapConfig);
  expect(screen.getByTestId('map-info-card')).toHaveTextContent(
    `hexes, ${words}`,
  );
  expect(screen.getByTestId('map-terrain')).toHaveTextContent(words);
});

it('says on both pages that a stored board cannot be used', () => {
  pages({ ...MAP, boardError: BROKEN });
  expect(screen.getAllByRole('alert').map((node) => node.textContent)).toEqual([
    BROKEN,
    `${BROKEN}Change the Map`,
  ]);
  expect(screen.getByRole('link', { name: 'Change the Map' })).toHaveAttribute(
    'href',
    '/gameplay/encounters/enc-1/pre-battle',
  );
});

it('prepares no battle on an unreadable board', async () => {
  const force = { assignments: [] };
  await expect(
    prepareEncounterBattle({
      playerForce: force,
      opponentForce: force,
      pilots: [],
      resolved: { conflict: false },
      mapConfig: { ...MAP, boardError: BROKEN },
    } as unknown as Parameters<typeof prepareEncounterBattle>[0]),
  ).rejects.toThrow(BROKEN);
});

const nothing = () => undefined;
const launcher = (mapConfig: IMapConfiguration) => (
  <SkirmishLauncher
    encounterId="enc-1"
    mapConfig={mapConfig}
    pilots={[]}
    playerUnits={[]}
    opponentUnits={[]}
    onAddPlayerUnit={nothing}
    onRemovePlayerUnit={nothing}
    onAssignPlayerPilot={nothing}
    onAddOpponentUnit={nothing}
    onRemoveOpponentUnit={nothing}
    onAssignOpponentPilot={nothing}
    startsOn={() => []}
    onLaunch={() => undefined}
    onNewMap={nothing}
  />
);

it('draws no preview of an unreadable board in the skirmish setup', () => {
  const { rerender } = render(launcher(MAP));
  expect(screen.getByTestId('deployment-zone-preview')).toBeInTheDocument();
  rerender(launcher({ ...MAP, boardError: BROKEN }));
  expect(screen.queryByTestId('deployment-zone-preview')).toBeNull();
});

it.each(Object.entries(RECTANGLE_SIZES))(
  'takes a %s map in the skirmish setup as the size it is',
  (_, size) => {
    render(
      launcher({
        ...MAP,
        radius: size.radius,
        board: { ...board, ...size, hexes: [] },
      }),
    );
    expect(screen.getByTestId('skirmish-launcher')).not.toHaveTextContent(
      'not in supported set',
    );
  },
);

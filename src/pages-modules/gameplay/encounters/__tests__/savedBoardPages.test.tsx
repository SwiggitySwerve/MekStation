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

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { EncounterBattleSettingsCard } from '../EncounterDetailPage.sections';
import { BattlefieldCard } from '../PreBattlePage.sections';
import { prepareEncounterBattle } from '../prepareEncounterBattle';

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
      <BattlefieldCard mapConfig={mapConfig} />
      <EncounterBattleSettingsCard encounter={encounter} template={null} />
    </>,
  );
}

it.each([
  [{ ...MAP, board, origin }, 'Generated Map 773832'],
  [{ ...MAP, board }, 'MegaMek Board Map 773832'],
])('names the board on both pages', (mapConfig, words) => {
  pages(mapConfig);
  expect(screen.getByTestId('map-info-card')).toHaveTextContent(words);
  expect(screen.getByTestId('map-terrain')).toHaveTextContent(words);
});

it('says on both pages that a stored board cannot be used', () => {
  pages({ ...MAP, boardError: BROKEN });
  expect(screen.getAllByRole('alert').map((node) => node.textContent)).toEqual([
    BROKEN,
    BROKEN,
  ]);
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

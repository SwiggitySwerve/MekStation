import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';

import type { IEnvironmentalConditions } from '@/types/gameplay';
import type {
  IQuickGameScenarioConfig,
  IQuickGameUnit,
} from '@/types/quickgame';

import { getModifierConditions } from '@/constants/scenario/modifiers';
/** Light, weather, wind and gravity chosen before a battle. */
import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { quickGameScenarioRequest } from '@/lib/quick-game/quickGameOpponent';
import { scenarioGenerator } from '@/services/generators';
import {
  type IMapConfiguration,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { createQuickGameInstance } from '@/types/quickgame';

import { MapConfigEditor } from '../../../pages-modules/gameplay/encounters/PreBattlePage.sections';
import { BattleConditionsControls } from '../BattleConditionsControls';

beforeAll(loadFactionForces);

const pick = (name: string, option: string) =>
  userEvent.selectOptions(screen.getByRole('combobox', { name }), option);

function setUp(openLabel?: string) {
  const kept: { conditions?: Partial<IEnvironmentalConditions> } = {};
  function Host() {
    const [conditions, setConditions] =
      useState<Partial<IEnvironmentalConditions>>();
    kept.conditions = conditions;
    return (
      <BattleConditionsControls
        conditions={conditions}
        onChange={setConditions}
        openLabel={openLabel}
      />
    );
  }
  render(<Host />);
  return kept;
}

it('keeps only what the player chose where modifiers decide the rest', async () => {
  const kept = setUp('From Battle Modifiers');
  await pick('Light', 'Moonless Night');
  await pick('Weather', 'Heavy Fog');
  expect(kept.conditions).toEqual({
    light: 'moonless',
    fog: 'heavy_fog',
    precipitation: 'none',
    blowingSand: false,
  });
  await pick('Weather', 'From Battle Modifiers');
  expect(kept.conditions).toEqual({ light: 'moonless' });
});

it('keeps gravity in the range a battle accepts', async () => {
  const kept = setUp();
  const gravity = screen.getByRole('spinbutton', { name: 'Gravity (G)' });
  await userEvent.clear(gravity);
  await userEvent.type(gravity, '40');
  await userEvent.tab();
  expect(kept.conditions).toEqual({ gravity: 10 });
});

it('draws no battle modifier that would set a chosen condition', () => {
  const drawnLight = (conditions?: IQuickGameScenarioConfig['conditions']) =>
    Array.from({ length: 60 }, (_, seed) => {
      const game = createQuickGameInstance();
      const request = quickGameScenarioRequest(
        {
          ...game,
          playerForce: { ...game.playerForce, totalBV: 4000 },
          scenarioConfig: {
            ...game.scenarioConfig,
            modifierCount: 5,
            allowNegativeModifiers: true,
            conditions,
          },
        },
        seed + 1,
      );
      return getModifierConditions(
        scenarioGenerator.generate(request).modifiers,
      )?.light;
    }).filter((light) => light && light !== 'daylight');
  expect(drawnLight()).not.toHaveLength(0);
  expect(drawnLight({ light: 'dusk' })).toHaveLength(0);
});

it('draws no extreme temperature for an infantry platoon', () => {
  const drawn = (sourceUnitId: string) =>
    Array.from({ length: 60 }, (_, seed) => {
      const game = createQuickGameInstance();
      const unit = { sourceUnitId } as IQuickGameUnit;
      const request = quickGameScenarioRequest(
        {
          ...game,
          playerForce: { ...game.playerForce, units: [unit], totalBV: 4000 },
          scenarioConfig: {
            ...game.scenarioConfig,
            biome: 'arctic',
            modifierCount: 5,
            allowNegativeModifiers: true,
          },
        },
        seed + 1,
      );
      const scenario = scenarioGenerator.generate(request);
      return getModifierConditions(scenario.modifiers)?.temperature;
    }).filter((temperature) => temperature && temperature !== 'normal');
  expect(drawn('atlas-as7-d')).not.toHaveLength(0);
  expect(drawn('infantry:foot-platoon-rifle')).toHaveLength(0);
});

it('sends what an encounter chose to its hosted battle', async () => {
  let mapConfig: IMapConfiguration = {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  };
  render(
    <MapConfigEditor
      mapConfig={mapConfig}
      onChange={(change) => {
        mapConfig = { ...mapConfig, ...change };
      }}
    />,
  );
  await pick('Weather', 'Blowing Sand');
  expect(
    coopMissionMatchConfig({
      mapConfig,
      victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      optionalRules: [],
    }).environmentalConditions,
  ).toMatchObject({ blowingSand: true, wind: 'moderate', light: 'daylight' });
});

it('sends the minefields an encounter chose to its hosted battle, and clears them with null', () => {
  const changes: Partial<IMapConfiguration>[] = [];
  const mapConfig: IMapConfiguration = {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  };
  const view = render(
    <MapConfigEditor
      mapConfig={mapConfig}
      onChange={(change) => changes.push(change)}
    />,
  );
  const select = () => screen.getByTestId('minefields-select');
  fireEvent.change(select(), { target: { value: 'few' } });
  expect(changes).toEqual([{ minefields: { count: 8, density: 10 } }]);
  const chosen = { ...mapConfig, ...changes[0] };
  expect(
    coopMissionMatchConfig({
      mapConfig: chosen,
      victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      optionalRules: [],
    }).minefields,
  ).toEqual({ count: 8, density: 10 });

  view.rerender(
    <MapConfigEditor
      mapConfig={chosen}
      onChange={(change) => changes.push(change)}
    />,
  );
  expect(select()).toHaveValue('few');
  fireEvent.change(select(), { target: { value: '' } });
  expect(changes[1]).toEqual({ minefields: null });
});

/**
 * Per-change smoke test for add-skirmish-setup-ui.
 *
 * Asserts the MapConfigEditor surfaces radius + terrain controls,
 * exposes the canonical 4 radius options + all TerrainPreset values,
 * and emits change events with partial-config diffs.
 */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { MAP_RADIUS_OPTIONS } from '@/components/gameplay/generatedEncounterMap';
import {
  ForceCard,
  MapConfigEditor,
} from '@/pages-modules/gameplay/encounters/PreBattlePage.sections';
import {
  SCENARIO_OPTIONAL_RULES,
  ScenarioRulesEditor,
} from '@/pages-modules/gameplay/encounters/ScenarioRulesEditor';
import { ScenarioTemplateCard } from '@/pages-modules/gameplay/encounters/ScenarioTemplateCard';
import {
  SCENARIO_TEMPLATES,
  ScenarioTemplateType,
  TerrainPreset,
  VictoryConditionType,
  type IForceReference,
  type IMapConfiguration,
  type IVictoryCondition,
  type IScenarioTemplate,
} from '@/types/encounter';
import {
  ForcePosition,
  ForceStatus,
  ForceType,
  type IForce,
} from '@/types/force';

const mockInitializeUnitSearch = jest.fn();
const mockGetUnitById = jest.fn();

jest.mock('@/services/units/UnitSearchService', () => ({
  unitSearchService: {
    initialize: mockInitializeUnitSearch,
    getUnitById: mockGetUnitById,
  },
}));

const baseConfig: IMapConfiguration = {
  radius: 8,
  terrain: TerrainPreset.Clear,
  playerDeploymentZone: 'south',
  opponentDeploymentZone: 'north',
};

const forceRef: IForceReference = {
  forceId: 'force-player',
  forceName: 'Alpha Lance',
  totalBV: 1_897,
  unitCount: 1,
};

const force: IForce = {
  id: 'force-player',
  name: 'Alpha Lance',
  forceType: ForceType.Lance,
  status: ForceStatus.Active,
  childIds: [],
  assignments: [
    {
      id: 'assignment-1',
      pilotId: 'pilot-1',
      unitId: 'atlas-as7-d',
      position: ForcePosition.Lead,
      slot: 1,
    },
  ],
  stats: {
    totalBV: 1_897,
    totalTonnage: 100,
    assignedPilots: 1,
    assignedUnits: 1,
    emptySlots: 3,
    averageSkill: null,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('pre-battle ForceCard', () => {
  it('shows canonical assignment names and non-zero battle value', async () => {
    mockInitializeUnitSearch.mockResolvedValue(undefined);
    mockGetUnitById.mockReturnValue({
      id: 'atlas-as7-d',
      name: 'Atlas AS7-D',
    });

    render(
      <ForceCard
        title="Player Force"
        forceRef={forceRef}
        force={force}
        side="player"
      />,
    );

    expect(screen.getByTestId('player-force-bv')).toHaveTextContent(
      '1,897 Battle Value',
    );
    await waitFor(() => {
      expect(screen.getByText('Atlas AS7-D')).toBeInTheDocument();
    });
    expect(screen.queryByText('Slot 1')).not.toBeInTheDocument();
  });
});

describe('add-skirmish-setup-ui — MapConfigEditor smoke test', () => {
  it('renders canonical radius options (5 / 8 / 12 / 17) with hex counts', () => {
    const onChange = jest.fn();
    render(<MapConfigEditor mapConfig={baseConfig} onChange={onChange} />);

    const radiusSelect = screen.getByTestId(
      'map-radius-select',
    ) as HTMLSelectElement;
    expect(radiusSelect).toBeInTheDocument();

    // All 4 canonical radius values are present
    for (const r of MAP_RADIUS_OPTIONS) {
      expect(radiusSelect.querySelector(`option[value="${r}"]`)).not.toBeNull();
    }

    // Default selection matches the input mapConfig.radius
    expect(radiusSelect.value).toBe('8');

    // Hex count is rendered next to the radius (formula: 1 + 3r(r+1))
    // For r=8: 1 + 3*8*9 = 217 hexes
    expect(radiusSelect.textContent).toContain('217');
  });

  it('renders every TerrainPreset value in the terrain selector', () => {
    const onChange = jest.fn();
    render(<MapConfigEditor mapConfig={baseConfig} onChange={onChange} />);

    const terrainSelect = screen.getByTestId(
      'terrain-preset-select',
    ) as HTMLSelectElement;
    for (const preset of Object.values(TerrainPreset)) {
      expect(
        terrainSelect.querySelector(`option[value="${preset}"]`),
      ).not.toBeNull();
    }
    expect(terrainSelect.value).toBe(TerrainPreset.Clear);
  });

  it('emits onChange with { radius } when radius is changed', () => {
    const onChange = jest.fn();
    render(<MapConfigEditor mapConfig={baseConfig} onChange={onChange} />);

    fireEvent.change(screen.getByTestId('map-radius-select'), {
      target: { value: '12' },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ radius: 12 });
  });

  it('emits onChange with { terrain } when terrain preset is changed', () => {
    const onChange = jest.fn();
    render(<MapConfigEditor mapConfig={baseConfig} onChange={onChange} />);

    fireEvent.change(screen.getByTestId('terrain-preset-select'), {
      target: { value: TerrainPreset.Urban },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ terrain: TerrainPreset.Urban });
  });

  it('disables both controls when disabled prop is true', () => {
    const onChange = jest.fn();
    render(
      <MapConfigEditor mapConfig={baseConfig} onChange={onChange} disabled />,
    );
    expect(
      (screen.getByTestId('map-radius-select') as HTMLSelectElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId('terrain-preset-select') as HTMLSelectElement)
        .disabled,
    ).toBe(true);
  });
});

describe('authored scenario rules editor smoke test', () => {
  const victoryConditions: readonly IVictoryCondition[] = [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
  ];

  it('renders the primary objective, turn limit, and represented optional rules', () => {
    const onChange = jest.fn();
    render(
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={['tacops_los1']}
        onChange={onChange}
      />,
    );

    expect(screen.getByTestId('victory-condition-select')).toHaveValue(
      VictoryConditionType.Cripple,
    );
    expect(screen.getByTestId('turn-limit-input')).toHaveValue(15);
    expect(screen.getByTestId('cripple-threshold-input')).toHaveValue(50);
    for (const rule of SCENARIO_OPTIONAL_RULES) {
      expect(
        screen.getByTestId(`optional-rule-${rule.id}`),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole('switch', { name: /Diagrammed Line of Sight/ }),
    ).toBeChecked();
    expect(screen.getByText('Trip Attacks')).toBeInTheDocument();
    expect(screen.getByText('Grappling')).toBeInTheDocument();
    // The only thing it changes, so its name must not promise more.
    expect(
      screen.getByRole('switch', { name: /Hip Damage in AirMek Landings/ }),
    ).toHaveAccessibleDescription(/only Land-Air 'Mechs/);
    const quirks = screen.getByTestId('optional-rule-quirks_off');
    expect(quirks).toBeChecked();
    fireEvent.click(quirks);
    expect(onChange).toHaveBeenCalledWith({
      optionalRules: ['tacops_los1', 'quirks_off'],
    });
  });

  it('shows Forced Withdrawal on, and fixed, under Force Enemy Retreat', () => {
    render(
      <ScenarioRulesEditor
        victoryConditions={[{ type: VictoryConditionType.Retreat }]}
        optionalRules={[]}
        onChange={jest.fn()}
      />,
    );

    const rule = screen.getByTestId('optional-rule-forced_withdrawal');
    expect(rule).toBeChecked();
    expect(rule).toBeDisabled();
  });

  it('emits a primary victory change while preserving the authored turn limit', () => {
    const onChange = jest.fn();
    render(
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={[]}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByTestId('victory-condition-select'), {
      target: { value: VictoryConditionType.DestroyAll },
    });

    expect(onChange).toHaveBeenCalledWith({
      victoryConditions: [
        { type: VictoryConditionType.DestroyAll },
        { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
      ],
    });
  });

  it('offers the custom objective and asks for its description', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={[]}
        onChange={onChange}
      />,
    );
    const offered = within(
      screen.getByTestId('victory-condition-select'),
    ).getAllByRole('option');
    expect(offered.map((option) => option.textContent)).toEqual([
      'Destroy All Enemies',
      'Cripple Enemy Force',
      'Force Enemy Retreat',
      'Base Assault',
      'Base Defense',
      'Breakthrough',
      'Control Points',
      'Custom Objective',
    ]);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();

    rerender(
      <ScenarioRulesEditor
        victoryConditions={[{ type: VictoryConditionType.Custom }]}
        optionalRules={[]}
        onChange={onChange}
      />,
    );
    const description = screen.getByTestId('custom-objective-input');
    expect(description).toBeRequired();
    expect(description).toHaveAccessibleDescription(
      /Describe the custom objective/,
    );
    fireEvent.change(description, { target: { value: 'Take the tower' } });
    expect(onChange).toHaveBeenLastCalledWith({
      victoryConditions: [
        {
          type: VictoryConditionType.Custom,
          description: 'Take the tower',
        },
      ],
    });
  });

  it.each([
    [
      { type: VictoryConditionType.Custom, description: 'Hold the bridge' },
      'Custom Objective',
    ],
  ])(
    'opens an encounter saved with %j and says what decides it',
    (saved, label) => {
      const onChange = jest.fn();
      render(
        <ScenarioRulesEditor
          victoryConditions={[saved]}
          optionalRules={[]}
          onChange={onChange}
        />,
      );
      expect(screen.getByTestId('victory-condition-select')).toHaveDisplayValue(
        label,
      );
      expect(screen.getByRole('note')).toHaveTextContent(
        'People decide when it is met',
      );
      fireEvent.change(screen.getByTestId('turn-limit-input'), {
        target: { value: '12' },
      });
      expect(onChange).toHaveBeenCalledWith({
        victoryConditions: [
          saved,
          { type: VictoryConditionType.TurnLimit, turnLimit: 12 },
        ],
      });
    },
  );

  it('emits clamped turn-limit and cripple-threshold updates', () => {
    const onChange = jest.fn();
    render(
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={[]}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByTestId('turn-limit-input'), {
      target: { value: '120' },
    });
    fireEvent.change(screen.getByTestId('cripple-threshold-input'), {
      target: { value: '250' },
    });

    expect(onChange).toHaveBeenNthCalledWith(1, {
      victoryConditions: [
        { type: VictoryConditionType.Cripple, threshold: 50 },
        { type: VictoryConditionType.TurnLimit, turnLimit: 99 },
      ],
    });
    expect(onChange).toHaveBeenNthCalledWith(2, {
      victoryConditions: [
        { type: VictoryConditionType.Cripple, threshold: 100 },
        { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
      ],
    });
  });

  it('emits optional rule toggles as launch-config ready keys', () => {
    const onChange = jest.fn();
    render(
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={['tacops_los1']}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByTestId('optional-rule-tacops_grappling'));
    fireEvent.click(screen.getByTestId('optional-rule-tacops_los1'));

    expect(onChange).toHaveBeenNthCalledWith(1, {
      optionalRules: ['tacops_los1', 'tacops_grappling'],
    });
    expect(onChange).toHaveBeenNthCalledWith(2, {
      optionalRules: [],
    });
  });
});

function getScenarioTemplate(
  templateType: ScenarioTemplateType,
): IScenarioTemplate {
  const template = SCENARIO_TEMPLATES.find(({ type }) => type === templateType);
  if (!template) {
    throw new Error(`Missing scenario template: ${templateType}`);
  }
  return template;
}

describe('scenario template explanation card', () => {
  it('summarizes built-in battle defaults before authoring changes are made', () => {
    render(
      <ScenarioTemplateCard
        template={getScenarioTemplate(ScenarioTemplateType.Battle)}
      />,
    );

    expect(screen.getByTestId('scenario-template-card')).toHaveTextContent(
      'Scenario: Battle',
    );
    expect(
      within(screen.getByTestId('scenario-template-objective')).getByText(
        'Cripple enemy force at 60% + 20 turn limit',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('scenario-template-map-default')).getByText(
        'Radius 12 (25x25), Clear',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('scenario-template-unit-target')).getByText(
        '12 units per side',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('scenario-template-bv-band')).getByText(
        '12,000 - 24,000 BV',
      ),
    ).toBeInTheDocument();
  });

  it('uses singular force target copy for duel-sized templates', () => {
    render(
      <ScenarioTemplateCard
        template={getScenarioTemplate(ScenarioTemplateType.Duel)}
      />,
    );

    expect(
      within(screen.getByTestId('scenario-template-unit-target')).getByText(
        '1 unit per side',
      ),
    ).toBeInTheDocument();
  });
});

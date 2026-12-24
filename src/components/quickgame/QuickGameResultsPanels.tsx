import React, { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';
import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import { BattleLogRow } from '@/components/gameplay/battleLog/BattleLogRow';
import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { TabPanel } from '@/components/ui';
import { LogHeading } from '@/components/ui/Log';

import type {
  IQuickGameUnitCondition,
  QuickGameResultsViewModel,
  QuickGameUnitRow,
} from './quickGameResults.derived';
import type { ResultsTab } from './quickGameResults.helpers';

import { BattleLosses } from '../gameplay/post-battle/BattleLosses';
import { DamageMatrix } from './DamageMatrix';
import { QuickGameReplayPanel } from './QuickGameReplayPanel';
import { BattleSummary, UnitStatusRow } from './QuickGameResultsSections';

/** Joins the results tabs to the panel below them. */
export const RESULTS_TABS_ID = 'quick-game-results';

/** Renders the content of the chosen results tab inside the one tab panel. */
export function ResultsTabPanels({
  activeTab,
  gameId,
  scenario,
  events,
  viewModel,
  keyMoments,
}: {
  readonly activeTab: ResultsTab;
  readonly gameId: string;
  readonly scenario: {
    readonly template: { readonly name: string };
    readonly mapPreset: {
      readonly name: string;
      readonly biome: string;
    };
  } | null;
  readonly events: readonly IGameEvent[];
  readonly viewModel: QuickGameResultsViewModel;
  readonly keyMoments: readonly IKeyMoment[];
}): React.ReactElement {
  return (
    <TabPanel idBase={RESULTS_TABS_ID} active={activeTab}>
      {activeTab === 'summary' && (
        <SummaryPanel
          scenario={scenario}
          viewModel={viewModel}
          keyMoments={keyMoments}
        />
      )}
      {activeTab === 'units' && (
        <UnitsPanel
          units={viewModel.allUnits}
          events={events}
          conditions={viewModel.unitConditions}
        />
      )}
      {activeTab === 'damage' && (
        <DamagePanel events={events} units={viewModel.damageUnits} />
      )}
      {activeTab === 'timeline' && (
        <TimelinePanel events={events} units={viewModel.damageUnits} />
      )}
      {activeTab === 'replay' && (
        <QuickGameReplayPanel events={events} gameId={gameId} />
      )}
    </TabPanel>
  );
}

function SummaryPanel({
  scenario,
  viewModel,
  keyMoments,
}: {
  readonly scenario: {
    readonly template: { readonly name: string };
    readonly mapPreset: {
      readonly name: string;
      readonly biome: string;
    };
  } | null;
  readonly viewModel: QuickGameResultsViewModel;
  readonly keyMoments: readonly IKeyMoment[];
}): React.ReactElement {
  return (
    <div className="p-4">
      <BattleSummary
        outcome={viewModel.outcome}
        combatStats={viewModel.combatStats}
        keyMoments={keyMoments}
      />
      {scenario && <ScenarioSummary scenario={scenario} />}
    </div>
  );
}

function ScenarioSummary({
  scenario,
}: {
  readonly scenario: {
    readonly template: { readonly name: string };
    readonly mapPreset: {
      readonly name: string;
      readonly biome: string;
    };
  };
}): React.ReactElement {
  return (
    <div className="bg-surface-base/50 mt-4 rounded-lg p-4">
      <h4 className="text-text-theme-secondary mb-2 text-sm font-medium">
        Scenario
      </h4>
      <p className="text-text-theme-primary">{scenario.template.name}</p>
      <p className="text-text-theme-muted mt-1 text-xs">
        {scenario.mapPreset.name} - {scenario.mapPreset.biome}
      </p>
    </div>
  );
}

function UnitsPanel({
  units,
  events,
  conditions,
}: {
  readonly units: readonly QuickGameUnitRow[];
  readonly events: readonly IGameEvent[];
  readonly conditions: ReadonlyMap<string, IQuickGameUnitCondition>;
}): React.ReactElement {
  return (
    <div>
      {units.length === 0 ? (
        <p className="text-text-theme-muted p-4 text-center">
          No units in this battle.
        </p>
      ) : (
        <div className="divide-border-theme/50 divide-y">
          {units.map(({ unit, forceType }) => (
            <UnitStatusRow
              key={unit.instanceId}
              unit={unit}
              forceType={forceType}
              events={events}
              condition={conditions.get(unit.instanceId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function DamagePanel({
  events,
  units,
}: {
  readonly events: readonly IGameEvent[];
  readonly units: QuickGameResultsViewModel['damageUnits'];
}): React.ReactElement {
  const report = useMemo(
    () => ({
      log: events,
      units: units.map((unit) => ({
        unitId: unit.instanceId,
        designation: unit.name,
      })),
    }),
    [events, units],
  );
  return (
    <div className="p-4">
      <DamageMatrix events={events} units={units} />
      <BattleLosses className="mt-4" heading="h3" report={report} />
    </div>
  );
}

/** The battle's own log: one line per action, grouped by turn. */
function TimelinePanel({
  events,
  units,
}: {
  readonly events: readonly IGameEvent[];
  readonly units: QuickGameResultsViewModel['damageUnits'];
}): React.ReactElement {
  const turns = useMemo(
    () =>
      replayLog(
        events,
        Object.fromEntries(units.map((unit) => [unit.instanceId, unit.name])),
      ),
    [events, units],
  );
  if (!events.length)
    return (
      <p className="text-text-theme-secondary p-4 text-center">
        No events recorded.
      </p>
    );
  return (
    // Positioned, or the rows' hidden words would stretch the page below it.
    <div className="relative max-h-96 overflow-y-auto p-2">
      {turns.map(({ label, rows }) => (
        <React.Fragment key={rows[0].id}>
          <LogHeading>{label}</LogHeading>
          {rows.map((row) => (
            <BattleLogRow key={row.id} row={row} showRoll />
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

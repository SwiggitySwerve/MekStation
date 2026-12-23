import { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';
import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import type {
  IQuickGameUnitCondition,
  QuickGameResultsViewModel,
  QuickGameUnitRow,
} from './quickGameResults.derived';
import type { ResultsTab } from './quickGameResults.helpers';

import { BattleLosses } from '../gameplay/post-battle/BattleLosses';
import { DamageMatrix } from './DamageMatrix';
import { QuickGameReplayPanel } from './QuickGameReplayPanel';
import {
  BattleSummary,
  TimelineEventRow,
  UnitStatusRow,
} from './QuickGameResultsSections';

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
    <>
      <SummaryPanel
        activeTab={activeTab}
        scenario={scenario}
        viewModel={viewModel}
        keyMoments={keyMoments}
      />
      <UnitsPanel
        activeTab={activeTab}
        units={viewModel.allUnits}
        events={events}
        conditions={viewModel.unitConditions}
      />
      <DamagePanel
        activeTab={activeTab}
        events={events}
        units={viewModel.damageUnits}
      />
      <TimelinePanel activeTab={activeTab} events={events} />
      <ReplayPanel activeTab={activeTab} events={events} gameId={gameId} />
    </>
  );
}

function SummaryPanel({
  activeTab,
  scenario,
  viewModel,
  keyMoments,
}: {
  readonly activeTab: ResultsTab;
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
    <div
      role="tabpanel"
      id="tabpanel-summary"
      aria-labelledby="tab-summary"
      hidden={activeTab !== 'summary'}
      className="p-4"
    >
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
  activeTab,
  units,
  events,
  conditions,
}: {
  readonly activeTab: ResultsTab;
  readonly units: readonly QuickGameUnitRow[];
  readonly events: readonly IGameEvent[];
  readonly conditions: ReadonlyMap<string, IQuickGameUnitCondition>;
}): React.ReactElement {
  return (
    <div
      role="tabpanel"
      id="tabpanel-units"
      aria-labelledby="tab-units"
      hidden={activeTab !== 'units'}
    >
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
  activeTab,
  events,
  units,
}: {
  readonly activeTab: ResultsTab;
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
    <div
      role="tabpanel"
      id="tabpanel-damage"
      aria-labelledby="tab-damage"
      hidden={activeTab !== 'damage'}
      className="p-4"
    >
      <DamageMatrix events={events} units={units} />
      {activeTab === 'damage' && (
        <BattleLosses className="mt-4" heading="h3" report={report} />
      )}
    </div>
  );
}

function TimelinePanel({
  activeTab,
  events,
}: {
  readonly activeTab: ResultsTab;
  readonly events: readonly IGameEvent[];
}): React.ReactElement {
  return (
    <div
      role="tabpanel"
      id="tabpanel-timeline"
      aria-labelledby="tab-timeline"
      hidden={activeTab !== 'timeline'}
    >
      {events.length === 0 ? (
        <p className="text-text-theme-muted p-4 text-center">
          No events recorded.
        </p>
      ) : (
        <div className="divide-border-theme/30 max-h-96 divide-y overflow-y-auto">
          {events.map((event, index) => (
            <TimelineEventRow key={event.id} event={event} index={index} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReplayPanel({
  activeTab,
  events,
  gameId,
}: {
  readonly activeTab: ResultsTab;
  readonly events: readonly IGameEvent[];
  readonly gameId: string;
}): React.ReactElement {
  return (
    <div
      role="tabpanel"
      id="tabpanel-replay"
      aria-labelledby="tab-replay"
      hidden={activeTab !== 'replay'}
    >
      {activeTab === 'replay' && (
        <QuickGameReplayPanel events={events} gameId={gameId} />
      )}
    </div>
  );
}

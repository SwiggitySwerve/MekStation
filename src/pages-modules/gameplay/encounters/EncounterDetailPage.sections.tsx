import Link from 'next/link';

import type {
  IEncounter,
  IEncounterValidationResult,
  IScenarioTemplate,
  IVictoryCondition,
} from '@/types/encounter';

import {
  SkeletonFormSection,
  SkeletonText,
} from '@/components/common/SkeletonLoader';
import {
  Card,
  buttonClasses,
  CardSection,
  Notice,
  PageError,
  PageLayout,
} from '@/components/ui';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { battleMissionNamed } from '@/lib/quick-game/quickGameScenarios';
import { settingLabel } from '@/pages-modules/gameplay/encounters/settingLabel';
import { victoryDecidedByNote, VictoryConditionType } from '@/types/encounter';
import { plural } from '@/utils/formatting/plural';

function getVictoryConditionLabel({
  type,
  mission,
}: IVictoryCondition): string {
  switch (type) {
    case VictoryConditionType.Mission:
      return battleMissionNamed(mission)?.label ?? 'Mission';
    case VictoryConditionType.DestroyAll:
      return 'Destroy All Enemies';
    case VictoryConditionType.Cripple:
      return 'Cripple Enemy Force';
    case VictoryConditionType.Retreat:
      return 'Force Enemy Retreat';
    case VictoryConditionType.TurnLimit:
      return 'Turn Limit';
    case VictoryConditionType.Custom:
      return 'Custom Objective';
    default:
      return type;
  }
}

export function EncounterDetailLoadingState(): React.ReactElement {
  return (
    <PageLayout
      title="Loading..."
      backLink="/gameplay/encounters"
      backLabel="Back to Encounters"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SkeletonFormSection title="Forces">
          <div className="mb-4">
            <SkeletonText width="w-24" className="mb-2" />
            <div className="bg-surface-raised/50 space-y-2 rounded-lg p-3">
              <SkeletonText width="w-32" />
              <SkeletonText width="w-48" />
            </div>
          </div>
          <div>
            <SkeletonText width="w-28" className="mb-2" />
            <div className="bg-surface-raised/50 space-y-2 rounded-lg p-3">
              <SkeletonText width="w-32" />
              <SkeletonText width="w-48" />
            </div>
          </div>
        </SkeletonFormSection>

        <SkeletonFormSection title="Battle Settings">
          <div className="space-y-4">
            <div>
              <SkeletonText width="w-16" className="mb-2" />
              <SkeletonText width="w-40" />
            </div>
            <div>
              <SkeletonText width="w-24" className="mb-2" />
              <SkeletonText width="w-32" />
              <SkeletonText width="w-48" />
            </div>
          </div>
        </SkeletonFormSection>
      </div>
    </PageLayout>
  );
}

export function EncounterDetailNotFoundState(): React.ReactElement {
  return (
    <PageError
      title="Encounter Not Found"
      message="The requested encounter could not be found."
      backLink="/gameplay/encounters"
      backLabel="Back to Encounters"
    />
  );
}

/** The list did not load, so nobody knows whether the encounter exists. */
export function EncounterLoadError({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}): React.ReactElement {
  return (
    <PageError
      title="Could Not Load Encounter"
      message={message}
      backLink="/gameplay/encounters"
      backLabel="Back to Encounters"
      onRetry={onRetry}
    />
  );
}

function MessageList({
  messages,
}: {
  readonly messages: readonly string[];
}): React.ReactElement {
  return (
    <ul className="list-disc space-y-1 pl-4">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

interface EncounterValidationCardProps {
  validation: IEncounterValidationResult | null;
}

export function EncounterValidationCard({
  validation,
}: EncounterValidationCardProps): React.ReactElement | null {
  if (!validation) return null;
  return (
    <>
      {validation.errors.length > 0 && (
        <Notice title="Configuration Required" className="mb-4">
          <MessageList messages={validation.errors} />
        </Notice>
      )}
      {validation.warnings.length > 0 && (
        <Notice tone="warning" title="Warnings" className="mb-4">
          <MessageList messages={validation.warnings} />
        </Notice>
      )}
    </>
  );
}

interface EncounterForcesCardProps {
  encounter: IEncounter;
  playerSelectionHref: string;
  opponentSelectionHref: string;
}

export function EncounterForcesCard({
  encounter,
  playerSelectionHref,
  opponentSelectionHref,
}: EncounterForcesCardProps): React.ReactElement {
  return (
    <Card data-testid="forces-card">
      <CardSection title="Forces" className="mb-4" />

      <div className="mb-4" data-testid="player-force-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-medium">
          Player Force
        </h3>
        {encounter.playerForce ? (
          <div
            className="bg-surface-raised border-border-theme-subtle rounded-lg border p-3"
            data-testid="player-force-info"
          >
            <div
              className="text-text-theme-primary font-medium"
              data-testid="player-force-name"
            >
              {encounter.playerForce.forceName || 'Selected'}
            </div>
            <div
              className="text-text-theme-muted mt-1 text-sm"
              data-testid="player-force-stats"
            >
              {plural(encounter.playerForce.unitCount, 'unit')} •{' '}
              {encounter.playerForce.totalBV.toLocaleString()} BV
            </div>
          </div>
        ) : (
          <div
            className="border-border-theme-subtle rounded-lg border-2 border-dashed p-3"
            data-testid="player-force-empty"
          >
            <p className="text-text-theme-muted text-sm">
              No player force selected
            </p>
            <Link
              prefetch={false}
              href={playerSelectionHref}
              className={`${buttonClasses()} mt-2`}
              data-testid="select-player-force-link"
            >
              Select Player Force
            </Link>
          </div>
        )}
      </div>

      <div data-testid="opponent-force-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-medium">
          Opponent Force
        </h3>
        {encounter.opponentForce ? (
          <div
            className="bg-surface-raised border-border-theme-subtle rounded-lg border p-3"
            data-testid="opponent-force-info"
          >
            <div
              className="text-text-theme-primary font-medium"
              data-testid="opponent-force-name"
            >
              {encounter.opponentForce.forceName || 'Selected'}
            </div>
            <div
              className="text-text-theme-muted mt-1 text-sm"
              data-testid="opponent-force-stats"
            >
              {plural(encounter.opponentForce.unitCount, 'unit')} •{' '}
              {encounter.opponentForce.totalBV.toLocaleString()} BV
            </div>
          </div>
        ) : encounter.opForConfig ? (
          <div
            className="bg-surface-raised border-border-theme-subtle rounded-lg border p-3"
            data-testid="opfor-config-info"
          >
            <div className="text-text-theme-primary font-medium">
              Generated OpFor
            </div>
            <div className="text-text-theme-muted mt-1 text-sm">
              Target BV:{' '}
              {encounter.opForConfig.targetBV?.toLocaleString() ||
                `${encounter.opForConfig.targetBVPercent}% of player`}
            </div>
          </div>
        ) : (
          <div
            className="border-border-theme-subtle rounded-lg border-2 border-dashed p-3"
            data-testid="opponent-force-empty"
          >
            <p className="text-text-theme-muted text-sm">
              No opponent configured
            </p>
            <Link
              prefetch={false}
              href={opponentSelectionHref}
              className={`${buttonClasses()} mt-2`}
              data-testid="select-opponent-force-link"
            >
              Select Opponent Force
            </Link>
          </div>
        )}
      </div>
    </Card>
  );
}

interface EncounterBattleSettingsCardProps {
  encounter: IEncounter;
  template: IScenarioTemplate | null;
}

export function EncounterBattleSettingsCard({
  encounter,
  template,
}: EncounterBattleSettingsCardProps): React.ReactElement {
  return (
    <Card data-testid="battle-settings-card">
      <CardSection title="Battle Settings" className="mb-4" />

      {template && (
        <div
          className="bg-accent/10 border-accent/20 mb-4 rounded-lg border p-3"
          data-testid="encounter-template"
        >
          <div className="text-accent text-sm">
            Using Template: {template.name}
          </div>
        </div>
      )}

      <div className="mb-4" data-testid="map-config-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-medium">
          Map
        </h3>
        <div className="text-text-theme-primary text-sm" data-testid="map-size">
          {encounter.mapConfig.radius * 2 + 1}x
          {encounter.mapConfig.radius * 2 + 1} hex grid
        </div>
        <div
          className="text-text-theme-muted text-sm"
          data-testid="map-terrain"
        >
          Terrain:{' '}
          {encounter.mapConfig.board
            ? `MegaMek board ${encounter.mapConfig.board.name}`
            : settingLabel(encounter.mapConfig.terrain)}
        </div>
        <div
          className="text-text-theme-muted text-sm"
          data-testid="map-conditions"
        >
          Conditions: {describeBattleConditions(encounter.mapConfig.conditions)}
        </div>
        <div
          className="text-text-theme-muted text-sm"
          data-testid="deployment-zones"
        >
          Player deploys:{' '}
          {settingLabel(encounter.mapConfig.playerDeploymentZone)} • Opponent:{' '}
          {settingLabel(encounter.mapConfig.opponentDeploymentZone)}
        </div>
      </div>

      <div data-testid="victory-conditions-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-medium">
          Victory Conditions
        </h3>
        {encounter.victoryConditions.length > 0 ? (
          <ul className="space-y-1" data-testid="victory-conditions-list">
            {encounter.victoryConditions.map((victoryCondition, index) => (
              <li
                key={index}
                className="text-text-theme-primary flex items-center gap-2 text-sm"
                data-testid={`victory-condition-${index}`}
              >
                <span className="text-accent">•</span>
                {getVictoryConditionLabel(victoryCondition)}
                {victoryCondition.turnLimit &&
                  ` (${plural(victoryCondition.turnLimit, 'turn')})`}
                {victoryCondition.threshold &&
                  ` (${victoryCondition.threshold}%)`}
                {victoryDecidedByNote(victoryCondition.type) && (
                  <span className="text-text-theme-muted text-xs">
                    {victoryCondition.description}{' '}
                    {victoryDecidedByNote(victoryCondition.type)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p
            className="text-text-theme-muted text-sm"
            data-testid="no-victory-conditions"
          >
            No victory conditions set
          </p>
        )}
      </div>
    </Card>
  );
}

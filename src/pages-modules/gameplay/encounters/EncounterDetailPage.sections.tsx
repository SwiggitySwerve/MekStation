import Link from 'next/link';

import type {
  IEncounter,
  IEncounterValidationResult,
  IScenarioTemplate,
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
import {
  encounterHome,
  type EncounterHome,
} from '@/lib/encounters/encounterRouteIdentity';
import { victoryConditionLabel } from '@/lib/encounters/victoryConditionLabel';
import { victoryDecidedByNote } from '@/types/encounter';
import { encounterForceName } from '@/utils/encounterForceName';
import { plural } from '@/utils/formatting/plural';
import { titleWords } from '@/utils/formatting/titleWords';
import { hexesText, sizeOfMap } from '@/utils/gameplay/boardShape';
import { mapGroundWords } from '@/utils/gameplay/terrainSummary';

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
            <div className="bg-surface-raised/50 rounded-control space-y-2 p-3">
              <SkeletonText width="w-32" />
              <SkeletonText width="w-48" />
            </div>
          </div>
          <div>
            <SkeletonText width="w-28" className="mb-2" />
            <div className="bg-surface-raised/50 rounded-control space-y-2 p-3">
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

export function EncounterDetailNotFoundState({
  home,
}: {
  readonly home: EncounterHome;
}): React.ReactElement {
  return (
    <PageError
      title="Encounter Not Found"
      message="The requested encounter could not be found."
      {...home}
    />
  );
}

/** The list did not load, so nobody knows whether the encounter exists. */
export function EncounterLoadError({
  home = encounterHome(null),
  message,
  onRetry,
}: {
  readonly home?: EncounterHome;
  readonly message: string;
  readonly onRetry: () => void;
}): React.ReactElement {
  return (
    <PageError
      title="Could Not Load Encounter"
      message={message}
      {...home}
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

      <div data-testid="player-force-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-semibold">
          Player Force
        </h3>
        {encounter.playerForce ? (
          <div data-testid="player-force-info">
            <div
              className="text-text-theme-primary font-normal"
              data-testid="player-force-name"
            >
              {encounterForceName(encounter, 'player') || 'Selected'}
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
          <div data-testid="player-force-empty">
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

      <div
        className="border-edge-box mt-3 border-t pt-3"
        data-testid="opponent-force-section"
      >
        <h3 className="text-text-theme-secondary mb-2 text-sm font-semibold">
          Opponent Force
        </h3>
        {encounter.opponentForce ? (
          <div data-testid="opponent-force-info">
            <div
              className="text-text-theme-primary font-normal"
              data-testid="opponent-force-name"
            >
              {encounterForceName(encounter, 'opponent') || 'Selected'}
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
          <div data-testid="opfor-config-info">
            <div className="text-text-theme-primary font-normal">
              Generated OpFor
            </div>
            <div className="text-text-theme-muted mt-1 text-sm">
              Target BV:{' '}
              {encounter.opForConfig.targetBV?.toLocaleString() ||
                `${encounter.opForConfig.targetBVPercent}% of player`}
            </div>
          </div>
        ) : (
          <div data-testid="opponent-force-empty">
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
  /** The page where the map is changed. */
  preBattleHref: string;
}

export function EncounterBattleSettingsCard({
  encounter,
  template,
  preBattleHref,
}: EncounterBattleSettingsCardProps): React.ReactElement {
  return (
    <Card data-testid="battle-settings-card">
      <CardSection title="Battle Settings" className="mb-4" />

      {template && (
        <p
          className="text-accent mb-4 text-sm"
          data-testid="encounter-template"
        >
          Using Template: {template.name}
        </p>
      )}

      <div className="mb-4" data-testid="map-config-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-semibold">
          Map
        </h3>
        <div className="text-text-theme-primary text-sm" data-testid="map-size">
          {hexesText(sizeOfMap(encounter.mapConfig))} hex grid
        </div>
        <div
          className="text-text-theme-muted text-sm"
          data-testid="map-terrain"
        >
          Terrain: {mapGroundWords(encounter.mapConfig)}
        </div>
        <Notice
          className="my-2"
          action={
            <Link href={preBattleHref} className="font-semibold underline">
              Change the Map
            </Link>
          }
        >
          {encounter.mapConfig.boardError}
        </Notice>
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
          Player deploys: {titleWords(encounter.mapConfig.playerDeploymentZone)}{' '}
          • Opponent: {titleWords(encounter.mapConfig.opponentDeploymentZone)}
        </div>
      </div>

      <div data-testid="victory-conditions-section">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-semibold">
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
                {victoryConditionLabel(victoryCondition)}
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

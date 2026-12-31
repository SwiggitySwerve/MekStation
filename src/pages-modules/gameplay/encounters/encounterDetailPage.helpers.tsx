import Link from 'next/link';
import { useId } from 'react';

import type { IBatchResult } from '@/simulation/batchOutcome';
import type { IEncounter, IEncounterValidationResult } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { GenerateScenarioModal } from '@/components/gameplay/GenerateScenarioModal';
import { QuickResolveLauncher } from '@/components/gameplay/quickResolve/QuickResolveLauncher';
import { QuickSimResultSummary } from '@/components/gameplay/QuickSimResultSummary';
import { useToast } from '@/components/shared/Toast';
import {
  Badge,
  Button,
  buttonClasses,
  ConfirmDialog,
  Notice,
} from '@/components/ui';
import {
  EncounterActionsFooter,
  EncounterScenarioGeneratorSection,
  EncounterWatchReplayButton,
} from '@/pages-modules/gameplay/encounters/EncounterDetailPage.actions';
import { EncounterRepairBanner } from '@/pages-modules/gameplay/encounters/EncounterDetailPage.repairBanner';
import {
  EncounterBattleSettingsCard,
  EncounterForcesCard,
  EncounterValidationCard,
} from '@/pages-modules/gameplay/encounters/EncounterDetailPage.sections';
import { EncounterRulesSection } from '@/pages-modules/gameplay/encounters/EncounterRulesSection';
import { encounterBrokenRefs } from '@/services/encounter/encounterBrokenRefs';
import { EncounterStatus, SCENARIO_TEMPLATES } from '@/types/encounter';
import { getStatusColor, getStatusLabel } from '@/utils/encounterStatus';
import { logger } from '@/utils/logger';

import type { QuickResolvePrepResult } from './useQuickResolveEncounterPrep';

type RawForceIds = {
  readonly playerForceId: string | null;
  readonly opponentForceId: string | null;
} | null;

type EncounterTemplate = (typeof SCENARIO_TEMPLATES)[number] | null;

export function getEncounterTemplate(
  templateType: string | undefined,
): EncounterTemplate {
  return SCENARIO_TEMPLATES.find((item) => item.type === templateType) ?? null;
}

export function findForceById(
  forces: readonly IForce[],
  forceId: string | undefined,
): IForce | undefined {
  return forceId ? forces.find((force) => force.id === forceId) : undefined;
}

export function EncounterDetailHeaderActions({
  encounterStatus,
  gameSessionId,
  battleHref,
  canLaunch,
  isPreparingBattle,
  isBattleLocked,
  onOpenQuickResolve,
  onLaunch,
  onCopy,
}: {
  readonly encounterStatus: EncounterStatus;
  readonly gameSessionId: string | undefined;
  /** The running battle, when this browser holds one. */
  readonly battleHref?: string;
  readonly canLaunch: boolean;
  readonly isPreparingBattle: boolean;
  readonly isBattleLocked: boolean;
  readonly onOpenQuickResolve: () => Promise<void>;
  readonly onLaunch: () => void;
  readonly onCopy: () => void;
}): React.ReactElement {
  const reasonId = useId();
  const notReady = !isBattleLocked && !canLaunch;
  // The log of a battle is stored when it ends.
  const hasReplay = encounterStatus === EncounterStatus.Completed;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Badge
        variant={getStatusColor(encounterStatus)}
        data-testid="encounter-status"
      >
        {getStatusLabel(encounterStatus, true)}
      </Badge>

      <EncounterWatchReplayButton
        gameSessionId={hasReplay ? gameSessionId : undefined}
      />

      {battleHref && (
        <Link
          prefetch={false}
          href={battleHref}
          className={buttonClasses('primary')}
        >
          Continue Battle
        </Link>
      )}

      {!isBattleLocked && (
        <>
          <Button
            variant="primary"
            disabled={!canLaunch}
            onClick={onLaunch}
            aria-describedby={notReady ? reasonId : undefined}
            data-testid="launch-encounter-btn"
          >
            Launch Battle
          </Button>
          <Button
            variant="secondary"
            disabled={!canLaunch || isPreparingBattle}
            onClick={() => void onOpenQuickResolve()}
            aria-describedby={notReady ? reasonId : undefined}
            title="Play the battle many times to estimate who wins"
            data-testid="quick-resolve-btn"
          >
            {isPreparingBattle ? 'Preparing...' : 'Quick Resolve'}
          </Button>
        </>
      )}

      <Button
        variant="secondary"
        onClick={onCopy}
        data-testid="copy-encounter-btn"
      >
        Copy Encounter
      </Button>

      {notReady && (
        <p id={reasonId} className="text-text-theme-secondary text-sm">
          Finish the setup below first.
        </p>
      )}
    </div>
  );
}

export function EncounterDetailBody({
  encounter,
  encounterId,
  playerSelectionHref,
  opponentSelectionHref,
  quickSimHref,
  validation,
  template,
  error,
  canLaunch,
  isBattleLocked,
  isContractBattle,
  rawForceIds,
  quickResolve,
  quickResolveResult,
  showDeleteConfirm,
  showGenerateModal,
  stalePreview,
  onCancelDelete,
  onConfirmDelete,
  onOpenGenerateModal,
  onCloseGenerateModal,
  onGenerateScenario,
  onDeleteRequest,
  onQuickResolveComplete,
  onSaveRules,
}: {
  readonly encounter: IEncounter;
  readonly encounterId: string;
  readonly playerSelectionHref: string;
  readonly opponentSelectionHref: string;
  readonly quickSimHref?: string;
  readonly validation: IEncounterValidationResult | null;
  readonly template: ReturnType<typeof getEncounterTemplate>;
  readonly error: string | null;
  readonly canLaunch: boolean;
  readonly isBattleLocked: boolean;
  /** The contract sets the battle up: nothing here changes or deletes it. */
  readonly isContractBattle: boolean;
  readonly rawForceIds: RawForceIds;
  readonly quickResolve: QuickResolvePrepResult;
  readonly quickResolveResult: IBatchResult | null;
  readonly showDeleteConfirm: boolean;
  readonly showGenerateModal: boolean;
  readonly stalePreview?: React.ComponentProps<
    typeof EncounterScenarioGeneratorSection
  >['stalePreview'];
  readonly onCancelDelete: () => void;
  readonly onConfirmDelete: () => Promise<void>;
  readonly onOpenGenerateModal: () => void;
  readonly onCloseGenerateModal: () => void;
  readonly onGenerateScenario: Parameters<
    typeof GenerateScenarioModal
  >[0]['onGenerate'];
  readonly onDeleteRequest: () => void;
  readonly onQuickResolveComplete: (result: IBatchResult) => void;
  readonly onSaveRules: React.ComponentProps<
    typeof EncounterRulesSection
  >['onSave'];
}): React.ReactElement {
  const brokenRefs = encounterBrokenRefs(
    encounter,
    rawForceIds ?? { playerForceId: null, opponentForceId: null },
  );
  const canChange = !isBattleLocked && !isContractBattle;

  return (
    <>
      <Notice className="mb-6">{error}</Notice>

      <EncounterRepairBanner
        encounterId={encounterId}
        missingPlayerForceId={
          brokenRefs.playerForceMissing
            ? (rawForceIds?.playerForceId ?? null)
            : null
        }
        missingOpponentForceId={
          brokenRefs.opponentForceMissing
            ? (rawForceIds?.opponentForceId ?? null)
            : null
        }
      />

      {stalePreview && (!canChange || !encounter.playerForce) && (
        <Notice tone="warning" className="mb-6" title="Encounter changed">
          Your scenario preview is out of date.
        </Notice>
      )}
      <EncounterValidationCard validation={validation} />
      <QuickResolveSummary
        canLaunch={canLaunch}
        encounterId={encounterId}
        isBattleLocked={isBattleLocked}
        quickResolve={quickResolve}
        quickResolveResult={quickResolveResult}
        quickSimHref={quickSimHref}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <EncounterForcesCard
          encounter={encounter}
          playerSelectionHref={playerSelectionHref}
          opponentSelectionHref={opponentSelectionHref}
        />
        <EncounterBattleSettingsCard
          encounter={encounter}
          template={template}
        />
      </div>

      {canChange && (
        <EncounterRulesSection encounter={encounter} onSave={onSaveRules} />
      )}

      {canChange && encounter.playerForce && (
        <EncounterScenarioGeneratorSection
          stalePreview={stalePreview}
          onOpenGenerateModal={onOpenGenerateModal}
        />
      )}

      {canChange && <EncounterActionsFooter onDelete={onDeleteRequest} />}

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Delete Encounter?"
        confirmLabel="Delete Encounter"
        onCancel={onCancelDelete}
        onConfirm={onConfirmDelete}
      >
        This will permanently delete &quot;{encounter.name}&quot;. This action
        cannot be undone.
      </ConfirmDialog>

      <GenerateScenarioModal
        isOpen={showGenerateModal}
        onClose={onCloseGenerateModal}
        playerBV={encounter.playerForce?.totalBV || 0}
        playerUnitCount={encounter.playerForce?.unitCount || 0}
        onGenerate={onGenerateScenario}
      />

      {quickResolve.showQuickResolveModal && quickResolve.battle && (
        <QuickResolveLauncher
          battle={quickResolve.battle}
          encounterId={encounterId}
          fullPageHref={quickSimHref}
          runCount={quickResolve.runCount}
          onRunCountChange={quickResolve.setRunCount}
          onClose={quickResolve.closeQuickResolveModal}
          onComplete={onQuickResolveComplete}
        />
      )}
    </>
  );
}

function QuickResolveSummary({
  canLaunch,
  encounterId,
  isBattleLocked,
  quickResolve,
  quickResolveResult,
  quickSimHref,
}: {
  readonly canLaunch: boolean;
  readonly encounterId: string;
  readonly isBattleLocked: boolean;
  readonly quickResolve: QuickResolvePrepResult;
  readonly quickResolveResult: IBatchResult | null;
  readonly quickSimHref?: string;
}): React.ReactElement | null {
  if (isBattleLocked || !canLaunch) {
    return null;
  }

  return (
    <div className="mb-6">
      <QuickSimResultSummary
        encounterId={encounterId}
        fullResultsHref={quickSimHref}
        result={quickResolveResult}
        onRunBatch={() => void quickResolve.openQuickResolveModal()}
        runBatchDisabled={quickResolve.isPreparingBattle}
      />
    </div>
  );
}

export function handleQuickResolveComplete(
  result: IBatchResult,
  encounterId: string,
  setQuickResolveResult: (result: IBatchResult) => void,
  showToast: ReturnType<typeof useToast>['showToast'],
): void {
  logger.info('Quick Resolve batch complete', {
    encounterId,
    totalRuns: result.totalRuns,
    baseSeed: result.baseSeed,
    winProbability: result.winProbability,
  });
  setQuickResolveResult(result);
  showToast({
    message: `Batch complete - Player wins ${(
      result.winProbability.player * 100
    ).toFixed(1)}%`,
    variant: 'success',
  });
}

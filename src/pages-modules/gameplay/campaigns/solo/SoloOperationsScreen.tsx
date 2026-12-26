/**
 * The operation URL names the campaign and, while playing or reviewing,
 * the selected private match. No client campaign store can publish results.
 */
import dynamic from 'next/dynamic';
import { useEffect, type ReactElement } from 'react';

import type { ISoloBattleView } from '@/lib/campaign/battle/soloBattleContract';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { SoloAssignmentPanel } from '@/components/gameplay/soloDesk/assignment/SoloAssignmentPanel';
import { SoloDeploymentPanel } from '@/components/gameplay/soloDesk/deployment/SoloDeploymentPanel';
import { SoloHeldPeoplePanels } from '@/components/gameplay/soloDesk/heldPeople/SoloHeldPeoplePanels';
import { SoloHiringPanel } from '@/components/gameplay/soloDesk/hiring/SoloHiringPanel';
import { SoloRecoveryPanel } from '@/components/gameplay/soloDesk/recovery/SoloRecoveryPanel';
import { SoloRosterPanel } from '@/components/gameplay/soloDesk/roster/SoloRosterPanel';
import { SoloCampaignHistory } from '@/components/gameplay/soloDesk/SoloCampaignHistory';
import { SoloOptionsPanel } from '@/components/gameplay/soloDesk/SoloOptionsPanel';
import { SoloRulesPanel } from '@/components/gameplay/soloDesk/SoloRulesPanel';
import { SoloUnitMarketPanel } from '@/components/gameplay/soloDesk/unitMarket/SoloUnitMarketPanel';
import { SoloUnitSalePanel } from '@/components/gameplay/soloDesk/unitMarket/SoloUnitSalePanel';
import { SoloBattleReview } from '@/components/gameplay/soloReview/SoloBattleReview';
import { Button, LoadingState, Notice, PageLayout } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { GameStatus } from '@/types/gameplay';

import { OpenRecoveryFile, RecoveryFilePanel } from './RecoveryFileControls';
import { usePrepareCommandId } from './usePrepareCommandId';
import { useSoloOperations, type ISoloScreenProps } from './useSoloOperations';

/** The battle screen holds the map and the rules, more than half of this page. */
const loadBoard = () =>
  import('@/components/gameplay/soloBattle/SoloBattleBoard');
const SoloBattleBoard = dynamic(
  () => loadBoard().then((module) => module.SoloBattleBoard),
  { loading: () => <LoadingState message="Loading battle…" /> },
);

type Controller = ReturnType<typeof useSoloOperations>;
function ErrorNotice({ controller }: { controller: Controller }): ReactElement {
  const { error, busy, reload } = controller;
  return (
    <Notice
      className="mb-4"
      action={
        <Button variant="secondary" disabled={busy} onClick={reload}>
          Reload Saved State
        </Button>
      }
    >
      {error}
    </Notice>
  );
}

function BattleScreen({
  battle,
  controller,
  onReturn,
}: {
  battle: ISoloBattleView;
  controller: Controller;
  onReturn: () => void;
}): ReactElement {
  const {
    session,
    playerAdapted,
    activeUnitId,
    expectedEvents,
    report,
    receipt,
    openingState,
  } = battle;
  const { busy, submit } = controller;
  const matchId = session.id;
  const position = { matchId, expectedEvents };
  if (session.currentState.status === GameStatus.Completed) {
    return (
      <div className="bg-surface-deep min-h-screen p-4 md:p-6">
        <div className="mx-auto max-w-7xl">
          <ErrorNotice controller={controller} />
          {report && openingState ? (
            <SoloBattleReview
              session={session}
              openingState={openingState}
              report={{ ...report, log: session.events }}
              receipt={receipt}
              busy={busy}
              onApply={() => void submit({ kind: 'Apply', matchId })}
              onReturn={onReturn}
            />
          ) : (
            <Notice
              action={<Button onClick={onReturn}>Return to Campaign</Button>}
            >
              Battle review unavailable.
            </Notice>
          )}
        </div>
      </div>
    );
  }
  const returnButton = (
    <Button variant="secondary" disabled={busy} onClick={onReturn}>
      Return to Campaign
    </Button>
  );
  const rules = (
    <BattleRulesSummary
      heading="h2"
      title="Rules Frozen for This Battle"
      rules={session.config.houseRules}
      chosen={session.config.optionalRules}
    />
  );
  const live = session.currentState.sequencedTurns;
  const board = (
    <SoloBattleBoard
      session={session}
      playerAdapted={playerAdapted}
      activeUnitId={activeUnitId}
      busy={busy}
      campaignControls={
        <>
          {returnButton}
          {rules}
        </>
      }
      notice={
        controller.error ? <ErrorNotice controller={controller} /> : undefined
      }
      onAction={(action) =>
        void submit({ kind: 'Action', ...position, action })
      }
      onOpponent={() => void submit({ kind: 'StepOpponent', ...position })}
      onSimulate={() => void submit({ kind: 'Simulate', ...position })}
    />
  );
  if (live) return board;
  return (
    <PageLayout
      title="Campaign Battle"
      maxWidth="wide"
      headerContent={returnButton}
    >
      <ErrorNotice controller={controller} />
      {/* The board comes first so the map and its units fit the first
          desktop screen. The frozen rules stay one scroll below. */}
      <div className="space-y-4">
        {board}
        {rules}
      </div>
    </PageLayout>
  );
}

export function SoloOperationsScreen(props: ISoloScreenProps): ReactElement {
  const controller = useSoloOperations(props);
  const prepareIds = usePrepareCommandId();
  const { screen, busy, submit, reload } = controller;
  const { onOpen } = props;
  useEffect(() => {
    // Fetched now, so a launched battle does not wait. A failed fetch is tried
    // again when the battle opens.
    loadBoard().catch(() => undefined);
  }, []);
  if (!screen)
    return (
      <PageLayout
        title="Campaign Operations"
        backLink="/gameplay/campaigns"
        backLabel="Campaigns"
      >
        <ErrorNotice controller={controller} />
        {busy && <LoadingState message="Loading saved campaign…" />}
        {controller.signedOut && (
          <OpenRecoveryFile campaignId={props.campaignId} onSignedIn={reload} />
        )}
        {props.matchId && !busy && (
          <Button onClick={() => onOpen()}>Return to Campaign</Button>
        )}
      </PageLayout>
    );
  if ('battle' in screen)
    return (
      <BattleScreen
        battle={screen.battle}
        controller={controller}
        onReturn={() => onOpen()}
      />
    );
  const { desk } = screen;
  // The saved review carries the Prepare id as its launch id. Only an id this
  // screen sent without receiving its review proves an earlier request saved.
  const earlierReview =
    desk.operation?.kind === 'review' &&
    prepareIds.isUnanswered(desk.operation.request.launchId);
  return (
    <PageLayout
      title={desk.name}
      subtitle={'Solo Operations · ' + formatCampaignDate(desk.currentDate)}
      backLink="/gameplay/campaigns"
      backLabel="Campaigns"
      maxWidth="wide"
      headerContent={
        <Button variant="ghost" disabled={busy} onClick={reload}>
          Refresh Campaign
        </Button>
      }
    >
      <ErrorNotice controller={controller} />
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5">
          {earlierReview && (
            <Notice tone="info">
              This is the review saved from your earlier request. Cancel it
              before changing units.
            </Notice>
          )}
          {(desk.rules || desk.operation) && (
            <SoloDeploymentPanel
              key={desk.offers.map((o) => o.id).join(',')}
              desk={desk}
              busy={busy}
              onPrepare={(input) => {
                const proposal = { ...input, expected: desk.head };
                const commandId = prepareIds.idFor(desk.campaignId, proposal);
                void submit({
                  kind: 'Prepare',
                  input: { ...proposal, commandId },
                }).then((saved) => saved && prepareIds.settle(commandId));
              }}
              onLaunch={(request) => void submit({ kind: 'Launch', request })}
              onCancel={(launchId) =>
                void submit({ kind: 'Cancel', launchId }).then(
                  (cancelled) => cancelled && prepareIds.settle(),
                )
              }
              onOpen={onOpen}
            />
          )}
          <SoloHeldPeoplePanels
            desk={desk}
            busy={busy}
            onDecide={(choice) =>
              void submit({
                kind: 'DecideHeldPeople',
                expected: desk.head,
                choice,
              })
            }
          />
          <SoloRecoveryPanel
            desk={desk}
            busy={busy}
            onRecover={(quoteId) =>
              submit({ kind: 'Recover', expected: desk.head, quoteId })
            }
          />
          <SoloHiringPanel
            desk={desk}
            busy={busy}
            onHire={(offerId) =>
              void submit({ kind: 'Hire', expected: desk.head, offerId })
            }
          />
          <SoloUnitMarketPanel
            desk={desk}
            busy={busy}
            onBuy={(offerId) =>
              void submit({ kind: 'Buy', expected: desk.head, offerId })
            }
          />
          <SoloUnitSalePanel
            desk={desk}
            busy={busy}
            onSell={(unitId, price) =>
              void submit({ kind: 'Sell', expected: desk.head, unitId, price })
            }
            onChooseWreck={(unitId, choice) =>
              void submit({
                kind: 'ChooseWreck',
                expected: desk.head,
                unitId,
                choice,
              })
            }
          />
          {desk.rules && (
            <SoloAssignmentPanel
              desk={desk}
              busy={busy}
              onAssign={(unitId, pilotId) =>
                void submit({
                  kind: 'AssignPilot',
                  expected: desk.head,
                  unitId,
                  pilotId,
                })
              }
              onUnassign={(pilotId) =>
                void submit({
                  kind: 'UnassignPilot',
                  expected: desk.head,
                  pilotId,
                })
              }
              onReseat={(unitId, crew) =>
                void submit({
                  kind: 'ReseatCrew',
                  expected: desk.head,
                  unitId,
                  crew,
                })
              }
            />
          )}
          <SoloRosterPanel desk={desk} />
        </div>
        <div className="min-w-0 space-y-5">
          <SoloRulesPanel desk={desk} busy={busy} onSave={submit} />
          <SoloOptionsPanel desk={desk} busy={busy} onSave={submit} />
          <SoloCampaignHistory desk={desk} busy={busy} onOpen={onOpen} />
          <RecoveryFilePanel campaignId={desk.campaignId} name={desk.name} />
        </div>
      </div>
    </PageLayout>
  );
}

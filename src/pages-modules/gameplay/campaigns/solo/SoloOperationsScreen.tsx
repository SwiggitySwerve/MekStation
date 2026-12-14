/**
 * The operation URL names the campaign and, while playing or reviewing,
 * the selected private match. No client campaign store can publish results.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import type { ReactElement } from 'react';

import type { ISoloBattleView } from '@/lib/campaign/battle/soloBattleView';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { SoloBattleBoard } from '@/components/gameplay/soloBattle/SoloBattleBoard';
import { SoloAssignmentPanel } from '@/components/gameplay/soloDesk/assignment/SoloAssignmentPanel';
import { SoloDeploymentPanel } from '@/components/gameplay/soloDesk/deployment/SoloDeploymentPanel';
import { SoloRosterPanel } from '@/components/gameplay/soloDesk/roster/SoloRosterPanel';
import { SoloCampaignHistory } from '@/components/gameplay/soloDesk/SoloCampaignHistory';
import { SoloRulesPanel } from '@/components/gameplay/soloDesk/SoloRulesPanel';
import { SoloBattleReview } from '@/components/gameplay/soloReview/SoloBattleReview';
import { Button, PageLayout } from '@/components/ui';
import { GameStatus } from '@/types/gameplay';

import { useSoloOperations, type ISoloScreenProps } from './useSoloOperations';

type Controller = ReturnType<typeof useSoloOperations>;
function ErrorNotice({
  controller,
}: {
  controller: Controller;
}): ReactElement | null {
  const { error, busy, reload } = controller;
  return error ? (
    <div
      role="alert"
      className="border-border-theme bg-surface-raised text-text-theme-primary mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
    >
      <p>{error}</p>
      <Button variant="secondary" disabled={busy} onClick={reload}>
        Reload saved state
      </Button>
    </div>
  ) : null;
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
            <div role="alert">
              Battle review unavailable.{' '}
              <Button onClick={onReturn}>Return to campaign</Button>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <PageLayout
      title="Campaign battle"
      maxWidth="wide"
      headerContent={
        <Button variant="secondary" disabled={busy} onClick={onReturn}>
          Return to campaign
        </Button>
      }
    >
      <ErrorNotice controller={controller} />
      <div className="space-y-4">
        <BattleRulesSummary
          heading="h2"
          title="Rules frozen for this battle"
          rules={session.config.houseRules}
        />
        <SoloBattleBoard
          session={session}
          playerAdapted={playerAdapted}
          activeUnitId={activeUnitId}
          busy={busy}
          onAction={(action) =>
            void submit({ kind: 'Action', ...position, action })
          }
          onOpponent={() => void submit({ kind: 'StepOpponent', ...position })}
          onSimulate={() => void submit({ kind: 'Simulate', ...position })}
        />
      </div>
    </PageLayout>
  );
}

export function SoloOperationsScreen(props: ISoloScreenProps): ReactElement {
  const controller = useSoloOperations(props);
  const { screen, busy, submit, reload } = controller;
  const { onOpen } = props;
  if (!screen)
    return (
      <PageLayout
        title="Campaign operations"
        backLink="/gameplay/campaigns"
        backLabel="Campaigns"
      >
        <ErrorNotice controller={controller} />
        {busy && <p role="status">Loading saved campaign…</p>}
        {props.matchId && !busy && (
          <Button onClick={() => onOpen()}>Return to campaign</Button>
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
  return (
    <PageLayout
      title={desk.name}
      subtitle={'Solo operations · ' + desk.currentDate.slice(0, 10)}
      backLink="/gameplay/campaigns"
      backLabel="Campaigns"
      maxWidth="wide"
      headerContent={
        <Button variant="secondary" disabled={busy} onClick={reload}>
          Refresh campaign
        </Button>
      }
    >
      <ErrorNotice controller={controller} />
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5">
          {(desk.rules || desk.operation) && (
            <SoloDeploymentPanel
              key={desk.offers.map((o) => o.id).join(',')}
              desk={desk}
              busy={busy}
              onPrepare={(input) =>
                void submit({
                  kind: 'Prepare',
                  input: {
                    ...input,
                    commandId: crypto.randomUUID(),
                    expected: desk.head,
                  },
                })
              }
              onLaunch={(request) => void submit({ kind: 'Launch', request })}
              onCancel={(launchId) => void submit({ kind: 'Cancel', launchId })}
              onOpen={onOpen}
            />
          )}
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
            />
          )}
          <SoloRosterPanel desk={desk} />
        </div>
        <div className="min-w-0 space-y-5">
          <SoloRulesPanel desk={desk} busy={busy} onSave={submit} />
          <SoloCampaignHistory desk={desk} busy={busy} onOpen={onOpen} />
        </div>
      </div>
    </PageLayout>
  );
}

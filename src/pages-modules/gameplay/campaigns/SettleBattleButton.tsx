/**
 * "Settle Without Playing" on a contract battle card. Hidden in a co-op
 * campaign, whose battles are launched and fought through the server. Once the
 * battle's result waits to be applied, this is the card's "Review Result" link,
 * in co-op too.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { IPendingLaunch } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { useToast } from '@/components/shared/Toast';
import {
  Button,
  buttonClasses,
  ConfirmDialog,
  LoadingState,
} from '@/components/ui';
import { useBattleWorkerEarly } from '@/hooks/useBattleWorkerEarly';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { waitingResult } from '@/lib/campaign/contracts/contractBattles';
import { whyResultHasNoPlace } from '@/stores/campaign/campaignResultKeeping';
import { whileStaying } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useGameplayStore } from '@/stores/useGameplayStore';

import type {
  SettlementLaunch,
  SettlementRoster,
} from './settleContractBattle';

import {
  nextRosterUnitSelection,
  settlementRefusal,
} from './rosterUnitSelection';
import { SettleUnitList } from './SettleUnitList';

/** What becomes of a battle under way when another answer decides it. */
export const GIVES_UP_RUNNING = 'The battle you started ends without a result.';
/** The same while nobody can tell whether the player has started it. */
export const MAY_GIVE_UP_RUNNING =
  'If this battle is already running, it ends without a result.';

export function SettleBattleButton({
  contract,
  battle,
  givesUp,
}: {
  readonly contract: IContract;
  readonly battle: IContractBattle;
  /** What becomes of the battle the player has, or may have, begun to play. */
  readonly givesUp?: string;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const campaign = useStore(store, (state) => state.campaign);
  const outcomes = useStore(store, (state) => state.pendingBattleOutcomes);
  const router = useRouter();
  const { showToast } = useToast();
  const untilLeft = useLeaveSignal(battle.id);
  const [asking, setAsking] = useState(false);
  useBattleWorkerEarly(asking);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const launch = useRef<SettlementLaunch | null>(null);
  const pending: IPendingLaunch = useRef<IPendingLaunch['current']>(null);
  const [roster, setRoster] = useState<SettlementRoster | null>(null);
  // The player's selection; `null` is the default one.
  const [chosen, setChosen] = useState<readonly string[] | null>(null);
  // A battle that started and has not finished opening keeps its units.
  const [started, setStarted] = useState(false);

  // A result not yet on the campaign leaves the battle open: no second fight.
  // One this dialog still has to store keeps the dialog.
  const fought = waitingResult(battle, outcomes);
  if (fought && !busy && !started)
    return (
      <Link
        prefetch={false}
        className={buttonClasses('secondary')}
        href={`/gameplay/games/${fought.matchId}/review`}
      >
        Review Result
      </Link>
    );
  if (!campaign || campaign.coopSession) return null;

  const projection = roster?.(chosen ?? undefined) ?? null;
  const refusal =
    projection && !started
      ? settlementRefusal(projection, campaign.forces.get(battle.forceId)?.name)
      : '';

  const readUnits = async (): Promise<void> => {
    try {
      const { readSettlementRoster } = await import('./settleContractBattle');
      const read = await readSettlementRoster(campaign, contract.id, battle);
      setRoster(() => read);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Failed to read units',
      );
    }
  };

  const settle = async (): Promise<void> => {
    if (!projection) return;
    // Hold what is ticked now, so a later read cannot pick anyone else.
    const selectedRosterUnitIds = projection.selectedRosterUnitIds;
    setChosen(selectedRosterUnitIds);
    setBusy(true);
    setError(null);
    const left = untilLeft();
    const isHere = whileStaying(campaign.id);
    // Now, not after a wait: the refusal shown by then is another launch's.
    if (!pending.current)
      useCampaignPersistenceStore.getState().clearLaunchConflict();
    try {
      // Loaded on demand: both bring the battle engine.
      const [
        { prepareContractBattleSettlement },
        { launchPreBattle, openFoughtBattle },
      ] = await Promise.all([
        import('./settleContractBattle'),
        import('@/pages-modules/gameplay/encounters/usePreBattleLaunch'),
      ]);
      // A battle that already started is finished, never prepared again.
      if (!pending.current || !launch.current) {
        const fought = {
          campaignId: campaign.id,
          contractId: contract.id,
          encounterId: battle.encounterId,
        };
        const { setSession } = useGameplayStore.getState();
        if (
          await openFoughtBattle(
            fought,
            { router, setSession, showToast },
            left,
          )
        ) {
          setAsking(false);
          return;
        }
        const refusal = await whyResultHasNoPlace();
        if (refusal) throw new Error(refusal);
        launch.current = await prepareContractBattleSettlement({
          campaign,
          missionId: contract.id,
          battle,
          selectedRosterUnitIds,
          router,
          isHere,
          onSilent: setError,
          left,
        });
      }
      let failure: string | null = null;
      await launchPreBattle(
        'auto',
        {
          ...launch.current,
          showToast: (toast) => {
            if (toast.variant === 'error') failure = toast.message;
            else showToast(toast);
          },
        },
        pending,
        left,
      );
      setError(failure);
      if (!failure) setAsking(false);
    } catch (caught) {
      if (left.aborted) return;
      setError(
        caught instanceof Error ? caught.message : 'Failed to resolve battle',
      );
      // Show why: the units may have changed since they were read.
      void readUnits();
    } finally {
      setStarted(pending.current !== null);
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        onClick={() => {
          setError(null);
          if (!started) {
            setRoster(null);
            setChosen(null);
            void readUnits();
          }
          setAsking(true);
        }}
        data-testid={`contract-battle-settle-${battle.id}`}
      >
        Settle Without Playing
      </Button>
      <ConfirmDialog
        isOpen={asking}
        title="Settle This Battle Without Playing?"
        confirmLabel="Settle Battle"
        confirmTestId="contract-battle-settle-confirm"
        tone="primary"
        busy={busy}
        confirmDisabled={!projection || refusal !== ''}
        error={error}
        onCancel={() => setAsking(false)}
        onConfirm={() => void settle()}
      >
        <p>
          {givesUp} The computer fights both sides. Send up to twelve units of
          the force assigned to this battle. The result is final.
        </p>
        {projection ? (
          <SettleUnitList
            projection={projection}
            locked={busy || started}
            note={
              started
                ? 'The battle has started with these units. Settle it to finish.'
                : refusal === error
                  ? ''
                  : refusal
            }
            onToggle={(unitId) => {
              setError(null);
              setChosen(
                nextRosterUnitSelection(
                  projection.selectedRosterUnitIds,
                  unitId,
                ),
              );
            }}
          />
        ) : (
          !error && <LoadingState message="Loading units..." />
        )}
      </ConfirmDialog>
    </>
  );
}

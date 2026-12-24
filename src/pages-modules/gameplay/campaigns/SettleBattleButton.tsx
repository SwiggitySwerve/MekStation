/**
 * "Settle Without Playing" on a contract battle card. Hidden in a co-op
 * campaign, whose battles are launched and fought through the server.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { IPendingLaunch } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { useToast } from '@/components/shared/Toast';
import { Button, buttonClasses, ConfirmDialog } from '@/components/ui';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import type { SettlementLaunch } from './settleContractBattle';

export function SettleBattleButton({
  contract,
  battle,
}: {
  readonly contract: IContract;
  readonly battle: IContractBattle;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const campaign = useStore(store, (state) => state.campaign);
  const outcomes = useStore(store, (state) => state.pendingBattleOutcomes);
  const router = useRouter();
  const { showToast } = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const launch = useRef<SettlementLaunch | null>(null);
  const pending: IPendingLaunch = useRef<IPendingLaunch['current']>(null);
  if (!campaign || campaign.coopSession) return null;

  // A result not yet on the campaign leaves the battle open: no second fight.
  const fought = outcomes.find(
    ({ scenarioId }) =>
      scenarioId === battle.id || scenarioId === battle.encounterId,
  );
  if (fought && !busy)
    return (
      <Link
        prefetch={false}
        className={buttonClasses('secondary')}
        href={`/gameplay/games/${fought.matchId}/review`}
      >
        Review Result
      </Link>
    );

  const settle = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      // Loaded on demand: both bring the battle engine.
      const [{ prepareContractBattleSettlement }, { launchPreBattle }] =
        await Promise.all([
          import('./settleContractBattle'),
          import('@/pages-modules/gameplay/encounters/usePreBattleLaunch'),
        ]);
      // A battle that already started is finished, never prepared again.
      if (!pending.current || !launch.current)
        launch.current = await prepareContractBattleSettlement({
          campaign,
          missionId: contract.id,
          battle,
          router,
        });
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
      );
      setError(failure);
      if (!failure) setAsking(false);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Failed to resolve battle',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        onClick={() => {
          setError(null);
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
        error={error}
        onCancel={() => setAsking(false)}
        onConfirm={() => void settle()}
      >
        The computer fights both sides, with up to four units of the force
        assigned to this battle. The result is final.
      </ConfirmDialog>
    </>
  );
}

/** The battles a contract offers now, each to fight or to decline. */
import Link from 'next/link';
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { useHostChoice } from '@/components/campaign/useHostChoice';
import { Button, buttonClasses, ConfirmDialog, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  openBattles,
  refusalCounts,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { declineContractBattle } from '@/stores/campaign/contractBattleActions';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { useUnfinishedBattles } from '../games/useUnfinishedBattles';
import { battleFacts } from './missionContractDisplay';
import {
  GIVES_UP_RUNNING,
  MAY_GIVE_UP_RUNNING,
  SettleBattleButton,
} from './SettleBattleButton';
import { UncheckedBattleNotice } from './UncheckedBattleNotice';

export function ContractBattleList({
  campaignId,
  contract,
  next = false,
}: {
  readonly campaignId: string;
  readonly contract: IContract;
  /** The first battle is the main button of the page. */
  readonly next?: boolean;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const outcomes = useStore(
    useCampaignStore(),
    (state) => state.pendingBattleOutcomes,
  );
  const { busy, refusal, run } = useHostChoice();
  const [declining, setDeclining] = useState<string | null>(null);
  const battles = openBattles(contract);
  const {
    battles: running,
    incomplete,
    retry,
  } = useUnfinishedBattles({
    encounterIds: battles.flatMap(({ encounterId }) => encounterId ?? []),
  });
  // The server's copy, open after a conflict, can lack the battle.
  if (battles.length === 0)
    return refusal ? <Notice className="mt-2">{refusal}</Notice> : null;
  const startedOf = ({ encounterId }: IContractBattle) =>
    running?.find((one) => encounterId && one.encounterId === encounterId);
  /** It was launched once, and the check for running battles failed. */
  const isUnchecked = (battle: IContractBattle): boolean =>
    incomplete && !!battle.encounterId && !startedOf(battle);
  const givesUp = (battle: IContractBattle): string | undefined =>
    startedOf(battle)
      ? GIVES_UP_RUNNING
      : isUnchecked(battle)
        ? MAY_GIVE_UP_RUNNING
        : undefined;
  const declined = battles.find(({ id }) => id === declining);
  const guest = campaign?.coopSession?.mode === 'guest';
  const launchHref = `/gameplay/campaigns/${encodeURIComponent(
    campaignId,
  )}/missions/${encodeURIComponent(contract.id)}/launch`;

  return (
    <section
      className="border-edge-box mt-4 border-t pt-3"
      data-testid={`contract-battles-${contract.id}`}
    >
      <h4 className="text-text-theme-primary font-semibold">Battles Offered</h4>
      <ul className="mt-2 space-y-3">
        {battles.map((battle, index) => {
          const [name, ...facts] = battleFacts(
            battle,
            campaign ?? { forces: new Map() },
          );
          // A fought battle offers only its result, which the settle button
          // links to.
          const fought = waitingResult(battle, outcomes) !== undefined;
          const started = startedOf(battle);
          const unchecked = !fought && isUnchecked(battle);
          return (
            <li
              key={battle.id}
              data-testid={`contract-battle-${battle.id}`}
              className="bg-surface-raised/40 rounded-control p-3"
            >
              <p className="text-text-theme-primary text-sm font-semibold">
                {name.value}
              </p>
              <CampaignFactList className="mt-1 sm:grid-cols-2" facts={facts} />
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {!guest && !fought && (
                  <Button
                    disabled={busy}
                    onClick={() => setDeclining(battle.id)}
                    data-testid={`contract-battle-decline-${battle.id}`}
                  >
                    Decline
                  </Button>
                )}
                <SettleBattleButton
                  contract={contract}
                  battle={battle}
                  givesUp={givesUp(battle)}
                />
                {unchecked && <UncheckedBattleNotice onRetry={retry} />}
                {!fought && !unchecked && (
                  <Link
                    prefetch={false}
                    className={buttonClasses(
                      next && index === 0 ? 'primary' : 'secondary',
                    )}
                    href={
                      started?.href ??
                      `${launchHref}?battle=${encodeURIComponent(battle.id)}`
                    }
                    data-testid={
                      index === 0
                        ? `mission-launch-${contract.id}`
                        : `contract-battle-fight-${battle.id}`
                    }
                  >
                    <AppIcon name="swords" size="inline" />
                    {started ? 'Continue Battle' : 'Fight'}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Notice className="mt-2">{refusal}</Notice>
      <ConfirmDialog
        isOpen={declining !== null}
        title="Decline This Battle?"
        confirmLabel="Decline Battle"
        confirmTestId="contract-battle-decline-confirm"
        onCancel={() => setDeclining(null)}
        onConfirm={() => {
          run(() => declineContractBattle(contract.id, declining!));
          setDeclining(null);
        }}
      >
        {declined && givesUp(declined)}{' '}
        {declined && !refusalCounts(declined)
          ? 'Declining does not count against the contract.'
          : "Declining counts as a lost battle on this contract and can raise the enemy's morale at the start of the next month."}
      </ConfirmDialog>
    </section>
  );
}

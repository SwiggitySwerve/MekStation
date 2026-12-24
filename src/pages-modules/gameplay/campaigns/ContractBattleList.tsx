/** The battles a contract offers now, each to fight or to decline. */
import Link from 'next/link';
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContract } from '@/types/campaign/Mission';

import { DialogTemplate } from '@/components/ui/DialogTemplate';
import {
  openBattles,
  refusalCounts,
} from '@/lib/campaign/contracts/contractBattles';
import { declineContractBattle } from '@/stores/campaign/contractBattleActions';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { battleFacts } from './missionContractDisplay';

export function ContractBattleList({
  campaignId,
  contract,
}: {
  readonly campaignId: string;
  readonly contract: IContract;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const battles = openBattles(contract);
  if (battles.length === 0) return null;
  const guest = campaign?.coopSession?.mode === 'guest';
  const launchHref = `/gameplay/campaigns/${encodeURIComponent(
    campaignId,
  )}/missions/${encodeURIComponent(contract.id)}/launch`;

  return (
    <section
      className="border-border-theme mt-4 border-t pt-3"
      data-testid={`contract-battles-${contract.id}`}
    >
      <h4 className="text-text-theme-primary font-semibold">Battles Offered</h4>
      <ul className="mt-2 space-y-3">
        {battles.map((battle, index) => {
          const [name, ...facts] = battleFacts(
            battle,
            campaign?.forces ?? new Map(),
          );
          return (
            <li
              key={battle.id}
              className="border-border-theme bg-surface-deep/40 rounded border p-3"
              data-testid={`contract-battle-${battle.id}`}
            >
              <p className="text-text-theme-primary font-medium">
                {name.value}
              </p>
              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                {facts.map(({ label, value }) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-text-theme-secondary">{label}</dt>
                    <dd className="text-text-theme-primary text-right">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex justify-end gap-2">
                {!guest && (
                  <button
                    type="button"
                    className="border-border-theme text-text-theme-secondary hover:bg-surface-raised rounded border px-4 py-2 text-sm font-semibold transition-colors"
                    onClick={() => setDeclining(battle.id)}
                    data-testid={`contract-battle-decline-${battle.id}`}
                  >
                    Decline
                  </button>
                )}
                <Link
                  href={`${launchHref}?battle=${encodeURIComponent(battle.id)}`}
                  className="bg-accent hover:bg-accent/90 text-on-accent rounded px-4 py-2 text-sm font-semibold transition-colors"
                  data-testid={
                    index === 0
                      ? `mission-launch-${contract.id}`
                      : `contract-battle-fight-${battle.id}`
                  }
                >
                  Fight
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-rose-300">
          {error}
        </p>
      )}
      <DialogTemplate
        isOpen={declining !== null}
        onClose={() => setDeclining(null)}
        title="Decline This Battle?"
        footer={
          <>
            <button
              type="button"
              className="border-border-theme text-text-theme-secondary hover:bg-surface-raised rounded border px-4 py-2 text-sm font-semibold"
              onClick={() => setDeclining(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500"
              data-testid="contract-battle-decline-confirm"
              onClick={() => {
                const result = declineContractBattle(contract.id, declining!);
                setError(result.applied ? null : (result.reason ?? null));
                setDeclining(null);
              }}
            >
              Decline Battle
            </button>
          </>
        }
      >
        <p className="text-text-theme-secondary text-sm">
          {battles.some(
            (battle) => battle.id === declining && !refusalCounts(battle),
          )
            ? 'It does not count against the contract.'
            : "It counts as a lost battle on this contract and can raise the enemy's morale at the start of the next month."}
        </p>
      </DialogTemplate>
    </section>
  );
}

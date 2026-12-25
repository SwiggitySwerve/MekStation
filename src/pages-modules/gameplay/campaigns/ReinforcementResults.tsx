/** How the reinforcement rolls of a launch ended, before the battle opens. */
import React from 'react';

import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';

import { Button, Dialog } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

interface IRolledForce extends IReinforcementResult {
  readonly id: string;
  readonly name: string;
}

/** The results of `forces` on the battle, named. */
function rolledForces(
  forces: readonly string[],
  battle: IContractBattle | undefined,
  campaign: ICampaign,
): readonly IRolledForce[] {
  const { units } = useCampaignRosterStore.getState();
  return forces.flatMap((id) => {
    const kept = battle?.reinforcements?.[id];
    // A unit in no force rolls alone, under its own id.
    const name =
      campaign.forces.get(id)?.name ??
      units.find(({ unitId }) => unitId === id)?.unitName ??
      'One unit';
    return kept ? [{ id, name, ...kept }] : [];
  });
}

const WORDS: Record<
  IReinforcementResult['result'],
  { readonly icon: AppIconName; readonly words: string }
> = {
  onTime: { icon: 'check', words: 'On Time' },
  late: { icon: 'clock', words: 'Late' },
  turnedBack: { icon: 'close', words: 'Turned Back' },
};

export function ReinforcementResults({
  forces: ids,
  battle,
  campaign,
  arrivalOf,
  canLaunch,
  onClose,
  onLaunch,
}: {
  /** The forces that rolled in the launch now waiting for the player. */
  readonly forces: readonly string[];
  readonly battle: IContractBattle | undefined;
  readonly campaign: ICampaign;
  readonly arrivalOf?: ArrivalOf;
  /** Whether the units that are left can still go. */
  readonly canLaunch: boolean;
  readonly onClose: () => void;
  readonly onLaunch: () => void;
}): React.ReactElement {
  const forces = rolledForces(ids, battle, campaign);
  return (
    <Dialog
      isOpen={forces.length > 0}
      onClose={onClose}
      title="Reinforcements"
      className="w-full max-w-md"
      data-testid="reinforcement-results"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back to Units
          </Button>
          {canLaunch && (
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                onLaunch();
              }}
            >
              Go to Battle
            </Button>
          )}
        </>
      }
    >
      <ul className="space-y-3">
        {forces.map(({ id, name, result, unitIds }) => {
          const { icon, words } = WORDS[result];
          const arrival = arrivalOf?.(unitIds[0]) ?? 'later';
          return (
            <li key={id} className="flex items-start gap-2 text-sm">
              <AppIcon
                name={icon}
                size="inline"
                aria-hidden="true"
                className="mt-0.5"
              />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="text-text-theme-primary font-semibold">
                  {name}: {words}
                </p>
                <p className="text-text-theme-secondary">
                  {result === 'turnedBack'
                    ? 'It could not get through and is not in this battle.'
                    : arrival === 'start'
                      ? 'It starts on the map.'
                      : arrival === 'later'
                        ? 'It arrives later.'
                        : typeof arrival === 'object'
                          ? `It arrives on turn ${arrival.turn}.`
                          : null}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

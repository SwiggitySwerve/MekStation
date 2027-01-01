/** How the reinforcement rolls of a launch ended, before the battle opens. */
import Link from 'next/link';
import React, { useId } from 'react';

import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';

import { Button, buttonClasses, Dialog } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { interceptionId } from '@/lib/campaign/contracts/interception';
import { fatigueOptions } from '@/lib/campaign/fatigue/fatigue';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

import { WaitingForMap } from './WaitingForMap';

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
  intercepted: { icon: 'swords', words: 'Caught' },
};

/** What the result means for the battle, in a sentence or two. */
function resultText(
  { result, evaded }: IRolledForce,
  /** Undefined when none of its units can still go. */
  arrival: ReturnType<ArrivalOf> | undefined,
  tired: boolean,
): string {
  if (result === 'turnedBack')
    return 'It could not get through and is not in this battle.';
  if (result === 'intercepted')
    return 'It fights a battle of its own today. Fight that one first if you want its units here.';
  const arrives =
    arrival === undefined
      ? ''
      : arrival === 'start'
        ? 'It starts on the map.'
        : typeof arrival === 'object'
          ? `It arrives on turn ${arrival.turn}.`
          : 'It arrives later.';
  if (!evaded) return arrives;
  return `The enemy caught it, but it got away${
    tired ? ', and its crews are more tired' : ''
  }. ${arrives}`.trimEnd();
}

/** Why each unit of a force that got through can no longer fight. */
const leftBehind = (
  { result, unitIds }: IRolledForce,
  units: readonly IMissionReadinessUnitProjection[],
): readonly (readonly [string, string])[] =>
  result === 'turnedBack' || result === 'intercepted'
    ? []
    : units.flatMap(({ unit, reasons }) => {
        const why = reasons.find(({ severity }) => severity === 'blocker');
        return why && unitIds.includes(unit.unitId)
          ? [
              [
                unit.unitId,
                `${unit.unitName} stays behind. ${why.message}`,
              ] as const,
            ]
          : [];
      });

/** Each force of `forces` with its result and what that means. */
export function RolledForces({
  forces,
  battle,
  campaign,
  arrivalOf,
  units,
  battleHref,
}: {
  readonly forces: readonly string[];
  readonly battle: IContractBattle | undefined;
  readonly campaign: ICampaign;
  readonly arrivalOf?: ArrivalOf;
  readonly units: readonly IMissionReadinessUnitProjection[];
  /** The launch page of another battle of the contract. */
  readonly battleHref: (battleId: string) => string;
}): React.ReactElement {
  return (
    <ul className="space-y-3">
      {rolledForces(forces, battle, campaign).map((force) => {
        const { id, name, result, unitIds } = force;
        const { icon, words } = WORDS[result];
        const behind = new Map(leftBehind(force, units));
        const comes = unitIds.find((unitId) => !behind.has(unitId));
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
                {resultText(
                  force,
                  comes ? (arrivalOf?.(comes) ?? 'later') : undefined,
                  fatigueOptions(campaign).useFatigue,
                )}
              </p>
              {Array.from(behind, ([unitId, why]) => (
                <p key={unitId} className="text-text-theme-secondary">
                  {why}
                </p>
              ))}
              {result === 'intercepted' && battle && (
                <Link
                  prefetch={false}
                  className={`mt-2 ${buttonClasses()}`}
                  href={battleHref(interceptionId(battle, id))}
                >
                  Go to Its Battle
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function ReinforcementResults({
  forces: ids,
  battle,
  campaign,
  arrivalOf,
  units,
  canLaunch,
  waitingForMap,
  battleHref,
  onClose,
  onLaunch,
}: {
  /** The forces that rolled in the launch now waiting for the player. */
  readonly forces: readonly string[];
  readonly battle: IContractBattle | undefined;
  readonly campaign: ICampaign;
  readonly arrivalOf?: ArrivalOf;
  readonly units: readonly IMissionReadinessUnitProjection[];
  /** Whether the units that are left can still go. */
  readonly canLaunch: boolean;
  /** Another number of units can need another map. */
  readonly waitingForMap: boolean;
  /** The launch page of another battle of the contract. */
  readonly battleHref: (battleId: string) => string;
  readonly onClose: () => void;
  readonly onLaunch: () => void;
}): React.ReactElement {
  const waitingId = useId();
  return (
    <Dialog
      isOpen={ids.some((id) => battle?.reinforcements?.[id])}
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
              disabled={waitingForMap}
              aria-describedby={waitingForMap ? waitingId : undefined}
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
      <RolledForces
        forces={ids}
        battle={battle}
        campaign={campaign}
        arrivalOf={arrivalOf}
        units={units}
        battleHref={battleHref}
      />
      {canLaunch && waitingForMap && <WaitingForMap id={waitingId} />}
    </Dialog>
  );
}

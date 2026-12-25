/** The forces that come to a co-op battle from elsewhere, for all players. */
import type { IReinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { ReadinessReasonText } from '@/components/campaign/ReadinessReasonText';

import { chanceWords } from './ArrivalNotes';
import { RolledForces } from './ReinforcementResults';

/** A player who deploys; without a name it is the reader. */
export interface IDeployment {
  readonly name?: string;
  readonly force: IForce;
}

/** What a player risks who brings only a force that has yet to roll. */
function mayMiss(name: string | undefined, share: number): string {
  return `${name ?? 'You'} may have to sit this battle out: ${share}% that ${name ? 'their' : 'your'} only force is turned back or caught.`;
}

export function CoopReinforcements({
  deployments,
  terms,
  battle,
  campaign,
  arrivalOf,
  numbersKnown,
  units,
  battleHref,
}: {
  readonly deployments: readonly IDeployment[];
  readonly terms: IReinforcementTerms;
  readonly battle: IContractBattle;
  readonly campaign: ICampaign;
  readonly arrivalOf?: ArrivalOf;
  /** False for a guest until the host's page has said chances and turns. */
  readonly numbersKnown: boolean;
  readonly units: readonly IMissionReadinessUnitProjection[];
  readonly battleHref: (battleId: string) => string;
}): React.ReactElement | null {
  const rolled = Object.keys(battle.reinforcements ?? {});
  const open = (numbersKnown ? deployments : []).flatMap(({ name, force }) => {
    const groups = new Set(
      force.unitIds.filter((id) => !terms.present.has(id)).map(terms.groupOf),
    );
    return Array.from(groups)
      .filter((group) => !terms.resultOf(group))
      .map((group) => ({
        name,
        force,
        group,
        chances: terms.chancesOf(group),
      }));
  });
  if (rolled.length + open.length === 0) return null;
  return (
    <CampaignPanel
      level={3}
      title="Reinforcements"
      data-testid="coop-reinforcements"
    >
      {rolled.length > 0 && (
        <RolledForces
          forces={rolled}
          battle={battle}
          campaign={campaign}
          arrivalOf={numbersKnown ? arrivalOf : undefined}
          units={units}
          battleHref={battleHref}
        />
      )}
      <ul className="space-y-3 text-sm">
        {open.map(({ name, force, group, chances }) => {
          const share = chances.turnedBack + chances.caught;
          return (
            <li key={group} className="[overflow-wrap:anywhere]">
              <p className="text-text-theme-primary font-semibold">
                {force.name} ({name ?? 'You'})
              </p>
              <p className="text-text-theme-secondary">
                {chanceWords(chances)}
              </p>
              {share > 0 && (
                <p>
                  <ReadinessReasonText
                    severity="warning"
                    message={mayMiss(name, share)}
                  />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </CampaignPanel>
  );
}

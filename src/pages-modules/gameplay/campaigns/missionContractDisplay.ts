import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { IContract, IMission } from '@/types/campaign/Mission';

import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  alliesLost,
  openBattles,
  refusalCounts,
  refusedBattles,
} from '@/lib/campaign/contracts/contractBattles';
import { planInstallments } from '@/lib/campaign/contracts/contractCompletion';
import {
  AIR_ASSUMED,
  isAirAssumed,
} from '@/lib/campaign/contracts/contractPlanet';
import { describeTerm } from '@/lib/campaign/contracts/contractTerms';
import {
  battleSetup,
  formatScenarioType,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { bringsAirSupport } from '@/lib/campaign/encounter/enemyAirSupport';
import { RENTALS } from '@/lib/campaign/facilities/rentals';
import { employerKeepsClanSalvage } from '@/lib/campaign/salvage/clanSalvageClause';
import { resolveSalvagePercent } from '@/lib/campaign/salvage/salvageEngine.allocation';
import { INTERDICTION } from '@/lib/quick-game/quickGameScenarios';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { calculateTotalPayout } from '@/types/campaign/PaymentTerms';
import {
  AtBMoraleLevel,
  CombatRole,
} from '@/types/campaign/scenario/scenarioTypes';
import { VictoryConditionType } from '@/types/encounter';
import { titleWords } from '@/utils/formatting/titleWords';
import { siteTitle } from '@/utils/gameplay/battlefield/siteWords';
import { convoyTrucksIn } from '@/utils/gameplay/convoy/convoy';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';

export function formatContractSalvageShare(salvagePercent: number): string {
  if (salvagePercent <= 0) {
    return 'None';
  }

  return `${Math.round(salvagePercent)}%`;
}

/** What a contract pays in all, its base pay included, by how it ends. */
export function contractPayTotals({
  paymentTerms,
}: Pick<IContract, 'paymentTerms'>): readonly {
  readonly label: string;
  readonly value: string;
}[] {
  return (
    [
      ['Total if Won', 'success'],
      ['Total if Partial', 'partial'],
      ['Total if Lost', 'failure'],
    ] as const
  ).map(([label, outcome]) => ({
    label,
    value: calculateTotalPayout(paymentTerms, outcome).rounded().format(),
  }));
}

/** The salvage share the salvage engine will use for this contract today. */
export function contractSalvageShare(
  contract: IContract,
  campaign?: Pick<ICampaign, 'options' | 'currentDate'>,
): string {
  const share = formatContractSalvageShare(resolveSalvagePercent(contract));
  const inCash =
    contract.salvageRights === 'Exchange' ||
    (campaign && employerKeepsClanSalvage(campaign, contract));
  return inCash && share !== 'None' ? `${share} in Cash` : share;
}

/** What the contract rents, as one line. */
function rentedFacts({ rentedFacilities }: IContract) {
  const value = RENTALS.filter(({ kind }) => rentedFacilities?.[kind])
    .map(({ kind, label }) => `${rentedFacilities?.[kind]} × ${label}`)
    .join(', ');
  return value ? [{ label: 'Rented', value }] : [];
}

/** The rentals and negotiated terms the pay and salvage lines do not show. */
export function contractTermFacts(
  contract: IContract,
): readonly { readonly label: string; readonly value: string }[] {
  const { terms } = contract;
  const rented = rentedFacts(contract);
  if (!terms) return rented;
  const { support, transport, command } = terms.agreed;
  return [
    { label: 'Repair Support', value: describeTerm('support', support, terms) },
    { label: 'Transport', value: describeTerm('transport', transport, terms) },
    { label: 'Command Rights', value: describeTerm('command', command) },
    ...rented,
  ];
}

export const FORCE_ROLES: readonly {
  readonly value: CombatRole;
  readonly label: string;
}[] = [
  { value: CombatRole.FRONTLINE, label: 'Front Line' },
  { value: CombatRole.MANEUVER, label: 'Maneuver' },
  { value: CombatRole.PATROL, label: 'Scout' },
  { value: CombatRole.TRAINING, label: 'Training' },
  { value: CombatRole.RESERVE, label: 'Reserve' },
];

function battleGoalLabel(battle: IContractBattle): string {
  return battleSetup(battle)
    .victoryConditions.map(({ type, threshold, turnLimit, mission }) =>
      type === VictoryConditionType.TurnLimit
        ? `${turnLimit} Turns`
        : type === VictoryConditionType.Cripple
          ? `Cripple ${threshold}%`
          : mission?.kind === 'convoy'
            ? INTERDICTION.summary
            : mission
              ? missionGoal({ units: {} }, mission, 'player').label
              : 'Destroy All',
    )
    .join(' · ');
}

/**
 * What tells a launched battle from the others of its mission. Undefined for a
 * mission without weekly battles, which has one at a time.
 */
export function launchedBattleName(
  mission: IMission | undefined,
  scenarioId: string | undefined,
  forces: ReadonlyMap<string, Pick<IForce, 'name'>>,
): string | undefined {
  if (!scenarioId || !mission || !isContract(mission) || !mission.battles)
    return undefined;
  const battle = mission.battles.find(({ id }) => id === scenarioId);
  return battle
    ? [
        formatScenarioType(battle.scenarioType),
        forces.get(battle.forceId)?.name,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Extra Battle';
}

/**
 * Whether nobody recorded the air of the planet `battle` is fought on: that of
 * the contract that offers it. False until the star map is loaded.
 */
function isBattleAirAssumed(
  { id }: IContractBattle,
  {
    missions,
    currentDate,
  }: Pick<Partial<ICampaign>, 'missions' | 'currentDate'>,
): boolean {
  if (!missions || !currentDate || !isStarMapLoaded()) return false;
  const contract = Array.from(missions.values())
    .filter(isContract)
    .find((one) => openBattles(one).some((open) => open.id === id));
  return !!contract && isAirAssumed(contract.systemId, currentDate);
}

/** The ground of a battle in words: its site, or its preset without one. */
export const battleGround = (battle: IContractBattle): string =>
  battle.site
    ? siteTitle(battle.site.profile)
    : titleWords(battleSetup(battle).mapConfig.terrain);

/** What the player knows about an open battle before fighting it. */
export function battleFacts(
  battle: IContractBattle,
  campaign: Pick<ICampaign, 'coopSession'> & {
    readonly options?: ICampaign['options'];
    readonly currentDate?: Date;
    readonly missions?: ICampaign['missions'];
    readonly forces: ReadonlyMap<string, Pick<IForce, 'name'>>;
  },
  /** The words for the ground, where it is not simply the battle's own. */
  groundText = (own: string) => own,
): readonly { readonly label: string; readonly value: string }[] {
  const { conditions } = battleSetup(battle).mapConfig;
  const allies = battle.allies ?? [];
  const role = FORCE_ROLES.find(({ value }) => value === battle.role)?.label;
  return [
    { label: 'Battle', value: formatScenarioType(battle.scenarioType) },
    {
      label: 'Met By',
      value: [campaign.forces.get(battle.forceId)?.name, role]
        .filter(Boolean)
        .join(' · '),
    },
    ...(allies.length > 0
      ? [
          {
            label: 'Allies',
            value: `${allies.map(({ name }) => name).join(' and ')}, played by the computer`,
          },
        ]
      : []),
    {
      label: 'Enemy Strength',
      value: `${battle.strengthPercent}% of the units ${
        campaign.coopSession
          ? 'that start on the map'
          : `you start with, never less than ${campaign.forces.get(battle.forceId)?.name ?? 'its own force'}`
      }${convoyTrucksIn(battle).length > 0 ? ', and the trucks' : ''}`,
    },
    ...(bringsAirSupport(battle, campaign.options)
      ? [{ label: 'Enemy Aircraft', value: 'Fighters seen nearby' }]
      : []),
    { label: 'Goal', value: battleGoalLabel(battle) },
    { label: 'Ground', value: groundText(battleGround(battle)) },
    {
      label: 'Conditions',
      value: [
        describeBattleConditions(conditions),
        ...(isBattleAirAssumed(battle, campaign) ? [AIR_ASSUMED] : []),
      ].join(', '),
    },
    {
      label: 'If Refused',
      value: refusalCounts(battle) ? 'Counts as Lost' : 'No Penalty',
    },
    {
      label: 'Fight By',
      value: formatCampaignDate(battle.dueOn),
    },
  ];
}

/** What a contract that runs to its end date has done so far, for its card. */
export function contractProgress(
  contract: IContract,
): readonly { readonly label: string; readonly value: string }[] {
  const { lifecycle } = contract;
  if (!lifecycle || !hasContractLifecycleRule(contract, 'stagedCompletion'))
    return [];
  const count = (result: string) =>
    lifecycle.results.filter((one) => one.result === result).length;
  const lost = alliesLost(contract);
  const { settlement, installments } = lifecycle;
  const next = planInstallments(contract).find(
    ({ number, dueOn }) =>
      number > installments.paidThrough &&
      new Date(dueOn) < new Date(contract.endDate ?? ''),
  );
  return [
    {
      label: 'Battles Won / Lost',
      value: `${count('victory')} / ${count('defeat')}`,
    },
    ...(contract.battles
      ? [
          {
            label: 'Battles Refused',
            value: String(refusedBattles(contract).length),
          },
        ]
      : []),
    ...(lost > 0
      ? [{ label: 'Employer’s Units Lost', value: String(lost) }]
      : []),
    {
      label: 'Enemy Morale',
      value: titleWords(contract.moraleLevel ?? AtBMoraleLevel.STALEMATE),
    },
    {
      label: 'Paid So Far',
      value: Money.fromCents(
        installments.creditedCents + (settlement?.paidCents ?? 0),
      ).format(),
    },
    ...(settlement
      ? []
      : [
          {
            label: 'Next Payment',
            value: next
              ? `${Money.fromCents(next.amountCents).format()} on ${formatCampaignDate(next.dueOn)}`
              : 'The rest, when the contract ends',
          },
        ]),
  ];
}

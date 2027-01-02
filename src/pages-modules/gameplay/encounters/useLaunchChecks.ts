/**
 * What is known of a battle before its launch is pressed: why it cannot start,
 * and how it opens. Both build the battle the launch would open, from the
 * stored encounter; nothing is saved or shown by it.
 */
import { useMemo } from 'react';

import type { IStartFacts } from '@/lib/gameplay/startFacts';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';
import type {
  ISkirmishLaunchConfig,
  ISkirmishUnitSelection,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { withDesignNames } from '@/lib/battle-session/preBattleSessionBuilder';
import {
  buildPreBattleLaunchLinkage,
  resolveLaunchCampaign,
} from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import { useOpeningCheck } from '@/lib/gameplay/useOpeningCheck';
import {
  reviewedEncounterRules,
  type EncounterRulePreview,
} from '@/services/encounter/encounterRulePreview';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { recordOfSize, sizeOfMap } from '@/utils/gameplay/boardShape';
import { getSkirmishConfigError } from '@/utils/gameplay/preBattleSessionBuilder';

import { prepareEncounterBattle } from './prepareEncounterBattle';
import { createInteractiveSkirmishSession } from './usePreBattleSkirmish';

/** Where units start does not depend on the dice. */
const ANY_SEED = 1;

interface ISkirmishSetup {
  readonly encounter: IEncounter;
  readonly config: ISkirmishLaunchConfig;
}

async function skirmishOpening({
  encounter,
  config,
}: ISkirmishSetup): Promise<IGameCreatedPayload> {
  const battle = await createInteractiveSkirmishSession(
    config,
    encounter,
    ANY_SEED,
  );
  return battle.getSession().events[0]!.payload as IGameCreatedPayload;
}

/** With hidden information the figures would tell where the enemy stands. */
const knownFacts = (
  { reason, opening }: IStartFacts,
  encounter: IEncounter | undefined,
): IStartFacts => ({
  reason,
  opening: encounter?.mapConfig.hiddenInformation ? undefined : opening,
});

/** `blocked`: why the map is not ready; then no battle is built. */
export function useSkirmishCheck(
  encounter: IEncounter | undefined,
  player: readonly ISkirmishUnitSelection[],
  opponent: readonly ISkirmishUnitSelection[],
  blocked: string | undefined,
): IStartFacts {
  const setup = useMemo<ISkirmishSetup | undefined>(
    () =>
      encounter && {
        encounter,
        config: {
          encounterId: encounter.id,
          ...recordOfSize(sizeOfMap(encounter.mapConfig)),
          terrainPreset: encounter.mapConfig.terrain,
          player: { units: player },
          opponent: { units: opponent },
        },
      },
    [encounter, player, opponent],
  );
  // The launcher says itself what the setup still lacks.
  const lacks = setup && getSkirmishConfigError(setup.config);
  const facts = useOpeningCheck(
    blocked || lacks ? undefined : setup,
    skirmishOpening,
  );
  const known = knownFacts(facts, encounter);
  return { ...known, reason: blocked ?? known.reason };
}

interface IBattleSetup {
  readonly encounter: IEncounter;
  readonly playerForce: IForce;
  readonly opponentForce: IForce;
  readonly pilots: readonly IPilot[];
  readonly reviewedRules: EncounterRulePreview | undefined;
  readonly campaignId?: string | null;
  readonly missionId?: string | null;
}

async function battleOpening({
  encounter,
  playerForce,
  opponentForce,
  pilots,
  reviewedRules,
  campaignId,
  missionId,
}: IBattleSetup): Promise<IGameCreatedPayload> {
  const linkage = buildPreBattleLaunchLinkage({
    encounter,
    campaignId,
    missionId,
  });
  const { prepared, engineConfig } = await prepareEncounterBattle({
    playerForce,
    opponentForce,
    pilots,
    resolved: resolveLaunchCampaign(
      linkage.campaignId,
      playerForce,
      opponentForce,
    ),
    encounterId: encounter.id,
    mapConfig: encounter.mapConfig,
    fights: true,
    onlyLooks: true,
    gameConfig: buildGameConfigFromEncounter(encounter, linkage),
    reviewedRules: (id) =>
      reviewedEncounterRules(reviewedRules, id, encounter.id),
  });
  const battle = createLiveBattleEngine({
    seed: ANY_SEED,
    ...engineConfig,
  }).createInteractiveSession(
    prepared.playerAdapted,
    prepared.opponentAdapted,
    prepared.gameUnits,
  );
  return withDesignNames(
    battle.getSession().events[0]!.payload as IGameCreatedPayload,
  );
}

/** The same for an encounter with set forces that the player fights. */
export function useBattleCheck(
  setup: {
    readonly [Key in keyof IBattleSetup]: IBattleSetup[Key] | undefined;
  },
  isReady: boolean,
): IStartFacts {
  const {
    encounter,
    playerForce,
    opponentForce,
    pilots,
    reviewedRules,
    campaignId,
    missionId,
  } = setup;
  const checked = useMemo<IBattleSetup | undefined>(
    () =>
      isReady && encounter && playerForce && opponentForce
        ? {
            encounter,
            playerForce,
            opponentForce,
            pilots: pilots ?? [],
            reviewedRules,
            campaignId,
            missionId,
          }
        : undefined,
    [
      isReady,
      encounter,
      playerForce,
      opponentForce,
      pilots,
      reviewedRules,
      campaignId,
      missionId,
    ],
  );
  return knownFacts(useOpeningCheck(checked, battleOpening), encounter);
}

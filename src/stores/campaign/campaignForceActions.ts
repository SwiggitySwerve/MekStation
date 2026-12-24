/** What the campaign's host changes about its forces. */
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  type ICommandRoster,
  withForceCommander,
  withLanceUnder,
  withNewForce,
  withoutLapsedCommanders,
  withUnitInForce,
} from '@/lib/campaign/campaignForces';
import { readUnitTechBases } from '@/lib/campaign/campaignUnitTechBases';
import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { usePilotStore } from '@/stores/usePilotStore';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { generateUUID } from '@/utils/uuid';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** The roster as it stands, with the skills the vault holds. */
function commandRoster(): ICommandRoster {
  const { units, pilots } = useCampaignRosterStore.getState();
  const vault = buildPilotLookup(usePilotStore.getState().pilots);
  return { units, pilots, vaultPilot: (id) => vault.get(id) ?? null };
}

/**
 * Saves a change to the forces. Resolves to null once it stands, or to the
 * reason it does not. A co-op save the server refuses puts the forces back.
 */
async function changeForces(
  change: (campaign: ICampaign) => ICampaign['forces'] | string,
): Promise<string | null> {
  const store = getCampaignStore();
  const { campaign, dayAdvanceInFlight, forcesStore } = store.getState();
  if (!campaign) return 'No campaign loaded.';
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the host can change this.';
  if (dayAdvanceInFlight)
    return 'Wait for the campaign clock to finish advancing.';
  const changed = change(campaign);
  if (typeof changed === 'string') return changed;
  const forces = withoutLapsedCommanders(
    changed,
    commandRoster(),
    new Date().toISOString(),
  );

  const show = (next: ICampaign['forces']): void => {
    if (store.getState().forcesStore !== forcesStore) return;
    forcesStore?.setState({ forces: new Map(next) });
  };
  // A save reads the forces from their own store, so that one changes first.
  show(forces);
  await store.getState().updateCampaign({ forces });
  const now = store.getState().campaign;
  if (now?.id !== campaign.id) return null;
  if (now === campaign) {
    show(campaign.forces);
    return 'The change was not saved. Try again.';
  }
  if (!campaign.coopSession) useCampaignPersistenceStore.getState().markDirty();
  return null;
}

export function addForce(
  name: string,
  level?: FormationLevel.LANCE | FormationLevel.COMPANY,
): Promise<string | null> {
  return changeForces((campaign) =>
    withNewForce(campaign, {
      id: `force-${generateUUID()}`,
      name,
      level,
      at: new Date().toISOString(),
    }),
  );
}

export function moveLanceUnder(
  forceId: string,
  parentId: string,
): Promise<string | null> {
  return changeForces((campaign) =>
    withLanceUnder(campaign, {
      forceId,
      parentId,
      at: new Date().toISOString(),
    }),
  );
}

/** Names a force's commander; no person leaves the choice to rank. */
export function setForceCommander(
  forceId: string,
  pilotId: string | undefined,
): Promise<string | null> {
  return changeForces((campaign) =>
    withForceCommander(
      campaign,
      { forceId, pilotId, at: new Date().toISOString() },
      commandRoster(),
    ),
  );
}

/**
 * Makes a force a combat force or a security force. A security force guards
 * prisoners and is not met by the enemy (getCombatTeamsForContract), so it
 * cannot be made one while a battle is waiting for it.
 */
export function assignForceType(
  forceId: string,
  forceType: ForceRole.STANDARD | ForceRole.SECURITY,
): Promise<string | null> {
  return changeForces((campaign) => {
    const force = campaign.forces.get(forceId);
    if (!force) return 'That force is no longer in the campaign.';
    if (
      forceType === ForceRole.SECURITY &&
      Array.from(campaign.missions.values()).some((mission) =>
        openBattles(mission).some((battle) => battle.forceId === forceId),
      )
    )
      return 'This force has a battle waiting. Fight or decline it first.';
    return new Map(campaign.forces).set(forceId, {
      ...force,
      forceType,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function moveUnitToForce(
  unitId: string,
  forceId: string,
): Promise<string | null> {
  // Unit designs are read only when a rule refuses on their technology.
  const { campaign } = getCampaignStore().getState();
  let techBases: ReadonlyMap<string, string> = new Map();
  if (
    campaign?.options.enforceFormationRules &&
    campaign.options.allowMixedFormations === false
  ) {
    const wanted = new Set([
      unitId,
      ...(campaign.forces.get(forceId)?.unitIds ?? []),
    ]);
    techBases = await readUnitTechBases(
      useCampaignRosterStore
        .getState()
        .units.filter((unit) => wanted.has(unit.unitId)),
    );
  }
  return changeForces((current) =>
    withUnitInForce(
      current,
      { unitId, forceId, at: new Date().toISOString() },
      (id) => techBases.get(id),
    ),
  );
}

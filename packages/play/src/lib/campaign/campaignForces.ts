/** Adding a force to a campaign and moving a unit between its forces. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { ForceRole, FormationLevel } from '@/types/campaign/enums';

type CampaignForces = Pick<ICampaign, 'forces' | 'rootForceId'>;

/**
 * The campaign's forces with an empty lance added under the top-level force,
 * or the reason it cannot be added.
 */
export function withNewForce(
  campaign: CampaignForces,
  { id, name, at }: { id: string; name: string; at: string },
): Map<string, IForce> | string {
  const root = campaign.forces.get(campaign.rootForceId);
  if (!root) return 'This campaign has no top-level force.';
  const trimmed = name.trim();
  if (!trimmed) return 'Give the force a name.';
  const taken = Array.from(campaign.forces.values()).some(
    (force) => force.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) return 'Another force already has this name.';
  return new Map(campaign.forces)
    .set(root.id, {
      ...root,
      subForceIds: [...root.subForceIds, id],
      updatedAt: at,
    })
    .set(id, {
      id,
      name: trimmed,
      parentForceId: root.id,
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      createdAt: at,
      updatedAt: at,
    });
}

/**
 * The campaign's forces with a unit in the given force and in no other, or
 * the reason it cannot move.
 */
export function withUnitInForce(
  campaign: CampaignForces,
  { unitId, forceId, at }: { unitId: string; forceId: string; at: string },
): Map<string, IForce> | string {
  const target = campaign.forces.get(forceId);
  if (!target) return 'That force is no longer in the campaign.';
  const forces = new Map(campaign.forces);
  for (const force of Array.from(campaign.forces.values()))
    if (force.id !== forceId && force.unitIds.includes(unitId))
      forces.set(force.id, {
        ...force,
        unitIds: force.unitIds.filter((id) => id !== unitId),
        updatedAt: at,
      });
  if (!target.unitIds.includes(unitId))
    forces.set(forceId, {
      ...target,
      unitIds: [...target.unitIds, unitId],
      updatedAt: at,
    });
  return forces;
}

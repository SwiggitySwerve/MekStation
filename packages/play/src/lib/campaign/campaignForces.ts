/**
 * Adding a force to a campaign, moving a unit between its forces, and the
 * rules a lance is held to. A lance that breaks them is warned about; with
 * formation rules enforced it also takes no further unit. Units put in the
 * top-level force (bought, salvaged) are in no lance and are not limited.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { CampaignType } from '@/types/campaign/CampaignType';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { mixesStatedTechBases } from '@/utils/techBase';

type CampaignForces = Pick<ICampaign, 'forces' | 'rootForceId'>;
type ForceRuleCampaign = Pick<ICampaign, 'options' | 'campaignType'>;

/**
 * The option states an Inner Sphere lance, four by default. A Clan star holds
 * one more and a ComStar Level II two more.
 */
const SMALLEST_FORMATION: Partial<
  Record<CampaignType, { readonly name: string; readonly extra: number }>
> = {
  [CampaignType.CLAN]: { name: 'star', extra: 1 },
  [CampaignType.COMSTAR]: { name: 'Level II', extra: 2 },
};

/**
 * The rules this force breaks, one sentence each; none unless it is a lance.
 * `techBaseOf` gives the technology a unit's design states, or nothing when
 * it is not known, and such a unit is not counted as mixing.
 */
export function forceRuleBreaches(
  { options, campaignType }: ForceRuleCampaign,
  force: IForce,
  techBaseOf: (unitId: string) => string | undefined,
): string[] {
  if (force.formationLevel !== FormationLevel.LANCE) return [];
  const { name, extra } = SMALLEST_FORMATION[campaignType] ?? {
    name: 'lance',
    extra: 0,
  };
  const limit = options.maxUnitsPerLance + extra;
  const breaches: string[] = [];
  if (force.unitIds.length > limit)
    breaches.push(
      `${force.name}: ${force.unitIds.length} units, and a ${name} holds at most ${limit}.`,
    );
  if (
    options.allowMixedFormations === false &&
    mixesStatedTechBases(
      force.unitIds.flatMap((unitId) => techBaseOf(unitId) ?? []),
    )
  )
    breaches.push(
      `${force.name}: a ${name} may not mix Inner Sphere and Clan technology.`,
    );
  return breaches;
}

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
 * the reason it cannot move. With formation rules enforced, a lance that
 * would break one refuses the unit; a unit already in it stays.
 */
export function withUnitInForce(
  campaign: CampaignForces & ForceRuleCampaign,
  { unitId, forceId, at }: { unitId: string; forceId: string; at: string },
  techBaseOf: (unitId: string) => string | undefined = () => undefined,
): Map<string, IForce> | string {
  const target = campaign.forces.get(forceId);
  if (!target) return 'That force is no longer in the campaign.';
  if (
    campaign.options.enforceFormationRules &&
    !target.unitIds.includes(unitId)
  ) {
    const breaches = forceRuleBreaches(
      campaign,
      { ...target, unitIds: [...target.unitIds, unitId] },
      techBaseOf,
    );
    if (breaches.length > 0) return breaches.join(' ');
  }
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

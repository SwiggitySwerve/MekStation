import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type { IForce } from '@/types/campaign/Force';

import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';

/** The contributions and admission that launch a mission request with these units. */
export function coopLaunchInputs({
  request,
  playerUnits,
  contributors,
  makeForce,
  fetchImpl,
}: {
  readonly request: Pick<CreateCoopMissionMatchBody, 'coopCampaign'>;
  readonly playerUnits: readonly {
    readonly unitId: string;
    readonly unitRef: string;
  }[];
  readonly contributors: readonly { readonly playerId: string }[];
  readonly makeForce: (id: string, unitIds: string[]) => IForce;
  readonly fetchImpl: typeof fetch;
}) {
  const identity = {
    campaignId: request.coopCampaign.campaignId,
    matchId: request.coopCampaign.sessionId,
    revision: 1,
  };
  return {
    contributions: request.coopCampaign.contributions.map((entry, index) => ({
      playerId: contributors[index]?.playerId ?? `player-${index}`,
      role: index === 0 ? ('host' as const) : ('guest' as const),
      force: makeForce(entry.forceId, [...entry.unitIds]),
      participation: entry.choice,
    })),
    admission: {
      snapshot: {
        ...identity,
        catalog: readyCanonicalCatalog(playerUnits.map((u) => u.unitRef)),
      },
      expected: identity,
      selectedUnits: playerUnits.map(({ unitId, unitRef }) => ({
        unitId,
        unitName: unitId,
        unitRef,
        unitSource: 'canonical',
      })),
      mission: { ...request.coopCampaign, fetchImpl },
    },
  };
}

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';

/** Loaded when used: a test file may still have its mocks to set up. */
const serialize = (campaign: ICampaign) =>
  jest
    .requireActual<typeof import('../useCampaignStore.persistence')>(
      '../useCampaignStore.persistence',
    )
    .serializeCampaign(campaign);

type Salvage = {
  readonly salvageAllocations: Record<string, ISalvageAllocation>;
  readonly salvageReports: Record<string, ISalvageReport>;
};
type SalvageHolder = Partial<
  Pick<ICampaign, 'salvageAllocations' | 'salvageReports'>
>;

/** Characters a wreck's record takes at least. */
export const RECORD_SIZE = 2000;

/** Salvage of battles as versions before #4066 stored it: each record thrice. */
export function oldSalvage(matchIds: readonly string[]): Salvage {
  const wreck = (matchId: string): ISalvageCandidate =>
    ({
      source: 'unit',
      unitId: `wreck-${matchId}`,
      designation: 'Atlas AS7-D',
      destroyedFromBattle: matchId,
      disposition: 'mercenary',
      status: 'awarded',
      recoveredValue: 100,
      recovery: {
        unitRef: 'atlas-as7-d',
        combatState: { unitId: matchId, note: 'r'.repeat(RECORD_SIZE) },
      },
    }) as unknown as ISalvageCandidate;
  return {
    salvageAllocations: Object.fromEntries(
      matchIds.map((matchId) => [
        matchId,
        {
          pool: {
            battleId: matchId,
            contractId: null,
            candidates: [wreck(matchId)],
            totalEstimatedValue: 100,
            hostileTerritory: false,
          },
          mercenaryAward: {
            side: 'mercenary',
            candidates: [wreck(matchId)],
            totalValue: 100,
            estimatedRepairCost: 0,
          },
          employerAward: {
            side: 'employer',
            candidates: [],
            totalValue: 0,
            estimatedRepairCost: 0,
          },
          splitMethod: 'contract',
          processed: true,
        } satisfies ISalvageAllocation,
      ]),
    ),
    salvageReports: Object.fromEntries(
      matchIds.map((matchId) => [
        matchId,
        {
          matchId,
          contractId: null,
          candidates: [wreck(matchId)],
          totalValueEmployer: 0,
          totalValueMercenary: 100,
          hostileTerritoryPenalty: 1,
        } satisfies ISalvageReport,
      ]),
    ),
  };
}

const poolAndReport = (of: SalvageHolder): readonly ISalvageCandidate[] => [
  ...Object.values(of.salvageAllocations ?? {}).flatMap(
    ({ pool }) => pool.candidates,
  ),
  ...Object.values(of.salvageReports ?? {}).flatMap(
    ({ candidates }) => candidates,
  ),
];

/** How many records the pools and reports hold. */
export const countCopies = (of: object): number =>
  poolAndReport(of as SalvageHolder).filter((one) => 'recovery' in one).length;

/** The campaign as plain JSON, its pools' and reports' records taken out. */
export function withoutCopies(of: object): object {
  const plain = JSON.parse(
    JSON.stringify(serialize(of as ICampaign)),
  ) as SalvageHolder;
  poolAndReport(plain).forEach((one) => {
    delete (one as { recovery?: unknown }).recovery;
  });
  return plain;
}

/** The second copy versions before 5df4845ba7 wrote with every save. */
export function leaveOldCopy(
  campaign: ICampaign,
  key = `campaign-${campaign.id}`,
): void {
  localStorage.setItem(key, JSON.stringify({ state: serialize(campaign) }));
}

/** Browser storage with room for `free` more characters; returns how to undo it. */
export function limitStorage(free: number): () => void {
  const used = (): number =>
    Object.keys(localStorage).reduce(
      (sum, key) => sum + key.length + localStorage.getItem(key)!.length,
      0,
    );
  const room = used() + free;
  const write = Storage.prototype.setItem;
  const spy = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      const old = this.getItem(key);
      const freed = old === null ? 0 : key.length + old.length;
      if (used() - freed + key.length + value.length > room)
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      write.call(this, key, value);
    });
  return () => spy.mockRestore();
}

/**
 * Windows of one browser before one fake server. Each window is its own module
 * registry (its own stores); all share the jsdom localStorage. A test file that
 * uses it mocks `@/components/shared/Toast`.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';

// All documents in a suite read the same equipment tables and Zod schemas, which
// nothing changes after they are built. Each still loads its campaign stores and
// other state in its own module registry: never list a module with state here.
const mockShared: Record<string, object> = {};
function mockOnce(path: string): object {
  return (mockShared[path] ??= jest.requireActual<object>(path));
}
jest.mock('zod', () => mockOnce('zod'));
jest.mock('@/types/campaign/ContractLifecycleRules', () =>
  mockOnce('@/types/campaign/ContractLifecycleRules'),
);
jest.mock('@/types/contracts', () => mockOnce('@/types/contracts'));
jest.mock('@/types/contracts/CustomCombatSnapshot', () =>
  mockOnce('@/types/contracts/CustomCombatSnapshot'),
);
jest.mock('@/types/contracts/generated/unit.zod', () =>
  mockOnce('@/types/contracts/generated/unit.zod'),
);
jest.mock('@/types/multiplayer/Protocol', () =>
  mockOnce('@/types/multiplayer/Protocol'),
);
jest.mock('@/types/unit/SmallUnitSerialization', () =>
  mockOnce('@/types/unit/SmallUnitSerialization'),
);
jest.mock('@/utils/construction/equipmentBVCatalogData', () =>
  mockOnce('@/utils/construction/equipmentBVCatalogData'),
);
jest.mock('@/utils/construction/equipmentBV/nativeWeaponFlags', () =>
  mockOnce('@/utils/construction/equipmentBV/nativeWeaponFlags'),
);
jest.mock('@/lib/campaign/markets/unitMarketDesigns', () =>
  mockOnce('@/lib/campaign/markets/unitMarketDesigns'),
);
jest.mock('@/lib/spa/canonicalCatalog', () =>
  mockOnce('@/lib/spa/canonicalCatalog'),
);
jest.mock('@/types/award/AwardCatalog', () =>
  mockOnce('@/types/award/AwardCatalog'),
);
jest.mock('@/types/campaign/coopCampaignSchemas', () =>
  mockOnce('@/types/campaign/coopCampaignSchemas'),
);
jest.mock('@/types/campaign/options/priceGroups', () =>
  mockOnce('@/types/campaign/options/priceGroups'),
);
jest.mock('@/types/gameplay/CampaignCondition', () =>
  mockOnce('@/types/gameplay/CampaignCondition'),
);
jest.mock('@/types/gameplay/GameLobbyInterfaces', () =>
  mockOnce('@/types/gameplay/GameLobbyInterfaces'),
);
jest.mock('@/types/multiplayer/Player', () =>
  mockOnce('@/types/multiplayer/Player'),
);
jest.mock('@/types/pilot', () => mockOnce('@/types/pilot'));
jest.mock('@/utils/construction/infantry/nativeArmorKits', () =>
  mockOnce('@/utils/construction/infantry/nativeArmorKits'),
);
jest.mock('@/utils/construction/megaMekNames', () =>
  mockOnce('@/utils/construction/megaMekNames'),
);
jest.mock('@/utils/construction/partTechnology', () =>
  mockOnce('@/utils/construction/partTechnology'),
);

/** The windows' BroadcastChannel: heard by every other open channel. */
export const channels = new Set<FakeChannel>();
export class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    channels.add(this);
  }
  postMessage(data: unknown): void {
    channels.forEach((other) => {
      if (other !== this) other.onmessage?.({ data });
    });
  }
}

/** What the server holds. */
export const rows = new Map<string, SerializedCampaign>();
export const server = {
  down: false,
  /** Answers like a server that keeps a receipt of every save. */
  receipts: false,
};
const receipts = new Map<string, { digest: string; version: number }>();

export function reply(
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): Response {
  return {
    ...(headers && { headers: new Headers(headers) }),
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(JSON.stringify(body)),
  } as Response;
}

/** Refuses a PUT whose baseVersion is not the row's version. */
export async function fakeServer(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (server.down) throw new TypeError('Failed to fetch');
  const id = decodeURIComponent(String(input).split('/api/campaigns/')[1]);
  const row = rows.get(id);
  const sent = new Headers(init?.headers);
  const writeId = sent.get(CAMPAIGN_WRITE_ID_HEADER) ?? '';
  const answer = (record: SerializedCampaign, digest: string | null) => {
    const receipt = receipts.get(writeId);
    return reply(
      200,
      record,
      server.receipts
        ? {
            [CAMPAIGN_CHANGES_HEADER]: '1',
            ...(receipt &&
              receipt.digest === digest && {
                [CAMPAIGN_WRITE_ID_HEADER]: writeId,
                [CAMPAIGN_WRITE_VERSION_HEADER]: String(receipt.version),
              }),
          }
        : undefined,
    );
  };
  if (init?.method !== 'PUT') {
    return row
      ? answer(row, sent.get(CAMPAIGN_WRITE_DIGEST_HEADER))
      : reply(404, {});
  }
  const { envelope, baseVersion } = JSON.parse(String(init.body)) as {
    envelope: SerializedCampaign;
    baseVersion: number;
  };
  const version = row?.version ?? 0;
  if (baseVersion !== version) {
    return reply(409, {
      kind: 'conflict',
      reason: 'base-state-unavailable',
      recoveryAction: 'resync-to-active-head',
      conflictingFields: [],
      currentVersion: version,
      current: row,
    });
  }
  const stored: SerializedCampaign = {
    ...envelope,
    version: baseVersion + 1,
    instanceId: 'host-a',
    authority: sourceCampaignAuthority(),
  };
  rows.set(id, stored);
  const digest = campaignWriteDigest(String(init.body));
  receipts.set(writeId, { digest, version: stored.version });
  return answer(stored, digest);
}

type StoreModule = typeof import('../useCampaignStore');
type PersistenceModule = typeof import('../useCampaignPersistenceStore');
type RosterModule = typeof import('../useCampaignRosterStore');
type WiringModule = typeof import('../campaignPersistenceWiring');
type ForceModule = typeof import('../campaignForceActions');
type SessionModule = typeof import('../coopSessionActions');
type TradeModule = typeof import('../saveTrade');
type CommandModule = typeof import('../campaignCommandActions');
type CopiesModule = typeof import('../campaignWindowCopies');
type LoanModule = typeof import('../loanActions');
type OnlyHereModule = typeof import('../campaignOnlyHere');

function campaignStores() {
  return {
    store: jest.requireActual<StoreModule>('../useCampaignStore'),
    persistence: jest.requireActual<PersistenceModule>(
      '../useCampaignPersistenceStore',
    ),
    roster: jest.requireActual<RosterModule>('../useCampaignRosterStore'),
    wiring: jest.requireActual<WiringModule>('../campaignPersistenceWiring'),
  };
}

/** A fresh document: new stores, hydrated from whatever storage holds now. */
export function openWindow() {
  let toast!: jest.Mock;
  let stores!: ReturnType<typeof campaignStores>;
  let modules!: [
    ForceModule,
    SessionModule,
    TradeModule,
    CommandModule,
    CopiesModule,
    LoanModule,
    OnlyHereModule,
  ];
  jest.isolateModules(() => {
    ({ toast } = jest.requireMock('@/components/shared/Toast'));
    stores = campaignStores();
    modules = [
      jest.requireActual('../campaignForceActions'),
      jest.requireActual('../coopSessionActions'),
      jest.requireActual('../saveTrade'),
      jest.requireActual('../campaignCommandActions'),
      jest.requireActual('../campaignWindowCopies'),
      jest.requireActual('../loanActions'),
      jest.requireActual('../campaignOnlyHere'),
    ];
  });
  const { store, persistence, roster, wiring } = stores;
  const [forces, session, trade, command, copies, loans, onlyHere] = modules;
  const campaign = store.useCampaignStore();
  const save = persistence.useCampaignPersistenceStore;
  wiring.installCampaignPersistenceWiring();
  return {
    campaign,
    persistence: save,
    roster: roster.useCampaignRosterStore,
    forces,
    session,
    trade,
    command,
    copies,
    loans,
    isEditOnlyHere: onlyHere.isEditOnlyHere,
    toast,
    close: wiring.uninstallCampaignPersistenceWiring,
    async open(id: string) {
      await save.getState().loadCampaign(id);
    },
    rename(name: string) {
      void campaign.getState().updateCampaign({ name });
    },
    save: () => save.getState().saveCampaign(),
  };
}

/**
 * Seed the fake server from the test file's stores. No document under test
 * uses them: openWindow always creates its own registry. Creating a campaign
 * resets persistence and initRoster empties the roster, even on the second seed.
 */
export async function newCampaign(name: string): Promise<string> {
  const { store, persistence, roster, wiring } = campaignStores();
  store.resetCampaignStore();
  const campaign = store.useCampaignStore();
  wiring.installCampaignPersistenceWiring();
  try {
    const id = campaign
      .getState()
      .createCampaign(name, 'davion', { startingFunds: 1_000_000 });
    roster.useCampaignRosterStore.getState().initRoster(id);
    await persistence.useCampaignPersistenceStore.getState().saveCampaign();
    expect(rows.get(id)?.version).toBe(1);
    return id;
  } finally {
    wiring.uninstallCampaignPersistenceWiring();
    store.resetCampaignStore();
  }
}

/** Fills a real storage quota with another key, down to `free` characters. */
export function fillStorage(free: number): void {
  const key = 'other-data';
  localStorage.removeItem(key);
  let size = 0;
  for (let step = 1 << 20; step >= 1; step /= 2)
    try {
      localStorage.setItem(key, 'x'.repeat(size + step));
      size += step;
    } catch {
      // Too much: the next step is half of it.
    }
  localStorage.setItem(key, 'x'.repeat(Math.max(0, size - free)));
}

export const makeRoom = (): void => localStorage.removeItem('other-data');

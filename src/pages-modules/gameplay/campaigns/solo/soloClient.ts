/**
 * The owner cookie is path-scoped by the server. The UI only keeps the
 * selected campaign, visible view and outstanding proposal in memory.
 */
import type { ISoloBattleView } from '@/lib/campaign/battle/soloBattleContract';
import type {
  SoloCommand,
  SoloReply,
  SoloScreen,
  SoloSignInKind,
} from '@/lib/campaign/battle/soloCommand';
import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { soloApiPath } from '@/lib/campaign/soloRoutes';
import { announceAwards } from '@/stores/campaign/useAwardNoticeStore';
import {
  settlementReceiptSchema,
  type SoloSettlementReceipt,
} from '@/types/campaign/SoloSettlement';

export type { SoloScreen } from '@/lib/campaign/battle/soloCommand';
export type SoloChange = Exclude<
  SoloCommand,
  { kind: SoloSignInKind | 'Create' }
>;

export class SoloRequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}
interface ISoloResponse {
  campaignId?: string;
  signIn?: string;
  desk?: ISoloOperationDesk;
  battle?: ISoloBattleView;
  receipt?: SoloSettlementReceipt;
  error?: string;
  code?: string;
}
const unreadable = () =>
  new SoloRequestError(
    'The saved campaign did not match this request. Reload it to continue.',
  );
async function request(
  campaignId: string,
  options: { command?: SoloCommand; matchId?: string; signal?: AbortSignal },
): Promise<ISoloResponse> {
  const { command, matchId, signal } = options;
  const response = await fetch(soloApiPath(campaignId, matchId), {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    ...(command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        }
      : { method: 'GET' }),
  });
  const data: ISoloResponse = await response.json().catch(() => null);
  if (!response.ok) {
    throw new SoloRequestError(
      typeof data?.error === 'string'
        ? data.error
        : 'Campaign storage is unavailable. Try reloading.',
      data?.code,
    );
  }
  if (!data || typeof data !== 'object') throw unreadable();
  return data;
}

export async function createSoloWorkspace(
  campaignId: string,
  enrollment: SoloEnrollment,
): Promise<void> {
  const begin = await request(campaignId, { command: { kind: 'Begin' } });
  if (begin.campaignId !== campaignId) throw unreadable();
  const created = await request(campaignId, {
    command: { kind: 'Create', enrollment },
  });
  if (created.campaignId !== campaignId) throw unreadable();
}

/** The owner's sign-in, which the page's own scripts cannot read otherwise. */
export async function readSoloSignIn(campaignId: string): Promise<string> {
  const reply = await request(campaignId, { command: { kind: 'ReadSignIn' } });
  if (reply.campaignId !== campaignId || !reply.signIn) throw unreadable();
  return reply.signIn;
}

/** Makes this browser the owner's again. The server refuses a wrong sign-in. */
export async function signInToSolo(
  campaignId: string,
  signIn: string,
): Promise<void> {
  const reply = await request(campaignId, {
    command: { kind: 'SignIn', signIn },
  });
  if (reply.campaignId !== campaignId) throw unreadable();
}

function checkedDesk(campaignId: string, { desk }: ISoloResponse): SoloScreen {
  if (
    !desk ||
    desk.campaignId !== campaignId ||
    !desk.head ||
    !Array.isArray(desk.units) ||
    !Array.isArray(desk.offers) ||
    !Array.isArray(desk.pilots)
  )
    throw unreadable();
  if (
    !desk.rules &&
    (desk.rules !== null ||
      desk.operation?.kind === 'review' ||
      desk.offers.length > 0)
  )
    throw unreadable();
  return { desk };
}
function checkedBattle(
  campaignId: string,
  matchId: string | undefined,
  { battle }: ISoloResponse,
): SoloScreen {
  const session = battle?.session;
  if (
    !battle ||
    !session?.id ||
    session.config?.campaignId !== campaignId ||
    (matchId && session.id !== matchId) ||
    !Array.isArray(session.events) ||
    !Number.isInteger(battle.expectedEvents) ||
    battle.expectedEvents < session.events.length ||
    (battle.report && battle.report.matchId !== session.id) ||
    (battle.receipt &&
      (battle.receipt.campaignId !== campaignId ||
        battle.receipt.matchId !== session.id))
  )
    throw unreadable();
  return { battle };
}
export async function getSoloScreen(
  campaignId: string,
  matchId?: string,
  signal?: AbortSignal,
): Promise<SoloScreen> {
  const data = await request(campaignId, { matchId, signal });
  return matchId
    ? checkedBattle(campaignId, matchId, data)
    : checkedDesk(campaignId, data);
}

export async function sendSoloCommand(
  campaignId: string,
  command: SoloChange,
): Promise<SoloReply> {
  const data = await request(campaignId, { command });
  switch (command.kind) {
    case 'Apply': {
      const receipt = settlementReceiptSchema.safeParse(data.receipt);
      if (
        !receipt.success ||
        receipt.data.campaignId !== campaignId ||
        receipt.data.matchId !== command.matchId
      )
        throw unreadable();
      announceAwards(receipt.data.awards ?? []);
      return { receipt: receipt.data };
    }
    case 'Action':
    case 'StepOpponent':
    case 'Simulate':
      return checkedBattle(campaignId, command.matchId, data);
    case 'Launch':
      return checkedBattle(campaignId, undefined, data);
    default:
      return checkedDesk(campaignId, data);
  }
}

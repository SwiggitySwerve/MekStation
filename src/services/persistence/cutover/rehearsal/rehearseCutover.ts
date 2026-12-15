/**
 * Offline only. No live paths, account creation, activation or deletion.
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type {
  ICampaignConversionOptions,
  IConvertedCampaign,
} from '../campaign/convertCampaignRules';
import type { IRehearsalBlocker } from './recordedBattles';

import { compareCampaignConversion } from '../delta';
import { inspectCopy, withCopy, type BrowserRestore } from './inspectCopy';
import { prepareCopies, type PreparedCopies } from './prepareCopies';
import {
  proof,
  readRehearsalInput,
  type IRehearsalInput,
} from './rehearsalSources';

const REHEARSAL_FORMAT = 'mekstation.cutover-rehearsal.v1';

export interface IRehearsalOptions extends ICampaignConversionOptions {
  /** Required for a supplied browser snapshot, even for an empty profile. */
  readonly verifyBrowserCopy?: BrowserRestore;
}

export async function rehearseCutover(
  input: IRehearsalInput,
  options: IRehearsalOptions = {},
): Promise<CutoverRehearsal> {
  const sources = readRehearsalInput(input);
  if (sources.browser && !options.verifyBrowserCopy)
    throw new Error(
      'Supply a browser restore adapter when rehearsing browser data.',
    );
  const copies = await prepareCopies(sources);
  const { restored, stage, attempt, backup, fileInventory, sourceHash } =
    copies;
  const first = copies.convert(options);
  const examine = async (campaigns: typeof first) =>
    withCopy(restored, async (before) =>
      withCopy(stage, async (after) =>
        compareCampaignConversion({
          before: before.campaign,
          after: after.campaign,
          campaigns,
        }),
      ),
    );
  const conversion = await examine(first);
  const inspect = (target: typeof stage) =>
    withCopy(target, (handles) =>
      inspectCopy(target, handles, fileInventory, options.verifyBrowserCopy),
    );
  const original = await inspect(restored);
  const converted = await inspect(stage);
  await copies.check();
  // Re-open the staged file and use only the persisted decisions. No
  // historical evidence, migration callbacks or new grants on a repeat.
  const second = copies.convert({ getAccess: options.getAccess });
  const again = await examine(second);
  const repeated =
    proof(first) === proof(second) && conversion.proofHash === again.proofHash;
  await copies.check();
  const issues: IRehearsalBlocker[] = [...original.issues, ...converted.issues];
  if (!repeated) issues.push({ code: 'conversion-not-repeatable' });
  if (!conversion.clean || !again.clean)
    for (const issue of [...conversion.issues, ...again.issues])
      issues.push({
        code: 'conversion',
        reason: issue.code,
        ...(issue.campaignId ? { id: issue.campaignId } : {}),
      });
  if (
    original.summary.campaign.contentHash !== conversion.before.contentHash ||
    converted.summary.campaign.contentHash !== conversion.after.contentHash
  )
    throw new Error('An inspected campaign copy changed during conversion.');
  if (
    original.summary.files?.proof !== converted.summary.files?.proof ||
    original.summary.browser?.proof !== converted.summary.browser?.proof ||
    original.summary.matches?.contentHash !==
      converted.summary.matches?.contentHash
  )
    throw new Error(
      'A carried store differs from the independently restored backup.',
    );
  const unconverted = new Set([
    ...original.unconverted,
    ...converted.unconverted,
  ]);
  const campaigns = [
    ...first.map(({ campaignId, status, unclaimed }) => ({
      campaignId,
      status,
      unclaimed,
    })),
    ...Array.from(unconverted, (campaignId) => ({
      campaignId,
      status: 'unconverted' as const,
      unclaimed: true,
    })),
  ];
  for (const campaign of campaigns)
    if (campaign.unclaimed)
      issues.push({
        code:
          campaign.status === 'unconverted'
            ? 'browser-campaign-unconverted'
            : 'unclaimed-campaign',
        id: campaign.campaignId,
      });
  const reviewRequired = campaigns
    .filter(
      (c) =>
        c.status === 'unknown' ||
        c.status === 'different' ||
        c.status === 'unconverted',
    )
    .map((c) => c.campaignId);
  const blockers = [
    ...new Map(issues.map((issue) => [proof(issue), issue])).values(),
  ];
  // A persisted, unresolved GM decision can be copied and repeated exactly.
  // It still prevents switching until the owner confirms a selection.
  const clean = blockers.length === 0;
  const activationReady = clean && reviewRequired.length === 0;
  const report: Omit<CutoverRehearsal['report'], 'proofHash'> = {
    format: REHEARSAL_FORMAT,
    sourceHash,
    backupHash: backup.expectedRunHash,
    clean,
    activationReady,
    blockers,
    repeated,
    conversion,
    campaigns,
    reviewRequired,
    stages: { restored: original.summary, converted: converted.summary },
  };
  return {
    report: { ...report, proofHash: proof(report) },
    paths: { attempt, stage, restored, backup },
  };
}

type CopySummary = Awaited<ReturnType<typeof inspectCopy>>['summary'];

export type CutoverRehearsal = {
  report: {
    format: typeof REHEARSAL_FORMAT;
    sourceHash: string;
    backupHash: string;
    clean: boolean;
    activationReady: boolean;
    blockers: IRehearsalBlocker[];
    repeated: boolean;
    conversion: ReturnType<typeof compareCampaignConversion>;
    campaigns: {
      campaignId: string;
      status: IConvertedCampaign['status'] | 'unconverted';
      unclaimed: boolean;
    }[];
    reviewRequired: string[];
    stages: { restored: CopySummary; converted: CopySummary };
    proofHash: string;
  };
  paths: Pick<PreparedCopies, 'attempt' | 'stage' | 'restored' | 'backup'>;
};

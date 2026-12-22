/**
 * An alternate print can supply one replacement assembly for a variant.
 * Keep the evidence alongside its roster and never mask a failed ranged fit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IGalleryJob } from './inputs';
import type { registerPreviewContacts } from './previewRegistration';
import type { IGalleryPrint } from './selection';

import { fitMantisLance } from './mantisLance';
import { rosterStatus } from './rosters';
import { fitStockAdjustment } from './stockAdjustment';
import { fitVariantArmLaunchers } from './variantArmLaunchers';
import { fitVariantBackRack } from './variantBackRack';
import { fitVariantForearmPods } from './variantForearmPods';
import { fitVariantPodLasers } from './variantPodLasers';
import { fitVariantRail } from './variantRail';
import { fitVariantShield } from './variantShield';
import { fitVariantSleeveLasers } from './variantSleeveLasers';
import { fitVariantSpikes } from './variantSpikes';
import { fitVariantSword } from './variantSword';
import { fitVariantWristPpc } from './variantWristPpc';

type Stock = IGalleryPrint['stock'][number];

interface IVariantInput {
  readonly body: IGalleryJob['body'];
  readonly choice: IGalleryPrint;
  readonly item: Stock;
  readonly levels: ReturnType<typeof registerPreviewContacts>['levels'];
  readonly directory: string;
  readonly high: readonly IMiniatureSurface[];
  readonly low: readonly IMiniatureSurface[];
  readonly studio: readonly string[];
  readonly board: readonly string[];
}

interface IVariantAttachment extends Pick<Stock, 'roster' | 'status'> {
  readonly evidence: {
    readonly rail?: NonNullable<ReturnType<typeof fitVariantRail>>['rail'];
    readonly sword?: NonNullable<ReturnType<typeof fitVariantSword>>['sword'];
    readonly spikes?: NonNullable<ReturnType<typeof fitVariantSpikes>>['proof'];
    readonly shieldFit?: NonNullable<
      ReturnType<typeof fitVariantShield>
    >['proof'];
    readonly lance?: NonNullable<ReturnType<typeof fitMantisLance>>['proof'];
    readonly armLaunchers?: ReturnType<typeof fitVariantArmLaunchers>;
    readonly backRack?: ReturnType<typeof fitVariantBackRack>;
    readonly forearmPods?: ReturnType<typeof fitVariantForearmPods>;
    readonly podLasers?: ReturnType<typeof fitVariantPodLasers>;
    readonly sleeveLasers?: ReturnType<typeof fitVariantSleeveLasers>;
    readonly stockAdjustment?: ReturnType<typeof fitStockAdjustment>;
    readonly wristPpc?: ReturnType<typeof fitVariantWristPpc>;
  };
}

export function fitVariantAttachment({
  studio,
  board,
  body,
  choice,
  item,
  levels,
  high,
  low,
  directory,
}: IVariantInput): IVariantAttachment | undefined {
  if (studio.length || board.length) return;
  const { id, roster, status, transfer, shieldSource } = item;
  const wrist = (
    fit: Pick<Stock, 'roster'>,
    evidence: IVariantAttachment['evidence'],
  ) => ({
    roster: fit.roster,
    status: rosterStatus(fit.roster, false),
    evidence,
  });
  if (transfer) {
    const bracket = fitVariantRail(
      transfer,
      choice.geometry,
      roster,
      levels,
      high,
      low,
    );
    if (bracket) return wrist(bracket, { rail: bracket.rail });
  }
  const sword = fitVariantSword(
    body,
    choice,
    item,
    levels,
    high,
    low,
    directory,
  );
  if (sword) return wrist(sword, { sword: sword.sword });
  const spikes = fitVariantSpikes(
    body,
    choice.asset,
    id,
    roster,
    levels,
    directory,
  );
  if (spikes)
    return {
      roster: spikes.roster,
      status: spikes.status,
      evidence: { spikes: spikes.proof },
    };
  if (shieldSource) {
    const shield = fitVariantShield(shieldSource);
    if (shield)
      return {
        roster: shield.roster,
        status: shield.status,
        evidence: { shieldFit: shield.proof },
      };
  }
  const lance = fitMantisLance(
    body,
    choice,
    item,
    levels,
    high,
    low,
    directory,
  );
  if (lance) return wrist(lance, { lance: lance.proof });
  const armLaunchers = fitVariantArmLaunchers(body, choice, item, levels);
  if (armLaunchers) return { roster, status, evidence: { armLaunchers } };
  const podLasers = fitVariantPodLasers(body, choice, item, levels, high, low);
  if (podLasers) return { roster, status, evidence: { podLasers } };
  const sleeveLasers = fitVariantSleeveLasers(
    body,
    choice,
    item,
    levels,
    high,
    low,
  );
  if (sleeveLasers) return { roster, status, evidence: { sleeveLasers } };
  const backRack = fitVariantBackRack(
    body,
    choice,
    item,
    levels,
    high,
    low,
    directory,
  );
  if (backRack) return { roster, status, evidence: { backRack } };
  const stockAdjustment = fitStockAdjustment(
    body,
    choice,
    item,
    levels,
    high,
    low,
  );
  if (stockAdjustment) return { roster, status, evidence: { stockAdjustment } };
  const wristPpc = fitVariantWristPpc(body, choice, item, levels, high, low);
  if (wristPpc) return { roster, status, evidence: { wristPpc } };
  const forearmPods = fitVariantForearmPods(
    body,
    choice,
    item,
    levels,
    high,
    low,
  );
  if (forearmPods) return { roster, status, evidence: { forearmPods } };
}

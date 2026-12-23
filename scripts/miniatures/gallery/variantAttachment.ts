/**
 * An alternate print can supply one replacement assembly for a variant.
 * Keep the evidence alongside its roster and never mask a failed ranged fit:
 * the fitted build's own issues become the variant's (see fittingIssues).
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IGalleryJob } from './inputs';
import type { registerPreviewContacts } from './previewRegistration';
import type { IGalleryPrint } from './selection';

import { fittingGate } from './fittingIssues';
import { fitMantisLance } from './mantisLance';
import { rosterStatus } from './rosters';
import { fitStockAdjustment } from './stockAdjustment';
import { fitVariantArmLaunchers } from './variantArmLaunchers';
import { fitVariantBackRack } from './variantBackRack';
import { fitVariantForearmPods } from './variantForearmPods';
import { fitVariantPodLasers } from './variantPodLasers';
import { fitVariantRail } from './variantRail';
import { fitVariantShield } from './variantShield';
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
  /** What the fitted build has at each level. */
  readonly studio: readonly string[];
  readonly board: readonly string[];
  /** The guns, tools and seats the fitting holds itself. */
  readonly own: readonly string[];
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
  const { id, roster, transfer, shieldSource } = item;
  let gate = fittingGate(studio, board);
  // One gate for each attempt, so that a refused one leaves nothing behind.
  const judge = () => (gate = fittingGate(studio, board));
  const attach = (
    evidence: IVariantAttachment['evidence'],
    fit: Pick<Stock, 'roster' | 'status'> = item,
  ): IVariantAttachment => ({
    roster: fit.roster,
    status: fit.status,
    evidence,
    studio: gate.fitted.studio,
    board: gate.fitted.board,
    own: gate.own,
  });
  const wrist = (
    fit: Pick<Stock, 'roster'>,
    evidence: IVariantAttachment['evidence'],
  ) =>
    attach(evidence, {
      roster: fit.roster,
      status: rosterStatus(fit.roster, false),
    });
  if (transfer) {
    const bracket = fitVariantRail(
      transfer,
      choice.geometry,
      roster,
      levels,
      high,
      low,
      body.tonnage,
      judge(),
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
    judge(),
  );
  if (sword) return wrist(sword, { sword: sword.sword });
  // Spikes add no gun, so the plain build's issues stay the variant's.
  judge();
  const spikes = fitVariantSpikes(
    body,
    choice.asset,
    id,
    roster,
    levels,
    directory,
  );
  if (spikes) return attach({ spikes: spikes.proof }, spikes);
  if (shieldSource) {
    const shield = fitVariantShield(shieldSource, body.tonnage, judge());
    // The donor's print takes over the body: no back of this one is drawn.
    if (shield)
      return {
        ...attach({ shieldFit: shield.proof }, shield),
        own: Object.values(levels).flatMap((l) =>
          l.table.hardpoints.map((s) => s.id),
        ),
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
    judge(),
  );
  if (lance) return wrist(lance, { lance: lance.proof });
  const armLaunchers = fitVariantArmLaunchers(
    body,
    choice,
    item,
    levels,
    judge(),
  );
  if (armLaunchers) return attach({ armLaunchers });
  const podLasers = fitVariantPodLasers(
    body,
    choice,
    item,
    levels,
    high,
    low,
    judge(),
  );
  if (podLasers) return attach({ podLasers });
  const backRack = fitVariantBackRack(
    body,
    choice,
    item,
    levels,
    high,
    low,
    directory,
    judge(),
  );
  if (backRack) return attach({ backRack });
  const stockAdjustment = fitStockAdjustment(
    body,
    choice,
    item,
    levels,
    high,
    low,
    judge(),
  );
  if (stockAdjustment) return attach({ stockAdjustment });
  const wristPpc = fitVariantWristPpc(
    body,
    choice,
    item,
    levels,
    high,
    low,
    judge(),
  );
  if (wristPpc) return attach({ wristPpc });
  const forearmPods = fitVariantForearmPods(
    body,
    choice,
    item,
    levels,
    high,
    low,
    judge(),
  );
  if (forearmPods) return attach({ forearmPods });
}

/**
 * Viewer delivery epochs and participant cursors (campaign store). The
 * epoch store assigns gapless per-epoch sequences from 1 and never deletes
 * a row; a participant cursor records the highest sequence that participant
 * applied, within one epoch. After a restore:
 *
 * - a cursor past the highest assigned sequence skips those events forever
 *   (the cursor owner refuses such an acknowledgement as a gap);
 * - a gap or an orphan in the append-only mappings means a lost row, so a
 *   re-projection would assign an already-delivered event a new sequence;
 * - an epoch past its stream's recorded generation was minted against a
 *   rebaseline the copy does not hold.
 *
 * A cursor naming an unknown epoch is listed for review: the cursor owner
 * treats it as foreign and the participant re-reads from a fresh epoch.
 * @spec openspec/specs/campaign-replication/spec.md
 */
import { highestAssignedSequence } from '@/lib/campaign/delivery/participantDeliveryCursor';
import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';

import {
  groupBy,
  type IDeliveryContext,
  int,
  report,
  rowsOf,
  str,
} from './deliveryContext';
import { DeliveryIssueCode as Code } from './deliveryTypes';

export function checkDeliveryCursors(ctx: IDeliveryContext): {
  readonly epochs: number;
  readonly mappings: number;
  readonly cursors: number;
} {
  const reader = ctx.campaign;
  const epochRows = rowsOf(reader, 'delivery_epoch');
  const mappingRows = rowsOf(reader, 'delivery_event_mapping');
  const cursorRows = rowsOf(reader, 'campaign_participant_cursor');
  const counts = {
    epochs: epochRows.length,
    mappings: mappingRows.length,
    cursors: cursorRows.length,
  };
  if (!reader) return counts;
  const epochs = new Map(
    epochRows.map((row) => [str(row, 'delivery_epoch_id'), row]),
  );

  for (const [epochId, rows] of [
    ...groupBy(mappingRows, 'delivery_epoch_id'),
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!epochs.has(epochId)) {
      report(
        ctx,
        Code.MappingOrphan,
        epochId,
        { sqlite: rows.map((row) => row.ref) },
        `${rows.length} mapping row(s) for an epoch the copy does not hold`,
      );
      continue;
    }
    const sequences = rows
      .map((row) => int(row, 'delivery_sequence') ?? 0)
      .sort((a, b) => a - b);
    if (sequences.some((sequence, index) => sequence !== index + 1))
      report(
        ctx,
        Code.MappingGap,
        epochId,
        { sqlite: [epochs.get(epochId)!.ref] },
        `${sequences.length} mapping row(s) up to sequence ${sequences[sequences.length - 1]}`,
      );
  }

  const generations = new Map(
    rowsOf(reader, 'delivery_generation').map((row) => [
      JSON.stringify([
        str(row, 'campaign_session_id'),
        str(row, 'stream_type'),
        str(row, 'stream_id'),
      ]),
      int(row, 'effective_generation') ?? 1,
    ]),
  );
  for (const row of epochRows) {
    const recorded =
      generations.get(
        JSON.stringify([
          str(row, 'campaign_session_id'),
          str(row, 'stream_type'),
          str(row, 'stream_id'),
        ]),
      ) ?? 1;
    const generation = int(row, 'effective_generation') ?? 0;
    if (generation > recorded)
      report(
        ctx,
        Code.GenerationBehind,
        str(row, 'delivery_epoch_id'),
        { sqlite: [row.ref] },
        `epoch generation ${generation}; stream generation ${recorded}`,
      );
  }

  const owner = new SQLiteDeliveryEpochStore(
    reader.ownerReadHandle(),
    () => '',
  );
  for (const row of cursorRows) {
    const epochId = str(row, 'delivery_epoch_id');
    const epoch = epochs.get(epochId);
    if (!epoch || epochId === null) {
      report(
        ctx,
        Code.CursorEpochMissing,
        epochId,
        { sqlite: [row.ref] },
        'cursor names an epoch the copy does not hold',
      );
      continue;
    }
    const foreign = [
      str(epoch, 'participant_id') !== str(row, 'participant_id')
        ? 'participant_id'
        : null,
      str(epoch, 'stream_type') !== CAMPAIGN_STREAM_TYPE ? 'stream_type' : null,
      str(epoch, 'stream_id') !== str(row, 'campaign_id')
        ? 'campaign_id'
        : null,
    ].filter((field): field is string => field !== null);
    if (foreign.length > 0) {
      report(
        ctx,
        Code.CursorEpochForeign,
        epochId,
        { sqlite: [row.ref, epoch.ref] },
        `cursor and epoch differ in ${foreign.join(', ')}`,
      );
      continue;
    }
    const acked = int(row, 'acked_sequence') ?? 0;
    const highest = highestAssignedSequence(owner, epochId);
    if (acked > highest)
      report(
        ctx,
        Code.CursorAheadOfDelivery,
        epochId,
        { sqlite: [row.ref, epoch.ref] },
        `acked ${acked}; highest assigned ${highest}`,
      );
  }
  return counts;
}

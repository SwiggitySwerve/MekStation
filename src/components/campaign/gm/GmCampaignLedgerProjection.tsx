import React from 'react';

import { LogSign } from '@/components/ui/Log';
import { KindLogRow, KindSign, type LogKind } from '@/components/ui/LogKind';

import type {
  GmLedgerRow,
  PlayerLedgerRow,
} from './GmCampaignInterventionControlPlane.helpers';

import { campaignLogLine } from '../campaignLogLine';
import { CampaignLogWords, useReadableMessage } from '../CampaignLogRow';

/** What a correction was about. `family` is an engine name; players read the
 * word or see the icon. */
const FAMILIES: Readonly<
  Record<string, { readonly kind: LogKind; readonly word: string }>
> = {
  'time-advance': { kind: 'date', word: 'Campaign time' },
  'funds-transaction': { kind: 'finances', word: 'Finances' },
  'repair-ticket': { kind: 'repair', word: 'Repairs' },
  'salvage-allocation': { kind: 'salvage', word: 'Salvage' },
  'unit-reload': { kind: 'system', word: 'Unit readiness' },
  'base-unit-state': { kind: 'system', word: 'Unit readiness' },
  'inventory-lot': { kind: 'bought', word: 'Inventory' },
};

/** An unknown family reads in title case, never as the raw token. */
function familyOf(family: string | undefined): {
  readonly kind: LogKind;
  readonly word: string;
} {
  if (!family) return { kind: 'system', word: 'GM correction' };
  return (
    FAMILIES[family] ?? {
      kind: 'system',
      word: family
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' '),
    }
  );
}

/** A row's sentence, with icons for its standard words. */
function Summary({
  text,
  family,
}: {
  readonly text: string;
  readonly family: string | undefined;
}): React.ReactElement {
  return (
    <CampaignLogWords
      parts={campaignLogLine('technical', text).parts}
      rowKind={familyOf(family).kind}
    />
  );
}

/** A titled box of log rows. */
export function Ledger({
  title,
  testId,
  empty,
  children,
}: {
  readonly title: string;
  readonly testId: string;
  readonly empty: string;
  readonly children: readonly React.ReactElement[];
}): React.ReactElement {
  return (
    <section
      className="border-border-theme rounded-md border p-4"
      data-testid={testId}
    >
      <h2 className="text-text-theme-primary mb-2 text-base font-semibold">
        {title}
      </h2>
      {children.length > 0 ? (
        children
      ) : (
        <p className="text-text-theme-secondary text-sm">{empty}</p>
      )}
    </section>
  );
}

export function LedgerProjection({
  rows,
  testId,
  title,
}: {
  readonly rows: readonly PlayerLedgerRow[];
  readonly testId: string;
  readonly title: string;
}): React.ReactElement {
  const readable = useReadableMessage();
  return (
    <Ledger
      title={title}
      testId={testId}
      empty="No player-visible ledger entries yet."
    >
      {rows.map((row) => (
        <KindLogRow
          key={row.id}
          {...familyOf(row.publicEffect.family)}
          text={
            <Summary
              text={readable(row.publicEffect.summary)}
              family={row.publicEffect.family}
            />
          }
          title={readable(row.publicEffect.summary)}
          result={
            row.status === 'approved' ? (
              <LogSign
                icon="check"
                word="approved"
                className="text-emerald-400"
              />
            ) : row.status === 'manual' ? (
              <KindSign kind="byHand" word="manual" />
            ) : (
              row.status
            )
          }
          data-testid={`gm-ledger-player-row-${row.sequence}`}
        />
      ))}
    </Ledger>
  );
}

export function GmLedgerProjection({
  rows,
}: {
  readonly rows: readonly GmLedgerRow[];
}): React.ReactElement {
  const readable = useReadableMessage();
  return (
    <Ledger
      title="GM Private Action Log"
      testId="gm-ledger-private-log"
      empty="No GM-private ledger entries yet."
    >
      {rows.map((row) => {
        const notes = row.privateMetadata;
        return (
          <KindLogRow
            key={row.id}
            {...familyOf(row.publicEffect.family)}
            text={
              <Summary
                text={readable(row.publicEffect.summary)}
                family={row.publicEffect.family}
              />
            }
            title={readable(row.publicEffect.summary)}
            detail={
              notes &&
              [
                notes.reason,
                notes.defaultOutcome,
                notes.hiddenNotes,
                notes.manualTakeoverNotes,
              ]
                .filter(Boolean)
                .map((note, index) => (
                  <span
                    key={index}
                    className="text-text-theme-secondary block text-xs"
                  >
                    {note}
                  </span>
                ))
            }
            data-testid={`gm-ledger-gm-row-${row.sequence}`}
          />
        );
      })}
    </Ledger>
  );
}

import Link from 'next/link';
import { memo, useEffect, useRef, type RefObject } from 'react';

import { Badge, Button, Input, Notice } from '@/components/ui';

import {
  canRename,
  type BatchLine,
  type UnitBatchImport,
} from './useUnitBatchImport';

const STATUS_BADGES = {
  unreadable: { label: 'Cannot Read', variant: 'red' },
  ready: { label: 'Ready', variant: 'slate' },
  queued: { label: 'Waiting', variant: 'slate' },
  importing: { label: 'Importing…', variant: 'cyan' },
  imported: { label: 'Imported', variant: 'emerald' },
  taken: { label: 'Name Taken', variant: 'orange' },
  failed: { label: 'Failed', variant: 'red' },
} as const;

const SUMMARY_PARTS = [
  ['imported', 'imported'],
  ['taken', 'name taken'],
  ['failed', 'failed'],
  ['unreadable', 'cannot be read'],
] as const;

function summarize(lines: readonly BatchLine[], started: boolean): string {
  const total = `${lines.length} ${lines.length === 1 ? 'unit' : 'units'}`;
  const counts = SUMMARY_PARTS.flatMap(([status, words]) => {
    const count = lines.filter((line) => line.status === status).length;
    return count && (started || status === 'unreadable')
      ? [`${count} ${words}`]
      : [];
  });
  return [total, ...counts].join(', ') + '.';
}

/** Drawn again only when its line changes or a run starts or ends. */
const BatchLineItem = memo(function BatchLineItem({
  line,
  running,
  latest,
}: {
  readonly line: BatchLine;
  readonly running: boolean;
  /** The batch of the last draw, for the row's buttons to act on. */
  readonly latest: RefObject<UnitBatchImport>;
}): React.ReactElement {
  const badge = STATUS_BADGES[line.status];
  const issues = line.constructionWarnings?.length ?? 0;
  const nameId = `unit-batch-line-${line.key}`;
  const notes = [
    ...(line.constructionWarnings ?? []),
    ...(line.warnings ?? []),
  ];
  return (
    <li
      aria-labelledby={nameId}
      className="border-border-theme-subtle space-y-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={nameId} className="min-w-0 font-medium break-words">
          {line.name}
        </span>
        <Badge variant={issues ? 'orange' : badge.variant} size="sm">
          {badge.label}
          {issues > 0 &&
            ` · ${issues} Construction ${issues === 1 ? 'Warning' : 'Warnings'}`}
        </Badge>
      </div>
      {line.message && (
        <p className="text-sm break-words whitespace-pre-wrap">
          {line.message}
        </p>
      )}
      {notes.length > 0 && (
        <ul className="text-text-theme-secondary list-disc space-y-1 pl-5 text-sm">
          {notes.map((note, index) => (
            <li key={`${index}-${note}`} className="break-words">
              {note}
            </li>
          ))}
        </ul>
      )}
      {issues > 0 && line.id && !running && (
        <Link
          prefetch={false}
          href={`/units/${encodeURIComponent(line.id)}`}
          className="text-accent inline-flex min-h-11 items-center underline"
        >
          Review Saved Unit
        </Link>
      )}
      {line.status === 'taken' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Input
            label="New Variant"
            aria-label={`New Variant for ${line.name}`}
            value={line.variant ?? ''}
            disabled={running}
            onChange={(event) =>
              latest.current.setVariant(line.key, event.target.value)
            }
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              void latest.current.renameLine(line.key);
            }}
          />
          <Button
            type="button"
            className="shrink-0"
            disabled={running || !canRename(line)}
            aria-describedby={canRename(line) ? undefined : `${nameId}-blocked`}
            onClick={() => void latest.current.renameLine(line.key)}
          >
            Import With New Name
          </Button>
          {!canRename(line) && (
            <p id={`${nameId}-blocked`} className="text-sm">
              Enter a new variant name.
            </p>
          )}
        </div>
      )}
      {line.status === 'failed' && (
        <Button
          type="button"
          disabled={running}
          onClick={() => void latest.current.retry(line.key)}
        >
          Try Again
        </Button>
      )}
    </li>
  );
});

/** Every unit of a many-unit import with its outcome so far. */
export function UnitBatchImportList({
  batch,
}: {
  readonly batch: UnitBatchImport;
}): React.ReactElement {
  const { lines, running, started } = batch;
  const latest = useRef(batch);
  useEffect(() => {
    latest.current = batch;
  });
  const summary = useRef<HTMLParagraphElement>(null);
  // The button that was pressed disables or disappears; keep focus inside the
  // dialog so Escape still closes it.
  useEffect(() => {
    if (started) summary.current?.focus();
  }, [running, started]);
  if (!lines) return <p role="status">Reading files…</p>;
  if (lines.length === 0) return <Notice>No units were found.</Notice>;
  return (
    <>
      <p role="status" ref={summary} tabIndex={-1}>
        {running ? 'Importing. ' : ''}
        {summarize(lines, started)}
      </p>
      <ul aria-label="Units to import" className="space-y-2">
        {lines.map((line) => (
          <BatchLineItem
            key={line.key}
            line={line}
            running={running}
            latest={latest}
          />
        ))}
      </ul>
    </>
  );
}

/**
 * Offline Phase 5 adapter: proves a browser-store snapshot restores exactly
 * into a real, disposable Chromium profile and survives a real re-open.
 *
 * 1. The snapshot is re-serialized and re-parsed with the existing backup
 *    owner, so malformed or tampered input is refused before any browser
 *    starts.
 * 2. A fresh temp profile opens a synthetic origin (no server, no network).
 *    The existing `stageBrowserStores` owner writes localStorage and every
 *    database under a different copy name, through explicit handles.
 * 3. The browser closes, a second launch re-opens the same profile from
 *    disk, and the existing `reconcileBrowserStores` owner reads the copy back
 *    and compares keys, values, schemas, versions, counts and proofs.
 *
 * Importing this module has no side effects. Calls run one browser at a time
 * and print nothing; errors name the failing step only, never stored values.
 *
 *   node --import tsx -e "import('./scripts/phase5/browser/index.ts')..."
 *
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type { IReconciliationReport } from '@/services/persistence/cutover/browser/reconcileBrowserStores';

import {
  parseBrowserSnapshot,
  serializeBrowserSnapshot,
} from '@/services/persistence/cutover/browser/browserSnapshotBackup';
import {
  BrowserRefusalCode,
  type IBrowserRefusal,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser/browserStoreTypes';

import { createDisposableProfile } from './disposableChromium';
import { ownerBundle } from './pageBundle';
import {
  loadOwners,
  readInventory,
  reconcileInPage,
  stageInPage,
  type IStorageInventory,
} from './pageSteps';

export { SYNTHETIC_ORIGIN_URL } from './disposableChromium';

export enum BrowserCopyPhase {
  Validated = 'validated',
  Launched = 'launched',
  Staged = 'staged',
  Closed = 'closed',
  Reopened = 'reopened',
  Reconciled = 'reconciled',
}

export interface IVerifyBrowserCopyOptions {
  /** Observes progress; never receives stored content. */
  readonly onPhase?: (phase: BrowserCopyPhase) => void;
}

const COPY_PREFIX = 'mekstation-phase5-copy';

/** Source database name -> copy name; every copy name differs from its source. */
export function copyDatabaseNames(
  snapshot: IBrowserStoreSnapshot,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    snapshot.databases.map((db, index) => [
      db.name,
      `${COPY_PREFIX}-${index}-${db.name}`,
    ]),
  );
}

function refusedReport(
  snapshot: unknown,
  refusals: readonly IBrowserRefusal[],
): IReconciliationReport {
  const proof = (snapshot as { proof?: unknown } | null)?.proof;
  return {
    exact: false,
    expectedProof: typeof proof === 'string' ? proof : '',
    actualProof: null,
    differences: [],
    refusals,
    expectedCounts: [],
    actualCounts: [],
  };
}

const invalid = (detail: string): IBrowserRefusal => ({
  code: BrowserRefusalCode.InvalidSnapshot,
  location: 'snapshot',
  detail,
});

type Validation =
  | {
      readonly ok: true;
      readonly text: string;
      readonly snapshot: IBrowserStoreSnapshot;
    }
  | { readonly ok: false; readonly report: IReconciliationReport };

function validate(snapshot: IBrowserStoreSnapshot): Validation {
  let text: string | undefined;
  try {
    text = serializeBrowserSnapshot(snapshot);
  } catch {
    text = undefined;
  }
  if (typeof text !== 'string') {
    return {
      ok: false,
      report: refusedReport(snapshot, [
        invalid('Snapshot is not serializable'),
      ]),
    };
  }
  let parsed: ReturnType<typeof parseBrowserSnapshot>;
  try {
    parsed = parseBrowserSnapshot(text);
  } catch {
    return {
      ok: false,
      report: refusedReport(snapshot, [invalid('Snapshot shape is malformed')]),
    };
  }
  if (!parsed.ok) {
    return { ok: false, report: refusedReport(snapshot, parsed.refusals) };
  }
  return { ok: true, text, snapshot: parsed.snapshot };
}

/** Runs `run`, replacing any error with one naming only the step. */
async function step<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    throw new Error(
      `Browser copy verification failed while ${label} (${name})`,
    );
  }
}

function ensure(condition: boolean, label: string): void {
  if (!condition) {
    throw new Error(`Browser copy verification failed: ${label}`);
  }
}

function sameNames(actual: IStorageInventory, expected: readonly string[]) {
  return JSON.stringify(actual.databases) === JSON.stringify(expected);
}

async function verifyOnce(
  input: IBrowserStoreSnapshot,
  options: IVerifyBrowserCopyOptions,
): Promise<IReconciliationReport> {
  const validated = validate(input);
  if (!validated.ok) return validated.report;
  const { text, snapshot } = validated;
  const emit = (phase: BrowserCopyPhase) => options.onPhase?.(phase);
  emit(BrowserCopyPhase.Validated);

  const databaseNames = copyDatabaseNames(snapshot);
  const expectedDatabases = snapshot.databases
    .filter((db) => db.present)
    .map((db) => databaseNames[db.name])
    .sort();
  const expectedKeys = snapshot.localStorage.present
    ? snapshot.localStorage.entries.length
    : 0;
  const bundle = await step('bundling the owners', ownerBundle);
  const profile = await step('creating a profile', createDisposableProfile);
  try {
    const noRequests = () =>
      ensure(profile.unexpectedRequests() === 0, 'unexpected request');

    let page = await step('launching Chromium', profile.open);
    emit(BrowserCopyPhase.Launched);
    const fresh = await step('reading the fresh profile', () =>
      readInventory(page),
    );
    ensure(
      fresh.localStorageKeys === 0 && fresh.databases.length === 0,
      'new profile is not empty',
    );
    await step('loading the owners', () => loadOwners(page, bundle));
    const loaded = await step('reading the loaded profile', () =>
      readInventory(page),
    );
    ensure(
      loaded.localStorageKeys === 0 && loaded.databases.length === 0,
      'loading the owners touched storage',
    );
    const staged = await step('staging the copy', () =>
      stageInPage(page, text, databaseNames),
    );
    noRequests();
    if (staged.status === 'refused') return staged.report;
    if (staged.status === 'interrupted') {
      return refusedReport(snapshot, [
        {
          code: BrowserRefusalCode.CaptureInterrupted,
          location: 'stage',
          detail: 'Staging was interrupted',
        },
      ]);
    }
    if (!staged.reconciliation.exact) return staged.reconciliation;
    emit(BrowserCopyPhase.Staged);

    await step('closing Chromium', profile.close);
    emit(BrowserCopyPhase.Closed);
    page = await step('re-opening Chromium', profile.open);
    emit(BrowserCopyPhase.Reopened);
    const reopened = await step('reading the re-opened profile', () =>
      readInventory(page),
    );
    await step('loading the owners', () => loadOwners(page, bundle));
    const report = await step('reconciling the copy', () =>
      reconcileInPage(page, text, databaseNames),
    );
    const after = await step('reading the reconciled profile', () =>
      readInventory(page),
    );
    noRequests();
    emit(BrowserCopyPhase.Reconciled);

    const inventory: IBrowserRefusal[] = [];
    if (
      !sameNames(reopened, expectedDatabases) ||
      !sameNames(after, expectedDatabases)
    ) {
      inventory.push({
        code: BrowserRefusalCode.TargetForeignEntry,
        location: 'indexedDB',
        detail: 'Re-opened profile does not hold exactly the copy databases',
      });
    }
    if (
      reopened.localStorageKeys !== expectedKeys ||
      after.localStorageKeys !== expectedKeys
    ) {
      inventory.push({
        code: BrowserRefusalCode.TargetForeignEntry,
        location: 'localStorage',
        detail: 'Re-opened profile does not hold exactly the snapshot keys',
      });
    }
    if (inventory.length === 0) return report;
    return {
      ...report,
      exact: false,
      refusals: [...report.refusals, ...inventory],
    };
  } finally {
    await step('deleting the profile', profile.dispose);
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Restores `snapshot` into a disposable Chromium profile under different
 * database names, re-opens it and reconciles it with the existing owners.
 * `exact` is true only when the re-opened copy matches every key, value,
 * schema, version and count and its proof equals `snapshot.proof`.
 * Malformed or tampered snapshots return a refusal without a browser.
 */
export function verifyBrowserCopy(
  snapshot: IBrowserStoreSnapshot,
  options: IVerifyBrowserCopyOptions = {},
): Promise<IReconciliationReport> {
  const run = queue.then(() => verifyOnce(snapshot, options));
  queue = run.catch(() => undefined);
  return run;
}

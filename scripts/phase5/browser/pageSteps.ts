/**
 * @spec openspec/specs/campaign-persistence/spec.md
 * Functions Playwright serializes into the page. Each is self-contained and
 * reaches storage only through the handles captured by the loader before
 * the owner bundle ran (see pageBundle.ts).
 *
 * Keep function literals inside them anonymous arguments only: tsx compiles
 * with keepNames, and a named one (e.g. `{ key: (i) => ... }`) gains a
 * `__name(...)` call that does not exist in the page.
 */
import type { Page } from 'playwright';

import type { IReconciliationReport } from '@/services/persistence/cutover/browser/reconcileBrowserStores';
import type { StageResult } from '@/services/persistence/cutover/browser/stageBrowserStores';

import { loaderExpression, PAGE_GLOBAL } from './pageBundle';

export interface IStorageInventory {
  readonly localStorageKeys: number;
  readonly databases: readonly string[];
}

export interface IStepInput {
  readonly global: string;
  readonly text: string;
  readonly databaseNames: Readonly<Record<string, string>>;
}

/** What the real handles hold; read without the owner bundle. */
export function readInventory(page: Page): Promise<IStorageInventory> {
  return page.evaluate(async () => ({
    localStorageKeys: window.localStorage.length,
    databases: (await window.indexedDB.databases())
      .map((db) => db.name ?? '')
      .sort(),
  }));
}

export function loadOwners(page: Page, bundle: string): Promise<string[]> {
  return page.evaluate(loaderExpression(bundle)) as Promise<string[]>;
}

type StageSummary =
  | {
      readonly status: 'staged';
      readonly reconciliation: IReconciliationReport;
    }
  | { readonly status: 'refused'; readonly report: IReconciliationReport }
  | { readonly status: 'interrupted' };

/** What the page bundle puts on `window[PAGE_GLOBAL]`, as far as these steps use it. */
interface IPageSteps {
  readonly handles: object;
  readonly api: {
    stageBrowserStores(snapshot: unknown, target: object): Promise<StageResult>;
    reconcileBrowserStores(
      snapshot: unknown,
      handles: object,
      databaseNames: Readonly<Record<string, string>>,
    ): Promise<IReconciliationReport>;
    countSnapshotRecords(
      snapshot: unknown,
    ): IReconciliationReport['expectedCounts'];
  };
}

export function stageInPage(
  page: Page,
  text: string,
  databaseNames: Readonly<Record<string, string>>,
): Promise<StageSummary> {
  const input: IStepInput = { global: PAGE_GLOBAL, text, databaseNames };
  return page.evaluate(async ({ global, text, databaseNames }) => {
    const { api, handles } = (window as unknown as Record<string, IPageSteps>)[
      global
    ];
    const snapshot = JSON.parse(text);
    const result: StageResult = await api.stageBrowserStores(snapshot, {
      ...handles,
      databaseNames,
    });
    if (result.status === 'staged') {
      return { status: 'staged', reconciliation: result.reconciliation };
    }
    if (result.status === 'interrupted') return { status: 'interrupted' };
    return {
      status: 'refused',
      report: {
        exact: false,
        expectedProof: snapshot.proof,
        actualProof: null,
        differences: [],
        refusals: result.refusals,
        expectedCounts: api.countSnapshotRecords(snapshot),
        actualCounts: [],
      },
    };
  }, input) as Promise<StageSummary>;
}

export function reconcileInPage(
  page: Page,
  text: string,
  databaseNames: Readonly<Record<string, string>>,
): Promise<IReconciliationReport> {
  const input: IStepInput = { global: PAGE_GLOBAL, text, databaseNames };
  return page.evaluate(async ({ global, text, databaseNames }) => {
    const { api, handles } = (window as unknown as Record<string, IPageSteps>)[
      global
    ];
    return api.reconcileBrowserStores(JSON.parse(text), handles, databaseNames);
  }, input) as Promise<IReconciliationReport>;
}

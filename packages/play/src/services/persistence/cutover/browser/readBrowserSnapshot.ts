/**
 * Reads the text of a snapshot from outside in parts, checking every proof on
 * the way: a truncated or edited one is refused, however long it is.
 */

import {
  databaseProof,
  localStorageMismatches,
  snapshotProof,
  startStoreProof,
  valueProof,
} from './browserSnapshotProofs';
import { DEFAULT_BROWSER_DATABASES } from './browserStoreCatalog';
import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type ICapturedLocalStorage,
  type ICapturedRecord,
  type ICapturedStore,
} from './browserStoreTypes';
import { DamagedJson, JsonParts } from './jsonParts';

/** The bytes of the text from a position on; none after its end. */
export type SnapshotSource = (at: number) => Promise<Uint8Array>;

/** Gets the records, which are not kept. Proofs of a list come after it. */
export interface ISnapshotReader {
  readonly openDatabase: (database: ICapturedDatabase) => Promise<void>;
  readonly record: (store: ICapturedStore, record: ICapturedRecord) => void;
  readonly closeDatabase: () => Promise<void>;
}

export interface IReadSnapshot {
  /** The snapshot, with `records` empty in every store. */
  readonly snapshot: IBrowserStoreSnapshot;
  /** Entries of localStorage and records of all stores. */
  readonly records: number;
}

/**
 * Throws, in words for the player, when the text is damaged or holds
 * databases this build does not know.
 */
export async function readBrowserSnapshot(
  source: SnapshotSource,
  reader?: ISnapshotReader,
): Promise<IReadSnapshot> {
  try {
    return await readChecked(new JsonParts(textOf(source)), reader);
  } catch (error) {
    if (!(error instanceof DamagedJson)) throw error;
    throw new Error('The page data in the file is damaged.', { cause: error });
  }
}

function textOf(source: SnapshotSource): () => Promise<string | null> {
  const decoder = new TextDecoder();
  let at = 0;
  return async () => {
    const bytes = await source(at);
    at += bytes.length;
    return bytes.length === 0 ? null : decoder.decode(bytes, { stream: true });
  };
}

function check(holds: boolean): asserts holds {
  if (!holds) throw new DamagedJson('Content does not match its proof');
}

function assertKnown({ name, version }: ICapturedDatabase): void {
  const known = DEFAULT_BROWSER_DATABASES.find((spec) => spec.name === name);
  if (!known || (version ?? 0) > known.maxVersion) {
    throw new Error(
      'The page data in the file was saved by a newer version of MekStation. Update MekStation to import it.',
    );
  }
}

async function readChecked(
  json: JsonParts,
  reader: ISnapshotReader | undefined,
): Promise<IReadSnapshot> {
  let records = 0;

  const readStore = async (): Promise<ICapturedStore> => {
    let expected = '';
    const fields = await json.object({
      records: async (before) => {
        const store = { ...before, records: [] } as unknown as ICapturedStore;
        check(Array.isArray(store.indexes));
        const proof = startStoreProof(store);
        await json.list(async () => {
          const record = (await json.value()) as ICapturedRecord;
          check(
            typeof record?.key === 'string' &&
              typeof record.value === 'string' &&
              valueProof(record.value) === record.proof,
          );
          proof.add(record);
          records += 1;
          reader?.record(store, record);
        });
        expected = proof.finish();
        return [];
      },
    });
    check(expected !== '' && fields.proof === expected);
    return fields as unknown as ICapturedStore;
  };

  const readDatabase = async (): Promise<ICapturedDatabase> => {
    const fields = await json.object({
      stores: async (before) => {
        const stores: ICapturedStore[] = [];
        const database = { ...before, stores } as unknown as ICapturedDatabase;
        assertKnown(database);
        await reader?.openDatabase(database);
        await json.list(async () => void stores.push(await readStore()));
        return stores;
      },
    });
    const database = fields as unknown as ICapturedDatabase;
    check(Array.isArray(database.stores));
    check(database.proof === databaseProof(database));
    await reader?.closeDatabase();
    return database;
  };

  const snapshot = (await json.object({
    databases: async ({ format, formatVersion, localStorage }) => {
      check(
        format === BROWSER_SNAPSHOT_FORMAT &&
          formatVersion === BROWSER_SNAPSHOT_FORMAT_VERSION,
      );
      const captured = localStorage as ICapturedLocalStorage | undefined;
      check(
        Array.isArray(captured?.entries) &&
          captured.entries.every(
            (entry) =>
              typeof entry?.key === 'string' && typeof entry.value === 'string',
          ) &&
          localStorageMismatches(captured).length === 0,
      );
      records += captured.entries.length;
      const databases: ICapturedDatabase[] = [];
      await json.list(async () => void databases.push(await readDatabase()));
      return databases;
    },
  })) as unknown as IBrowserStoreSnapshot;
  await json.end();
  check(Array.isArray(snapshot.databases));
  check(
    snapshot.proof === snapshotProof(snapshot.localStorage, snapshot.databases),
  );
  return { snapshot, records };
}

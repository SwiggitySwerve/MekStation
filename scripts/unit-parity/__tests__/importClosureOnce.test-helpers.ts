type ClosureModule = typeof import('../../ci/import-closure.cjs');

/**
 * The real module, walking the imports of the same files only once. For tests
 * that write many receipts while the converter's sources stay as they are: the
 * receipt still reads and hashes the bytes of every file each time.
 */
export function importClosureOnce(): ClosureModule {
  const real = jest.requireActual<ClosureModule>('../../ci/import-closure.cjs');
  const known = new Map<string, Set<string>>();
  return {
    ...real,
    importClosure: (root, entries) => {
      const key = JSON.stringify([root, entries]);
      const closure = known.get(key) ?? real.importClosure(root, entries);
      known.set(key, closure);
      return new Set(closure);
    },
  };
}

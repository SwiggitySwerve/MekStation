/**
 * Projects the immutable Git inventory into the standalone source-origin
 * contract. Port of source_provenance.py.
 *
 * @spec unit-services: Immutable inventory provenance producer
 * No entity parsing, catalog writes or numerical-parity claims.
 */
import { parseArgs } from 'node:util';

import { writeJson } from '../unit-conversion/json';
import { validate } from '../unit-conversion/schema';
import { InventoryError, buildInventory } from './source-inventory';

type SourceProvenance = {
  readonly format: string;
  readonly version: string;
  readonly sources: readonly {
    readonly source: {
      readonly kind: string;
      readonly repository: string;
      readonly commit: string;
      readonly path: string;
      readonly blob: string | undefined;
    };
    readonly originalFormat: string | null;
    readonly sha256: string;
  }[];
};

/** Keeps every source row; rejects coverage that the contract cannot express. */
export function buildSourceProvenance(
  repo: string,
  commit: string,
  { repository }: { readonly repository: string },
): SourceProvenance {
  const inventory = buildInventory(repo, commit, { repository });
  const archives = inventory.entries
    .filter((row) => row.kind === 'archive')
    .map((row) => row.path);
  if (archives.length > 0)
    throw new InventoryError(
      `Unsupported archive coverage: ${archives.join(', ')}`,
    );
  const document = {
    format: 'battletech-source-provenance',
    version: '1.0.0',
    sources: inventory.entries
      .filter((row) => row.kind === 'source')
      .map((row) => ({
        source: {
          kind: 'git',
          repository: inventory.repository,
          commit: inventory.commit,
          path: row.path,
          blob: row.blob,
        },
        originalFormat: row.format,
        sha256: row.sha256,
      })),
  };
  if (document.sources.length !== inventory.summary.sourceFiles)
    throw new InventoryError('Source row accounting mismatch');
  const errors = validate('source_provenance', document);
  if (errors.length > 0)
    throw new InventoryError(
      `Source provenance schema rejection:\n${errors.join('\n')}`,
    );
  return document;
}

/** The command; writes the document to stdout only when it passed the schema. */
export function main(args: readonly string[]): number {
  try {
    const { values } = parseArgs({
      args: [...args],
      options: {
        repo: { type: 'string' },
        commit: { type: 'string' },
        repository: { type: 'string' },
      },
    });
    const { repo, commit, repository } = values;
    if (!repo || !commit || repository === undefined)
      throw new Error('--repo, --commit and --repository are required');
    const document = buildSourceProvenance(repo, commit, { repository });
    process.stdout.write(`${writeJson(document, { indent: 2 })}\n`);
    return 0;
  } catch (error) {
    console.error(
      `Source provenance failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

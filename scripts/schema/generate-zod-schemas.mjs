#!/usr/bin/env node
/**
 * generate-zod-schemas.mjs
 *
 * Phase A schema-bridge generator. Reads each equipment-shape JSON Schema
 * under `public/data/equipment/_schema/` and emits a matching Zod module
 * under `packages/engine/src/types/contracts/generated/<name>.zod.ts`.
 *
 * Generated files are committed and never hand-edited. The companion
 * `--check` mode regenerates into a tmp directory and diffs against the
 * committed output, exiting non-zero on drift. The CI `schema-bridge`
 * job runs `--check` to hold the generated readers to the
 * canonical JSON Schemas.
 *
 * In PR-A1 only the weapon shape is wired through the full pipeline
 * (round-trip tests, loader integration). The remaining 5 shapes are
 * generated for completeness and consumed by PR-A2.
 *
 * Usage:
 *   node scripts/schema/generate-zod-schemas.mjs           # write to packages/engine/src/types/contracts/generated
 *   node scripts/schema/generate-zod-schemas.mjs --check   # diff-only, no writes
 */

import { jsonSchemaToZod } from 'json-schema-to-zod';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { locate } from '../lib/package-roots.cjs';
import { expandSourceProvenanceVariants } from './expand-source-provenance-variants.mjs';
import { expandUnitTypeRequirements } from './expand-unit-type-requirements.mjs';
import { hoistInlineParseSchemas } from './hoist-inline-parse-schemas.mjs';
import {
  hoistUnionBranches,
  ONCE_DECLARATION,
} from './hoist-union-branches.js';
import { createClauseRefiner } from './refine-conditional-clauses.mjs';
import {
  routeSafeParseIssues,
  SAFE_PARSE_ISSUES_IMPORT,
} from './route-safe-parse-issues.mjs';
import { prepareSchemaDefinitions } from './schema-local-definitions.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../..');

const SCHEMA_DIR = join(REPO_ROOT, 'public', 'data', 'equipment', '_schema');
const OUTPUT_PATH = locate(
  REPO_ROOT,
  'packages/engine/src/types/contracts/generated',
);
const OUTPUT_DIR = join(REPO_ROOT, OUTPUT_PATH);

// PR-A1 ships only the weapon shape through to consumers; the other
// shapes still get generated so PR-A2 can wire them with a single edit
// to the contracts barrel.
const SHAPES = [
  {
    file: 'technology-advancements-schema.json',
    stem: 'technology-advancements',
    exportName: 'TechnologyAdvancementsContract',
  },
  {
    file: 'source-provenance-schema.json',
    stem: 'source-provenance',
    exportName: 'SourceProvenanceContract',
  },
  { file: 'weapon-schema.json', stem: 'weapon', exportName: 'WeaponContract' },
  { file: 'unit-schema.json', stem: 'unit', exportName: 'UnitContract' },
  {
    file: 'ammunition-schema.json',
    stem: 'ammunition',
    exportName: 'AmmunitionContract',
  },
  {
    file: 'electronics-schema.json',
    stem: 'electronics',
    exportName: 'ElectronicsContract',
  },
  {
    file: 'misc-equipment-schema.json',
    stem: 'misc-equipment',
    exportName: 'MiscEquipmentContract',
  },
  {
    file: 'physical-weapon-schema.json',
    stem: 'physical-weapon',
    exportName: 'PhysicalWeaponContract',
  },
  {
    file: 'name-mappings-schema.json',
    stem: 'name-mappings',
    exportName: 'NameMappingsContract',
  },
];

const HEADER = (
  sourceRel,
) => `// @generated — do not edit; run \`npm run schema:gen\` to regenerate.
// Source: ${sourceRel}
// Regeneration: \`node scripts/schema/generate-zod-schemas.mjs\` (see \`scripts/schema/generate-zod-schemas.mjs\`).
//
// PR-A1 ships only the weapon shape through round-trip tests + loader
// validation; PR-A2 wires the rest. The schema-bridge CI job verifies
// these files match the JSON Schema source via \`--check\` mode.
`;

function generateOne(shape) {
  const sourcePath = join(SCHEMA_DIR, shape.file);
  const sourceRel = `public/data/equipment/_schema/${shape.file}`;
  const prepared = prepareSchemaDefinitions(
    JSON.parse(readFileSync(sourcePath, 'utf-8')),
    SHAPES.filter((registered) => registered.file !== shape.file).map(
      (registered) =>
        JSON.parse(readFileSync(join(SCHEMA_DIR, registered.file), 'utf-8')),
    ),
  );
  const json = prepared.schema;
  // Unit versions share one schema fact across union branches and writers.
  // The schema default is read through unitSchemaVersionOf, never injected
  // into parsed records, so unversioned catalogs keep their on-disk shape.
  const version =
    shape.stem === 'unit' ? json.properties.schemaVersion : undefined;
  const versionDeclaration = version
    ? `export const CURRENT_UNIT_SCHEMA_VERSION = ${JSON.stringify(version.default)};
const unitVersionError = (issue: { input?: unknown }) =>
  'Invalid schemaVersion ' + JSON.stringify(issue.input) +
  '; expected MAJOR.MINOR.PATCH with supported major ' + CURRENT_UNIT_SCHEMA_VERSION.split('.')[0];
const UnitSchemaVersion = z.string({ error: unitVersionError })
  .regex(new RegExp(${JSON.stringify(version.pattern)}), { error: unitVersionError })
  .optional()
  .describe(${JSON.stringify(version.description)});
export const unitSchemaVersionOf = (unit: { readonly schemaVersion?: string }) =>
  unit.schemaVersion ?? CURRENT_UNIT_SCHEMA_VERSION;
`
    : '';
  // Use ESM module output and emit a named export plus an inferred type.
  const schema =
    shape.stem === 'unit'
      ? expandUnitTypeRequirements(json)
      : shape.stem === 'source-provenance'
        ? expandSourceProvenanceVariants(json)
        : json;
  // An object carrying a conjunction of conditional clauses renders them as one
  // superRefine, not as a chain of unions in the type (see refine-conditional-clauses).
  const refiner = createClauseRefiner((clause) =>
    jsonSchemaToZod(clause, { parserOverride }),
  );
  function parserOverride(candidate) {
    return version && JSON.stringify(candidate) === JSON.stringify(version)
      ? 'UnitSchemaVersion'
      : (refiner.override(candidate) ?? prepared.parserOverride(candidate));
  }
  let body = jsonSchemaToZod(schema, {
    module: 'esm',
    name: shape.exportName,
    type: true,
    parserOverride,
  });
  // A oneOf is rendered as a superRefine that rebuilds its branch schemas on
  // every validated value; build them once instead (see hoist-union-branches).
  const hoisted = hoistUnionBranches(body);
  body = hoisted.body;
  const refined = refiner.declarations();
  // The clause declarations call `once`; hoisted.declarations already declares it.
  const clauseDeclarations = refined
    ? (hoisted.declarations ? '' : ONCE_DECLARATION) + refined
    : '';
  if (
    prepared.declarations ||
    versionDeclaration ||
    hoisted.declarations ||
    clauseDeclarations
  )
    body = body.replace(
      /(import[^\n]+\n)/,
      (importLine) =>
        importLine +
        versionDeclaration +
        prepared.declarations +
        hoisted.declarations +
        clauseDeclarations +
        '\n',
    );
  // Inner parses collect issues without building an Error (see route-safe-parse-issues).
  const routed = routeSafeParseIssues(body);
  // The schemas those inner parses use are built once (see hoist-inline-parse-schemas).
  const inline = hoistInlineParseSchemas(routed.source);
  body = inline.source;
  if (inline.declarations.startsWith(ONCE_DECLARATION))
    body = body.replace(
      /(import[^\n]+\n)/,
      (importLine) => importLine + inline.declarations,
    );
  else if (inline.declarations)
    body = body.replace(
      ONCE_DECLARATION,
      () => ONCE_DECLARATION + inline.declarations,
    );
  if (routed.count)
    body = body.replace(
      /(import[^\n]+\n)/,
      (importLine) => importLine + SAFE_PARSE_ISSUES_IMPORT,
    );
  return HEADER(sourceRel) + '\n' + body;
}

function writeAll(targetDir) {
  mkdirSync(targetDir, { recursive: true });
  const written = [];
  for (const shape of SHAPES) {
    const out = generateOne(shape);
    const outPath = join(targetDir, `${shape.stem}.zod.ts`);
    writeFileSync(outPath, out, 'utf-8');
    written.push(outPath);
  }
  // Run oxfmt across the freshly written files so the on-disk output
  // matches `npm run format:check` and stays stable across re-runs.
  // Without this, write-mode and check-mode disagree (write produces
  // raw `json-schema-to-zod` output; check then hits a phantom drift
  // because committed files were formatted).
  formatFiles(written);
  return written;
}

function formatFiles(paths) {
  if (paths.length === 0) return;
  // Use the local oxfmt binary. On Windows the npm shim is `oxfmt.cmd`,
  // which `spawnSync` cannot launch directly without `shell: true`
  // (EINVAL on Node 20+). Pass the directory so oxfmt walks recursively.
  const isWin = process.platform === 'win32';
  const binName = isWin ? 'oxfmt.cmd' : 'oxfmt';
  const binPath = join(REPO_ROOT, 'node_modules', '.bin', binName);
  // All `paths` share the same parent directory by construction.
  const dir = dirname(paths[0]);
  const result = spawnSync(binPath, ['--write', dir], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.status !== 0) {
    console.error('schema-bridge: oxfmt failed; output may be unformatted.');
    process.exit(result.status ?? 1);
  }
}

function checkMode() {
  const tmp = join(tmpdir(), `schema-bridge-${process.pid}-${Date.now()}`);
  mkdirSync(tmp, { recursive: true });
  try {
    writeAll(tmp);
    let drift = 0;
    for (const shape of SHAPES) {
      const fileName = `${shape.stem}.zod.ts`;
      const expectedPath = join(OUTPUT_DIR, fileName);
      const actualPath = join(tmp, fileName);
      let expected = '';
      try {
        expected = readFileSync(expectedPath, 'utf-8');
      } catch {
        console.error(`MISSING committed file: ${OUTPUT_PATH}/${fileName}`);
        drift++;
        continue;
      }
      const actual = readFileSync(actualPath, 'utf-8');
      if (expected !== actual) {
        console.error(`DRIFT in ${OUTPUT_PATH}/${fileName}`);
        // Emit a tiny first-difference excerpt to help the CI log.
        const eLines = expected.split('\n');
        const aLines = actual.split('\n');
        const max = Math.min(eLines.length, aLines.length);
        for (let i = 0; i < max; i++) {
          if (eLines[i] !== aLines[i]) {
            console.error(`  line ${i + 1}:`);
            console.error(`    committed: ${eLines[i]}`);
            console.error(`    generated: ${aLines[i]}`);
            break;
          }
        }
        drift++;
      }
    }
    if (drift > 0) {
      console.error(
        `\nschema-bridge: ${drift} file(s) out of sync with JSON Schema source.\n` +
          'Run `npm run schema:gen` and commit the result.',
      );
      process.exit(1);
    }
    console.log('schema-bridge: generated Zod matches committed.');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function writeMode() {
  const written = writeAll(OUTPUT_DIR);
  console.log(`schema-bridge: wrote ${written.length} file(s):`);
  for (const p of written)
    console.log(`  ${p.replace(REPO_ROOT, '').replace(/\\/g, '/')}`);
}

const args = process.argv.slice(2);
if (args.includes('--check')) {
  checkMode();
} else {
  writeMode();
}

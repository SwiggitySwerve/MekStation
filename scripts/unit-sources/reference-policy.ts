/**
 * Generates the expectations for every pinned source without reading an oracle
 * or comparator. Port of reference_policy.py.
 *
 * @spec mtf-parity-validation: Reproducible loaded-entity references
 * The generated proposal needs Root approval; generating does not approve it.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { JsonValue } from '../unit-conversion/json';
import type { Sources } from './reference-policy-sources';

import { writeJson } from '../unit-conversion/json';
import { strip } from '../unit-conversion/python-values';
import { decodeUtf8 } from '../unit-conversion/source';
import {
  completeProfile,
  optionProfiles,
  techLevel,
  techTables,
} from './reference-policy-sources';
import { PinnedTree, VerifierDispatch } from './reference-policy-units';
import { buildInventory, sha256 } from './source-inventory';

const REPO = path.resolve(__dirname, '../..');
const CONVERSION = path.join(REPO, 'scripts/megameklab-conversion');
const PIN_NAMES = ['megamek', 'megameklab', 'mekhq', 'mm-data'] as const;

/** The unit folders of mm-data and the extension that each one loads. */
const SOURCE_EXTENSIONS = new Map(
  [
    'meks',
    'vehicles',
    'fighters',
    'smallcraft',
    'dropships',
    'convfighter',
    'jumpships',
    'warship',
    'spacestation',
    'battlearmor',
    'infantry',
    'protomeks',
  ].map((folder) => [folder, folder === 'meks' ? '.mtf' : '.blk']),
);

type Pins = Record<(typeof PIN_NAMES)[number], string>;

export function goalPins(design: string): Pins {
  const match =
    /MegaMek `([a-f0-9]{40})`, MegaMekLab\s+`([a-f0-9]{40})`, MekHQ\s+`([a-f0-9]{40})` and mm-data\s+`([a-f0-9]{40})`/.exec(
      design,
    );
  if (!match) throw new Error('Independent goal pins are undocumented');
  const [, megamek = '', megameklab = '', mekhq = '', mmData = ''] = match;
  return { megamek, megameklab, mekhq, 'mm-data': mmData };
}

type InvocationSettings = {
  readonly crew: { readonly state: string };
  readonly network: { readonly attachedGame: boolean };
  readonly bvOverrides: Readonly<Record<string, boolean>>;
  readonly battleValueMode: string;
};

/** Declarations cite the invocation documentation; they are no crew instrumentation. */
export function invocationSettings(
  readme: string,
  exporter: string,
): InvocationSettings {
  const crew = /its (default loaded crew\/state) and no attached game/.exec(
    readme,
  );
  const mutations =
    /There is no (campaign damage), (custom game-option injection) or (editor-state mutation)/.exec(
      readme,
    );
  const mode = /Map.of\("mode", "([^"]+)"/.exec(exporter);
  if (!crew || !mutations || !mode)
    throw new Error('Independent invocation settings are undocumented');
  const overrides: Record<string, boolean> = {};
  for (const part of (mode[1] ?? '').split(',')) {
    const [key, value, ...rest] = part.split('=');
    if (!key || value === undefined || rest.length > 0)
      throw new Error(`Invalid battle value mode: ${mode[1]}`);
    overrides[key] = value === 'true';
  }
  for (const name of mutations.slice(1)) overrides[name] = false;
  return {
    crew: { state: crew[1] ?? '' },
    network: { attachedGame: false },
    bvOverrides: overrides,
    battleValueMode: mode[1] ?? '',
  };
}

function readText(file: string): string {
  return decodeUtf8(readFileSync(file), true).replace(/\r\n?/g, '\n');
}

function readRecord<T>(file: string): T {
  return JSON.parse(readText(file)) as T;
}

interface Checkout {
  readonly repository: string;
  readonly pin: string;
  readonly actualHead: string;
  readonly path: string;
}

function generate(runtimeRoot: string, configReceipt: string) {
  const design = readText(
    path.join(
      REPO,
      'openspec/changes/establish-all-unit-data-parity/design.md',
    ),
  );
  const pins = goalPins(design);
  const checkouts = readRecord<Checkout[]>(
    path.join(runtimeRoot, 'build-inputs/checkout-manifest.json'),
  );
  const repos = new Map(checkouts.map((entry) => [entry.repository, entry]));
  const checkout = (name: 'megamek' | 'megameklab' | 'mm-data') => {
    const entry = repos.get(name);
    if (!entry || entry.pin !== pins[name] || entry.actualHead !== pins[name])
      throw new Error(`Runtime build inputs differ from goal pin: ${name}`);
    return entry;
  };
  checkout('megameklab');
  const native = new PinnedTree(checkout('megamek').path, pins.megamek);
  const data = new PinnedTree(checkout('mm-data').path, pins['mm-data']);
  const inventory = buildInventory(data.repo, data.pin, {
    repository: 'https://github.com/MegaMek/mm-data',
  });
  const records = new Map(
    inventory.entries.map((entry) => [
      entry.path.replace(/^data\/mekfiles\//, ''),
      entry,
    ]),
  );
  const dispatch = new VerifierDispatch(native);
  const sources: Sources = Object.fromEntries(
    [
      'verifier/TestEntityOption.java',
      'verifier/TestXMLOption.java',
      'loaders/MtfFile.java',
      'loaders/BLKFile.java',
      'TechConstants.java',
      'verifier/Ceil.java',
      'verifier/EntityVerifier.java',
    ].map((key) => [key, native.source(path.posix.basename(key, '.java'))]),
  );
  const receiptBytes = readFileSync(configReceipt);
  const receipt = readRecord<{ path: string; sha256: string }>(configReceipt);
  const xmlBytes = readFileSync(receipt.path);
  const pinnedXml = Buffer.from(
    data.read('data/mekfiles/UnitVerifierOptions.xml'),
  );
  const unixXml = Buffer.from(
    xmlBytes.toString('latin1').replaceAll('\r\n', '\n'),
    'latin1',
  );
  if (sha256(xmlBytes) !== receipt.sha256 || !unixXml.equals(pinnedXml))
    throw new Error(
      'Consumed XML does not match recorded bytes and pinned text',
    );
  const { profiles, citations } = optionProfiles(
    sources,
    decodeUtf8(xmlBytes, true),
  );
  const tables = techTables(sources);
  const exporterPath = path.join(
    CONVERSION,
    'java-reference/VehicleAeroReferenceExporter.java',
  );
  const exporterBytes = readFileSync(exporterPath);
  const settings = invocationSettings(
    readText(path.join(runtimeRoot, 'README.md')),
    decodeUtf8(exporterBytes, true),
  );
  const toolchains = readRecord<{ extractedRoot: string }[]>(
    path.join(runtimeRoot, 'build-inputs/toolchain-downloads.json'),
  );
  const jdk = toolchains[0]?.extractedRoot;
  if (!jdk) throw new Error('No toolchain is recorded');
  const javaExecutable = path.join(jdk, 'bin/java.exe');
  const javaVersion = strip(
    execFileSync(javaExecutable, ['--version'])
      .toString('utf8')
      .replaceAll('\r\n', '\n'),
  );
  const fileHash = (file: string) => sha256(readFileSync(file));
  const reference = path.dirname(exporterPath);
  const runtimeSources = {
    pythonExporterSha256: path.join(CONVERSION, 'java_reference_exporter.py'),
    constructionSourceSha256: path.join(
      reference,
      'ConstructionReference.java',
    ),
    constructionTermsSha256: path.join(
      CONVERSION,
      'java_construction_terms.py',
    ),
    bvGeneratorSha256: path.join(CONVERSION, 'java_bv_terms.py'),
    bvStagesSha256: path.join(reference, 'bv-stages.json'),
    runtimeClasspathSha256: path.join(
      runtimeRoot,
      'build-inputs/runtime-classpath.txt',
    ),
    toolchainManifestSha256: path.join(
      runtimeRoot,
      'build-inputs/toolchain-downloads.json',
    ),
    javaExecutableSha256: javaExecutable,
  };
  const runtime = {
    megamekCommit: pins.megamek,
    megameklabCommit: pins.megameklab,
    mmDataCommit: pins['mm-data'],
    javaVersion,
    dependencyManifestSha256: fileHash(
      path.join(runtimeRoot, 'pinned-results/runtime-dependencies.json'),
    ),
    compiledRuntimeManifestSha256: fileHash(
      path.join(runtimeRoot, 'pinned-results/compiled-runtime-files.json'),
    ),
    exporterSha256: sha256(exporterBytes),
    verifierConfigSha256: receipt.sha256,
    ...Object.fromEntries(
      Object.entries(runtimeSources).map(([key, file]) => [
        key,
        fileHash(file),
      ]),
    ),
  };

  const verifierSettings = new Map<string, JsonValue>();
  const units = new Map<string, JsonValue>();
  const unspecified: Record<string, string>[] = [];
  for (const [file, content] of data.sortedUnits()) {
    if (path.posix.extname(file) !== SOURCE_EXTENSIONS.get(file.split('/')[0]))
      continue;
    const origin = records.get(file);
    if (!origin || sha256(content) !== origin.sha256)
      throw new Error(
        `Archive bytes differ from immutable inventory blob: ${file}`,
      );
    const text = decodeUtf8(content, true).replace(/^\uFEFF/, '');
    const profile = dispatch.profile(file, text);
    const expected = new Map<string, JsonValue>(
      completeProfile(sources, profiles, profile),
    );
    expected.set('gameYear', dispatch.gameYear);
    expected.set('ammoTechLevel', techLevel(file, text, tables));
    if (profile === null || !profiles.has(profile))
      unspecified.push({
        path: file,
        setting: 'profile',
        reason: 'Unrecognized native verifier dispatch',
      });
    for (const [key, value] of expected)
      if (value === null)
        unspecified.push({
          path: file,
          setting: key,
          reason: 'No independently recognized source rule',
        });
    verifierSettings.set(file, expected);
    units.set(file, {
      sha256: origin.sha256,
      blob: origin.blob,
      profile,
      technologySource: file.endsWith('.mtf')
        ? 'loaders/MtfFile.java:setTechLevel'
        : 'loaders/BLKFile.java:setTechLevel',
    });
  }

  const policy = { version: 1, runtime, ...settings, verifierSettings };
  const generatorInputs = [
    ...[
      'reference-policy.ts',
      'reference-policy-sources.ts',
      'reference-policy-units.ts',
    ].map((name) => path.join(__dirname, name)),
    exporterPath,
    path.join(
      REPO,
      'openspec/changes/establish-all-unit-data-parity/design.md',
    ),
  ];
  const pinned =
    'design.md D1; runtime-reference/build-inputs/checkout-manifest.json:';
  const evidence = {
    status: 'proposal-not-approved',
    goalPins: pins,
    nonConsumedGoalContext: ['mekhq'],
    sourceCount: units.size,
    unspecified,
    units,
    settingCitations: new Map<string, JsonValue>([
      ...citations,
      ['gameYear', 'verifier/TestEntity.java:private gameYear initializer'],
      [
        'ammoTechLevel',
        'source TechBase/Rules Level or type/year -> pinned loader setTechLevel -> TechConstants.java',
      ],
    ]),
    nativeSourceSha256: native.reads,
    pinnedXmlSha256: sha256(pinnedXml),
    consumedXmlSha256: sha256(xmlBytes),
    configReceiptSha256: sha256(receiptBytes),
    invocationCitations: {
      'crew/network/mutations':
        'runtime-reference/README.md: Executed source-load scenarios',
      battleValueMode: 'VehicleAeroReferenceExporter.java:battleValue',
    },
    runtimeCitations: {
      ...runtimeSources,
      megamekCommit: `${pinned}megamek`,
      megameklabCommit: `${pinned}megameklab`,
      mmDataCommit: `${pinned}mm-data`,
      javaVersion:
        'toolchain-downloads.json[0].extractedRoot/bin/java.exe --version; LF/outer-trim capture',
      dependencyManifestSha256:
        'runtime-reference/pinned-results/runtime-dependencies.json exact bytes',
      compiledRuntimeManifestSha256:
        'runtime-reference/pinned-results/compiled-runtime-files.json exact bytes',
      exporterSha256:
        'scripts/megameklab-conversion/java-reference/VehicleAeroReferenceExporter.java exact bytes',
      verifierConfigSha256:
        'independent accepted verifier-config.json receipt; exact consumed XML bytes; pinned text checked',
    },
    generatorInputsSha256: Object.fromEntries(
      generatorInputs.map((file) => [
        path.relative(REPO, file),
        fileHash(file),
      ]),
    ),
  };
  return { policy, evidence };
}

/** Writes both files and formats them; exits 1 when a setting stays unspecified. */
export function main(args: readonly string[]): number {
  const { values } = parseArgs({
    args: [...args],
    options: {
      'runtime-root': { type: 'string' },
      'config-receipt': { type: 'string' },
      out: { type: 'string' },
    },
  });
  const runtimeRoot = values['runtime-root'];
  const configReceipt = values['config-receipt'];
  const { out } = values;
  if (!runtimeRoot || !configReceipt || !out)
    throw new Error('--runtime-root, --config-receipt and --out are required');
  const { policy, evidence } = generate(runtimeRoot, configReceipt);
  mkdirSync(out, { recursive: true });
  const documents = [
    ['expected-reference-policy.json', policy],
    ['derivation.json', evidence],
  ] as const;
  const files = documents.map(([name, document]) => {
    const file = path.resolve(out, name);
    writeFileSync(
      file,
      `${writeJson(document, { indent: 2, sortKeys: true })}\n`,
    );
    return file;
  });
  execFileSync(
    process.execPath,
    [path.join(REPO, 'node_modules/oxfmt/bin/oxfmt'), '--write', ...files],
    { cwd: REPO, stdio: 'inherit' },
  );
  console.log(
    writeJson({
      sources: evidence.sourceCount,
      unspecified: evidence.unspecified.length,
      hashes: Object.fromEntries(
        files.map((file) => [path.basename(file), sha256(readFileSync(file))]),
      ),
    }),
  );
  return evidence.unspecified.length > 0 ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

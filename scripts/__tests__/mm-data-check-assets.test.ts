import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const projectRoot = path.resolve(__dirname, '..', '..');
const checkScript = path.join(
  projectRoot,
  'scripts',
  'mm-data',
  'check-assets.mjs',
);
const temporaryRoots: string[] = [];

const config = {
  version: 'v0.3.1',
  repository: 'MegaMek/mm-data',
  basePath: 'data/images/recordsheets',
  cdnBase: 'https://cdn.jsdelivr.net/gh',
  rawBase: 'https://raw.githubusercontent.com',
  directories: ['templates_us'],
  patterns: {
    templates_us: [
      'mek_biped_default.svg',
      'smallcraft_{aerodyne,spheroid}_default.svg',
    ],
  },
};

const allTemplates = [
  'templates_us/mek_biped_default.svg',
  'templates_us/smallcraft_aerodyne_default.svg',
  'templates_us/smallcraft_spheroid_default.svg',
];

function createFixture(
  presentFiles: string[],
  { stampVersion = 'v0.3.1', configText = JSON.stringify(config) } = {},
): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-data-check-assets-'));
  temporaryRoots.push(root);
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'config', 'mm-data-assets.json'),
    configText,
  );
  const sheets = path.join(root, 'public', 'record-sheets');
  fs.mkdirSync(path.join(sheets, 'templates_us'), { recursive: true });
  // The stamp an install from before the config grew still carries.
  fs.writeFileSync(
    path.join(sheets, 'mm-data-version.json'),
    JSON.stringify({ version: stampVersion, assetCount: 1 }),
  );
  for (const file of presentFiles) {
    fs.writeFileSync(path.join(sheets, file), '<svg/>');
  }
  return root;
}

function runCheck(root: string) {
  const result = spawnSync(process.execPath, [checkScript], {
    cwd: root,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('scripts/mm-data/check-assets.mjs', () => {
  it('names required files that are missing even when the version stamp matches', () => {
    const result = runCheck(
      createFixture(['templates_us/mek_biped_default.svg']),
    );

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('✓ mm-data assets present');
    expect(result.stderr).toContain(
      '2 of 3 required mm-data assets are missing',
    );
    expect(result.stderr).toContain(
      'templates_us/smallcraft_aerodyne_default.svg',
    );
    expect(result.stderr).toContain(
      'templates_us/smallcraft_spheroid_default.svg',
    );
    expect(result.stderr).toContain('npm run fetch:assets');
  });

  it('reports present when every required file exists', () => {
    const result = runCheck(createFixture(allTemplates));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      '✓ mm-data assets present (v0.3.1, 3 files)',
    );
    expect(result.stderr).toBe('');
  });

  it('warns when the stamp names a different mm-data version than the config', () => {
    const result = runCheck(
      createFixture(allTemplates, { stampVersion: 'v0.3.0' }),
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      '✓ mm-data assets present (v0.3.1, 3 files)',
    );
    expect(result.stderr).toContain(
      'Version mismatch between config and manifest',
    );
    expect(result.stderr).toContain(
      'Config expects v0.3.1, manifest has v0.3.0',
    );
  });

  // npm runs postinstall through cmd.exe on Windows, where `|| true` is not a
  // command, so a throw here would fail `npm ci` (scripts/AGENTS.md: the check
  // must return success).
  it.each([
    ['malformed JSON', '{ "version": "v0.3.1", '],
    ['no patterns', JSON.stringify({ version: 'v0.3.1' })],
  ])('exits 0 with a warning when the config has %s', (_label, configText) => {
    const result = runCheck(createFixture(allTemplates, { configText }));

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('⚠ mm-data config could not be read');
    expect(result.stderr).toContain('Skipping asset check.');
  });
});

// Every request is answered here, so nothing is ever downloaded.
function runFetch(root: string) {
  const stub = path.join(root, 'stub-fetch.mjs');
  fs.writeFileSync(
    stub,
    "globalThis.fetch = async () => new Response('<svg>new</svg>');\n",
  );
  return spawnSync(
    process.execPath,
    [
      '--import',
      pathToFileURL(require.resolve('tsx')).href,
      '--import',
      pathToFileURL(stub).href,
      path.join(projectRoot, 'scripts', 'mm-data', 'fetch-assets.ts'),
    ],
    { cwd: root, encoding: 'utf8' },
  );
}

describe('scripts/mm-data/fetch-assets.ts', () => {
  it.each([
    ['another version', 'v0.3.0', '<svg>new</svg>'],
    ['the wanted version', 'v0.3.1', '<svg/>'],
  ])(
    'with files stamped as %s leaves the right content behind',
    (_label, stampVersion, expected) => {
      const root = createFixture(allTemplates, { stampVersion });

      const result = runFetch(root);

      expect(result.status).toBe(0);
      const sheets = path.join(root, 'public', 'record-sheets');
      for (const file of allTemplates) {
        expect(fs.readFileSync(path.join(sheets, file), 'utf8')).toBe(expected);
      }
      expect(
        JSON.parse(
          fs.readFileSync(path.join(sheets, 'mm-data-version.json'), 'utf8'),
        ),
      ).toMatchObject({ version: 'v0.3.1' });
    },
  );
});

describe('scripts/mm-data/asset-list.mjs', () => {
  it('expands range and list patterns into the required paths', () => {
    const moduleUrl = pathToFileURL(
      path.join(projectRoot, 'scripts', 'mm-data', 'asset-list.mjs'),
    ).href;
    const config = { patterns: { biped_pips: ['Armor_Head_{1-2}_{A,B}.svg'] } };
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { getExpectedAssets } from ${JSON.stringify(moduleUrl)};` +
          `console.log(JSON.stringify(getExpectedAssets(${JSON.stringify(config)})));`,
      ],
      { encoding: 'utf8' },
    );
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual([
      'biped_pips/Armor_Head_1_A.svg',
      'biped_pips/Armor_Head_1_B.svg',
      'biped_pips/Armor_Head_2_A.svg',
      'biped_pips/Armor_Head_2_B.svg',
    ]);
  });
});

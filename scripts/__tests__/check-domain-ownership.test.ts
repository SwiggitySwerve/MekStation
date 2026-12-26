import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { makeTempFolder } from '../../packages/engine/src/test-utils/tempFolders';
import { srcPath } from '../lib/package-roots.cjs';
import {
  auditDomainOwnership,
  IMPORT_BOUNDARY_RULES,
  type IImportBoundaryRule,
  RULES,
  SINGLE_OWNER_DEFINITION_RULES,
} from '../qc/check-domain-ownership';
import { GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS } from '../qc/gameplay-view-boundary.exceptions';
import { stripComments } from '../qc/source-scanner';

const repoRoot = path.resolve(__dirname, '../..');
/** The import rules with no named exceptions, for planted trees. */
const NO_EXCEPTIONS = IMPORT_BOUNDARY_RULES.map((rule) => ({
  ...rule,
  exceptions: [],
}));
const audit = (root: string) =>
  auditDomainOwnership({ root, importBoundaryRules: NO_EXCEPTIONS });
// The planted files stay out of the store that real runs share. Each test has
// its own: an audit reads and writes all of its store, however small the tree.
let storeRoot: string;
let stores = 0;
beforeAll(() => {
  storeRoot = makeTempFolder('ownership-store-');
});
beforeEach(() => {
  process.env.MEKSTATION_PARSE_STORE = path.join(storeRoot, String(stores++));
});
const checkerPath = path.join(repoRoot, 'scripts/qc/check-domain-ownership.ts');
/** Runs the checker the way the npm script does (tsx). */
const runCli = (args: string[], cwd?: string) =>
  spawnSync(process.execPath, ['--import', 'tsx', checkerPath, ...args], {
    cwd,
    encoding: 'utf8',
  });

/** One planted line per rule, at a path outside that rule's allowlist. */
const PLANTED: Record<string, { file: string; line: string }> = {
  'seat-writes-through-cas': {
    file: 'packages/server/src/lib/multiplayer/server/ServerMatchHostLobbyIntents.ts',
    line: 'await ctx.store.updateMatchMetaIf(id, { expectedRevision: 1 }, patch);',
  },
  'auto-release-rule-callers': {
    file: 'packages/server/src/lib/multiplayer/server/ServerMatchHost.ts',
    line: 'if (isAutoReleasableSpectatorSeat(seat, meta)) release(seat);',
  },
  'match-store-singleton': {
    file: 'src/pages/api/matches/index.ts',
    line: 'const store = new DurableMatchStore();',
  },
  'campaign-persistence-named-actions': {
    file: 'src/stores/campaign/useCampaignStore.actions.ts',
    line: "useCampaignPersistenceStore.setState({ saveState: 'saved' });",
  },
  'unit-library-writes': {
    file: 'src/components/customizer/tabs/useMultiUnitTabsController.dialogs.ts',
    // The hook-owned writer this rule retired.
    line: 'const result = await customUnitApiService.save(overwriteId, unitData);',
  },
  'retired-mtf-importer': {
    file: 'packages/engine/src/services/conversion/MTFParserService.ts',
    line: "export { MTFImportService } from './MTFImportService';",
  },
  'pause-frames-transport-only': {
    file: 'packages/engine/src/lib/events/replay/CombatVehicleBaselineSchemaPack.ts',
    line: "const kinds = ['MatchPaused'];",
  },
  'default-roller-seam': {
    file: 'packages/engine/src/engine/InteractiveSession.commands.ts',
    line: 'const roll = defaultD6Roller();',
  },
  'retired-construction-tech-base-validation': {
    file: 'src/stores/unit/useUnitTechBaseStore.ts',
    line: "import { getAvailableArmorTypes } from '@/utils/construction/techBaseValidation';",
  },
  'small-support-vehicle-threshold': {
    file: 'packages/engine/src/utils/construction/vehicle/supportWeight.ts',
    // The wrong-boundary copy this rule retired (the handler's determineSizeClass).
    line: 'const small = unit.tonnage <= 5;',
  },
  'vehicle-crew-formula': {
    file: 'packages/engine/src/unit-editor/vehicleCrewDerivation.ts',
    line: 'const crew = Math.ceil(state.tonnage / 15);',
  },
  'aerospace-weight-class-owner': {
    file: 'packages/engine/src/unit-editor/aerospaceState.ts',
    // The store copy this rule retired (Mek-like 19/39/69 bands with Assault).
    line: 'function getAerospaceWeightClass(tonnage: number): WeightClass {',
  },
  'vehicle-weight-class-owner': {
    file: 'packages/engine/src/unit-editor/vehicleState.ts',
    // The store copy this rule retired (≤19 Light / ≤39 Medium bands).
    line: 'function getVehicleWeightClass(tonnage: number): WeightClass {',
  },
  'vehicle-weight-class-bands': {
    file: 'packages/engine/src/unit-editor/vehicleState.ts',
    // A renamed copy of the owner's bands (review r1 probe P1).
    line: 'if (tonnage <= 39) return WeightClass.LIGHT;',
  },
};

function plant(files: Record<string, string>): string {
  const root = makeTempFolder('domain-ownership-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

describe('check-domain-ownership', () => {
  it('has a planted violation for every rule', () => {
    expect(Object.keys(PLANTED).sort()).toEqual(RULES.map((r) => r.id).sort());
  });

  it.each(Object.entries(PLANTED))(
    '%s fires on a planted violation',
    (id, p) => {
      const root = plant({ [p.file]: `export {};\n${p.line}\n` });
      const hits = audit(root);
      expect(hits).toEqual([
        expect.objectContaining({ rule: id, file: p.file, line: 2 }),
      ]);
    },
  );

  it.each(Object.entries(PLANTED))(
    '%s ignores comments and test files',
    (_id, p) => {
      const testFile = p.file.replace(/\.ts$/, '.test.ts');
      const root = plant({
        [p.file]: `// ${p.line}\n/*\n${p.line}\n*/\nexport const note = 1;\n`,
        [testFile]: `${p.line}\n`,
      });
      expect(audit(root)).toEqual([]);
    },
  );

  it.each([
    ['tonnage < 5', true],
    ['tonnage <= 5', true],
    ['tonnage > 5', true],
    ['tonnage >= 5', true],
    ['tonnage < 5.0', true],
    ['tonnage < 50', false],
    ['tonnage <= 5.5', false],
  ])('small-support-vehicle-threshold: `%s` fires = %s', (expr, fires) => {
    const file =
      'packages/engine/src/utils/construction/vehicle/supportWeight.ts';
    const root = plant({
      [file]: `export const small = (unit) => unit.${expr};\n`,
    });
    expect(audit(root).map((hit) => hit.rule)).toEqual(
      fires ? ['small-support-vehicle-threshold'] : [],
    );
  });

  // Review r1 probes: copies the name-only rule missed (P1 renamed, P3 arrow,
  // P4 under scripts/), plus per-mode support ceiling tables.
  it.each([
    [
      'renamed function',
      'packages/engine/src/unit-editor/vehicleState.ts',
      [
        'export function vehicleClassForTonnage(tonnage: number): string {',
        "  if (tonnage <= 39) return 'Light';",
        "  if (tonnage <= 59) return 'Medium';",
        "  if (tonnage <= 79) return 'Heavy';",
        "  return 'Assault';",
        '}',
      ],
      [
        'vehicle-weight-class-bands',
        'vehicle-weight-class-bands',
        'vehicle-weight-class-bands',
      ],
    ],
    [
      'arrow function',
      'packages/engine/src/unit-editor/vehicleState.ts',
      [
        "export const getVehicleWeightClass = (t: number) => t <= 39 ? 'Light' : t <= 59 ? 'Medium' : t <= 79 ? 'Heavy' : 'Assault';",
      ],
      ['vehicle-weight-class-owner', 'vehicle-weight-class-bands'],
    ],
    [
      'arrow alias without bands',
      'packages/engine/src/unit-editor/vehicleState.ts',
      ['export const getVehicleWeightClass = classify;'],
      ['vehicle-weight-class-owner'],
    ],
    [
      'copy under scripts/',
      'scripts/tools/vehicleClass.ts',
      [
        'export function getVehicleWeightClass(tons: number): string {',
        "  return tons <= 39 ? 'LIGHT' : tons <= 59 ? 'MEDIUM' : 'HEAVY';",
        '}',
      ],
      ['vehicle-weight-class-owner', 'vehicle-weight-class-bands'],
    ],
    [
      'band table',
      'src/services/units/vehicleBands.ts',
      ['const LIMITS = [[39, WeightClass.LIGHT]];'],
      ['vehicle-weight-class-bands'],
    ],
    [
      'one-line support ceiling map',
      'src/services/units/supportCeilings.ts',
      ['const CEILINGS = { Wheeled: 80, Tracked: 100, Hover: 50, VTOL: 30 };'],
      ['vehicle-weight-class-bands'],
    ],
    [
      'short tonnage name',
      'packages/engine/src/unit-editor/vehicleState.ts',
      ["const light = t <= 39 ? 'Light' : null;"],
      ['vehicle-weight-class-bands'],
    ],
    [
      'property and suffixed tonnage names',
      'packages/engine/src/unit-editor/vehicleState.ts',
      [
        "if (unit.tonnage <= 59) return 'Medium';",
        "if (maxTonnage <= 79) return 'Heavy';",
        'const light = weight <= 39;',
      ],
      [
        'vehicle-weight-class-bands',
        'vehicle-weight-class-bands',
        'vehicle-weight-class-bands',
      ],
    ],
  ])('vehicle bands: a %s is caught', (_name, file, lines, rules) => {
    const root = plant({ [file]: `${lines.join('\n')}\n` });
    expect(audit(root).map((hit) => hit.rule)).toEqual(rules);
  });

  // Review r3 S1/N1: formatted copies span lines, so they are matched over the
  // whole file (two or more ceilings inside one `{…}`) and reported on the line
  // where the table or switch body opens.
  it.each([
    [
      'formatted per-mode switch',
      [
        'export function supportCeiling(mode: GroundMotionType): number {',
        '  switch (mode) {',
        '    case GroundMotionType.HOVER:',
        '      return 50;',
        '    case GroundMotionType.TRACKED:',
        '      return 100;',
        '    default:',
        '      return 0;',
        '  }',
        '}',
      ],
      [3],
    ],
    [
      'multi-line string-keyed ceiling map',
      [
        'const CEILINGS = {',
        '  Wheeled: 80,',
        '  Tracked: 100,',
        '  Hover: 50,',
        '  VTOL: 30,',
        '};',
      ],
      [2],
    ],
    [
      'multi-line quoted-key ceiling map',
      [
        'export const CEILINGS: Record<string, number> = {',
        "  'Hover': 50,",
        '  "VTOL": 30,',
        '};',
      ],
      [2],
    ],
    [
      'formatted lowercase string switch',
      [
        'switch (mode.toLowerCase()) {',
        "  case 'hover':",
        '    return 50;',
        "  case 'vtol':",
        '    return 30;',
        '}',
      ],
      [2],
    ],
    [
      // Enum-keyed entries stay with the line pattern: one hit per entry, not
      // an extra hit on the opening line.
      'multi-line enum-keyed map',
      [
        'const CEILINGS = {',
        '  [GroundMotionType.HOVER]: 50,',
        '  [GroundMotionType.VTOL]: 30,',
        '};',
      ],
      [3, 4],
    ],
  ])('vehicle bands: a %s is caught', (_name, lines, hitLines) => {
    const file = 'src/services/units/supportCeilings.ts';
    const root = plant({ [file]: `export {};\n${lines.join('\n')}\n` });
    expect(audit(root).map((hit) => [hit.rule, hit.file, hit.line])).toEqual(
      hitLines.map((line) => ['vehicle-weight-class-bands', file, line]),
    );
  });

  it('vehicle bands: reports a multi-line match on its own line, after other hits', () => {
    const file = 'src/services/units/supportCeilings.ts';
    const root = plant({
      [file]: [
        "const light = (tonnage: number) => tonnage <= 39 ? 'Light' : null;",
        '',
        '/* a block',
        '   comment */',
        'const CEILINGS = {',
        '  Hover: 50,',
        '  VTOL: 30,',
        '};',
        '',
      ].join('\n'),
    });
    expect(audit(root).map((hit) => hit.line)).toEqual([1, 5]);
  });

  it('vehicle bands: sorts a multi-line match above a later line hit', () => {
    const file = 'src/services/units/supportCeilings.ts';
    const root = plant({
      [file]: [
        'const CEILINGS = {',
        '  Hover: 50,',
        '  VTOL: 30,',
        '};',
        "const light = (tonnage: number) => tonnage <= 39 ? 'Light' : null;",
        '',
      ].join('\n'),
    });
    expect(audit(root).map((hit) => hit.line)).toEqual([1, 5]);
  });

  // Review #3558 r1 S1: stripping a comment can join a match that the raw text
  // splits, so a comment between key and value must not hide it.
  it.each([
    [
      'trailing comments after each case',
      [
        'switch (mode) {',
        '  case GroundMotionType.HOVER: // hovercraft',
        '    return 50;',
        '  case GroundMotionType.VTOL: // rotor',
        '    return 30;',
        '}',
      ],
    ],
    [
      'a whole-line comment between case and return',
      [
        'switch (mode) {',
        '  case GroundMotionType.HOVER:',
        '    // hovercraft',
        '    return 50;',
        '  case GroundMotionType.VTOL:',
        '    return 30;',
        '}',
      ],
    ],
    [
      'a block comment between key and value',
      ['const CEILINGS = {', '  Hover: /* t */ 50,', '  Tracked: 100,', '};'],
    ],
  ])('vehicle bands: %s fires on the opening line', (_name, lines) => {
    const file = 'src/services/units/supportCeilings.ts';
    const root = plant({ [file]: `export {};\n${lines.join('\n')}\n` });
    expect(audit(root).map((hit) => [hit.rule, hit.line])).toEqual([
      ['vehicle-weight-class-bands', 2],
    ]);
  });

  it.each([
    [
      'one pair only in a map',
      ['const CEILINGS = {', '  Tracked: 100,', '  Naval: 300,', '};'],
    ],
    [
      'one pair only in a switch',
      [
        'switch (mode) {',
        '  case GroundMotionType.HOVER:',
        '    return 50;',
        '  case GroundMotionType.NAVAL:',
        '    return 300;',
        '}',
      ],
    ],
    [
      'pairs in two separate objects',
      ['const a = { Hover: 50 };', 'const b = {', '  Tracked: 100,', '};'],
    ],
    [
      'pairs in nested objects',
      [
        'const theme = {',
        '  a: { Hover: 50 },',
        '  b: { Tracked: 100 },',
        '};',
      ],
    ],
    [
      // getTankMaxTonnage (constructionConstants.ts) has the same numbers as a
      // different rule (TestTank maximum tonnage); review r3 N2.
      'the tank maximum tonnage switch',
      [
        'switch ((motionType ?? "").toLowerCase()) {',
        "  case 'wheeled':",
        "  case 'wige':",
        '    return superHeavy ? 160 : 80;',
        "  case 'hover':",
        '    return superHeavy ? 100 : 50;',
        "  case 'vtol':",
        '    return superHeavy ? 60 : 30;',
        "  case 'hydrofoil':",
        '    return 100;',
        '  default:',
        '    return superHeavy ? 200 : 100;',
        '}',
      ],
    ],
    [
      'mode names inside longer keys',
      ['const delays = {', '  onHover: 50,', '  maxVTOL: 30,', '};'],
    ],
    [
      'Mek and style near-misses',
      [
        'const style = {',
        '  fontWeight: 79,',
        '  opacity: 50,',
        '  heavy: profile.tonnage >= 60,',
        '};',
      ],
    ],
    [
      'ceilings only in comments',
      [
        'const CEILINGS = {',
        '  // Hover: 50,',
        '  /* Tracked: 100, */',
        '};',
        '/*',
        'switch (mode) {',
        '  case GroundMotionType.HOVER:',
        '    return 50;',
        '  case GroundMotionType.VTOL:',
        '    return 30;',
        '}',
        '*/',
      ],
    ],
  ])('vehicle bands: %s does not fire', (_name, lines) => {
    const root = plant({ 'src/stores/other.ts': `${lines.join('\n')}\n` });
    expect(audit(root)).toEqual([]);
  });

  it('vehicle bands: a multi-line ceiling map in a test file does not fire', () => {
    const root = plant({
      'src/services/units/supportCeilings.test.ts':
        'const CEILINGS = {\n  Hover: 50,\n  VTOL: 30,\n};\n',
    });
    expect(audit(root)).toEqual([]);
  });

  // One case per mode, so each ceiling literal in the pattern is pinned alone
  // (review r2 F2: VTOL 30 -> 31 and Tracked 100 -> 101 survived one shared line).
  // Line 5 puts the other mode key first, pinning the key-before-ceiling branch
  // (review r3 S2, mutant M9).
  it.each([
    ['HOVER', 50],
    ['VTOL', 30],
    ['WHEELED', 80],
    ['WIGE', 80],
    ['TRACKED', 100],
  ])(
    'vehicle bands: the %s support ceiling %d is caught alone',
    (mode, ceiling) => {
      const root = plant({
        'src/services/units/supportCeilings.ts': [
          `  [GroundMotionType.${mode}]: ${ceiling},`,
          `  [GroundMotionType.${mode}]: ${ceiling + 1},`,
          `  ${mode}: ${ceiling}, NAVAL: 300,`,
          `  ${mode}: ${ceiling + 1}, NAVAL: 300,`,
          `  NAVAL: 300, ${mode}: ${ceiling},`,
          `  NAVAL: 300, ${mode}: ${ceiling + 1},`,
          '',
        ].join('\n'),
      });
      expect(audit(root).map((hit) => [hit.rule, hit.line])).toEqual([
        ['vehicle-weight-class-bands', 1],
        ['vehicle-weight-class-bands', 3],
        ['vehicle-weight-class-bands', 5],
      ]);
    },
  );

  it.each([
    'if (heat >= 39) return 10;',
    'isSuperheavy: tonnage > 100,',
    'const light = tonnage <= 35;',
    'const small = tonnage < 50;',
    'const pixels = [39, 40];',
    'const tonnage39 = 1;',
    // Review r2 F1 false positives: no tonnage-like name, or no motion map.
    'if (line.length > 79) warn();',
    'const pass = score >= 59;',
    'if (seconds > 59) minutes++;',
    'if (pct < 79) return;',
    'const badge = count > 59 && show;',
    'if (z >= 79) {}',
    'if (fontWeight <= 39) return;',
    'if (buttons > 59) return;',
    'if (elapsed < 60) return;',
    // Mek band edges (5 t steps), e.g. initiativeModifiers' heavy-or-larger gate.
    'if (profile?.tonnage !== undefined) return profile.tonnage >= 60;',
    'if (tonnage < 40) return WeightClass.LIGHT;',
    'Hover: 50, // ms',
    'VTOL: 30, // cruise kph',
    'Tracked: 100,',
    'const progress = { Tracked: 100 };',
  ])('vehicle bands: `%s` does not fire', (line) => {
    const root = plant({ 'src/stores/other.ts': `${line}\n` });
    expect(audit(root)).toEqual([]);
  });

  it.each(
    RULES.filter((r) => r.allow.length > 0).map((r) => [r.id, r.allow[0]]),
  )('%s accepts its owner file', (id, owner) => {
    const root = plant({ [owner]: `${PLANTED[id].line}\n` });
    expect(audit(root)).toEqual([]);
  });

  // One repo scan builds a TypeScript program once src/lib/battle exists
  // (20-30 s under load), so it runs once and gets more than the 30 s default.
  it('reports zero violations on the repository', () => {
    expect(auditDomainOwnership({ root: repoRoot })).toEqual([]);
  }, 120_000);

  it('exits 0 on a clean tree whose named exceptions all match', () => {
    const files: Record<string, string> = {};
    for (const group of GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS) {
      for (const [file, targets] of Object.entries(group.imports)) {
        for (const target of targets) {
          files[file] =
            `${files[file] ?? ''}import '@/${srcPath(target).slice(4)}';\n`;
        }
      }
    }
    const cli = runCli(['--root', plant(files)]);
    expect(cli.stderr).toBe('');
    expect(cli.status).toBe(0);
    expect(cli.stdout).toMatch(/^domain ownership: \d+ rules, 0 violations/);
  });

  it.each(['.mts', '.cts'])('scans %s files', (ext) => {
    const p = PLANTED['match-store-singleton'];
    const file = p.file.replace(/\.ts$/, ext);
    const root = plant({ [file]: `export {};\n${p.line}\n` });
    expect(audit(root)).toEqual([
      expect.objectContaining({ rule: 'match-store-singleton', file, line: 2 }),
    ]);
  });

  it('exits 1 and names the rule on a planted tree', () => {
    const p = PLANTED['match-store-singleton'];
    const root = plant({ [p.file]: `${p.line}\n` });
    const cli = runCli(['--root', root]);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain('[match-store-singleton]');
  });
});

describe('unit-library-writes', () => {
  const OWNER = 'src/components/customizer/tabs/unitLibrarySave.ts';
  const OUTSIDE =
    'src/components/customizer/dialogs/useVersionHistoryDialog.ts';

  it.each([
    ['await customUnitApiService.save(id, data);', true],
    ['await customUnitApiService.create(data, chassis, variant);', true],
    ['await customUnitApiService.revert(unitId, version);', true],
    ['await customUnitApiService.save (id, data);', true],
    ['await customUnitApiService?.save(id, data);', true],
    ['await customUnitApiService?.create(data, chassis, variant);', true],
    ['await customUnitApiService?.revert(unitId, version);', true],
    ['await customUnitApiService?.importUnit(data, strategy);', false],
    ['await customUnitApiService.importUnit(data, strategy);', false],
    ['await customUnitApiService.getVersionHistory(unitId);', false],
    ['await customUnitApiService.saveDraft(id, data);', false],
    ['await otherService.save(id, data);', false],
  ])('`%s` outside the owner fires = %s', (line, fires) => {
    const root = plant({ [OUTSIDE]: `export {};\n${line}\n` });
    expect(audit(root).map((hit) => hit.rule)).toEqual(
      fires ? ['unit-library-writes'] : [],
    );
  });

  // Review a9-4 S1: oxfmt wraps a long chain after the receiver, so the rule
  // matches the whole file and reports the receiver's line.
  it.each([
    ['void customUnitApiService\n  .save(id, data)\n  .then(done);', 3],
    ['void customUnitApiService\n  ?.save(id, data)\n  .then(done);', 3],
    ['await customUnitApiService\n  .create(data, chassis, variant);', 3],
    ['await customUnitApiService\n  ?.revert(unitId, version);', 3],
    ['await customUnitApiService \n  ?.\n  save (id, data);', 3],
    ['const a = 1;\n\nvoid customUnitApiService\n  .save(id, data);', 5],
    // Review #3558 r1 S1: a comment between the parts must not hide the call.
    ['void customUnitApiService // note\n  .save(id, data);', 3],
    ['void customUnitApiService /* x */.save(id, data);', 3],
  ])('the wrapped chain `%s` fires on line %d', (source, line) => {
    const root = plant({ [OUTSIDE]: `export {};\nconst b = 2;\n${source}\n` });
    expect(audit(root)).toEqual([
      expect.objectContaining({
        rule: 'unit-library-writes',
        file: OUTSIDE,
        line,
      }),
    ]);
  });

  it.each([
    'void otherService\n  .save(id, data)\n  .then(done);',
    'void customUnitApiService\n  .saveDraft(id, data);',
    'void customUnitApiService\n  .list()\n  .then(save);',
    '/* void customUnitApiService\n  .save(id, data); */',
  ])('the wrapped `%s` does not fire', (source) => {
    const root = plant({
      [OUTSIDE]: `export {};\n${source}\n`,
      'src/components/customizer/dialogs/useVersionHistoryDialog.test.ts':
        'void customUnitApiService\n  .save(id, data);\n',
    });
    expect(audit(root)).toEqual([]);
  });

  it('accepts save, create and revert in the owner file', () => {
    const root = plant({
      [OWNER]: [
        'await customUnitApiService.save(id, data);',
        'await customUnitApiService.create(data, chassis, variant);',
        'await customUnitApiService.revert(unitId, version);',
        'await customUnitApiService?.save(id, data);',
        'await customUnitApiService?.create(data, chassis, variant);',
        'await customUnitApiService?.revert(unitId, version);',
        'void customUnitApiService',
        '  .save(id, data)',
        '  .then(done);',
        '',
      ].join('\n'),
    });
    expect(audit(root)).toEqual([]);
  });
});

describe('gameplay-view-model-boundary', () => {
  const view = 'src/components/gameplay/Board/BoardView.tsx';
  const RULE = IMPORT_BOUNDARY_RULES[0];
  const boundaryHits = (
    files: Record<string, string>,
    exceptions: IImportBoundaryRule['exceptions'] = [],
  ) =>
    auditDomainOwnership({
      root: plant(files),
      importBoundaryRules: [{ ...RULE, exceptions }],
    }).filter((v) => v.rule === 'gameplay-view-model-boundary');

  it.each([
    [
      "import { GameEngine } from '@/engine/GameEngine';",
      'src/engine/GameEngine',
    ],
    [
      "import type { IWeapon } from '../../../simulation/ai/types';",
      'src/simulation/ai/types',
    ],
    [
      "import { isPhaseActivationEligible } from '@/utils/gameplay/gameSessionActivation';",
      'src/utils/gameplay/gameSessionActivation',
    ],
    [
      "type S = import('@/engine/InteractiveSession').InteractiveSession;",
      'src/engine/InteractiveSession',
    ],
    [
      "const { finalize } = await import('@/lib/combat/combatResolution');",
      'src/lib/combat/combatResolution',
    ],
    ["import { x } from '@/engine';", 'src/engine'],
    ["const e = require('@/engine/GameEngine');", 'src/engine/GameEngine'],
    ["import '@/simulation/runner';", 'src/simulation/runner'],
    [
      "export { GameEngine } from '@/engine/GameEngine';",
      'src/engine/GameEngine',
    ],
    [
      "export * from '@/utils/gameplay/gameState';",
      'src/utils/gameplay/gameState',
    ],
    ['const m = await import(`@/engine/GameEngine`);', 'src/engine/GameEngine'],
    [
      "import engine = require('@/engine/GameEngine');",
      'src/engine/GameEngine',
    ],
    [
      "import { reduce } from '@/utils/gameplay/gameState/apply';",
      'src/utils/gameplay/gameState/apply',
    ],
    ["import { acar } from '@/lib/combat/acar.ts';", 'src/lib/combat/acar.ts'],
    [
      "import { e } from '@/utils/gameplay/gameEvents/index';",
      'src/utils/gameplay/gameEvents/index',
    ],
    [
      "import { GameEngine } from '@/stores/../engine/GameEngine';",
      'src/engine/GameEngine',
    ],
  ])('rejects %s', (line, target) => {
    expect(boundaryHits({ [view]: `export {};\n${line}\n` })).toEqual([
      expect.objectContaining({
        file: view,
        line: 2,
        why: expect.stringContaining(`imports ${target}.`),
      }),
    ]);
  });

  it.each([
    ["import {\n  GameEngine,\n} from '@/engine/GameEngine';\n", 3],
    ["const m = await import(\n  '@/engine/GameEngine'\n);\n", 2],
    ["const m = require(\n  '@/engine/GameEngine',\n);\n", 2],
    ['const m = await import(\n  `@/engine/GameEngine`,\n);\n', 2],
  ])(
    'reports multi-line specifiers on the specifier line: %s',
    (source, line) => {
      expect(boundaryHits({ [view]: source })).toEqual([
        expect.objectContaining({ line }),
      ]);
    },
  );

  it.each(['BoardView.mts', 'BoardView.cts'])('checks %s views', (name) => {
    const file = `src/components/gameplay/Board/${name}`;
    const source =
      "import type { InteractiveSession } from '@/engine/InteractiveSession';\nexport type S = InteractiveSession;\n";
    expect(boundaryHits({ [file]: source })).toEqual([
      expect.objectContaining({
        file,
        line: 1,
        why: expect.stringContaining('imports src/engine/InteractiveSession.'),
      }),
    ]);
  });

  it('accepts view-model, store, projection and package imports', () => {
    const source = [
      "import React from 'react';",
      "import type { IGameSession } from '@/types/gameplay';",
      "import { useGameplayStore } from '@/stores/useGameplayStore';",
      "import { projectX } from '@/utils/gameplay/tacticalMapProjection';",
      "import { hexDistance } from '@/utils/gameplay/hexMath';",
      "import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';",
      "import { Sibling } from './Sibling';",
    ].join('\n');
    expect(boundaryHits({ [view]: source })).toEqual([]);
  });

  it.each([
    '@/utils/gameplay/gameStateProjection',
    '@/utils/gameplay/gameEventsLog',
    '@/lib/combat/outcome/combatOutcomeReader',
    '@/lib/combat/acarDisplay',
    '@/lib/combat/acar.display',
    '@/engineering/notes',
    '@/simulationDisplay',
  ])('matches forbidden roots exactly, so %s is allowed', (specifier) => {
    const source = `import { x } from '${specifier}';\n`;
    expect(boundaryHits({ [view]: source })).toEqual([]);
  });

  it('ignores comments, test files and files outside the gameplay views', () => {
    const line = "import { GameEngine } from '@/engine/GameEngine';";
    expect(
      boundaryHits({
        [view]: `// ${line}\nexport {};\n`,
        'src/components/gameplay/Board/BoardView.test.tsx': `${line}\n`,
        'src/components/gameplay/__tests__/helpers.ts': `${line}\n`,
        'src/components/multiplayer/Surface.tsx': `${line}\n`,
      }),
    ).toEqual([]);
  });

  it('does not read an apostrophe in JSX text as a string', () => {
    const source = [
      'export const Note = () => (',
      "  <p>Don&apos;t and don't worry</p>",
      ');',
      "// import { GameEngine } from '@/engine/GameEngine';",
      "/* const m = require('@/engine/GameEngine'); */",
      'export const label = `a ${"//"} b`;',
      '',
    ].join('\n');
    expect(boundaryHits({ [view]: source })).toEqual([]);
  });

  describe('named exceptions', () => {
    const file = 'src/components/gameplay/ConcedeButton.tsx';
    const exceptions = [
      {
        request: 'VM-T',
        why: 'test',
        imports: { [file]: ['src/engine/InteractiveSession'] },
      },
    ];
    const allowed =
      "import type { InteractiveSession } from '@/engine/InteractiveSession';\n";

    it('allow the named import only in its own file', () => {
      expect(boundaryHits({ [file]: allowed }, exceptions)).toEqual([]);
      expect(
        boundaryHits({ [file]: allowed, [view]: allowed }, exceptions),
      ).toEqual([expect.objectContaining({ file: view, line: 1 })]);
    });

    it('cover every import of that target in that file', () => {
      const twice = `${allowed}export {};\n${allowed}`;
      expect(boundaryHits({ [file]: twice }, exceptions)).toEqual([]);
    });

    it('still flag a different forbidden target in the excepted file', () => {
      const source = `${allowed}import { GameEngine } from '@/engine/GameEngine';\n`;
      expect(boundaryHits({ [file]: source }, exceptions)).toEqual([
        expect.objectContaining({
          file,
          line: 2,
          why: expect.stringContaining('imports src/engine/GameEngine.'),
        }),
      ]);
    });

    it('fail as stale when the file no longer imports the target', () => {
      const source = "import type { IGameSession } from '@/types/gameplay';\n";
      expect(boundaryHits({ [file]: source }, exceptions)).toEqual([
        expect.objectContaining({
          file,
          why: expect.stringMatching(
            /^stale exception \(VM-T\): .* no longer imports src\/engine\/InteractiveSession; remove/,
          ),
        }),
      ]);
    });

    it('fail as stale when the file does not exist', () => {
      expect(boundaryHits({ [view]: 'export {};\n' }, exceptions)).toEqual([
        expect.objectContaining({
          file,
          why: expect.stringContaining(`${file} does not exist`),
        }),
      ]);
    });

    it('fail as stale when the only import is commented out', () => {
      expect(boundaryHits({ [file]: `// ${allowed}` }, exceptions)).toEqual([
        expect.objectContaining({ why: expect.stringContaining('stale') }),
      ]);
    });
  });

  it('exits 1 and names the rule and target on a planted tree', () => {
    const root = plant({
      [view]: "import { GameEngine } from '@/engine/GameEngine';\n",
    });
    const cli = runCli(['--root', root]);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain(
      `${view}:1 [gameplay-view-model-boundary] imports src/engine/GameEngine.`,
    );
  });
});

describe('stripComments', () => {
  it('keeps line numbers, strings, template literals and JSX text', () => {
    const source = [
      "const a = '// not a comment'; // gone",
      'const b = `/* kept */ ${c /* gone */} kept`;',
      "const d = <p>Don't // kept</p>;",
      '/* gone',
      '   gone */ const e = /\\/\\/x/;',
    ].join('\n');
    expect(stripComments(source, 'f.tsx').split('\n')).toEqual([
      "const a = '// not a comment'; ",
      'const b = `/* kept */ ${c } kept`;',
      "const d = <p>Don't // kept</p>;",
      '',
      ' const e = /\\/\\/x/;',
    ]);
  });
});

describe('battle-facade-no-engine-leak', () => {
  const ENGINE = {
    'packages/engine/src/engine/InteractiveSession.ts':
      'export class InteractiveSession { getId(): string { return "s"; } }\n',
    'packages/engine/src/engine/types.ts':
      'export interface IAdaptedUnit { id: string; heat: number }\n',
    'src/engine/X.ts':
      'export const engineValue = 1;\nexport class EngineThing {}\n',
    'src/types/force.ts':
      'export interface IForce { id: string; units: string[] }\n',
    'src/types/unit.ts': 'export interface IAdaptedUnit { id: string }\n',
    'packages/engine/src/types/gameplay/GameSessionStateTypes.ts':
      'export interface IGameSession { id: string; turn: number }\n',
  };
  const facadeHits = (files: Record<string, string>) =>
    auditDomainOwnership({
      root: plant({ ...ENGINE, ...files }),
      importBoundaryRules: [],
    }).filter((v) => v.rule === 'battle-facade-no-engine-leak');
  const launch = 'src/lib/battle/launch.ts';
  const importSession =
    "import { InteractiveSession } from '@/engine/InteractiveSession';\n";

  it.each([
    [
      'returns InteractiveSession',
      `${importSession}export function launchBattle(): InteractiveSession { return new InteractiveSession(); }\n`,
      2,
      'exports launchBattle, whose type reaches InteractiveSession (packages/engine/src/engine/InteractiveSession.ts)',
    ],
    [
      'takes an IAdaptedUnit parameter',
      "import type { IAdaptedUnit } from '@/engine/types';\nexport function launchBattle(unit: IAdaptedUnit): string { return unit.id; }\n",
      2,
      'whose type reaches IAdaptedUnit (packages/engine/src/engine/types.ts)',
    ],
    [
      'takes IAdaptedUnit declared outside the forbidden roots',
      "import type { IAdaptedUnit } from '@/types/unit';\nexport const launchBattle = (units: readonly IAdaptedUnit[]): number => units.length;\n",
      2,
      'whose type reaches IAdaptedUnit (src/types/unit.ts)',
    ],
    [
      'star-re-exports an engine module',
      "export * from '@/engine/X';\n",
      1,
      're-exports src/engine/X',
    ],
    [
      'names an engine module in export … from',
      "export { engineValue } from '../../engine/X';\n",
      1,
      're-exports src/engine/X',
    ],
    [
      'leaks through a type alias',
      `${importSession}export type BattleHandle = InteractiveSession;\n`,
      2,
      'exports BattleHandle, whose type reaches InteractiveSession',
    ],
    [
      'leaks through Promise<…> and a union',
      `${importSession}type R = { ok: true; session: InteractiveSession } | { ok: false };\nexport declare function launchBattle(): Promise<R>;\n`,
      3,
      'exports launchBattle, whose type reaches InteractiveSession',
    ],
    [
      'leaks through an interface property',
      `${importSession}export interface IBattle { session: Promise<InteractiveSession | null> }\n`,
      2,
      'exports IBattle, whose type reaches InteractiveSession',
    ],
    [
      'leaks through a generic argument',
      `${importSession}export const sessions: Map<string, InteractiveSession> = new Map();\n`,
      2,
      'exports sessions, whose type reaches InteractiveSession',
    ],
    [
      're-exports an imported engine symbol',
      "import { EngineThing } from '@/engine/X';\nexport { EngineThing };\n",
      2,
      'exports EngineThing, whose type reaches EngineThing (src/engine/X.ts)',
    ],
    [
      'constrains a generic to an engine type',
      `${importSession}export function track<T extends InteractiveSession>(s: T): string {\n  return s.getId();\n}\n`,
      2,
      'exports track, whose type reaches InteractiveSession',
    ],
    [
      'extends an engine class',
      `${importSession}export class Battle extends InteractiveSession {}\n`,
      2,
      'exports Battle, whose type reaches InteractiveSession',
    ],
    [
      'default-exports an anonymous function returning an engine type',
      `${importSession}export default function (): InteractiveSession {\n  return new InteractiveSession();\n}\n`,
      2,
      'exports default, whose type reaches InteractiveSession',
    ],
    [
      'default-exports an anonymous class extending an engine class',
      `${importSession}export default class extends InteractiveSession {}\n`,
      2,
      'exports default, whose type reaches InteractiveSession',
    ],
    [
      'exports a conditional type naming an engine type',
      `${importSession}export type C<X> = X extends string ? InteractiveSession : never;\n`,
      2,
      'exports C, whose type reaches InteractiveSession',
    ],
    [
      'returns a local conditional type naming an engine type',
      `${importSession}type C<X> = X extends string ? InteractiveSession : never;\nexport declare function pick(): C<number>;\n`,
      3,
      'exports pick, whose type reaches InteractiveSession',
    ],
    [
      'exports a mapped type naming an engine type',
      `${importSession}export type M<T> = { [K in keyof T]: InteractiveSession };\n`,
      2,
      'exports M, whose type reaches InteractiveSession',
    ],
    [
      'exports an indexed access into a local engine-holding type',
      `${importSession}interface Box { session: InteractiveSession; id: string }\nexport type I<K extends keyof Box> = Box[K];\n`,
      3,
      'exports I, whose type reaches InteractiveSession',
    ],
    [
      'exports a type-only namespace naming an engine type',
      `${importSession}export namespace N {\n  export type T = InteractiveSession;\n}\n`,
      2,
      'exports N, whose type reaches InteractiveSession',
    ],
    [
      'augments a view-model module with an engine type',
      `${importSession}import type { IGameSession } from '@/types/gameplay/GameSessionStateTypes';\ndeclare module '@/types/gameplay/GameSessionStateTypes' {\n  interface IGameSession {\n    engineHandle?: InteractiveSession;\n  }\n}\nexport const VERSION = 1;\n`,
      3,
      "declares module '@/types/gameplay/GameSessionStateTypes'",
    ],
    [
      'augments the global scope with an engine type',
      `${importSession}declare global {\n  interface Window {\n    battleSession?: InteractiveSession;\n  }\n}\nexport const VERSION = 1;\n`,
      2,
      'declares global',
    ],
    [
      'augments a module even without an engine type',
      "import type { IForce } from '@/types/force';\ndeclare module '@/types/force' {\n  interface IForce {\n    note?: string;\n  }\n}\nexport const count = (f: IForce): number => f.units.length;\n",
      2,
      "declares module '@/types/force'",
    ],
    [
      'has a protected engine-typed property',
      `${importSession}export class Facade {\n  protected session: InteractiveSession | null = null;\n}\n`,
      2,
      'exports Facade, whose type reaches InteractiveSession',
    ],
    [
      'has a protected method returning an engine type',
      `${importSession}export class Facade {\n  protected open(): InteractiveSession {\n    return new InteractiveSession();\n  }\n}\n`,
      2,
      'exports Facade, whose type reaches InteractiveSession',
    ],
    [
      'has an overload signature returning an engine type',
      `${importSession}export function f(): InteractiveSession;\nexport function f(x: number): number;\nexport function f(x?: number): number | InteractiveSession {\n  return x ?? new InteractiveSession();\n}\n`,
      2,
      'exports f, whose type reaches InteractiveSession',
    ],
    [
      'has a protected static engine-typed member',
      `${importSession}export class Facade {\n  protected static current: InteractiveSession | null = null;\n}\n`,
      2,
      'exports Facade, whose type reaches InteractiveSession',
    ],
    [
      'has a constructor overload signature taking an engine type',
      `${importSession}export class Facade {\n  constructor(s: InteractiveSession);\n  constructor();\n  constructor(s?: InteractiveSession) {\n    void s;\n  }\n}\n`,
      2,
      'exports Facade, whose type reaches InteractiveSession',
    ],
    [
      'is a global script adding an engine type to Window',
      "interface Window {\n  battleSession?: import('@/engine/InteractiveSession').InteractiveSession;\n}\n",
      1,
      'facade files must be modules',
    ],
    [
      'is a global script declaring an engine-typed global',
      "declare var battleEngine: import('@/engine/InteractiveSession').InteractiveSession;\n",
      1,
      'facade files must be modules',
    ],
    [
      'turns off checking with @ts-nocheck',
      "// @ts-nocheck\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @ts-nocheck',
    ],
    [
      'hides an error with @ts-ignore',
      "// @ts-ignore\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @ts-ignore',
    ],
    [
      'hides an error with @ts-expect-error',
      "/* @ts-expect-error */\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @ts-expect-error',
    ],
    [
      'turns off checking with an upper-case @TS-NOCHECK',
      "// @TS-NOCHECK\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @TS-NOCHECK',
    ],
    [
      'hides an error with a suffixed @ts-ignorefoo',
      "// @ts-ignorefoo\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @ts-ignore',
    ],
    [
      'hides an error with a suffixed @ts-expect-error_x',
      "/* @ts-expect-error_x */\nimport { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      'contains @ts-expect-error',
    ],
    [
      'exports typeof an engine module',
      "export type M = typeof import('@/engine/X');\n",
      1,
      'exports M, whose type reaches src/engine/X.ts',
    ],
    [
      'does not type-check (misspelt engine import)',
      "import { InteractiveSession } from '@/engine/InteractiveSesion';\nexport function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n",
      1,
      "does not type-check (TS2307: Cannot find module '@/engine/InteractiveSesion'",
    ],
  ])('fails when the facade %s', (_name, source, line, why) => {
    expect(facadeHits({ [launch]: source })).toEqual([
      expect.objectContaining({
        file: launch,
        line,
        why: expect.stringContaining(why),
      }),
    ]);
  });

  it('fails at a facade re-export of a local leaking module', () => {
    const hits = facadeHits({
      [launch]: `${importSession}export const open = (): InteractiveSession => new InteractiveSession();\n`,
      'src/lib/battle/index.ts': "export * from './launch';\n",
    });
    expect(hits.map((h) => `${h.file}:${h.line}`).sort()).toEqual([
      'src/lib/battle/index.ts:1',
      `${launch}:2`,
    ]);
  });

  describe('pulling a global script in from outside the facade', () => {
    const globals = {
      'scripts/_probe/globals.ts':
        "interface Window {\n  probeSession?: import('@/engine/InteractiveSession').InteractiveSession;\n}\n",
      'node_modules/@types/probe/index.d.ts':
        "declare var probeEngine: import('../../../packages/engine/src/engine/InteractiveSession').InteractiveSession;\n",
    };
    it.each([
      [
        'a side-effect import',
        "import '../../../scripts/_probe/globals';\nexport const VERSION = 1;\n",
        1,
        "has a side-effect import of '../../../scripts/_probe/globals'",
      ],
      [
        'a /// <reference path> directive',
        '/// <reference path="../../../scripts/_probe/globals.ts" />\nexport const VERSION = 1;\n',
        1,
        'has a /// <reference path="../../../scripts/_probe/globals.ts" />',
      ],
      [
        'a /// <reference types> directive',
        '/// <reference types="probe" />\nexport const VERSION = 1;\n',
        1,
        'has a /// <reference types="probe" />',
      ],
    ])('fails on %s', (_name, source, line, why) => {
      expect(facadeHits({ ...globals, [launch]: source })).toEqual([
        expect.objectContaining({
          file: launch,
          line,
          why: expect.stringContaining(why),
        }),
      ]);
    });

    it('allows a /// <reference lib> directive', () => {
      const source =
        '/// <reference lib="es2020" />\nexport const VERSION = 1;\n';
      expect(facadeHits({ [launch]: source })).toEqual([]);
    });
  });

  it('names a leaked module by its repo path, not an absolute path', () => {
    const root = plant({
      ...ENGINE,
      [launch]: "export type M = typeof import('@/engine/X');\n",
    });
    const hits = auditDomainOwnership({ root, importBoundaryRules: [] });
    const why = hits.map((h) => h.why).join('\n');
    expect(why).toContain('whose type reaches src/engine/X.ts');
    expect(why).not.toContain(root.split(path.sep).join('/'));
    expect(why).not.toContain(root);
  });

  it.each([
    ['launch.d.ts', 'export declare function launchBattle(): Missing;\n'],
    ['launch.d.mts', 'export declare function launchBattle(): string;\n'],
    ['launch.js', 'export function launchBattle() {\n  return 1;\n}\n'],
    ['launch.jsx', 'export const Launch = () => null;\n'],
    ['launch.mjs', 'export const launchBattle = () => 1;\n'],
    ['launch.cjs', 'module.exports = { launchBattle: () => 1 };\n'],
  ])('rejects the facade file %s (not checkable TypeScript)', (name, src) => {
    const file = `src/lib/battle/${name}`;
    expect(facadeHits({ [file]: src })).toEqual([
      expect.objectContaining({
        file,
        line: 1,
        why: expect.stringContaining('must be TypeScript source'),
      }),
    ]);
  });

  it.each(['launch.mts', 'launch.cts'])('checks the facade file %s', (name) => {
    const file = `src/lib/battle/${name}`;
    const source = `${importSession}export function launchBattle(): InteractiveSession {\n  return new InteractiveSession();\n}\n`;
    expect(facadeHits({ [file]: source })).toEqual([
      expect.objectContaining({
        file,
        line: 2,
        why: expect.stringContaining(
          'exports launchBattle, whose type reaches InteractiveSession',
        ),
      }),
    ]);
  });

  it('passes an overload implementation that names an engine type', () => {
    const source = [
      importSession,
      'export function f(): string;',
      'export function f(x: number): number;',
      'export function f(x?: number): string | number | InteractiveSession {',
      "  return x ?? 's';",
      '}',
      'export class Facade {',
      '  open(): string;',
      '  open(x: number): number;',
      '  open(x?: number): string | number | InteractiveSession {',
      "    return x ?? 's';",
      '  }',
      '}',
      '',
    ].join('\n');
    expect(facadeHits({ [launch]: source })).toEqual([]);
  });

  it('passes a launch facade shaped like the Fable ruling', () => {
    const source = [
      importSession,
      "import type { IGameSession } from '@/types/gameplay/GameSessionStateTypes';",
      'export interface IBattleLaunchRequest {',
      '  readonly encounterId: string;',
      '  readonly unitIds: readonly string[];',
      '}',
      'export type BattleLaunchResult =',
      '  | { readonly ok: true; readonly session: IGameSession }',
      "  | { readonly ok: false; readonly reason: 'no-units' | 'invalid' };",
      'export async function launchBattle(',
      '  request: IBattleLaunchRequest,',
      '): Promise<BattleLaunchResult> {',
      "  if (request.unitIds.length === 0) return { ok: false, reason: 'no-units' };",
      '  const engine = new InteractiveSession();',
      '  return { ok: true, session: { id: engine.getId(), turn: 1 } };',
      '}',
      'export function finalizeCompletedBattle(session: IGameSession): string {',
      '  return session.id;',
      '}',
      '',
    ].join('\n');
    expect(facadeHits({ [launch]: source })).toEqual([]);
  });

  it('passes a clean facade that uses the engine internally', () => {
    const source = [
      importSession,
      "import type { IForce } from '@/types/force';",
      'type LaunchResult =',
      '  | { ok: true; sessionId: string }',
      "  | { ok: false; reason: 'no-units' };",
      'export async function launchBattle(force: IForce): Promise<LaunchResult> {',
      '  const session = new InteractiveSession();',
      "  if (force.units.length === 0) return { ok: false, reason: 'no-units' };",
      '  return { ok: true, sessionId: session.getId() };',
      '}',
      'class Internal { private session = new InteractiveSession(); count = 1; }',
      'export const internal = new Internal();',
      'export class Holder {',
      '  private session: InteractiveSession | null = null;',
      '  #other: InteractiveSession | null = null;',
      '  ready(): boolean {',
      '    const s: InteractiveSession | null = this.session ?? this.#other;',
      '    return s !== null;',
      '  }',
      '}',
      'export const make = (): string => {',
      '  const s: InteractiveSession = new InteractiveSession();',
      '  return s.getId();',
      '};',
      'export default function (): LaunchResult {',
      "  return { ok: false, reason: 'no-units' };",
      '}',
      '',
    ].join('\n');
    expect(facadeHits({ [launch]: source })).toEqual([]);
  });

  it('passes vacuously when src/lib/battle does not exist', () => {
    expect(facadeHits({})).toEqual([]);
  });
});

describe('SINGLE_OWNER_DEFINITION_RULES (construction ownership)', () => {
  const PLANTED_DEFINITIONS: Record<
    string,
    { file: string; def: string; call: string; symbol: string }
  > = {
    'construction-run-mp-owner': {
      file: 'src/hooks/useMovementCalculations.ts',
      def: 'export function calculateRunMP(walkMP: number): number { return Math.ceil(walkMP * 1.5); }',
      call: "import { calculateRunMP } from '@/utils/construction/movementCalculations';\nexport const r = calculateRunMP(4);",
      symbol: 'calculateRunMP',
    },
    'construction-walk-mp-owner': {
      file: 'src/hooks/useMovementCalculations.ts',
      def: 'export const calculateWalkMP = (rating: number, tonnage: number): number => Math.floor(rating / tonnage);',
      call: "import { calculateWalkMP } from '@/utils/construction/engineCalculations';\nexport const w = calculateWalkMP(200, 50);",
      symbol: 'calculateWalkMP',
    },
    'construction-gyro-weight-owner': {
      file: 'packages/engine/src/services/units/UnitFactoryService.calculations.ts',
      def: 'export function calculateGyroWeight(engineRating: number): number { return Math.ceil(engineRating / 100); }',
      call: "import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';\nexport const g = calculateGyroWeight(300, 'Standard Gyro' as never);",
      symbol: 'calculateGyroWeight',
    },
    'construction-armor-weight-owner': {
      file: 'packages/engine/src/services/construction/ValidationService.ts',
      def: 'export class V {\n  private calculateArmorWeight(points: number): number { return Math.ceil((points / 16) * 2) / 2; }\n}',
      call: "import { calculateArmorWeight } from '@/utils/construction/armorCalculations/weight';\nexport const a = calculateArmorWeight(160, 'Standard' as never);",
      symbol: 'calculateArmorWeight',
    },
    'construction-franken-structure-owner': {
      file: 'packages/engine/src/utils/construction/validate-bv-unit-derived.ts',
      def: 'function calcFrankenStructure(ton: number): number { return ton; }',
      call: "import { calculateFrankenStructurePoints } from './structureCalculations';\nexport { calculateFrankenStructurePoints };",
      symbol: 'calcFrankenStructure',
    },
  };

  it('has a planted definition for every construction ownership rule', () => {
    expect(Object.keys(PLANTED_DEFINITIONS).sort()).toEqual(
      SINGLE_OWNER_DEFINITION_RULES.map((r) => r.id).sort(),
    );
  });

  it.each(Object.entries(PLANTED_DEFINITIONS))(
    '%s fails when a second definition is planted',
    (id, p) => {
      const root = plant({ [p.file]: `export {};\n${p.def}\n` });
      const hits = audit(root);
      expect(hits).toEqual([
        expect.objectContaining({
          rule: id,
          file: p.file,
          why: expect.stringContaining(`defines ${p.symbol}.`),
        }),
      ]);
    },
  );

  it.each(Object.entries(PLANTED_DEFINITIONS))(
    '%s allows calls, imports, re-exports, comments and test files',
    (_id, p) => {
      const testFile = p.file.replace(/\.ts$/, '.test.ts');
      const root = plant({
        [p.file]: `// ${p.def.replace(/\n/g, ' ')}\n${p.call}\n`,
        [testFile]: `${p.def}\n`,
      });
      expect(audit(root)).toEqual([]);
    },
  );

  it.each(SINGLE_OWNER_DEFINITION_RULES.map((r) => [r.id, r.allow[0]]))(
    '%s accepts definitions inside its owner file',
    (id, owner) => {
      const root = plant({ [owner]: `${PLANTED_DEFINITIONS[id].def}\n` });
      expect(audit(root)).toEqual([]);
    },
  );

  it('catches multi-line class methods and object-literal copies while ignoring interface signatures', () => {
    const root = plant({
      'src/services/construction/Dup.ts': [
        'export interface ICalc { calculateArmorWeight(p: number): number; }',
        'export class Dup {',
        '  calculateArmorWeight(',
        '    points: number,',
        '  ): number {',
        '    return points / 16;',
        '  }',
        '}',
        'export const helpers = {',
        '  calculateRunMP: (walk: number) => Math.ceil(walk * 1.5),',
        '};',
      ].join('\n'),
    });
    const hits = audit(root);
    expect(hits).toEqual([
      expect.objectContaining({
        rule: 'construction-run-mp-owner',
        file: 'src/services/construction/Dup.ts',
        line: 10,
      }),
      expect.objectContaining({
        rule: 'construction-armor-weight-owner',
        file: 'src/services/construction/Dup.ts',
        line: 3,
      }),
    ]);
  });

  it('ignores bodiless declarations and aliases of the owner', () => {
    const root = plant({
      'src/types/movement.d.ts':
        'export declare function calculateWalkMP(rating: number, tonnage: number): number;\n',
      'src/hooks/useMoves.ts': [
        "import * as owner from '@/utils/construction/movementCalculations';",
        "import { calculateWalkMP as walk } from '@/utils/construction/engineCalculations';",
        'const calculateRunMP = owner.calculateRunMP;',
        'const calculateWalkMP = walk;',
        'export abstract class Base { abstract calculateArmorWeight(p: number): number; }',
        'export function calculateGyroWeight(r: number): number;',
        'export { calculateRunMP, calculateWalkMP };',
      ].join('\n'),
    });
    expect(audit(root)).toEqual([]);
  });

  it('flags a second calculateEngineRating under the walk-MP owner rule', () => {
    // The hook copy r3 folded: walk x tonnage with no primitive-cockpit rule.
    const file = 'src/hooks/useMovementCalculations.ts';
    const root = plant({
      [file]:
        'export {};\nexport function calculateEngineRating(walkMP: number, tonnage: number): number { return tonnage * walkMP; }\n',
    });
    expect(audit(root)).toEqual([
      expect.objectContaining({
        rule: 'construction-walk-mp-owner',
        file,
        line: 2,
        why: expect.stringContaining('defines calculateEngineRating.'),
      }),
    ]);
  });

  it.each(['src/hooks/movement.mock.ts', 'src/hooks/__mocks__/movement.ts'])(
    'treats %s as test support',
    (file) => {
      const root = plant({
        [file]:
          'export const helpers = { calculateRunMP: (walk: number) => walk };\n',
      });
      expect(audit(root)).toEqual([]);
    },
  );

  it('still flags an overload whose implementation has a body', () => {
    const root = plant({
      'src/hooks/useMoves.ts': [
        'export function calculateGyroWeight(r: number): number;',
        'export function calculateGyroWeight(r: number): number { return Math.ceil(r / 100); }',
      ].join('\n'),
    });
    expect(audit(root)).toEqual([
      expect.objectContaining({
        rule: 'construction-gyro-weight-owner',
        file: 'src/hooks/useMoves.ts',
        line: 2,
      }),
    ]);
  });
});

describe('retired-construction-tech-base-validation', () => {
  const file = 'src/stores/unit/useUnitTechBaseStore.ts';
  it.each([
    ["const m = require('@/utils/construction/techBaseValidation');", true],
    ["export * from '../utils/construction/techBaseValidation.ts';", true],
    ['export function getAvailableEngineTypes() { return []; }', true],
    ['export const getAvailableArmorTypes = () => [];', true],
    ['const types = picker.getAvailableEngineTypes();', false],
    ["throw new Error('moved from construction/techBaseValidation');", false],
  ])('`%s` fires = %s', (line, fires) => {
    const root = plant({ [file]: `export {};\n${line}\n` });
    expect(audit(root).map((hit) => hit.rule)).toEqual(
      fires ? ['retired-construction-tech-base-validation'] : [],
    );
  });
});

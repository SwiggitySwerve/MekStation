/** Census cells mechanically transcribed from main-39c28d025-combined/terms;
 * the full-corpus proof checks these expectations against the actual inputs. */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { isCompoundTechLevel } from '../../../packages/engine/src/utils/construction/unitTechnology';
import {
  readCheckedReferenceInput,
  readTrustedReferences,
} from '../unit-bv-provenance';
import { ADVANCED_YEAR_OWNER } from '../unit-construction-advanced-year-behavior';
import { buildQuantityReport } from '../unit-construction-quantities';
import {
  compareSettings,
  SETTING_SPECS,
  type ISettingsRow,
  type LocalSettingFn,
} from '../unit-construction-settings';
import {
  D3_ACCEPTANCE,
  resolveD3Acceptance,
  type ID3AmendmentRecord,
} from '../unit-construction-settings-acceptance';
import amendmentsJson from '../unit-construction-settings-acceptance-amendments.json';
import acceptance from '../unit-construction-settings-acceptance.json';

const identity = acceptance.reference;
const amendments = amendmentsJson as ID3AmendmentRecord;

describe('reference identity is bound to the bytes read by the trusted reader', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'd3-reference-'));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    jest.restoreAllMocks();
  });
  const publish = () => {
    const source = { path: 'meks/test.mtf', sha256: 'a'.repeat(64) };
    const row = {
      ...source,
      battleValue: { mode: 'test' },
      construction: { settings: OPTIONS },
    };
    const bytes = JSON.stringify(row) + '\n';
    const configuration = {
      version: 1,
      runtime: {
        megamekCommit: identity.megamekCommit,
        megameklabCommit: 'b'.repeat(40),
        mmDataCommit: 'c'.repeat(40),
        javaVersion: '21',
        dependencyManifestSha256: 'd'.repeat(64),
        compiledRuntimeManifestSha256: 'e'.repeat(64),
        exporterSha256: 'f'.repeat(64),
        verifierConfigSha256: identity.verifierConfigSha256,
      },
      crew: { state: 'default' },
      network: { attachedGame: false },
      bvOverrides: { ignoreC3: true },
    };
    const receipt = {
      ...configuration,
      referenceSha256: createHash('sha256').update(bytes).digest('hex'),
    };
    const file = path.join(root, 'reference.jsonl');
    const policy = path.join(root, 'policy.json');
    fs.writeFileSync(file, bytes);
    fs.writeFileSync(file + '.provenance.json', JSON.stringify(receipt));
    fs.writeFileSync(
      policy,
      JSON.stringify({
        ...configuration,
        battleValueMode: 'test',
        settings: [OPTIONS],
        units: { [source.path]: 0 },
      }),
    );
    return { file, policy, receipt, row };
  };
  test('preserves the legacy array return and opts into the verified identity', () => {
    const fixture = publish();
    expect(
      readTrustedReferences(fixture.file, fixture.policy, root, 'blocking'),
    ).toEqual([fixture.row]);
    expect(
      readCheckedReferenceInput(fixture.file, fixture.policy, root, 'blocking'),
    ).toEqual({
      referenceSha256: expect.any(String),
      rows: [fixture.row],
      identity: {
        megamekCommit: identity.megamekCommit,
        verifierConfigSha256: identity.verifierConfigSha256,
      },
    });
  });
  test.each(['wrong reference hash', 'missing config', 'missing sidecar'])(
    '%s supplies no identity in report-only mode',
    (cause) => {
      const fixture = publish();
      if (cause === 'missing sidecar')
        fs.unlinkSync(fixture.file + '.provenance.json');
      else {
        const receipt =
          cause === 'missing config'
            ? {
                ...fixture.receipt,
                runtime: {
                  ...fixture.receipt.runtime,
                  verifierConfigSha256: undefined,
                },
              }
            : { ...fixture.receipt, referenceSha256: '0'.repeat(64) };
        fs.writeFileSync(
          fixture.file + '.provenance.json',
          JSON.stringify(receipt),
        );
      }
      jest.spyOn(process.stderr, 'write').mockReturnValue(true);
      expect(
        readCheckedReferenceInput(
          fixture.file,
          fixture.policy,
          root,
          'report-only',
        ),
      ).toEqual({
        referenceSha256: expect.any(String),
        rows: [fixture.row],
        identity: undefined,
      });
    },
  );
});
const censusRows = (): ISettingsRow[] =>
  CENSUS.map((cell, index) => ({
    path: `${cell.family}/${index}.blk`,
    family: cell.family,
    verifierClass: cell.verifierClass,
    settings: { ...OPTIONS, ...cell.options },
    javaWeights: {},
    probe: {
      overweightTolerance:
        typeof cell.tolerance === 'number' ? cell.tolerance : 'no-check',
    },
  }));
const acceptedTriples = (report: ReturnType<typeof compareSettings>) =>
  report.cells.flatMap((cell) =>
    cell.results
      .filter((result) => result.status === 'accepted-inapplicable')
      .map(({ key }) => ({
        family: cell.family,
        verifierClass: cell.verifierClass,
        key,
      })),
  );

const HISTORICAL_ACCEPTANCE_SHA256 =
  '9bd6674a8cf52afaf4cf030991ec265ad32324f23ca49ba70e68725a31711d1e';
const AMENDED_YEAR_CELLS = [
  {
    family: 'aerospace',
    verifierClass: 'TestSmallCraft',
    key: 'gameYear',
  },
  {
    family: 'capital',
    verifierClass: 'TestAdvancedAerospace',
    key: 'gameYear',
  },
  {
    family: 'capital',
    verifierClass: 'TestSmallCraft',
    key: 'gameYear',
  },
] as const;

describe('D3 acceptance is limited to the reviewed cells and reference identity', () => {
  // TestEntity.java:1251,1612–1622 reads gameYear on the tech-level fast path.
  // TestSmallCraft.java:579 and TestAdvancedAerospace.java:680 reach it
  // without the ordinary intro-year check. The 2026-12-13 amendment revokes
  // only these three cells from D3 inapplicable exclusion while keeping the
  // historical 157-cell receipt intact.
  const yearConsumers = AMENDED_YEAR_CELLS.map(
    ({ family, verifierClass }) => `${family}/${verifierClass}`,
  );
  const effectiveAccepted = acceptance.cells.filter(
    ({ family, verifierClass, key }) =>
      key !== 'gameYear' ||
      !yearConsumers.includes(`${family}/${verifierClass}`),
  );
  const singleRowReport = (
    row: ISettingsRow,
    localSettings?: LocalSettingFn,
    referenceIdentity = identity,
  ) => {
    const source = { path: row.path, sha256: 'a'.repeat(64) };
    const ammoTechLevel = Number(row.settings.ammoTechLevel);
    if (!isCompoundTechLevel(ammoTechLevel))
      throw new Error('Census row has no compound tech level');
    const concreteFamily =
      row.verifierClass === 'TestAdvancedAerospace'
        ? 'Jumpship'
        : row.family === 'capital'
          ? 'Dropship'
          : 'SmallCraft';
    return buildQuantityReport(
      [
        {
          ...source,
          constructionQuantities: {
            values: {
              weightExact: 150,
              weightRounded: 150,
              weightDesign: 150,
              armorPoints: 100,
              criticalSlots: 10,
            },
            gaps: {},
            probes: {
              ammoTechLevel,
              overweightTolerance:
                typeof row.probe?.overweightTolerance === 'number'
                  ? row.probe.overweightTolerance
                  : 0,
            },
          },
        },
      ],
      [
        {
          ...source,
          concreteFamily,
          battleValue: {
            total: 1,
            aggregates: { defensiveValue: 1, offensiveValue: 0 },
          },
          construction: {
            verifierClass: `megamek.common.verifier.${row.verifierClass}`,
            settings: row.settings,
            verifierQuantities: {
              weightExact: { value: 150, unit: 't' },
              weightRounded: { value: 150, unit: 't' },
              weightDesign: { value: 150, unit: 't' },
              armorPoints: { value: 100, unit: 'points' },
              criticalSlots: { value: 10, unit: 'slots' },
            },
          },
        },
      ],
      [row.family],
      localSettings,
      [],
      referenceIdentity,
    );
  };

  test('preserves the original 157-cell historical receipt and enforces the 2026-12-13 amendment with zero drift', () => {
    const historicalBytes = fs.readFileSync(
      path.join(
        process.cwd(),
        'scripts/unit-parity/unit-construction-settings-acceptance.json',
      ),
    );
    expect(createHash('sha256').update(historicalBytes).digest('hex')).toBe(
      HISTORICAL_ACCEPTANCE_SHA256,
    );
    expect(acceptance.ruling.date).toBe('2026-11-09');
    expect(acceptance.cells).toHaveLength(157);
    expect(
      new Set(acceptance.cells.map((cell) => JSON.stringify(cell))).size,
    ).toBe(157);

    const derivationRaw = fs.readFileSync(
      path.join(process.cwd(), 'config/reference-policy/derivation.json'),
      'utf8',
    );
    const goalPinsMatch = /"goalPins"\s*:\s*\{[\s\S]*?\}/.exec(derivationRaw);
    expect(goalPinsMatch).not.toBeNull();
    const { goalPins } = JSON.parse(`{${goalPinsMatch![0]}}`) as {
      goalPins: Record<string, string>;
    };
    expect(amendments.baseAcceptance.sha256).toBe(HISTORICAL_ACCEPTANCE_SHA256);
    expect(amendments.baseAcceptance.cellCount).toBe(157);
    expect(amendments.reference.megamekCommit).toBe(goalPins.megamek);
    expect(amendments.reference.verifierConfigSha256).toBe(
      identity.verifierConfigSha256,
    );
    expect(amendments.amendments).toHaveLength(1);
    expect(amendments.amendments[0]).toMatchObject({
      date: '2026-12-13',
      decision:
        'Require all three year checks and preserve the original record',
      action: 'revoke-inapplicable-exclusion',
    });
    expect(
      amendments.amendments[0].cells.map(({ family, verifierClass, key }) => ({
        family,
        verifierClass,
        key,
      })),
    ).toEqual(AMENDED_YEAR_CELLS);
    expect(D3_ACCEPTANCE.historicalCellCount).toBe(157);
    expect(D3_ACCEPTANCE.effectiveCellCount).toBe(154);
    expect(D3_ACCEPTANCE.amendedCellCount).toBe(3);

    const result = compareSettings(censusRows(), undefined, identity);
    expect(acceptedTriples(result)).toEqual(effectiveAccepted);
    expect(result.drift).toEqual([]);
    // The native spacecraft probes are equipment-free. Ordinary intro-year
    // observations still need the equipment registry this test omits.
    for (const cell of result.cells) {
      for (const item of cell.results) {
        if (
          ['gameYear', 'showIncorrectIntroYear', 'getIntroYearMargin'].includes(
            item.key,
          ) &&
          item.status !== 'accepted-inapplicable'
        ) {
          if (
            item.key === 'gameYear' &&
            yearConsumers.includes(`${cell.family}/${cell.verifierClass}`)
          ) {
            expect(item).toMatchObject({
              status: 'matched',
              owner: ADVANCED_YEAR_OWNER,
              java: -1,
              ours: -1,
            });
          } else {
            expect(item.status).toBe('missing-local');
          }
        }
      }
    }
    // Infantry gameYear and spacecraft intro-year options stay accepted-inapplicable.
    for (const [family, verifierClass, key] of [
      ['infantry', 'TestInfantry', 'gameYear'],
      ['aerospace', 'TestSmallCraft', 'showIncorrectIntroYear'],
      ['aerospace', 'TestSmallCraft', 'getIntroYearMargin'],
      ['capital', 'TestSmallCraft', 'showIncorrectIntroYear'],
      ['capital', 'TestSmallCraft', 'getIntroYearMargin'],
      ['capital', 'TestAdvancedAerospace', 'showIncorrectIntroYear'],
      ['capital', 'TestAdvancedAerospace', 'getIntroYearMargin'],
    ] as const) {
      const item = result.cells
        .find((c) => c.family === family && c.verifierClass === verifierClass)!
        .results.find((r) => r.key === key)!;
      expect(item.status).toBe('accepted-inapplicable');
    }
    expect(result.counts).toEqual({
      matched: 27,
      different: 4,
      'missing-local': 68,
      'inapplicable-candidate': 0,
      'accepted-inapplicable': 154,
    });
    const groundSvArmor = result.cells
      .find(
        (c) =>
          c.family === 'vehicles' && c.verifierClass === 'TestSupportVehicle',
      )!
      .results.find((r) => r.key === 'getWeightCeilingArmor')!;
    expect(groundSvArmor).toMatchObject({
      status: 'matched',
      java: 'HALF_TON',
      ours: 'HALF_TON',
    });
    const fwsArmor = result.cells
      .find(
        (c) =>
          c.family === 'aerospace' && c.verifierClass === 'TestSupportVehicle',
      )!
      .results.find((r) => r.key === 'getWeightCeilingArmor')!;
    expect(fwsArmor).toMatchObject({
      status: 'missing-local',
      java: 'HALF_TON',
      ours: null,
      owner: null,
      reason: expect.stringMatching(/^blocked:/),
    });
    const mechGyro = result.cells
      .find((c) => c.family === 'battlemechs' && c.verifierClass === 'TestMek')!
      .results.find((r) => r.key === 'getWeightCeilingGyro')!;
    expect(mechGyro).toMatchObject({
      status: 'missing-local',
      java: 'HALF_TON',
      ours: null,
      owner: null,
    });
    expect(result.errors).toContain(
      'settings-missing-local: aerospace/TestSupportVehicle getWeightCeilingArmor',
    );
    expect(result.errors).toContain(
      'settings-missing-local: battlemechs/TestMek getWeightCeilingGyro',
    );
    expect(result.inapplicableCandidates).toEqual([]);
    expect(
      result.errors.filter((error) =>
        error.startsWith('settings-inapplicable-candidate:'),
      ),
    ).toEqual([]);
    const before = compareSettings(censusRows());
    expect(before.drift).toEqual([]);
    expect(before.errors.length - result.errors.length).toBe(154);
    for (const [index, cell] of result.cells.entries()) {
      for (const [offset, item] of cell.results.entries()) {
        const old = before.cells[index].results[offset];
        expect(item).toEqual(
          old.status === 'inapplicable-candidate'
            ? { ...old, status: 'accepted-inapplicable' }
            : old,
        );
      }
    }
    expect(result.perRow).toEqual(before.perRow);
  });

  test.each(AMENDED_YEAR_CELLS)(
    'amended mandatory check $family/$verifierClass $key fails closed when missing',
    ({ family, verifierClass, key }) => {
      const targetRow = censusRows().find(
        (row) => row.family === family && row.verifierClass === verifierClass,
      )!;
      const missingLocal: LocalSettingFn = (name, ctx) =>
        name === key &&
        ctx.family === family &&
        ctx.verifierClass === verifierClass
          ? { gap: 'simulated missing spacecraft gameYear owner' }
          : { value: ctx.javaOptions[name], owner: 'test owner' };

      const result = compareSettings([targetRow], missingLocal, identity);
      const item = result.cells[0].results.find((entry) => entry.key === key)!;
      expect(item).toMatchObject({
        status: 'missing-local',
        java: -1,
        ours: null,
        owner: null,
        reason: 'simulated missing spacecraft gameYear owner',
      });
      expect(result.errors).toContain(
        `settings-missing-local: ${family}/${verifierClass} ${key}`,
      );
      expect(acceptedTriples(result)).not.toContainEqual({
        family,
        verifierClass,
        key,
      });

      const report = singleRowReport(targetRow, missingLocal, identity);
      expect(report.ok).toBe(false);
      expect(report.errors).toContain(
        `settings-missing-local: ${family}/${verifierClass} ${key}`,
      );
    },
  );

  test.each(AMENDED_YEAR_CELLS)(
    'amended mandatory check $family/$verifierClass $key fails closed when wrong',
    ({ family, verifierClass, key }) => {
      const targetRow = censusRows().find(
        (row) => row.family === family && row.verifierClass === verifierClass,
      )!;
      const wrongLocal: LocalSettingFn = (name, ctx) =>
        name === key &&
        ctx.family === family &&
        ctx.verifierClass === verifierClass
          ? { value: 3050, owner: 'wrong gameYear owner' }
          : { value: ctx.javaOptions[name], owner: 'test owner' };

      const localMismatch = compareSettings([targetRow], wrongLocal, identity);
      const localItem = localMismatch.cells[0].results.find(
        (entry) => entry.key === key,
      )!;
      expect(localItem).toMatchObject({
        status: 'different',
        java: -1,
        ours: 3050,
        owner: 'wrong gameYear owner',
      });
      expect(localMismatch.errors).toContain(
        `settings-different: ${family}/${verifierClass} ${key}`,
      );
      expect(acceptedTriples(localMismatch)).not.toContainEqual({
        family,
        verifierClass,
        key,
      });

      const report = singleRowReport(targetRow, wrongLocal, identity);
      expect(report.ok).toBe(false);
      expect(report.errors).toContain(
        `settings-different: ${family}/${verifierClass} ${key}`,
      );

      const javaMismatch = compareSettings(
        [{ ...targetRow, settings: { ...targetRow.settings, gameYear: 3050 } }],
        undefined,
        identity,
      );
      const javaItem = javaMismatch.cells[0].results.find(
        (entry) => entry.key === key,
      )!;
      expect(javaItem).toMatchObject({
        status: 'different',
        java: 3050,
        ours: -1,
        owner: ADVANCED_YEAR_OWNER,
      });
      expect(javaMismatch.errors).toContain(
        `settings-different: ${family}/${verifierClass} ${key}`,
      );
    },
  );

  test.each(AMENDED_YEAR_CELLS)(
    'amended mandatory check $family/$verifierClass $key fails closed when classified as inapplicable (missing consumer or gated off)',
    ({ family, verifierClass, key }) => {
      const targetRow = censusRows().find(
        (row) => row.family === family && row.verifierClass === verifierClass,
      )!;
      const spec = SETTING_SPECS.find((item) => item.key === key)!;
      const previousConsumer = spec.consumers[verifierClass];
      const previousGate = spec.gatedOff;

      delete spec.consumers[verifierClass];
      try {
        const result = compareSettings([targetRow], undefined, identity);
        const item = result.cells[0].results.find(
          (entry) => entry.key === key,
        )!;
        expect(item.status).toBe('inapplicable-candidate');
        expect(acceptedTriples(result)).not.toContainEqual({
          family,
          verifierClass,
          key,
        });
        expect(result.inapplicableCandidates).toContainEqual(
          expect.objectContaining({ family, verifierClass, key }),
        );
        expect(result.errors).toContain(
          `settings-inapplicable-candidate: ${family}/${verifierClass} ${key}`,
        );
        expect(result.drift).toContain(
          `amended-mandatory-inapplicable-drift: ${family}/${verifierClass} ${key}`,
        );

        const report = singleRowReport(targetRow, undefined, identity);
        expect(report.ok).toBe(false);
        expect(report.drift).toContain(
          `amended-mandatory-inapplicable-drift: ${family}/${verifierClass} ${key}`,
        );
        expect(report.errors).toContain(
          `settings-inapplicable-candidate: ${family}/${verifierClass} ${key}`,
        );
      } finally {
        spec.consumers[verifierClass] = previousConsumer;
      }

      spec.gatedOff = {
        by: 'skip',
        when: (value) => value === false,
        evidence: 'simulated gate suppressing gameYear',
      };
      try {
        const gated = compareSettings([targetRow], undefined, identity);
        const gatedItem = gated.cells[0].results.find(
          (entry) => entry.key === key,
        )!;
        expect(gatedItem.status).toBe('inapplicable-candidate');
        expect(acceptedTriples(gated)).not.toContainEqual({
          family,
          verifierClass,
          key,
        });
        expect(gated.errors).toContain(
          `settings-inapplicable-candidate: ${family}/${verifierClass} ${key}`,
        );
        expect(gated.drift).toContain(
          `amended-mandatory-inapplicable-drift: ${family}/${verifierClass} ${key}`,
        );
      } finally {
        if (previousGate === undefined) delete spec.gatedOff;
        else spec.gatedOff = previousGate;
      }
    },
  );

  test('unapproved changes to infantry gameYear or spacecraft intro-year consumers still report drift', () => {
    const gameYearSpec = SETTING_SPECS.find((item) => item.key === 'gameYear')!;
    const introSpec = SETTING_SPECS.find(
      (item) => item.key === 'showIncorrectIntroYear',
    )!;
    const marginSpec = SETTING_SPECS.find(
      (item) => item.key === 'getIntroYearMargin',
    )!;
    const prevInfantry = gameYearSpec.consumers.TestInfantry;
    const prevSmallCraftIntro = introSpec.consumers.TestSmallCraft;
    const prevAdvMargin = marginSpec.consumers.TestAdvancedAerospace;
    gameYearSpec.consumers.TestInfantry = 'unapproved TestInfantry gameYear';
    introSpec.consumers.TestSmallCraft = 'unapproved TestSmallCraft introYear';
    marginSpec.consumers.TestAdvancedAerospace =
      'unapproved TestAdvancedAerospace margin';
    try {
      const result = compareSettings(
        censusRows(),
        (name, ctx) => ({
          value: ctx.javaOptions[name],
          owner: 'future owner',
        }),
        identity,
      );
      expect(result.drift).toEqual([
        'accepted-inapplicable-consumer-drift: aerospace/TestSmallCraft showIncorrectIntroYear',
        'accepted-inapplicable-consumer-drift: capital/TestAdvancedAerospace getIntroYearMargin',
        'accepted-inapplicable-consumer-drift: capital/TestSmallCraft showIncorrectIntroYear',
        'accepted-inapplicable-consumer-drift: infantry/TestInfantry gameYear',
      ]);
      expect(acceptedTriples(result)).not.toContainEqual({
        family: 'infantry',
        verifierClass: 'TestInfantry',
        key: 'gameYear',
      });
    } finally {
      if (prevInfantry === undefined)
        delete gameYearSpec.consumers.TestInfantry;
      else gameYearSpec.consumers.TestInfantry = prevInfantry;
      if (prevSmallCraftIntro === undefined)
        delete introSpec.consumers.TestSmallCraft;
      else introSpec.consumers.TestSmallCraft = prevSmallCraftIntro;
      if (prevAdvMargin === undefined)
        delete marginSpec.consumers.TestAdvancedAerospace;
      else marginSpec.consumers.TestAdvancedAerospace = prevAdvMargin;
    }
  });

  test('resolveD3Acceptance fails closed on tampered base receipt, reference mismatch, waivers, unknown cells, or duplicates', () => {
    expect(() =>
      resolveD3Acceptance(acceptance, '0'.repeat(64), amendments),
    ).toThrow(/sha256/i);

    expect(() =>
      resolveD3Acceptance(
        { ...acceptance, cells: acceptance.cells.slice(0, 156) },
        HISTORICAL_ACCEPTANCE_SHA256,
        amendments,
      ),
    ).toThrow(/157/);

    expect(() =>
      resolveD3Acceptance(acceptance, HISTORICAL_ACCEPTANCE_SHA256, {
        ...amendments,
        reference: { ...amendments.reference, megamekCommit: '0'.repeat(40) },
      }),
    ).toThrow(/reference/i);

    expect(() =>
      resolveD3Acceptance(acceptance, HISTORICAL_ACCEPTANCE_SHA256, {
        ...amendments,
        reference: {
          ...amendments.reference,
          verifierConfigSha256: '0'.repeat(64),
        },
      }),
    ).toThrow(/reference/i);

    expect(() =>
      resolveD3Acceptance(acceptance, HISTORICAL_ACCEPTANCE_SHA256, {
        ...amendments,
        amendments: [
          {
            ...amendments.amendments[0],
            action: 'add-inapplicable-exclusion' as never,
          },
        ],
      }),
    ).toThrow(/action|revoke-inapplicable-exclusion/i);

    expect(() =>
      resolveD3Acceptance(acceptance, HISTORICAL_ACCEPTANCE_SHA256, {
        ...amendments,
        amendments: [
          {
            ...amendments.amendments[0],
            cells: [
              ...amendments.amendments[0].cells,
              {
                family: 'battlemechs',
                verifierClass: 'TestMek',
                key: 'getWeightCeilingGyro',
                javaSite: 'not in historical acceptance',
              },
            ],
          },
        ],
      }),
    ).toThrow(/historical acceptance/i);

    expect(() =>
      resolveD3Acceptance(acceptance, HISTORICAL_ACCEPTANCE_SHA256, {
        ...amendments,
        amendments: [
          {
            ...amendments.amendments[0],
            cells: [
              ...amendments.amendments[0].cells,
              amendments.amendments[0].cells[0],
            ],
          },
        ],
      }),
    ).toThrow(/duplicate/i);
  });

  test.each([
    ['missing identity', undefined],
    ['different pin', { ...identity, megamekCommit: '0'.repeat(40) }],
    ['different config', { ...identity, verifierConfigSha256: '0'.repeat(64) }],
    ['missing config', { megamekCommit: identity.megamekCommit }],
    ['missing pin', { verifierConfigSha256: identity.verifierConfigSha256 }],
  ])('%s excludes no cells', (_name, referenceIdentity) => {
    const result = compareSettings(censusRows(), undefined, referenceIdentity);
    expect(acceptedTriples(result)).toEqual([]);
    expect(result.counts['inapplicable-candidate']).toBe(154);
    expect(
      result.errors.filter((error) =>
        error.startsWith('settings-inapplicable-candidate:'),
      ),
    ).toHaveLength(154);
  });

  test('an unlisted family candidate and a listed key in an unlisted class still fail', () => {
    const row = censusRows()[0];
    const result = compareSettings(
      [
        { ...row, path: 'new-family/unit.blk', family: 'new-family' },
        {
          ...row,
          path: 'infantry/unit.blk',
          family: 'infantry',
          verifierClass: 'TestAero',
        },
      ],
      undefined,
      identity,
    );
    expect(acceptedTriples(result)).toEqual([]);
    expect(result.errors).toContain(
      'settings-inapplicable-candidate: new-family/TestAero getWeightCeilingEngine',
    );
    expect(result.errors).toContain(
      'settings-inapplicable-candidate: infantry/TestAero getWeightCeilingEngine',
    );
  });

  test('a newly consumed accepted cell fails as drift even if the local value matches', () => {
    const spec = SETTING_SPECS.find(
      (item) => item.key === 'getWeightCeilingEngine',
    )!;
    const previous = spec.consumers.TestAero;
    spec.consumers.TestAero = 'future TestAero numeric consumer';
    try {
      const result = compareSettings(
        censusRows(),
        () => ({ value: 'HALF_TON', owner: 'future owner' }),
        identity,
      );
      expect(result.drift).toContain(
        'accepted-inapplicable-consumer-drift: aerospace/TestAero getWeightCeilingEngine',
      );
      expect(acceptedTriples(result)).not.toContainEqual({
        family: 'aerospace',
        verifierClass: 'TestAero',
        key: 'getWeightCeilingEngine',
      });
    } finally {
      if (previous === undefined) delete spec.consumers.TestAero;
      else spec.consumers.TestAero = previous;
    }
  });

  test('an enabled pinned gate becomes consumer drift', () => {
    const rows = censusRows().map((row) => ({
      ...row,
      settings: { ...row.settings, showUnderweightEntity: true },
    }));
    const result = compareSettings(rows, undefined, identity);
    expect(result.drift).toContain(
      'accepted-inapplicable-consumer-drift: battlemechs/TestMek getMinUnderweight',
    );
  });

  test('quantity rows, missing-local settings and per-row settings are unchanged', () => {
    const row = censusRows().find((item) => item.family === 'battlemechs')!;
    const source = { path: 'meks/unit.mtf', sha256: 'a'.repeat(64) };
    const reference = {
      ...source,
      concreteFamily: 'BipedMek',
      battleValue: {
        total: 1,
        aggregates: { defensiveValue: 1, offensiveValue: 0 },
      },
      construction: {
        verifierClass: `megamek.common.verifier.${row.verifierClass}`,
        settings: row.settings,
        verifierQuantities: {},
      },
    };
    const computed = [
      { ...source, constructionQuantities: { values: {}, gaps: {} } },
    ];
    const before = buildQuantityReport(computed, [reference], ['battlemechs']);
    const after = buildQuantityReport(
      computed,
      [reference],
      ['battlemechs'],
      undefined,
      [],
      identity,
    );
    expect(after.rows).toEqual(before.rows);
    expect(after.byQuantity).toEqual(before.byQuantity);
    expect(after.byFamily).toEqual(before.byFamily);
    expect(after.settings.perRow).toEqual(before.settings.perRow);
    expect(after.settings.counts['missing-local']).toBe(
      before.settings.counts['missing-local'],
    );
    expect(after.ok).toBe(false);
  });
});

const OPTIONS: Record<string, unknown> = {
  getWeightCeilingEngine: 'HALF_TON',
  getWeightCeilingStructure: 'HALF_TON',
  getWeightCeilingArmor: 'HALF_TON',
  getWeightCeilingControls: 'HALF_TON',
  getWeightCeilingWeapons: 'TON',
  getWeightCeilingTargComp: 'TON',
  getWeightCeilingGyro: 'HALF_TON',
  getWeightCeilingTurret: 'HALF_TON',
  getWeightCeilingLifting: 'HALF_TON',
  getWeightCeilingPowerAmp: 'HALF_TON',
  getMaxOverweight: 0.25,
  getMinUnderweight: 1,
  showOverweightedEntity: true,
  showUnderweightEntity: false,
  showCorrectArmor: true,
  showCorrectCritical: true,
  showFailedEquip: true,
  showIncorrectIntroYear: true,
  getIntroYearMargin: 5,
  skip: false,
  getTargetingComputerCrits: 0,
  getPrintSize: 70,
  gameYear: -1,
  ammoTechLevel: 1,
};
const CENSUS = [
  {
    family: 'aerospace',
    verifierClass: 'TestAero',
    options: {},
    tolerance: 0,
  },
  {
    family: 'aerospace',
    verifierClass: 'TestSmallCraft',
    options: {},
    tolerance: 0,
  },
  {
    family: 'aerospace',
    verifierClass: 'TestSupportVehicle',
    options: {
      getMaxOverweight: 0,
    },
    tolerance: 0,
  },
  {
    family: 'battlearmor',
    verifierClass: 'TestBattleArmor',
    options: {},
    tolerance: 'no-check',
  },
  {
    family: 'battlemechs',
    verifierClass: 'TestMek',
    options: {
      getMaxOverweight: 0,
    },
    tolerance: 0,
  },
  {
    family: 'capital',
    verifierClass: 'TestAdvancedAerospace',
    options: {},
    tolerance: 0,
  },
  {
    family: 'capital',
    verifierClass: 'TestSmallCraft',
    options: {},
    tolerance: 0,
  },
  {
    family: 'infantry',
    verifierClass: 'TestInfantry',
    options: {},
    tolerance: 'no-check',
  },
  {
    family: 'protomeks',
    verifierClass: 'TestProtoMek',
    options: {
      getWeightCeilingEngine: 'KILO',
      getWeightCeilingStructure: 'KILO',
      getWeightCeilingArmor: 'KILO',
      getWeightCeilingControls: 'KILO',
      getWeightCeilingWeapons: 'KILO',
      getWeightCeilingTargComp: 'KILO',
      getWeightCeilingGyro: 'KILO',
      getMaxOverweight: 0,
      getMinUnderweight: 0,
    },
    tolerance: 'no-check',
  },
  {
    family: 'vehicles',
    verifierClass: 'TestSupportVehicle',
    options: {
      getMaxOverweight: 0,
    },
    tolerance: 0,
  },
  {
    family: 'vehicles',
    verifierClass: 'TestTank',
    options: {
      getMaxOverweight: 0,
    },
    tolerance: 0,
  },
];

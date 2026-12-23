/**
 * Jest suites that are split out of the regular `unit` project when
 * JEST_SPLIT_CORPUS=true (see jest.config.js). Repo-relative POSIX paths.
 *
 * corpus  - whole-catalog suites: each replays thousands of committed units
 *           (public/data/**) and takes 30-220 s alone; they pinned every unit
 *           shard. They run as their own project/matrix, path-gated on PRs and
 *           always on main push and nightly.
 *
 * Nothing here is skipped: with the flag unset (the default) every suite below
 * stays in `unit`; with it set, `corpus` selects exactly these files
 * and `unit` ignores exactly these files.
 */
const catalogFamilies = [
  'battlemechs',
  'vehicles',
  'aerospace',
  'battlearmor',
  'infantry',
  'protomechs',
];

// battlemechs (~4,300 units, 4-5 min as one file) is three interleaved slices.
const recordSheetSuites = catalogFamilies.flatMap((family) =>
  family === 'battlemechs'
    ? [1, 2, 3].map(
        (n) =>
          `src/services/printing/__tests__/catalogRecordSheets.battlemechs.${n}.test.ts`,
      )
    : [`src/services/printing/__tests__/catalogRecordSheets.${family}.test.ts`],
);

const corpusSuites = [
  ...recordSheetSuites,
  'src/components/customizer/tabs/__tests__/realCatalog.battlemechs.1.test.ts',
  'src/components/customizer/tabs/__tests__/realCatalog.battlemechs.2.test.ts',
  'src/components/customizer/tabs/__tests__/realCatalog.battlemechs.3.test.ts',
  'src/components/customizer/tabs/__tests__/realCatalog.families.test.ts',
  'packages/server/src/services/forces/__tests__/ForceRepository.helpers.server.bvAdapter.catalog.test.ts',
  'packages/engine/src/types/contracts/__tests__/unit.contract.test.ts',
  'packages/server/src/lib/campaign/wizard/__tests__/representativeUnits.dataTest.test.ts',
  'packages/engine/src/services/units/handlers/__tests__/AerospaceSourceValidity.test.ts',
];

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** testPathIgnorePatterns entry matching exactly one repo-relative file. */
const toIgnorePattern = (file) =>
  escapeRegex(file).replace(/\//g, '[/\\\\]') + '$';

/** testMatch glob matching exactly one repo-relative file. */
const toTestMatch = (file) => `**/${file}`;

module.exports = {
  corpusSuites,
  toIgnorePattern,
  toTestMatch,
};

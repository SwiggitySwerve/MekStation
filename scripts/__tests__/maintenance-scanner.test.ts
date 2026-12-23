import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const repoRoot = process.cwd();
const NODE = process.execPath;
const scannerPath = path.resolve(
  repoRoot,
  'scripts/maintenance/scan-maintenance.mjs',
);

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(filePath: string, contents: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
}

function runScanner(scope: string, category = 'design-violation') {
  return spawnSync(
    NODE,
    [scannerPath, '--json', `--category=${category}`, `--scope=${scope}`],
    {
      cwd: repoRoot,
      encoding: 'utf-8',
      env: process.env,
    },
  );
}

/** Every finding of one category as `file:line message`, file name only. */
function scan(scope: string, category: string): string[] {
  const result = runScanner(scope, category);
  expect(result.stderr).toBe('');
  return JSON.parse(result.stdout).findings.map(
    (finding: { file: string; line: number; message: string }) =>
      `${path.basename(finding.file)}:${finding.line} ${finding.message}`,
  );
}

describe('maintenance scanner', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir('mekstation-maintenance-scanner-');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  it('does not classify service facades as broad value objects', () => {
    writeFile(
      path.join(tempDir, 'services/local/DemoService.ts'),
      `
        import { EventEmitter } from 'events';

        interface IService {
          initialize(): Promise<void>;
          cleanup(): Promise<void>;
        }

        export class DemoService extends EventEmitter implements IService {
          private readonly dependency: { save(): void };

          constructor(dependency: { save(): void }) {
            super();
            this.dependency = dependency;
          }

          async initialize(): Promise<void> {}
          async cleanup(): Promise<void> {}
          list(): string[] { return []; }
          get(): string | null { return null; }
          set(): void { this.dependency.save(); }
          remove(): void {}
          clear(): void {}
          stats(): { count: number } { return { count: 0 }; }
        }
      `,
    );
    writeFile(
      path.join(tempDir, 'domain/NoisyValue.ts'),
      `
        export class NoisyValue {
          private readonly amount: number;

          constructor(amount: number) {
            this.amount = amount;
          }

          balance(): number { return this.amount; }
          credit(): number { return this.amount; }
          debit(): number { return this.amount; }
          freeze(): number { return this.amount; }
          release(): number { return this.amount; }
          settle(): number { return this.amount; }
          post(): number { return this.amount; }
          reconcile(): number { return this.amount; }
        }
      `,
    );

    const result = runScanner(tempDir);

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');

    const payload = JSON.parse(result.stdout);
    const findings = payload.findings.map(
      (finding: { file: string; message: string }) =>
        `${finding.file}|${finding.message}`,
    );
    expect(
      findings.some((finding: string) => finding.includes('DemoService')),
    ).toBe(false);
    expect(
      findings.some((finding: string) =>
        finding.includes(
          'NoisyValue.ts|value object class has 8 public methods',
        ),
      ),
    ).toBe(true);
  });

  it('counts an else-if or ternary chain as one level, and real nesting in full', () => {
    writeFile(
      path.join(tempDir, 'chain.ts'),
      `export function chain(n: number): number {
        if (n === 1) return 1;
        else if (n === 2) return 2;
        else if (n === 3) return 3;
        else if (n === 4) return 4;
        else if (n === 5) return 5;
        else if (n === 6) return 6;
        return n > 9 ? 9 : n > 8 ? 8 : n > 7 ? 7 : n > 6 ? 6 : n > 5 ? 5 : 0;
      }`,
    );
    writeFile(
      path.join(tempDir, 'nested.ts'),
      `export function nested(n: number): number {
        if (n > 1) { if (n > 2) { if (n > 3) { if (n > 4) { if (n > 5) return n; } } } }
        return 0;
      }`,
    );

    expect(scan(tempDir, 'code-smell')).toEqual([
      'nested.ts:1 nested nesting depth 5',
    ]);
  });

  it('counts switch branches, not shared labels or the default', () => {
    const labels = Array.from({ length: 19 }, (_, i) => `case ${i}:`);
    writeFile(
      path.join(tempDir, 'shared.ts'),
      `export function shared(n: number): number {
        switch (n) { ${labels.join(' ')} return 1; default: return 0; }
      }`,
    );
    const branches = Array.from(
      { length: 20 },
      (_, i) => `case ${i}: return ${i};`,
    );
    writeFile(
      path.join(tempDir, 'branches.ts'),
      `export function branches(n: number): number {
        switch (n) { ${branches.join(' ')} default: return 0; }
      }`,
    );

    expect(scan(tempDir, 'complexity')).toEqual([
      'branches.ts:1 branches complexity 21',
    ]);
  });

  it('reports a switch whose branches hold logic, not a lookup table', () => {
    const table = Array.from(
      { length: 9 },
      (_, i) => `case ${i}: return ${i};`,
    );
    const logic = Array.from(
      { length: 8 },
      (_, i) => `case ${i}: { const next = n + ${i}; return next; }`,
    );
    for (const [name, clauses] of Object.entries({ table, logic })) {
      writeFile(
        path.join(tempDir, `${name}.ts`),
        `export function ${name}(n: number): number {
          switch (n) { ${clauses.join(' ')} default: return 0; }
        }`,
      );
    }

    expect(scan(tempDir, 'design-violation')).toEqual([
      'logic.ts:2 switch statement has 8 cases with logic',
    ]);
  });

  it('judges class width and casts in product code, not in test support', () => {
    const source = `export class Wide {
      a() {} b() {} c() {} d() {} e() {} f() {} g() {} h() {}
    }
    export const cast = {} as unknown as Wide;`;
    for (const name of ['wide.ts', 'wide.test-helpers.ts', 'wide.test.ts']) {
      writeFile(path.join(tempDir, name), source);
    }

    expect(scan(tempDir, 'design-violation')).toEqual([
      'wide.ts:1 class has 8 public methods',
    ]);
    expect(scan(tempDir, 'type-safety')).toEqual([
      'wide.ts:4 `as unknown as` cast',
    ]);
  });

  it('reads to-do markers, not the same words in a sentence', () => {
    writeFile(
      path.join(tempDir, 'notes.ts'),
      `// no workaround is needed any more
// see describe.fixme below
// TODO remove this
// fixme(wave 2): replace this
export {};
`,
    );

    expect(scan(tempDir, 'stale-todo')).toEqual([
      'notes.ts:3 unblamed TODO-like comment',
      'notes.ts:4 unblamed TODO-like comment',
    ]);
  });

  it('reports a duplicated block at its line in the file', () => {
    const block = Array.from(
      { length: 8 },
      (_, i) => `  total += computeSomething(total, input.values[${i}]);`,
    ).join('\n');
    for (const name of ['a', 'b', 'c', 'd']) {
      writeFile(
        path.join(tempDir, `${name}.ts`),
        `// a comment line

// another comment line
${block}
`,
      );
    }

    expect(scan(tempDir, 'near-duplicate')).toEqual([
      'a.ts:4 8-line block cluster appears in 4 files',
    ]);
  });
});

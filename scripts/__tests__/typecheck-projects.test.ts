import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const repoRoot = path.resolve(__dirname, '../..');
const script = path.join(repoRoot, 'scripts/qc/typecheck.mjs');
let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'typecheck-projects-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

function typecheck(cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe('npm run typecheck -- <project...>', () => {
  // A stand-in compiler that always fails, so each project it ran is reported.
  const checked = (...args: string[]) => {
    const compiler = path.join(folder, 'node_modules/tsrs/bin/tsrs');
    fs.mkdirSync(path.dirname(compiler), { recursive: true });
    fs.writeFileSync(
      compiler,
      "console.log('ran ' + process.argv.slice(2).join(' ')); process.exitCode = 2;",
    );
    const { status, output } = typecheck(folder, ...args);
    return { status, ran: output.match(/^ran .*$/gm) ?? [], output };
  };

  it('checks all six projects without a name and only the named ones with', () => {
    expect(checked().ran).toHaveLength(6);
    expect(checked('engine', 'script-tests')).toMatchObject({
      status: 1,
      ran: [
        'ran -p packages/engine/tsconfig.json --noEmit',
        'ran -p scripts/tsconfig.test.json --noEmit',
      ],
    });
  });

  it.each([[['engin']], [['engine', '--fast']], [['-p']]])(
    'checks nothing and lists the projects for %j',
    (args) => {
      const { status, ran, output } = checked(...args);
      expect({ status, ran }).toEqual({ status: 2, ran: [] });
      expect(output).toContain(
        'Projects: root, engine, play, server, scripts, script-tests.',
      );
    },
  );
});

describe('npm run typecheck -- -p <tsconfig>', () => {
  it('reports the errors of that config only, and a missing config', () => {
    const config = path.join(folder, 'tsconfig.json');
    const source = path.join(folder, 'a.ts');
    fs.writeFileSync(
      config,
      '{"compilerOptions":{"strict":true,"types":[]},"files":["a.ts"]}',
    );
    fs.writeFileSync(source, 'export const a: number = 1;\n');
    expect(typecheck(repoRoot, '-p', config)).toEqual({
      status: 0,
      output: '',
    });
    fs.writeFileSync(source, "export const a: number = 'x';\n");
    const broken = typecheck(repoRoot, '-p', config);
    expect(broken.status).toBe(1);
    expect(broken.output.match(/error TS\d+/g)).toEqual(['error TS2322']);
    const missing = typecheck(repoRoot, '-p', path.join(folder, 'none.json'));
    expect(missing.status).toBe(1);
    expect(missing.output).toContain('error TS5058');
  });
});

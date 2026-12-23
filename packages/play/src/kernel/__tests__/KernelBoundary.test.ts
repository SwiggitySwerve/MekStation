import * as fs from 'node:fs';
import * as path from 'node:path';

const KERNEL_ROOT = path.resolve(__dirname, '..');

const FORBIDDEN_IMPORTS = [
  '@/types/campaign',
  '@/types/vault',
  '@/components/',
  '@/pages/',
  '@/stores/',
];

const FORBIDDEN_NOUNS = [
  'BattleTech',
  'battletech',
  'ShareableContentType',
  'campaign-unit',
  'C-bills',
  'C-bill',
];

function listKernelRuntimeFiles(): string[] {
  return fs
    .readdirSync(KERNEL_ROOT, { recursive: true, encoding: 'utf8' })
    .filter(
      (relative) =>
        relative.endsWith('.ts') &&
        !relative.includes(`${path.sep}__tests__${path.sep}`) &&
        !relative.endsWith('.test.ts'),
    )
    .map((relative) => path.join(KERNEL_ROOT, relative));
}

describe('kernel boundary', () => {
  it('keeps runtime files free of BattleTech and app-layer imports', () => {
    const violations: string[] = [];
    for (const filePath of listKernelRuntimeFiles()) {
      const source = fs.readFileSync(filePath, 'utf8');
      for (const token of [...FORBIDDEN_IMPORTS, ...FORBIDDEN_NOUNS]) {
        if (source.includes(token)) {
          violations.push(`${path.relative(KERNEL_ROOT, filePath)}: ${token}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string): string =>
  fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('the font of the app', () => {
  const faces = read('src/styles/fonts.css').split('@font-face').slice(1);
  const urls = faces.map((face) => /url\('([^']+)'\)/.exec(face)?.[1] ?? '');

  it('comes from files of the app, never from another server or the device', () => {
    expect(urls).toHaveLength(6);
    for (const url of urls) {
      expect(url).toMatch(/^\/fonts\/[\w-]+\.woff2$/);
      const file = fs.readFileSync(path.join(process.cwd(), 'public', url));
      expect(file.subarray(0, 4).toString()).toBe('wOF2');
    }
    expect(faces.join('')).not.toContain('local(');
  });

  it('has the two weights of the design system and its licence beside it', () => {
    const weights = faces.map((face) => /font-weight: (\d+)/.exec(face)?.[1]);
    expect(new Set(weights)).toEqual(new Set(['400', '600']));
    expect(read('public/fonts/IBMPlexSans-LICENSE.txt')).toContain(
      'SIL OPEN FONT LICENSE',
    );
  });

  it('is asked for early by the names the style sheet uses', () => {
    const page = read('src/pages/_document.tsx');
    expect(page).toContain('/fonts/IBMPlexSans-${weight}-Latin1.woff2');
    const early = ['Regular', 'SemiBold'].map(
      (weight) => `/fonts/IBMPlexSans-${weight}-Latin1.woff2`,
    );
    expect(page).toContain("['Regular', 'SemiBold']");
    expect(urls).toEqual(expect.arrayContaining(early));
  });
});

import { readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';

function colours(file: string) {
  const css = postcss.parse(readFileSync(join(__dirname, file), 'utf8'));
  const gold: string[] = [];
  const focus: string[] = [];
  css.walkRules((rule) => {
    rule.walkDecls((decl) => {
      if (decl.value.includes('var(--tactical-primary)')) {
        gold.push(...rule.selectors);
      }
      if (rule.selector.includes(':focus-visible') && decl.prop === 'outline') {
        focus.push(decl.value);
      }
    });
  });
  return { gold, focus };
}

it('keeps gold for combat values, the wheel arc and the next step', () => {
  const effort = colours('../../MovementIntentComposer/EffortStops.module.css');
  const shooting = colours('../ShootingControls.module.css');
  const wheel = colours('../WeaponWheel.module.css');
  expect(effort.gold).toEqual([]);
  expect(shooting.gold).toEqual([
    '.math b',
    '.heat b',
    '.primaryAction:enabled',
  ]);
  expect(wheel.gold).toEqual(['.line', '.type[data-here] .figures b']);
  for (const sheet of [effort, shooting, wheel]) {
    expect(sheet.focus).toContain('2px solid var(--tactical-text-strong)');
  }
});

it('keeps the weapon focus ring clear of the digits and inside the scrolling row', () => {
  const wheel = postcss.parse(
    readFileSync(join(__dirname, '../WeaponWheel.module.css'), 'utf8'),
  );
  const focus: Record<string, string> = {};
  wheel.walkRules(/\.weapon:focus-visible/, (rule) => {
    rule.walkDecls((decl) => {
      focus[decl.prop] = decl.value;
    });
  });
  expect(focus).toMatchObject({
    'outline-offset': '0',
    'clip-path': 'inset(0 -2px)',
    inset: '0 -2px',
    'border-block': '2px solid var(--tactical-text-strong)',
    'pointer-events': 'none',
  });
});

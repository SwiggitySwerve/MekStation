import { ACTION_NAMES, actionName } from '../actionNames';
import { divide } from '../actionParts';

describe('the parts of an action', () => {
  it('counts every moment once, the most telling part first', () => {
    const parts = divide(100, 200, [
      { part: 'server', start: 90, end: 160 },
      { part: 'screen', start: 110, end: 120 },
      { part: 'computer', start: 130, end: 150 },
      { part: 'rules', start: 140, end: 145 },
      { part: 'draw', start: 190, end: 260 },
    ]);

    expect(parts).toEqual({
      computer: 20,
      rules: 0,
      draw: 10,
      // 110 to 120, and 160 to 190, which no part explains.
      screen: 40,
      pause: 0,
      server: 30,
      code: 0,
      press: 0,
    });
  });
});

describe('the name of a press', () => {
  it('never carries the id or the words of what was pressed', () => {
    const names = ACTION_NAMES.map(([testId]) => {
      document.body.innerHTML = `<button data-testid="${testId}hidden-atlas">Hidden Atlas</button>`;
      return actionName(document.querySelector('button'));
    });

    expect(names.join()).not.toMatch(/atlas/i);
    expect(names).toEqual(ACTION_NAMES.map(([, name]) => name));
  });

  it('is empty for a control it does not know', () => {
    document.body.innerHTML = '<button aria-label="Inspect Atlas">x</button>';

    expect(actionName(document.querySelector('button'))).toBeUndefined();
  });
});

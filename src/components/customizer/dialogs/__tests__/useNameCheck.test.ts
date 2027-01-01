import type { INameValidationResult } from '@/services/units/UnitNameValidator';

import {
  nextNameCheck,
  UNCHECKED,
  type NameCheck,
  type NameCheckEvent,
} from '../useNameCheck';

const FREE: INameValidationResult = {
  isValid: true,
  isCanonicalConflict: false,
  isCustomConflict: false,
};

const after = (...events: readonly NameCheckEvent[]): NameCheck =>
  events.reduce(nextNameCheck, UNCHECKED);

describe('nextNameCheck', () => {
  it.each([
    ['valid', FREE],
    ['canonical-conflict', { ...FREE, isCanonicalConflict: true }],
    ['custom-conflict', { ...FREE, isCustomConflict: true }],
    ['error', { ...FREE, isValid: false }],
  ] as const)('settles the latest check as %s', (status, result) => {
    const asked = after({ type: 'asked' });
    expect(asked.status).toBe('validating');
    expect(
      nextNameCheck(asked, {
        type: 'answered',
        request: asked.request,
        result,
      }),
    ).toEqual({ status, request: asked.request, result });
  });

  it.each(['asked', 'cleared'] as const)(
    'drops an answer that %s overtook',
    (type) => {
      const asked = after({ type: 'asked' });
      const later = nextNameCheck(asked, { type });
      expect(
        nextNameCheck(later, {
          type: 'answered',
          request: asked.request,
          result: FREE,
        }),
      ).toBe(later);
    },
  );

  it('drops a second answer to a settled check', () => {
    const asked = after({ type: 'asked' });
    const answer = (result: INameValidationResult): NameCheckEvent => ({
      type: 'answered',
      request: asked.request,
      result,
    });
    const settled = nextNameCheck(asked, answer(FREE));
    expect(
      nextNameCheck(settled, answer({ ...FREE, isCustomConflict: true })),
    ).toBe(settled);
  });

  it.each(['asked', 'cleared'] as const)(
    'forgets a settled result on %s',
    (type) => {
      const settled = after(
        { type: 'asked' },
        { type: 'answered', request: 1, result: FREE },
      );
      expect(settled.status).toBe('valid');
      expect(nextNameCheck(settled, { type }).result).toBeNull();
    },
  );

  it('takes a suggestion for the names it settled, and only once', () => {
    const settled = after(
      { type: 'asked' },
      { type: 'answered', request: 1, result: FREE },
    );
    const event = { type: 'suggested', request: settled.request } as const;
    const suggested = nextNameCheck(settled, event);
    expect(suggested.status).toBe('validating');
    expect(nextNameCheck(suggested, event)).toBe(suggested);
  });

  it.each(['asked', 'cleared', 'kept'] as const)(
    'drops a suggestion that %s overtook',
    (type) => {
      const settled = after(
        { type: 'asked' },
        { type: 'answered', request: 1, result: FREE },
      );
      const later = nextNameCheck(settled, { type });
      expect(
        nextNameCheck(later, { type: 'suggested', request: settled.request }),
      ).toBe(later);
    },
  );

  it('keeps a settled result, and never interrupts a running check', () => {
    const asked = after({ type: 'asked' });
    expect(nextNameCheck(asked, { type: 'kept' })).toBe(asked);
    const settled = nextNameCheck(asked, {
      type: 'answered',
      request: asked.request,
      result: FREE,
    });
    expect(nextNameCheck(settled, { type: 'kept' })).toMatchObject({
      status: 'valid',
      result: FREE,
    });
  });
});

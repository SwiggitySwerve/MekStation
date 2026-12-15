/**
 * @spec openspec/specs/desktop-experience/spec.md
 */
import '@/instrumentation-client';
import { z } from 'zod';

it('validates browser objects without probing the blocked Function constructor', () => {
  const probe = jest.spyOn(globalThis, 'Function').mockImplementation(() => {
    throw new EvalError('Blocked by the renderer policy');
  });
  try {
    const schema = z.object({ version: z.number().int() });
    expect(schema.safeParse({ version: 1 }).success).toBe(true);
    expect(schema.safeParse({ version: '1' }).success).toBe(false);
    expect(probe).not.toHaveBeenCalled();
  } finally {
    probe.mockRestore();
  }
});

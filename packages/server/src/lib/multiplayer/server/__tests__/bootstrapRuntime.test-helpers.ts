/**
 * Reads the private runtime context of a session in the host bootstrap
 * suites. Not a test file.
 */
import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';

interface IInspectableInteractiveSession {
  readonly runtimeContext: IInteractiveSessionRuntimeContext;
}

/** The dice, units and grid the session was built with. */
export function runtimeContextOf(
  session: unknown,
): IInteractiveSessionRuntimeContext {
  return (session as IInspectableInteractiveSession).runtimeContext;
}

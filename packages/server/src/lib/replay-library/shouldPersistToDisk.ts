/**
 * Detect whether we should perform a real filesystem write. Three gates:
 *
 *   1. Node runtime is available (`process.versions.node` set).
 *   2. EITHER an explicit `cwd` was passed (unit tests for this module
 *      opt in to the write path with a tmpdir) OR `NODE_ENV !== 'test'`
 *      (production code paths).
 *
 * Why both: jest's jsdom runtime is technically Node, so without the
 * NODE_ENV gate every component test that mounts a persist effect
 * would dump a real file under `simulation-reports/` in the repo root.
 * Component tests don't pass `cwd`; the persist unit tests do.
 *
 * Browser builds fail the Node check and short-circuit to the no-op
 * path immediately — no `process` access in the browser bundle.
 */
export function shouldPersistToDisk(cwdProvided: boolean): boolean {
  const isNode =
    typeof process !== 'undefined' &&
    typeof (process as { versions?: { node?: string } }).versions?.node ===
      'string';
  if (!isNode) return false;
  if (cwdProvided) return true;
  // Production / dev — write. Tests without explicit cwd — no-op.
  return process.env.NODE_ENV !== 'test';
}

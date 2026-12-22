/**
 * Shape checks for the mesh digests recorded in gallery proofs. A digest
 * read back from a report is untrusted until these pass.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
const SHA256 = /^[a-f0-9]{64}$/;

/** A lowercase hexadecimal SHA-256, as `surfaceDigest` writes it. */
export function isSurfaceHash(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}

/** The recorded stock mesh was built on this exact carrier and changed it. */
export function fitsCarrier(
  fit: { readonly carrierHash: string; readonly stockHash: string } | undefined,
  surfaceHash: string,
): boolean {
  return (
    fit?.carrierHash === surfaceHash &&
    fit.stockHash !== fit.carrierHash &&
    isSurfaceHash(fit.stockHash)
  );
}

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

/** Every digest a proof records is well formed and names a different mesh. */
export function distinctSurfaceHashes(hashes: readonly unknown[]): boolean {
  return new Set(hashes).size === hashes.length && hashes.every(isSurfaceHash);
}

/** A recorded stock digest is well formed and is not its carrier's. */
export function changesCarrier(
  stockHash: unknown,
  carrierHash: string,
): boolean {
  return stockHash !== carrierHash && isSurfaceHash(stockHash);
}

/** The recorded stock mesh was built on this exact carrier and changed it. */
export function fitsCarrier(
  fit: { readonly carrierHash: string; readonly stockHash: string } | undefined,
  surfaceHash: string,
): boolean {
  return (
    fit?.carrierHash === surfaceHash &&
    changesCarrier(fit.stockHash, fit.carrierHash)
  );
}

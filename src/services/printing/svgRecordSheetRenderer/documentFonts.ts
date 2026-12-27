/** Wait for web fonts; resolves at once without the Font Loading API. */
export async function awaitDocumentFonts(): Promise<void> {
  if (
    typeof document !== 'undefined' &&
    'fonts' in document &&
    document.fonts &&
    typeof document.fonts.ready?.then === 'function'
  ) {
    await document.fonts.ready;
  }
}

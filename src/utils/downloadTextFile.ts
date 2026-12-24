/** Hands the browser a file holding `content` to download. */
export function downloadTextFile(file: {
  readonly content: string;
  readonly filename: string;
  readonly mimeType: string;
}): void {
  downloadBlob(
    new Blob([file.content], { type: file.mimeType }),
    file.filename,
  );
}

/** Hands the browser `blob` to download as `filename`. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

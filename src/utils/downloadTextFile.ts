/** Hands the browser a file holding `content` to download. */
export function downloadTextFile(file: {
  readonly content: string;
  readonly filename: string;
  readonly mimeType: string;
}): void {
  const url = URL.createObjectURL(
    new Blob([file.content], { type: file.mimeType }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

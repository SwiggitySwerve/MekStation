/**
 * Validate that a single BLK value line contains no embedded line breaks or
 * tag delimiters (`<` / `>`) that would corrupt block boundaries.
 */
export function validateBlkLine(
  value: string,
  label: string,
  errors: string[],
): void {
  if (/[\r\n<>]/.test(value)) {
    errors.push(
      `${label} must be a single BLK line without tags: ${JSON.stringify(value)}`,
    );
  }
}

/** A copy of the lines, each validated by `validateBlkLine` under one label. */
export function validateBlkLines(
  lines: readonly string[],
  label: string,
  errors: string[],
): string[] {
  for (const line of lines) validateBlkLine(line, label, errors);
  return [...lines];
}

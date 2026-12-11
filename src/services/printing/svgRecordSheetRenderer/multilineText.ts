/**
 * Line breaking for multi-line record-sheet text.
 *
 * Pinned MegaMekLab 62bf193 `PrintRecordSheet.java:1084-1143`
 * (`addMultilineTextElement`): break on literal spaces, each emitted line
 * keeps its trailing space, and a word wider than the line is emitted whole.
 * Lines are slices of `text`, so they concatenate back to it.
 */
export function wrapMultilineText(
  text: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  let remaining = text;
  let pos = 0;
  while (remaining.trim().length) {
    if (measure(remaining) <= width) {
      lines.push(remaining);
      break;
    }
    const index = remaining.substring(pos).indexOf(' ');
    if (index < 0 && pos === 0) {
      lines.push(remaining);
      break;
    }
    const subText = remaining.substring(0, pos + index);
    if (index < 0 || (measure(subText) > width && pos > 0)) {
      lines.push(remaining.substring(0, pos));
      remaining = remaining.substring(pos);
      pos = 0;
    } else {
      pos += index + 1;
    }
  }
  return lines;
}

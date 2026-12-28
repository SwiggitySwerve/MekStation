/** Adds a line inside a BLK block, creating the block when the text lacks it. */
export function appendTagLine(
  content: string,
  tagName: string,
  line: string,
): string {
  const closing = `</${tagName}>`;
  if (content.includes(closing)) {
    return content.replace(closing, `${line}\n${closing}`);
  }
  return `${content.trimEnd()}\n\n<${tagName}>\n${line}\n</${tagName}>\n`;
}

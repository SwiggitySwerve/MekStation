import { mkdir } from 'fs/promises';
import { join, dirname } from 'path';
/**
 * Generate the PNG app icons from the main logo.
 * Usage: node scripts/maintenance/generate-icons.mjs
 */
import sharp from 'sharp';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

const SOURCE = join(ROOT, 'docs', 'images', 'mekstation-logo.png');
const OUTPUT_DIR = join(ROOT, 'public', 'icons');

// The sizes the app links
const SIZES = [
  128, // brand mark
  192, // PWA
  512, // PWA / high-res
];

async function generateIcons() {
  // Ensure output directory exists
  await mkdir(OUTPUT_DIR, { recursive: true });

  console.log(`Generating icons from: ${SOURCE}`);
  console.log(`Output directory: ${OUTPUT_DIR}\n`);

  for (const size of SIZES) {
    const outputPath = join(OUTPUT_DIR, `icon-${size}x${size}.png`);

    await sharp(SOURCE)
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toFile(outputPath);

    console.log(`✓ Generated: icon-${size}x${size}.png`);
  }

  console.log(`\nDone! Generated ${SIZES.length} icon files.`);
}

generateIcons().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

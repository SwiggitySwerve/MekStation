/**
 * Vehicle Record Sheet SVG Renderer
 *
 * Generates an SVG string for a vehicle (tracked/wheeled/hover/VTOL/WiGE/naval)
 * record sheet. Skeleton implementation: title block + motion badge + armor bars
 * + equipment list. Sufficient for screen preview and PDF export.
 *
 * Dimensions match the mech sheet canvas: 612 × 792 pts (US Letter).
 */

import { IVehicleRecordSheetData } from '@/types/printing';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import { formatSheetBattleValue } from './battleValueText';
import {
  formatRecordSheetSubtitleMass,
  recordSheetMassContext,
} from './recordSheetMassText';
import { buildSPASectionString } from './spaSection';
import {
  FONT,
  MARGIN,
  SVG_H,
  SVG_W,
  esc,
  renderEquipmentSection,
  renderFooter,
  renderSvgDocument,
  renderTitleBlock,
} from './stringRendererPrimitives';
import { vehicleJumpMP } from './vehicle/movement';

/**
 * Render a simple horizontal armor bar (filled rect + outline). Without a real
 * per-location maximum (vehicles have none) only the label and value print.
 */
function armorBar(
  x: number,
  y: number,
  w: number,
  current: number,
  maximum: number | undefined,
  label: string,
): string {
  if (maximum === undefined)
    return `
    <text x="${x}" y="${y + 7}" font-family="${FONT}" font-size="7" fill="#000">${esc(label)} ${esc(current)}</text>`;
  const fillW = maximum > 0 ? Math.round((current / maximum) * w) : 0;
  return `
    <text x="${x}" y="${y - 2}" font-family="${FONT}" font-size="7" fill="#000">${esc(label)} ${esc(current)}/${esc(maximum)}</text>
    <rect x="${x}" y="${y}" width="${w}" height="8" fill="#e0e0e0" stroke="#000" stroke-width="0.5"/>
    <rect x="${x}" y="${y}" width="${fillW}" height="8" fill="#555"/>`;
}

/**
 * Render a vehicle record sheet as an SVG string.
 *
 * Returns a complete `<svg>` document at 612×792 pts.
 */
export function renderVehicleSVG(data: IVehicleRecordSheetData): string {
  const {
    header,
    motionType,
    turretConfig,
    cruiseMP,
    flankMP,
    armorLocations,
    equipment,
    crew,
  } = data;

  // ── Title block ──────────────────────────────────────────────────────────
  const massText = formatRecordSheetSubtitleMass(recordSheetMassContext(data));
  let body = renderTitleBlock(
    '#1a1a2e',
    composeUnitName(header.chassis, header.model),
    `${esc(massText)} · ${esc(header.techBase)} · BV ${esc(formatSheetBattleValue(header.battleValue))}`,
  );

  // ── Motion type badge + MP ───────────────────────────────────────────────
  const motionY = MARGIN + 46;
  const jump = vehicleJumpMP(data);
  body += `
  <!-- Motion type -->
  <rect x="${MARGIN}" y="${motionY}" width="120" height="22" fill="#2d4a6e" rx="2"/>
  <text x="${MARGIN + 60}" y="${motionY + 14}" font-family="${FONT}" font-size="9" font-weight="bold" fill="#fff" text-anchor="middle">${esc(motionType)}</text>
  <text x="${MARGIN + 130}" y="${motionY + 8}" font-family="${FONT}" font-size="7" fill="#000">Cruise MP: ${esc(cruiseMP)}</text>
  <text x="${MARGIN + 130}" y="${motionY + 18}" font-family="${FONT}" font-size="7" fill="#000">Flank MP: ${esc(flankMP)}</text>${
    header.engineDescription
      ? `
  <text x="${MARGIN + 340}" y="${motionY + 8}" font-family="${FONT}" font-size="7" fill="#000">Engine: ${esc(header.engineDescription)}</text>`
      : ''
  }${
    jump !== undefined
      ? `
  <text x="${MARGIN + 340}" y="${motionY + 18}" font-family="${FONT}" font-size="7" fill="#000">Jump MP: ${esc(jump)}</text>`
      : ''
  }
  <text x="${MARGIN + 220}" y="${motionY + 8}" font-family="${FONT}" font-size="7" fill="#000">Turret: ${esc(turretConfig)}</text>
  <text x="${MARGIN + 220}" y="${motionY + 18}" font-family="${FONT}" font-size="7" fill="#000">${data.barRating !== undefined ? `BAR: ${esc(data.barRating)}` : ''}</text>`;

  // ── Crew block ───────────────────────────────────────────────────────────
  const crewY = motionY + 32;
  body += `
  <!-- Crew -->
  <text x="${MARGIN}" y="${crewY}" font-family="${FONT}" font-size="8" font-weight="bold" fill="#000">CREW</text>`;
  crew.forEach((member, i) => {
    const ly = crewY + 12 + i * 12;
    const name = member.name?.trim();
    const roleLabel =
      name?.toLowerCase() === member.role ||
      (member.role === 'commander' && /^cmdr\.?$/i.test(name ?? ''));
    body += `
  <text x="${MARGIN + 4}" y="${ly}" font-family="${FONT}" font-size="7" fill="#000">${esc(member.role.charAt(0).toUpperCase() + member.role.slice(1))}${name && !roleLabel ? ` ${esc(name)}` : ''}  Gun:${esc(member.gunnery)}  Pil:${esc(member.piloting)}</text>`;
  });

  // ── Armor locations ──────────────────────────────────────────────────────
  const armorStartY = crewY + 16 + crew.length * 12 + 10;
  body += `
  <!-- Armor locations -->
  <text x="${MARGIN}" y="${armorStartY}" font-family="${FONT}" font-size="8" font-weight="bold" fill="#000">ARMOR (${esc(data.armorType)})</text>`;
  const barW = SVG_W - MARGIN * 2 - 10;
  armorLocations.forEach((loc, i) => {
    const ly = armorStartY + 10 + i * 20;
    body += armorBar(
      MARGIN + 5,
      ly,
      barW,
      loc.current,
      loc.maximum,
      loc.location,
    );
    if (loc.bar !== undefined) {
      body += `<text x="${MARGIN + barW + 6}" y="${ly + 7}" font-family="${FONT}" font-size="6" fill="#000">BAR ${esc(loc.bar)}</text>`;
    }
  });

  // ── Equipment list ───────────────────────────────────────────────────────
  const equipStartY = armorStartY + 14 + armorLocations.length * 20 + 14;
  const turretWeapons = equipment.filter((eq) =>
    eq.location.toLowerCase().includes('turret'),
  );
  const hullWeapons = equipment.filter(
    (eq) => !eq.location.toLowerCase().includes('turret'),
  );
  const summary = `
  <text x="${MARGIN + 4}" y="${equipStartY + 11}" font-family="${FONT}" font-size="6" fill="#000">Turret Weapons: ${esc(turretWeapons.map((eq) => eq.name).join(', ') || 'None')}</text>
  <text x="${MARGIN + 4}" y="${equipStartY + 20}" font-family="${FONT}" font-size="6" fill="#000">Hull Weapons: ${esc(hullWeapons.map((eq) => eq.name).join(', ') || 'None')}</text>`;
  body += renderEquipmentSection(equipment, equipStartY, 'standard', summary);

  // ── Special Abilities block ─────────────────────────────────────────────
  // Phase 5 Wave 3 — render the printable SPA block when the vehicle has
  // any resolved abilities. Anchored to the lower-left so it sits below
  // the equipment table without colliding with the footer.
  if (data.specialAbilities && data.specialAbilities.length > 0) {
    body += buildSPASectionString(
      { entries: data.specialAbilities, hasContent: true },
      { x: MARGIN, y: SVG_H - 110, width: SVG_W - MARGIN * 2 },
    );
  }

  // ── Footer ───────────────────────────────────────────────────────────────
  body += renderFooter('MekStation · Vehicle Record Sheet');
  return renderSvgDocument(body);
}

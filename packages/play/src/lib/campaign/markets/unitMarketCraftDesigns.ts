/**
 * The aerospace fighters and civilian support vehicles the unit market sells:
 * well known designs, rows of `UNIT_MARKET_DESIGNS`. A company is sold the
 * fighters of its own technology; the OmniFighters are the Clan ones. No Clan
 * civilian vehicle is listed, so a Clan company has no civilian market.
 */
import { formatUnitReference } from '@/types/unit/UnitIndex';

import type { IUnitMarketDesign } from './unitMarketDesigns';

/** What the unit files of each kind call themselves. */
const UNIT_TYPE = {
  fighter: 'Aerospace',
  conventionalFighter: 'Conventional Fighter',
  smallCraft: 'Small Craft',
  civilian: 'Support Vehicle',
} as const;

/** A row for a design outside the 'Mech and combat vehicle lists. */
export const craft = (
  kind: keyof typeof UNIT_TYPE,
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
  clan: boolean,
): IUnitMarketDesign => ({
  id: formatUnitReference(id, kind === 'civilian' ? 'vehicles' : 'aerospace'),
  kind,
  unitType: UNIT_TYPE[kind],
  techBase: clan ? 'CLAN' : 'INNER_SPHERE',
  name: model ? `${chassis} ${model}` : chassis,
  variant: model || 'Standard',
  year,
  baseCost,
  clan,
});

const fighter = (
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
  clan = false,
): IUnitMarketDesign =>
  craft('fighter', id, chassis, model, year, baseCost, clan);

/** Wheeled, tracked and hover civilian vehicles. */
const civilian = (
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
): IUnitMarketDesign =>
  craft('civilian', id, chassis, model, year, baseCost, false);

export const FIGHTER_MARKET_DESIGNS: readonly IUnitMarketDesign[] = [
  fighter('sparrowhawk-spr-h5', 'Sparrowhawk', 'SPR-H5', 2520, 1740870),
  fighter('sabre-sb-27', 'Sabre', 'SB-27', 2519, 1610156.25),
  fighter('cheetah-f-10', 'Cheetah', 'F-10', 2630, 1669462.5),
  fighter('thrush-tr-7', 'Thrush', 'TR-7', 2798, 1685156.25),
  fighter('seydlitz-syd-21', 'Seydlitz', 'SYD-21', 2504, 1370380),
  fighter('sholagar-sl-21', 'Sholagar', 'SL-21', 2803, 2052352.92),
  fighter('spad-spd-502', 'Spad', 'SPD-502', 2749, 1538182.5),
  fighter('centurion-cnt-1d', 'Centurion', 'CNT-1D', 2473, 1760995),
  fighter('hellcat-ii-hct-213b', 'Hellcat II', 'HCT-213B', 2710, 2837291.67),
  fighter('samurai-sl-25', 'Samurai', 'SL-25', 2472, 2473041.67),
  fighter('lightning-ltn-g15', 'Lightning', 'LTN-G15', 2511, 2442708.34),
  fighter('corsair-csr-v12', 'Corsair', 'CSR-V12', 2779, 2293958.34),
  fighter('transit-tr-10', 'Transit', 'TR-10', 2832, 2442708.34),
  fighter('hellcat-hct-213', 'Hellcat', 'HCT-213', 2671, 2992080),
  fighter('stingray-f-90', 'Stingray', 'F-90', 2762, 2979080),
  fighter('lucifer-lcf-r15', 'Lucifer', 'LCF-R15', 2526, 3162311.25),
  fighter('shilone-sl-17', 'Shilone', 'SL-17', 2796, 3399044.59),
  fighter('ironsides-irn-sd1', 'Ironsides', 'IRN-SD1', 2613, 3862794.59),
  fighter('hammerhead-hmr-hd', 'Hammerhead', 'HMR-HD', 2571, 4443656.25),
  fighter('transgressor-tr-13', 'Transgressor', 'TR-13', 2890, 4024281.25),
  fighter('slayer-sl-15', 'Slayer', 'SL-15', 2770, 4454053.34),
  fighter('eagle-egl-r6', 'Eagle', 'EGL-R6', 2501, 4024281.25),
  fighter('rapier-rpr-100', 'Rapier', 'RPR-100', 2596, 5437111.25),
  fighter('chippewa-chp-w5', 'Chippewa', 'CHP-W5', 2584, 5410530),
  fighter('stuka-stu-k5', 'Stuka', 'STU-K5', 2571, 6156000),
  fighter('thunderbird-trb-d36', 'Thunderbird', 'TRB-D36', 2480, 6430500),
  fighter('riever-f-100', 'Riever', 'F-100', 2815, 6151500),
  fighter('bashkir-prime', 'Bashkir', 'Prime', 2930, 3527402.09, true),
  fighter('vandal-prime', 'Vandal', 'Prime', 2941, 6164862.5, true),
  fighter('avar-prime', 'Avar', 'Prime', 2878, 6261697.4, true),
  fighter('batu-prime', 'Batu', 'Prime', 2987, 6862000, true),
  fighter('sulla-prime', 'Sulla', 'Prime', 2998, 8507165.63, true),
  fighter('turk-prime', 'Turk', 'Prime', 3012, 8352864.59, true),
  fighter('visigoth-prime', 'Visigoth', 'Prime', 2948, 11509225, true),
  fighter('jagatai-prime', 'Jagatai', 'Prime', 3019, 13162781.25, true),
  fighter('sabutai-prime', 'Sabutai', 'Prime', 3048, 14533921.88, true),
  fighter('scytha-prime', 'Scytha', 'Prime', 2968, 21249659.38, true),
  fighter('kirghiz-prime', 'Kirghiz', 'Prime', 2874, 21161718.75, true),
];

export const CIVILIAN_MARKET_DESIGNS: readonly IUnitMarketDesign[] = [
  civilian('prime-mover-original', 'Prime Mover', '(Original)', 2420, 496600),
  civilian('simca-ambulance', 'Simca Ambulance', '', 2607, 36190.55),
  civilian(
    'saurer-bucher-fire-engine-tlf-ll6500',
    'Saurer-Bucher Fire Engine',
    'TLF-LL6500',
    2400,
    198341.5,
  ),
  civilian(
    'j-37-ordnance-transport-original',
    'J-37 Ordnance Transport',
    '(Original)',
    2824,
    274843.75,
  ),
  civilian(
    'buffalo-bffl-hovertruck',
    'Buffalo',
    'BFFL Hovertruck',
    2670,
    892125,
  ),
  civilian('bulldog-medium-truck', 'Bulldog Medium Truck', '', 3020, 6206.73),
  civilian(
    'freedom-900-hover-jeep',
    'Freedom 900 Hover Jeep',
    '',
    3013,
    13958.88,
  ),
  civilian('lewis-skimmer-bus', 'Lewis Skimmer Bus', '', 3026, 827872.5),
  civilian(
    'routemaster-hover-shuttle',
    'Routemaster Hover Shuttle',
    '',
    2770,
    14049.87,
  ),
  civilian('ibex-rv', 'Ibex RV', '', 3049, 6066.32),
  civilian('air-car', 'Air Car', '', 2100, 438750),
  civilian(
    'randolph-support-vehicle',
    'Randolph Support Vehicle',
    '',
    2300,
    185962.5,
  ),
  civilian(
    'rock-rover-half-track-rrv',
    'Rock Rover Half-Track',
    'RRV',
    2619,
    26633.36,
  ),
  civilian(
    'sherpa-armored-truck-mash',
    'Sherpa Armored Truck',
    '(MASH)',
    2430,
    322607.82,
  ),
  civilian('outrider', 'Outrider', '', 2710, 5229.18),
];

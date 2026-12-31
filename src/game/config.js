export const CONFIG = {
  // 8 x 12 enclosed grid rooms (96 rooms total)
  GRID_ROWS: 8,
  GRID_COLS: 12,

  // Dimensions of each enclosed room cell (2x original 8m -> 16m x 16m)
  ROOM_SIZE: 16.0,
  ROOM_HEIGHT: 5.4,
  WALL_THICKNESS: 0.56,

  // Blast door opening dimensions (scaled for 16m x 16m bunker chambers)
  DOOR_WIDTH: 2.8,
  DOOR_HEIGHT: 3.3,
  DOOR_INTERACT_DIST: 3.8,
  DOOR_OPEN_SPEED: 3.1,
  DOOR_CLOSE_SPEED: 5.2,

  // Radiation source rooms, decoy exits, and probabilistic special rooms
  RADIATION_SOURCE_COUNT: 22,
  FAKE_EXIT_COUNT: 2,
  CCTV_MONITOR_COUNT: 9,
  CCTV_INTERACT_SEC: 1.5,
  // Each special room rolls `rolls` independent times with `chance` per roll:
  // can spawn 0, 1, or multiple instances on any map without forcing every type onto every seed.
  SPECIAL_ROOM_RULES: [
    { archetype: 'SAFE', rolls: 4, chance: 0.45, maxDoors: 4, immuneToRadiation: true, nonAdjacentSame: true },
    { archetype: 'POWER', rolls: 3, chance: 0.42, maxDoors: 4 },
    { archetype: 'STERILIZE', rolls: 3, chance: 0.40, maxDoors: 4 },
    { archetype: 'VAULT', rolls: 3, chance: 0.38, maxDoors: 3 },
    { archetype: 'TOYROOM', rolls: 3, chance: 0.38, maxDoors: 3 },
    { archetype: 'CCTV', rolls: 2, chance: 0.48, maxDoors: 3 },
  ],
  EXTRA_TURRET_COUNT: 7,
  WALL_CROWBAR_ROLLS: 2,
  WALL_CROWBAR_CHANCE: 0.28,
  WALL_CROWBAR_MIN_DIST: 4,
  WALL_SUIT_COUNT: 3,
  MAP_FRAGMENT_COUNT: 12,

  // Continuous radiation dose (0..100%, 100% = lethal) & independent Health (0..100)
  HP_MAX: 100,
  RAD_DOSE_MAX: 100,
  RAD_DOSE_RATE_INSIDE: 28.0, // % per second inside a primary radiation source room
  RAD_CONTAMINATED_RATE: 3.6, // % per second inside a mildly contaminated room (slow creep)
  RAD_DOSE_SPILL_RATE: 5.5, // % per second standing right at an open radiation doorway
  RAD_DOSE_ROOM_LEAK_RATE: 2.8, // % per second anywhere in the adjacent room while a radiation door remains open

  // Auto-turret tuning
  TURRET_HP: 3,
  TURRET_RANGE: 12.5,
  TURRET_CONE_HALF_ANGLE: 0.36, // ~20.6 deg half-angle (~41 deg fan)
  TURRET_SWEEP_SPEED: 0.58, // rad/s
  TURRET_SOUND_TURN_SPEED: 4.2, // rad/s when snapping to sound
  TURRET_FIRE_COOLDOWN: 0.52, // seconds between shots
  TURRET_DAMAGE: 22,

  // Special room & item tuning
  BANDAGE_HEAL_AMOUNT: 38,
  ADRENALINE_DURATION_SEC: 10.0,
  ADRENALINE_SPEED_MULT: 1.38,
  ADRENALINE_INTERACT_MULT: 2.1,
  SUIT_MAX_DURABILITY: 100,
  SUIT_RAD_DRAIN_MULT: 1.15, // suit durability drained per 1% radiation absorbed
  SUIT_TURRET_DURABILITY_LOSS: 32,
  SUIT_TURRET_DAMAGE_MULT: 0.45, // reduces turret HP damage by 55%
  VAULT_OPEN_SEC: 8.5,
  VAULT_CROWBAR_SEC: 1.5,
  POWER_CHARGE_MIN: 25,
  POWER_CHARGE_MAX: 70,
  STERILIZE_RAD_CLEAR: 50,
  STERILIZE_HP_HEAL: 45,
  FRAGMENT_INTERACT_SEC: 0.9,
  WALL_EQUIP_INTERACT_SEC: 1.1,
  POWER_INTERACT_SEC: 1.4,

  // Bounded doorway-based radiation contagion: every N room transitions, sources creep outward
  // up to max door-path distance 2 (blocked by player-sealed rooms & safe rooms)
  RAD_SPREAD_EVERY_ROOMS: 5,
  RAD_SPREAD_MAX_DEPTH: 2,
  RAD_SPREAD_BATCH_COUNT: 2,
  RAD_SPREAD_MAX_EXTRA: 48,

  // Consumable lab loot (scarce high-stakes survival tuning)
  BATTERY_RESTORE_AMOUNT: 25,
  ANTIRAD_HEAL_AMOUNT: 28,
  SEARCH_DURATION_SEC: 1.75,
  PROP_INTERACT_DIST: 2.75,

  // Player controller parameters (tuned for 16m chambers)
  PLAYER_EYE_HEIGHT: 1.7,
  PLAYER_RADIUS: 0.45,
  WALK_SPEED: 5.4,
  SPRINT_SPEED: 10.2,
  BASE_MOUSE_SENSITIVITY: 0.0021,
  DEFAULT_SENSITIVITY_MULT: 1.0,
  DEFAULT_FOV: 75,
  SPRINT_FOV_BOOST: 7,

  // Layout connectivity: extra loop ratio after spanning tree
  EXTRA_DOOR_RATIO: 0.24,

  // Active point lights pooled around player (strictly 2: current room + 1 open-door neighbor)
  ACTIVE_LIGHT_POOL_SIZE: 2,

  // Camcorder battery (scarce start + startup surge + elevated smooth drain while raised)
  CAMCORDER_BATTERY_MAX: 100,
  CAMCORDER_BATTERY_START: 60,
  CAMCORDER_STARTUP_COST: 3.0,
  CAMCORDER_DRAIN_PER_SEC: 4.0,
};

export const DIR = {
  N: { key: 'N', dr: -1, dc: 0, opposite: 'S' },
  S: { key: 'S', dr: 1, dc: 0, opposite: 'N' },
  W: { key: 'W', dr: 0, dc: -1, opposite: 'E' },
  E: { key: 'E', dr: 0, dc: 1, opposite: 'W' },
};

export const DIR_LIST = [DIR.N, DIR.S, DIR.W, DIR.E];

export const ROOM_ARCHETYPES = {
  ENTRY: {
    id: 'ENTRY',
    label: '入口气闸 // ENTRY',
    lightColor: 0xe8ad62,
    lightIntensity: 42,
    flicker: 0.04,
  },
  EXIT: {
    id: 'EXIT',
    label: '地表出口楼梯 // SURFACE EXIT',
    lightColor: 0x62e388,
    lightIntensity: 54,
    flicker: 0.08,
  },
  FALSE_EXIT: {
    id: 'FALSE_EXIT',
    label: '坍塌竖井 // COLLAPSED SHAFT',
    lightColor: 0xd96b43,
    lightIntensity: 26,
    flicker: 0.34,
  },
  SAFE: {
    id: 'SAFE',
    label: '防辐射安全屋 // SAFE ROOM',
    lightColor: 0x6cd8e8,
    lightIntensity: 42,
    flicker: 0.03,
  },
  POWER: {
    id: 'POWER',
    label: '配电室 // POWER SUBSTATION',
    lightColor: 0xf2c94c,
    lightIntensity: 38,
    flicker: 0.16,
  },
  STERILIZE: {
    id: 'STERILIZE',
    label: '杀菌净化室 // STERILIZATION',
    lightColor: 0x8ef5ff,
    lightIntensity: 46,
    flicker: 0.04,
  },
  VAULT: {
    id: 'VAULT',
    label: '高危保险库 // SECURE VAULT',
    lightColor: 0xe6884c,
    lightIntensity: 26,
    flicker: 0.22,
  },
  TOYROOM: {
    id: 'TOYROOM',
    label: '废弃玩具屋 // PLAYROOM',
    lightColor: 0xf7b98d,
    lightIntensity: 36,
    flicker: 0.12,
  },
  CCTV: {
    id: 'CCTV',
    label: '安保监控室 // CCTV CONTROL',
    lightColor: 0x5ec2ff,
    lightIntensity: 34,
    flicker: 0.06,
  },
  BUNKER: {
    id: 'BUNKER',
    label: '标准隔离舱 // BUNKER CELL',
    lightColor: 0xdca468,
    lightIntensity: 34,
    flicker: 0.14,
  },
  STORAGE: {
    id: 'STORAGE',
    label: '废弃物资舱 // RUINED STORAGE',
    lightColor: 0xcf8f4e,
    lightIntensity: 32,
    flicker: 0.18,
  },
  UTILITY: {
    id: 'UTILITY',
    label: '管线检修舱 // UTILITY CHAMBER',
    lightColor: 0xc87444,
    lightIntensity: 30,
    flicker: 0.25,
  },
  BLACKOUT: {
    id: 'BLACKOUT',
    label: '失电废墟舱 // LOW-POWER CELL',
    lightColor: 0x994a30,
    lightIntensity: 15,
    flicker: 0.4,
  },
};

export const FACILITY_SECTORS = {
  A: {
    id: 'SEC-A',
    name: '隔离科研翼',
    en: 'RESEARCH WING',
    colorHex: 0x59c4d4,
    cssColor: '#59c4d4',
  },
  B: {
    id: 'SEC-B',
    name: '能源工业翼',
    en: 'INDUSTRIAL WING',
    colorHex: 0xe5a445,
    cssColor: '#e5a445',
  },
  C: {
    id: 'SEC-C',
    name: '安保档案翼',
    en: 'SECURITY WING',
    colorHex: 0x5b8fd9,
    cssColor: '#5b8fd9',
  },
  D: {
    id: 'SEC-D',
    name: '深层坍塌翼',
    en: 'DEEP CORE',
    colorHex: 0xd1573f,
    cssColor: '#d1573f',
  },
};

export function getFacilitySector(r, c) {
  const halfR = Math.floor(CONFIG.GRID_ROWS / 2);
  const halfC = Math.floor(CONFIG.GRID_COLS / 2);
  if (r < halfR && c < halfC) return FACILITY_SECTORS.A;
  if (r < halfR && c >= halfC) return FACILITY_SECTORS.B;
  if (r >= halfR && c < halfC) return FACILITY_SECTORS.C;
  return FACILITY_SECTORS.D;
}

export function formatRoomCode(r, c) {
  const rowChar = String.fromCharCode(65 + r); // A-H
  const colNum = String(c + 1).padStart(2, '0'); // 01-12
  return `${rowChar}-${colNum}`;
}

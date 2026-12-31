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

  // Radiation source rooms and radiation-shielded safe rooms placed across the 8x12 map
  RADIATION_SOURCE_COUNT: 5,
  SAFE_ROOM_COUNT: 6,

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

  // Active point lights pooled around player
  ACTIVE_LIGHT_POOL_SIZE: 7,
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
    label: '地表出口 // SURFACE EXIT',
    lightColor: 0x62e388,
    lightIntensity: 54,
    flicker: 0.08,
  },
  SAFE: {
    id: 'SAFE',
    label: '防辐射安全屋 // SAFE ROOM',
    lightColor: 0x6cd8e8,
    lightIntensity: 42,
    flicker: 0.03,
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

export function formatRoomCode(r, c) {
  const rowChar = String.fromCharCode(65 + r); // A-H
  const colNum = String(c + 1).padStart(2, '0'); // 01-12
  return `${rowChar}-${colNum}`;
}

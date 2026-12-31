export const CONFIG = {
  // 8 x 12 enclosed grid rooms (96 rooms total)
  GRID_ROWS: 8,
  GRID_COLS: 12,

  // Dimensions of each enclosed room cell (tripled from 8m -> 24m)
  ROOM_SIZE: 24.0,
  ROOM_HEIGHT: 7.0,
  WALL_THICKNESS: 0.72,

  // Blast door opening dimensions (scaled for 24m x 24m bunker chambers)
  DOOR_WIDTH: 3.4,
  DOOR_HEIGHT: 3.8,
  DOOR_INTERACT_DIST: 4.4,
  DOOR_OPEN_SPEED: 3.0,
  DOOR_CLOSE_SPEED: 5.2,

  // Player controller parameters (tuned for 24m chambers)
  PLAYER_EYE_HEIGHT: 1.72,
  PLAYER_RADIUS: 0.48,
  WALK_SPEED: 6.2,
  SPRINT_SPEED: 11.8,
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
    lightIntensity: 68,
    flicker: 0.04,
  },
  EXIT: {
    id: 'EXIT',
    label: '地表出口 // SURFACE EXIT',
    lightColor: 0x62e388,
    lightIntensity: 84,
    flicker: 0.08,
  },
  BUNKER: {
    id: 'BUNKER',
    label: '标准隔离舱 // BUNKER CELL',
    lightColor: 0xdca468,
    lightIntensity: 56,
    flicker: 0.14,
  },
  STORAGE: {
    id: 'STORAGE',
    label: '废弃物资舱 // RUINED STORAGE',
    lightColor: 0xcf8f4e,
    lightIntensity: 52,
    flicker: 0.18,
  },
  UTILITY: {
    id: 'UTILITY',
    label: '管线检修舱 // UTILITY CHAMBER',
    lightColor: 0xc87444,
    lightIntensity: 48,
    flicker: 0.25,
  },
  BLACKOUT: {
    id: 'BLACKOUT',
    label: '失电废墟舱 // LOW-POWER CELL',
    lightColor: 0x994a30,
    lightIntensity: 24,
    flicker: 0.4,
  },
};

export function formatRoomCode(r, c) {
  const rowChar = String.fromCharCode(65 + r); // A-H
  const colNum = String(c + 1).padStart(2, '0'); // 01-12
  return `${rowChar}-${colNum}`;
}

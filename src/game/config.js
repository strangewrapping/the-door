export const CONFIG = {
  // 8 x 12 enclosed grid rooms (96 rooms total)
  GRID_ROWS: 8,
  GRID_COLS: 12,

  // Dimensions of each enclosed room cell (meters)
  ROOM_SIZE: 8.0,
  ROOM_HEIGHT: 4.2,
  WALL_THICKNESS: 0.42,

  // Blast door opening dimensions
  DOOR_WIDTH: 2.3,
  DOOR_HEIGHT: 2.85,
  DOOR_AUTO_OPEN_DIST: 2.45,
  DOOR_AUTO_CLOSE_DELAY: 3.0,
  DOOR_SLIDE_SPEED: 3.2,

  // Player controller parameters
  PLAYER_EYE_HEIGHT: 1.68,
  PLAYER_RADIUS: 0.42,
  WALK_SPEED: 4.2,
  SPRINT_SPEED: 6.8,
  MOUSE_SENSITIVITY: 0.0021,

  // Layout connectivity: extra loop ratio after spanning tree (0.0 = pure tree maze, 0.22 = realistic bunker grid)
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
    lightColor: 0xe6a85c,
    lightIntensity: 18,
    flicker: 0.04,
  },
  EXIT: {
    id: 'EXIT',
    label: '地表出口 // SURFACE EXIT',
    lightColor: 0x62d982,
    lightIntensity: 24,
    flicker: 0.08,
  },
  BUNKER: {
    id: 'BUNKER',
    label: '标准隔离舱 // BUNKER CELL',
    lightColor: 0xdca468,
    lightIntensity: 14,
    flicker: 0.14,
  },
  STORAGE: {
    id: 'STORAGE',
    label: '废弃物资舱 // RUINED STORAGE',
    lightColor: 0xcf8f4e,
    lightIntensity: 13,
    flicker: 0.18,
  },
  UTILITY: {
    id: 'UTILITY',
    label: '管线检修舱 // UTILITY CHAMBER',
    lightColor: 0xc87444,
    lightIntensity: 12,
    flicker: 0.26,
  },
  BLACKOUT: {
    id: 'BLACKOUT',
    label: '失电废墟舱 // LOW-POWER CELL',
    lightColor: 0x994a30,
    lightIntensity: 6.5,
    flicker: 0.42,
  },
};

export function formatRoomCode(r, c) {
  const rowChar = String.fromCharCode(65 + r); // A-H
  const colNum = String(c + 1).padStart(2, '0'); // 01-12
  return `${rowChar}-${colNum}`;
}

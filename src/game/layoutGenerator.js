import { CONFIG, DIR, DIR_LIST, formatRoomCode } from './config.js';

/**
 * Mulberry32 deterministic PRNG so every 8x12 layout can be reproduced by seed.
 */
export function createRng(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an 8x12 grid of enclosed rooms connected by blast doors.
 * Guarantees 100% reachability across all 96 cells, adds controlled tactical loops,
 * and places the EXIT room at the maximum shortest-path distance from ENTRY.
 */
export function generateLayout(seed = Math.floor(Math.random() * 9000) + 1000) {
  const rows = CONFIG.GRID_ROWS;
  const cols = CONFIG.GRID_COLS;
  const rng = createRng(seed);

  const cells = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push({
        r,
        c,
        code: formatRoomCode(r, c),
        doors: { N: false, S: false, W: false, E: false },
        archetype: 'BUNKER',
        visited: false,
        propSeed: Math.floor(rng() * 100000),
        distanceFromStart: -1,
      });
    }
    cells.push(row);
  }

  // Start at top-left edge or randomized outer-west room for natural orientation
  const startR = Math.floor(rng() * rows);
  const startC = 0;

  // 1. Randomized DFS spanning tree (guarantees all 96 rooms are connected)
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
  const stack = [{ r: startR, c: startC }];
  visited[startR][startC] = true;

  while (stack.length > 0) {
    // Slight bias toward latest cell (DFS) with occasional random pick for organic bunker feel
    const pickIdx = rng() < 0.85 ? stack.length - 1 : Math.floor(rng() * stack.length);
    const current = stack[pickIdx];

    const neighbors = [];
    for (const d of DIR_LIST) {
      const nr = current.r + d.dr;
      const nc = current.c + d.dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc]) {
        neighbors.push({ d, nr, nc });
      }
    }

    if (neighbors.length === 0) {
      stack.splice(pickIdx, 1);
      continue;
    }

    const chosen = neighbors[Math.floor(rng() * neighbors.length)];
    cells[current.r][current.c].doors[chosen.d.key] = true;
    cells[chosen.nr][chosen.nc].doors[chosen.d.opposite] = true;
    visited[chosen.nr][chosen.nc] = true;
    stack.push({ r: chosen.nr, c: chosen.nc });
  }

  // 2. Carve extra blast-door loops so the 8x12 complex has alternate routes & intersections
  const closedEdges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !cells[r][c].doors.E) {
        closedEdges.push({ r, c, d: DIR.E, nr: r, nc: c + 1 });
      }
      if (r + 1 < rows && !cells[r][c].doors.S) {
        closedEdges.push({ r, c, d: DIR.S, nr: r + 1, nc: c });
      }
    }
  }

  // Shuffle closed edges and open a fraction
  for (let i = closedEdges.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [closedEdges[i], closedEdges[j]] = [closedEdges[j], closedEdges[i]];
  }
  const extraCount = Math.floor(closedEdges.length * CONFIG.EXTRA_DOOR_RATIO);
  for (let i = 0; i < extraCount; i++) {
    const edge = closedEdges[i];
    cells[edge.r][edge.c].doors[edge.d.key] = true;
    cells[edge.nr][edge.nc].doors[edge.d.opposite] = true;
  }

  // 3. BFS from start to compute shortest room distances and pick farthest room as EXIT
  const queue = [{ r: startR, c: startC, dist: 0 }];
  cells[startR][startC].distanceFromStart = 0;
  let farthest = { r: startR, c: startC, dist: 0 };

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.dist > farthest.dist) {
      farthest = cur;
    }
    const cell = cells[cur.r][cur.c];
    for (const d of DIR_LIST) {
      if (!cell.doors[d.key]) continue;
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (cells[nr][nc].distanceFromStart === -1) {
        cells[nr][nc].distanceFromStart = cur.dist + 1;
        queue.push({ r: nr, c: nc, dist: cur.dist + 1 });
      }
    }
  }

  // 4. Assign wasteland room archetypes
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (r === startR && c === startC) {
        cell.archetype = 'ENTRY';
        cell.visited = true;
      } else if (r === farthest.r && c === farthest.c) {
        cell.archetype = 'EXIT';
      } else {
        const roll = rng();
        if (roll < 0.44) cell.archetype = 'BUNKER';
        else if (roll < 0.68) cell.archetype = 'STORAGE';
        else if (roll < 0.88) cell.archetype = 'UTILITY';
        else cell.archetype = 'BLACKOUT';
      }
    }
  }

  // 5. Build unique door list (each shared door between two adjacent rooms appears once)
  const doors = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && cells[r][c].doors.E) {
        doors.push({
          id: `D_${r}_${c}_E`,
          rA: r,
          cA: c,
          rB: r,
          cB: c + 1,
          axis: 'Z', // wall runs along Z, doorway connects along X (East-West)
        });
      }
      if (r + 1 < rows && cells[r][c].doors.S) {
        doors.push({
          id: `D_${r}_${c}_S`,
          rA: r,
          cA: c,
          rB: r + 1,
          cB: c,
          axis: 'X', // wall runs along X, doorway connects along Z (North-South)
        });
      }
    }
  }

  return {
    seed,
    rows,
    cols,
    totalRooms: rows * cols,
    cells,
    doors,
    start: { r: startR, c: startC, code: formatRoomCode(startR, startC) },
    exit: {
      r: farthest.r,
      c: farthest.c,
      code: formatRoomCode(farthest.r, farthest.c),
      minSteps: farthest.dist,
    },
  };
}

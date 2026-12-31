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
 * Generates an 8x12 grid of enclosed rooms connected by blast doors,
 * plus randomly placed radiation source rooms.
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
        hasRadiationSource: false,
        visited: false,
        propSeed: Math.floor(rng() * 100000),
        distanceFromStart: -1,
      });
    }
    cells.push(row);
  }

  const startR = Math.floor(rng() * rows);
  const startC = 0;

  // 1. Randomized DFS spanning tree (guarantees all 96 rooms are connected)
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
  const stack = [{ r: startR, c: startC }];
  visited[startR][startC] = true;

  while (stack.length > 0) {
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

  // 2. Carve extra blast-door loops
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

  // 5. Place random radiation sources across the 8x12 grid (never on ENTRY or EXIT)
  const candidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isStart = r === startR && c === startC;
      const isExit = r === farthest.r && c === farthest.c;
      // Avoid placing right next to start room so player doesn't start immediately inside interference
      const nearStart = Math.max(Math.abs(r - startR), Math.abs(c - startC)) <= 1;
      if (!isStart && !isExit && !nearStart) {
        candidates.push({ r, c });
      }
    }
  }

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const radiationSources = [];
  const targetCount = CONFIG.RADIATION_SOURCE_COUNT;
  for (const cand of candidates) {
    if (radiationSources.length >= targetCount) break;
    // Keep radiation sources spaced apart (at least Chebyshev distance 2) for clean 8-cell zones
    const tooClose = radiationSources.some(
      (src) => Math.max(Math.abs(src.r - cand.r), Math.abs(src.c - cand.c)) < 2
    );
    if (tooClose) continue;
    cells[cand.r][cand.c].hasRadiationSource = true;
    radiationSources.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // 6. Build unique door list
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
          axis: 'Z',
        });
      }
      if (r + 1 < rows && cells[r][c].doors.S) {
        doors.push({
          id: `D_${r}_${c}_S`,
          rA: r,
          cA: c,
          rB: r + 1,
          cB: c,
          axis: 'X',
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
    radiationSources,
    start: { r: startR, c: startC, code: formatRoomCode(startR, startC) },
    exit: {
      r: farthest.r,
      c: farthest.c,
      code: formatRoomCode(farthest.r, farthest.c),
      minSteps: farthest.dist,
    },
  };
}

/**
 * Evaluates radiation interference for room (r, c):
 * - Inside a radiation source room (dist === 0): level = 1.0 (severe overload)
 * - In any of the 8 surrounding rooms (Chebyshev dist === 1): level = 0.7 (heavy glitch/static)
 * - Otherwise: level = 0.0 (clear signal)
 */
export function getRadiationStatus(layout, r, c) {
  let isSource = false;
  let nearbyCount = 0;

  for (const src of layout.radiationSources) {
    const cheb = Math.max(Math.abs(src.r - r), Math.abs(src.c - c));
    if (cheb === 0) {
      isSource = true;
    } else if (cheb === 1) {
      nearbyCount++;
    }
  }

  const level = isSource ? 1.0 : nearbyCount > 0 ? Math.min(0.92, 0.68 + (nearbyCount - 1) * 0.12) : 0;
  return {
    level,
    isSource,
    inRing8: nearbyCount > 0,
    nearbyCount,
  };
}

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

function countDoors(cell) {
  return (
    (cell.doors.N ? 1 : 0) +
    (cell.doors.S ? 1 : 0) +
    (cell.doors.W ? 1 : 0) +
    (cell.doors.E ? 1 : 0)
  );
}

/**
 * Generates an 8x12 grid of enclosed rooms connected by blast doors:
 *  - EXIT room strictly has ONLY 1 connecting door (degree === 1)
 *  - Explicit shortest main route from ENTRY -> EXIT is guaranteed radiation-free
 *  - Random radiation source rooms (avoiding ENTRY, EXIT, nearStart, and mainRoute)
 *  - Radiation-shielded SAFE rooms (preferring rooms adjacent to radiation sources and along mainRoute,
 *    never directly adjacent to another SAFE room so each SAFE doorway has one clear glass-shield side)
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
        isSafeRoom: false,
        onMainRoute: false,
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

  // 2. Pick EXIT from the spanning tree's farthest LEAF node (strictly 1 connecting door!)
  const treeDist = Array.from({ length: rows }, () => Array(cols).fill(-1));
  const treeQueue = [{ r: startR, c: startC, dist: 0 }];
  treeDist[startR][startC] = 0;
  let exitNode = { r: startR, c: startC, dist: 0 };
  let farthestLeaf = null;

  while (treeQueue.length > 0) {
    const cur = treeQueue.shift();
    if (cur.dist > exitNode.dist) {
      exitNode = cur;
    }
    const cell = cells[cur.r][cur.c];
    if (!(cur.r === startR && cur.c === startC) && countDoors(cell) === 1) {
      if (!farthestLeaf || cur.dist > farthestLeaf.dist) {
        farthestLeaf = cur;
      }
    }
    for (const d of DIR_LIST) {
      if (!cell.doors[d.key]) continue;
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (treeDist[nr][nc] === -1) {
        treeDist[nr][nc] = cur.dist + 1;
        treeQueue.push({ r: nr, c: nc, dist: cur.dist + 1 });
      }
    }
  }

  if (farthestLeaf) {
    exitNode = farthestLeaf;
  }

  // 3. Carve extra blast-door loops while STRICTLY preserving EXIT degree === 1
  const closedEdges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !cells[r][c].doors.E) {
        const touchesExit =
          (r === exitNode.r && c === exitNode.c) ||
          (r === exitNode.r && c + 1 === exitNode.c);
        if (!touchesExit) {
          closedEdges.push({ r, c, d: DIR.E, nr: r, nc: c + 1 });
        }
      }
      if (r + 1 < rows && !cells[r][c].doors.S) {
        const touchesExit =
          (r === exitNode.r && c === exitNode.c) ||
          (r + 1 === exitNode.r && c === exitNode.c);
        if (!touchesExit) {
          closedEdges.push({ r, c, d: DIR.S, nr: r + 1, nc: c });
        }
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

  // 4. Final BFS from ENTRY to compute shortest distances & explicit ENTRY -> EXIT main route
  const parent = Array.from({ length: rows }, () => Array(cols).fill(null));
  const queue = [{ r: startR, c: startC, dist: 0 }];
  cells[startR][startC].distanceFromStart = 0;

  while (queue.length > 0) {
    const cur = queue.shift();
    const cell = cells[cur.r][cur.c];
    for (const d of DIR_LIST) {
      if (!cell.doors[d.key]) continue;
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (cells[nr][nc].distanceFromStart === -1) {
        cells[nr][nc].distanceFromStart = cur.dist + 1;
        parent[nr][nc] = { r: cur.r, c: cur.c };
        queue.push({ r: nr, c: nc, dist: cur.dist + 1 });
      }
    }
  }

  // Reconstruct explicit ENTRY -> EXIT main route
  const mainRoute = [];
  const mainRouteSet = new Set();
  let trace = { r: exitNode.r, c: exitNode.c };
  while (trace) {
    mainRoute.push({ r: trace.r, c: trace.c, code: formatRoomCode(trace.r, trace.c) });
    mainRouteSet.add(`${trace.r}_${trace.c}`);
    cells[trace.r][trace.c].onMainRoute = true;
    trace = parent[trace.r][trace.c];
  }
  mainRoute.reverse();

  // 5. Assign base wasteland room archetypes
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (r === startR && c === startC) {
        cell.archetype = 'ENTRY';
        cell.visited = true;
      } else if (r === exitNode.r && c === exitNode.c) {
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

  // 6. Place random radiation sources (NEVER on ENTRY, EXIT, nearStart, or mainRoute!)
  const radCandidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${r}_${c}`;
      const isStart = r === startR && c === startC;
      const isExit = r === exitNode.r && c === exitNode.c;
      const nearStart = Math.max(Math.abs(r - startR), Math.abs(c - startC)) <= 1;
      if (!isStart && !isExit && !nearStart && !mainRouteSet.has(key)) {
        radCandidates.push({ r, c });
      }
    }
  }

  for (let i = radCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [radCandidates[i], radCandidates[j]] = [radCandidates[j], radCandidates[i]];
  }

  const radiationSources = [];
  const targetRadCount = CONFIG.RADIATION_SOURCE_COUNT;
  for (const cand of radCandidates) {
    if (radiationSources.length >= targetRadCount) break;
    // Keep radiation sources spaced apart (Chebyshev distance >= 2)
    const tooClose = radiationSources.some(
      (src) => Math.max(Math.abs(src.r - cand.r), Math.abs(src.c - cand.c)) < 2
    );
    if (tooClose) continue;
    cells[cand.r][cand.c].hasRadiationSource = true;
    radiationSources.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // 7. Place radiation-shielded SAFE rooms (preferring rooms with a door to a radiation room
  //    or sitting along the mainRoute, and never directly adjacent to another SAFE room)
  const safeRooms = [];
  const targetSafeCount = CONFIG.SAFE_ROOM_COUNT || 6;

  const isEligibleSafe = (r, c) => {
    const cell = cells[r][c];
    if (cell.archetype === 'ENTRY' || cell.archetype === 'EXIT') return false;
    if (cell.hasRadiationSource || cell.isSafeRoom) return false;
    // Keep safe rooms non-adjacent (Manhattan dist >= 2) so each door has at most one glass-shield side
    for (const s of safeRooms) {
      if (Math.abs(s.r - r) + Math.abs(s.c - c) < 2) return false;
    }
    return true;
  };

  // Tier A: rooms directly connected by a door to a radiation source (ideal for testing glass shield!)
  const radNeighborPool = [];
  for (const src of radiationSources) {
    const srcCell = cells[src.r][src.c];
    for (const d of DIR_LIST) {
      if (!srcCell.doors[d.key]) continue;
      const nr = src.r + d.dr;
      const nc = src.c + d.dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
        radNeighborPool.push({ r: nr, c: nc });
      }
    }
  }
  for (let i = radNeighborPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [radNeighborPool[i], radNeighborPool[j]] = [radNeighborPool[j], radNeighborPool[i]];
  }

  const maxRadAdjacentSafe = Math.min(4, targetSafeCount);
  for (const cand of radNeighborPool) {
    if (safeRooms.length >= maxRadAdjacentSafe) break;
    if (!isEligibleSafe(cand.r, cand.c)) continue;
    cells[cand.r][cand.c].archetype = 'SAFE';
    cells[cand.r][cand.c].isSafeRoom = true;
    safeRooms.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // Tier B: rooms along the mainRoute (excluding ENTRY/EXIT) so player encounters safe rooms en route
  const routePool = mainRoute.slice(1, -1);
  for (let i = routePool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [routePool[i], routePool[j]] = [routePool[j], routePool[i]];
  }
  for (const cand of routePool) {
    if (safeRooms.length >= targetSafeCount) break;
    if (!isEligibleSafe(cand.r, cand.c)) continue;
    cells[cand.r][cand.c].archetype = 'SAFE';
    cells[cand.r][cand.c].isSafeRoom = true;
    safeRooms.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // Tier C: fallback across remaining rooms if still short
  if (safeRooms.length < targetSafeCount) {
    const restPool = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        restPool.push({ r, c });
      }
    }
    for (let i = restPool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [restPool[i], restPool[j]] = [restPool[j], restPool[i]];
    }
    for (const cand of restPool) {
      if (safeRooms.length >= targetSafeCount) break;
      if (!isEligibleSafe(cand.r, cand.c)) continue;
      cells[cand.r][cand.c].archetype = 'SAFE';
      cells[cand.r][cand.c].isSafeRoom = true;
      safeRooms.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
    }
  }

  // 8. Build unique door list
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
    safeRooms,
    mainRoute,
    start: { r: startR, c: startC, code: formatRoomCode(startR, startC) },
    exit: {
      r: exitNode.r,
      c: exitNode.c,
      code: formatRoomCode(exitNode.r, exitNode.c),
      minSteps: cells[exitNode.r][exitNode.c].distanceFromStart,
      doorCount: countDoors(cells[exitNode.r][exitNode.c]),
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

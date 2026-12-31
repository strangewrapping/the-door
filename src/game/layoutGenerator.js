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
        isFalseExit: false,
        onMainRoute: false,
        visited: false,
        intelRevealed: false, // Revealed by Map Fragment (shows room type, hides radiation)
        cctvRevealed: false, // Revealed by CCTV Control Room (shows room type AND radiation)
        cctvRadKnown: false, // Radiation state captured from CCTV feed
        hasCctvCamera: false, // Mounted 3D CCTV camera in this room
        turretType: null, // null | 'sweep' | 'sound'
        wallItem: null, // null | 'crowbar' | 'suit'
        hasMapFragment: false,
        sterilizedUsed: false,
        powerUsed: false,
        vaultOpened: false,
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

  // 5b. Pick 2 decoy FALSE_EXIT rooms spread well away from ENTRY and real EXIT
  const fakeExitCount = CONFIG.FAKE_EXIT_COUNT || 2;
  const falseExits = [];
  const fakeCandidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === startR && c === startC) continue;
      if (r === exitNode.r && c === exitNode.c) continue;
      const distStart = Math.abs(r - startR) + Math.abs(c - startC);
      const distExit = Math.abs(r - exitNode.r) + Math.abs(c - exitNode.c);
      if (distStart >= 5 && distExit >= 4) {
        // Prefer rooms closer to the perimeter or dead-ends so decoys look convincing
        const doorCnt = countDoors(cells[r][c]);
        fakeCandidates.push({ r, c, score: (doorCnt === 1 ? 10 : doorCnt === 2 ? 4 : 0) + distStart * 0.5 + rng() * 3 });
      }
    }
  }
  fakeCandidates.sort((a, b) => b.score - a.score);
  for (const cand of fakeCandidates) {
    if (falseExits.length >= fakeExitCount) break;
    const tooCloseToFake = falseExits.some(
      (fe) => Math.abs(fe.r - cand.r) + Math.abs(fe.c - cand.c) < 4
    );
    if (tooCloseToFake) continue;
    cells[cand.r][cand.c].isFalseExit = true;
    cells[cand.r][cand.c].archetype = 'FALSE_EXIT';
    falseExits.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // Shuffle 3 exit candidates (1 real + 2 decoys) so player cannot infer by order
  const exitCandidates = [
    { r: exitNode.r, c: exitNode.c, code: formatRoomCode(exitNode.r, exitNode.c), isReal: true, intelKnown: null },
    ...falseExits.map((fe) => ({ ...fe, isReal: false, intelKnown: null })),
  ];
  for (let i = exitCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [exitCandidates[i], exitCandidates[j]] = [exitCandidates[j], exitCandidates[i]];
  }

  // 5c. Unified probabilistic special-room placement (can spawn 0, 1, or multiple per rule!)
  //     Non-radiation-immune special rooms are placed BEFORE radiation so radiation can also occur in them.
  const specialAssigned = new Set();
  const cctvRooms = [];
  const rollSpecialCount = (rule) => {
    let n = 0;
    const rolls = rule.rolls || 1;
    const chance = typeof rule.chance === 'number' ? rule.chance : 0.4;
    for (let i = 0; i < rolls; i++) {
      if (rng() < chance) n++;
    }
    return n;
  };

  const pickSpecialCells = (count, filterFn) => {
    if (count <= 0) return [];
    const pool = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = cells[r][c];
        const key = `${r}_${c}`;
        if (
          (r === startR && c === startC) ||
          (r === exitNode.r && c === exitNode.c) ||
          cell.isFalseExit ||
          specialAssigned.has(key)
        ) {
          continue;
        }
        if (filterFn && !filterFn(cell)) continue;
        pool.push(cell);
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picked = [];
    for (const cell of pool) {
      if (picked.length >= count) break;
      specialAssigned.add(`${cell.r}_${cell.c}`);
      picked.push(cell);
    }
    return picked;
  };

  const rules = CONFIG.SPECIAL_ROOM_RULES || [];
  let rolledSafeCount = 0;
  for (const rule of rules) {
    const count = rollSpecialCount(rule);
    if (rule.archetype === 'SAFE') {
      // SAFE rooms are placed after radiation so they prefer radiation-adjacent/mainRoute spots & stay radiation-free
      rolledSafeCount += count;
      continue;
    }
    const maxDoors = rule.maxDoors || 4;
    const picked = pickSpecialCells(count, (cell) => countDoors(cell) <= maxDoors);
    for (const cell of picked) {
      cell.archetype = rule.archetype;
      if (rule.archetype === 'VAULT' && rng() < 0.85) {
        cell.turretType = rng() < 0.5 ? 'sweep' : 'sound';
      } else if (rule.archetype === 'CCTV') {
        cctvRooms.push({ r: cell.r, c: cell.c, code: cell.code });
      }
    }
  }

  // 6. Place random radiation sources (now allowed in special rooms like POWER/STERILIZE/VAULT/TOYROOM;
  //    avoid ENTRY, EXIT, FALSE_EXIT, nearStart, and mainRoute; SAFE rooms are placed after & never irradiated)
  const radCandidates = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${r}_${c}`;
      const isStart = r === startR && c === startC;
      const isExit = r === exitNode.r && c === exitNode.c;
      const isFake = cells[r][c].isFalseExit;
      const nearStart = Math.max(Math.abs(r - startR), Math.abs(c - startC)) <= 1;
      if (!isStart && !isExit && !isFake && !nearStart && !mainRouteSet.has(key)) {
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
    // Allow occasional adjacent radiation clusters while avoiding huge 3+ clumps
    const adjCount = radiationSources.reduce(
      (acc, src) => acc + (Math.abs(src.r - cand.r) + Math.abs(src.c - cand.c) === 1 ? 1 : 0),
      0
    );
    if (adjCount >= 2) continue;
    cells[cand.r][cand.c].hasRadiationSource = true;
    radiationSources.push({ r: cand.r, c: cand.c, code: formatRoomCode(cand.r, cand.c) });
  }

  // 7. Place probabilistically rolled SAFE rooms (0..N based on SPECIAL_ROOM_RULES;
  //    preferring rooms with a door to a radiation room or along mainRoute, never adjacent to another SAFE room)
  const safeRooms = [];
  const targetSafeCount = rolledSafeCount;

  const isEligibleSafe = (r, c) => {
    const cell = cells[r][c];
    if (
      cell.archetype === 'ENTRY' ||
      cell.archetype === 'EXIT' ||
      cell.isFalseExit ||
      specialAssigned.has(`${r}_${c}`)
    ) {
      return false;
    }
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

  // 7b. Place extra auto-turrets in non-ENTRY/EXIT/SAFE/TOYROOM rooms (avoid immediate start neighbors)
  const turretPool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (
        cell.archetype === 'ENTRY' ||
        cell.archetype === 'EXIT' ||
        cell.archetype === 'TOYROOM' ||
        cell.isFalseExit ||
        cell.isSafeRoom ||
        cell.turretType
      ) {
        continue;
      }
      if (Math.max(Math.abs(r - startR), Math.abs(c - startC)) <= 1) continue;
      turretPool.push(cell);
    }
  }
  for (let i = turretPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [turretPool[i], turretPool[j]] = [turretPool[j], turretPool[i]];
  }
  const extraTurrets = CONFIG.EXTRA_TURRET_COUNT || 7;
  for (let i = 0; i < Math.min(extraTurrets, turretPool.length); i++) {
    turretPool[i].turretType = rng() < 0.5 ? 'sweep' : 'sound';
  }

  // 7c. Place wall-mounted Crowbars (transparent fire box) & Hazmat Suits (wall rack)
  //     Requires at least 1 solid wall (countDoors <= 3), avoiding ENTRY/EXIT/FALSE_EXIT/VAULT/TOYROOM/CCTV
  const wallItemPool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (
        cell.archetype === 'ENTRY' ||
        cell.archetype === 'EXIT' ||
        cell.isFalseExit ||
        cell.archetype === 'VAULT' ||
        cell.archetype === 'TOYROOM' ||
        cell.archetype === 'CCTV' ||
        countDoors(cell) > 3
      ) {
        continue;
      }
      wallItemPool.push(cell);
    }
  }
  for (let i = wallItemPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [wallItemPool[i], wallItemPool[j]] = [wallItemPool[j], wallItemPool[i]];
  }
  let crowbarCount = 0;
  const crowbarRolls = CONFIG.WALL_CROWBAR_ROLLS ?? 2;
  const crowbarChance = CONFIG.WALL_CROWBAR_CHANCE ?? 0.28;
  for (let i = 0; i < crowbarRolls; i++) {
    if (rng() < crowbarChance) crowbarCount++;
  }
  const crowbarMinDist = CONFIG.WALL_CROWBAR_MIN_DIST ?? 4;
  let placedCrowbars = 0;
  const usedWallItems = new Set();
  for (const cell of wallItemPool) {
    if (placedCrowbars >= crowbarCount) break;
    if (cell.distanceFromStart >= 0 && cell.distanceFromStart < crowbarMinDist) continue;
    cell.wallItem = 'crowbar';
    usedWallItems.add(`${cell.r}_${cell.c}`);
    placedCrowbars++;
  }
  const suitCount = CONFIG.WALL_SUIT_COUNT || 3;
  let placedSuits = 0;
  for (const cell of wallItemPool) {
    if (placedSuits >= suitCount) break;
    if (usedWallItems.has(`${cell.r}_${cell.c}`)) continue;
    cell.wallItem = 'suit';
    usedWallItems.add(`${cell.r}_${cell.c}`);
    placedSuits++;
  }

  // 7d. Place interactive Map Fragments across rooms
  const fragPool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (cell.archetype === 'ENTRY' || cell.archetype === 'EXIT' || cell.isFalseExit) continue;
      fragPool.push(cell);
    }
  }
  for (let i = fragPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [fragPool[i], fragPool[j]] = [fragPool[j], fragPool[i]];
  }
  const fragCount = CONFIG.MAP_FRAGMENT_COUNT || 12;
  for (let i = 0; i < Math.min(fragCount, fragPool.length); i++) {
    fragPool[i].hasMapFragment = true;
  }

  // 7e. If at least one CCTV room exists on the map, mount cameras in 9 random rooms
  const monitoredRooms = [];
  if (cctvRooms.length > 0) {
    const camPool = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = cells[r][c];
        if (
          cell.archetype === 'ENTRY' ||
          cell.archetype === 'EXIT' ||
          cell.isFalseExit ||
          cell.archetype === 'CCTV'
        ) {
          continue;
        }
        camPool.push(cell);
      }
    }
    for (let i = camPool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [camPool[i], camPool[j]] = [camPool[j], camPool[i]];
    }
    const camCount = Math.min(CONFIG.CCTV_MONITOR_COUNT || 9, camPool.length);
    for (let i = 0; i < camCount; i++) {
      const target = camPool[i];
      target.hasCctvCamera = true;
      monitoredRooms.push({
        r: target.r,
        c: target.c,
        code: target.code,
        camCorner: Math.floor(rng() * 4),
      });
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
    cctvRooms,
    monitoredRooms,
    falseExits,
    exitCandidates,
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
 * Doorway-aware bounded radiation contagion spread:
 * - Primary radiation sources (`hasRadiationSource`) creep outward along connected doorways.
 * - A source can contaminate rooms at most `CONFIG.RAD_SPREAD_MAX_DEPTH` (2) doorway steps away.
 * - Depth-2 rooms are only reachable once their intermediate depth-1 room is already contaminated.
 * - Any player-sealed room (`radiationSealed`), Safe Room (`isSafeRoom`), ENTRY, or EXIT
 *   completely blocks contamination from entering OR passing through it.
 * Returns an array of newly contaminated cells.
 */
export function spreadDynamicRadiation(layout, playerRoom, rngFn = Math.random) {
  const maxDepth = CONFIG.RAD_SPREAD_MAX_DEPTH ?? 2;
  const batchCount = CONFIG.RAD_SPREAD_BATCH_COUNT ?? 2;
  const rows = layout.rows;
  const cols = layout.cols;

  const isImmune = (cell) =>
    !cell ||
    cell.isSafeRoom ||
    cell.radiationSealed ||
    cell.archetype === 'SAFE' ||
    cell.archetype === 'ENTRY' ||
    cell.archetype === 'EXIT';

  // Multi-source BFS from all primary radiation sources along connected doorways
  const visitedDepth = Array.from({ length: rows }, () => Array(cols).fill(99));
  const queue = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (layout.cells[r][c].hasRadiationSource) {
        visitedDepth[r][c] = 0;
        queue.push({ r, c, depth: 0 });
      }
    }
  }

  const frontierDepth1 = [];
  const frontierDepth2 = [];
  const seenCandidate = new Set();

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.depth >= maxDepth) continue;
    const curCell = layout.cells[cur.r][cur.c];

    // Only primary sources (depth 0) or ALREADY contaminated rooms (depth 1) can propagate further
    const canPropagateFromCur =
      cur.depth === 0 ? curCell.hasRadiationSource : curCell.radiationContaminated && !curCell.radiationSealed;
    if (!canPropagateFromCur) continue;

    for (const d of DIR_LIST) {
      if (!curCell.doors[d.key]) continue;
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const nextCell = layout.cells[nr][nc];
      if (isImmune(nextCell) || nextCell.hasRadiationSource) continue;

      const nextDepth = cur.depth + 1;
      if (nextDepth < visitedDepth[nr][nc]) {
        visitedDepth[nr][nc] = nextDepth;
        if (nextCell.radiationContaminated) {
          // Already contaminated: can relay contamination onward if nextDepth < maxDepth
          if (nextDepth < maxDepth) {
            queue.push({ r: nr, c: nc, depth: nextDepth });
          }
        } else {
          // Clean frontier room eligible to be contaminated on this tick
          const key = `${nr}_${nc}`;
          const isPlayerStandingHere = playerRoom && nr === playerRoom.r && nc === playerRoom.c;
          if (!seenCandidate.has(key) && !isPlayerStandingHere) {
            seenCandidate.add(key);
            if (nextDepth === 1) frontierDepth1.push(nextCell);
            else frontierDepth2.push(nextCell);
          }
        }
      }
    }
  }

  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rngFn() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  };
  shuffle(frontierDepth1);
  shuffle(frontierDepth2);

  // Prefer depth-1 doorway neighbors first, then depth-2 creep
  const ordered = [...frontierDepth1, ...frontierDepth2];
  const infected = [];
  for (let i = 0; i < Math.min(batchCount, ordered.length); i++) {
    const pick = ordered[i];
    pick.radiationContaminated = true;
    infected.push(pick);
  }
  return infected;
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

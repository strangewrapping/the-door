import { CONFIG, DIR_LIST } from '../src/game/config.js';
import {
  generateLayout,
  getRadiationStatus,
  spreadDynamicRadiation,
  createRng,
} from '../src/game/layoutGenerator.js';

/**
 * Simulates a realistic human player navigating SECTOR 8x12 under Fog of War:
 *  - Knows ONLY visited rooms, their doors, and the 3 candidate exit coordinates (doesn't know which is real)
 *  - Uses camcorder readings (inRing8 / nearbyCount) for Minesweeper-style risk inference:
 *      * nearbyCount === 0 => marks all 8 surrounding rooms 100% SAFE
 *      * nearbyCount > 0   => distributes suspicion across unvisited 8-ring cells
 *      * Safe Room doors   => free peek across glass without entering
 *  - Navigates toward the nearest unvisited candidate exit via Dijkstra over known + frontier nodes,
 *    preferring safe/low-risk doors but willing to sprint through a radiation room (~38% dose)
 *    when detours are too costly or blocked.
 *  - If a candidate exit turns out to be a FALSE_EXIT, crosses it off and re-targets the next candidate.
 */
function simulateSingleRun(seed, spreadEveryDoors = 0) {
  const layout = generateLayout(seed);
  const simRng = createRng(seed * 7919 + 31);
  const R = layout.rows;
  const C = layout.cols;

  const keyOf = (r, c) => `${r}_${c}`;
  const visited = new Set();
  const knownSafe = new Set();
  const knownRad = new Set();
  const readings = new Map(); // key -> { r, c, nearbyCount }
  const remainingCandidates = layout.exitCandidates.map((e) => ({ ...e }));

  let curR = layout.start.r;
  let curC = layout.start.c;
  let doorOpens = 0;
  let radRoomsEntered = 0;
  let radDose = 0;
  let dynamicSpreads = 0;
  let falseExitsChecked = 0;

  const observeCurrentRoom = (r, c) => {
    const k = keyOf(r, c);
    visited.add(k);
    const cell = layout.cells[r][c];
    cell.visited = true;

    if (cell.hasRadiationSource) {
      knownRad.add(k);
    } else {
      knownSafe.add(k);
    }

    // Camcorder scan reading
    const status = getRadiationStatus(layout, r, c);
    readings.set(k, { r, c, nearbyCount: status.nearbyCount });

    if (status.nearbyCount === 0) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < R && nc >= 0 && nc < C) {
            knownSafe.add(keyOf(nr, nc));
          }
        }
      }
    }

    // Safe Room transparent glass shield lets player peek adjacent rooms for free
    if (cell.isSafeRoom) {
      for (const d of DIR_LIST) {
        if (!cell.doors[d.key]) continue;
        const nr = r + d.dr;
        const nc = c + d.dc;
        const nk = keyOf(nr, nc);
        if (layout.cells[nr][nc].hasRadiationSource) knownRad.add(nk);
        else knownSafe.add(nk);
      }
    }
  };

  // Compute Minesweeper-style suspicion score (0..1) for an unvisited cell
  const estimateRisk = (r, c) => {
    const k = keyOf(r, c);
    if (knownRad.has(k)) return 1.0;
    if (knownSafe.has(k)) return 0.0;

    let maxRisk = 0.08; // base prior for completely unprobed dark rooms
    for (const rd of readings.values()) {
      if (rd.nearbyCount <= 0) continue;
      if (Math.max(Math.abs(rd.r - r), Math.abs(rd.c - c)) !== 1) continue;

      let unknownInRing = 0;
      let knownRadInRing = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = rd.r + dr;
          const nc = rd.c + dc;
          if (nr < 0 || nr >= R || nc < 0 || nc >= C) continue;
          const nk = keyOf(nr, nc);
          if (knownRad.has(nk)) knownRadInRing++;
          else if (!knownSafe.has(nk)) unknownInRing++;
        }
      }
      const remainingRad = Math.max(0, rd.nearbyCount - knownRadInRing);
      if (remainingRad === 0) return 0.0;
      if (unknownInRing > 0) {
        maxRisk = Math.max(maxRisk, Math.min(1.0, remainingRad / unknownInRing));
      }
    }
    return maxRisk;
  };

  // Dijkstra from (curR, curC) through visited rooms to all reachable unvisited frontier rooms
  const pickNextStepToward = (target) => {
    const dist = new Map();
    const prev = new Map();
    const pq = [{ r: curR, c: curC, cost: 0 }];
    const startK = keyOf(curR, curC);
    dist.set(startK, 0);

    const frontier = [];

    while (pq.length > 0) {
      pq.sort((a, b) => a.cost - b.cost);
      const u = pq.shift();
      const uk = keyOf(u.r, u.c);
      if (u.cost > (dist.get(uk) ?? Infinity)) continue;

      // Stop expanding past unvisited frontier nodes (player doesn't know their doors yet)
      if (!visited.has(uk)) {
        frontier.push(u);
        continue;
      }

      const cell = layout.cells[u.r][u.c];
      for (const d of DIR_LIST) {
        if (!cell.doors[d.key]) continue;
        const nr = u.r + d.dr;
        const nc = u.c + d.dc;
        const nk = keyOf(nr, nc);

        let stepCost = 1.0;
        if (knownRad.has(nk)) {
          stepCost = radDose + 38 >= 100 ? 60.0 : 9.5;
        } else if (!visited.has(nk)) {
          const risk = estimateRisk(nr, nc);
          stepCost = 1.2 + risk * (radDose + 38 >= 100 ? 22.0 : 7.5);
        }

        const ncCost = u.cost + stepCost;
        if (ncCost < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, ncCost);
          prev.set(nk, uk);
          pq.push({ r: nr, c: nc, cost: ncCost });
        }
      }
    }

    if (frontier.length === 0) return null;

    // Choose the frontier node minimizing (pathCost + heuristic distance to target candidate)
    let best = null;
    let bestScore = Infinity;
    for (const f of frontier) {
      const manhattan = Math.abs(f.r - target.r) + Math.abs(f.c - target.c);
      // Direct hit on the target candidate gets highest priority
      const score = f.cost + manhattan * 1.45;
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }

    if (!best) return null;

    // Trace back the first step from (curR, curC)
    let traceK = keyOf(best.r, best.c);
    while (prev.get(traceK) && prev.get(traceK) !== startK) {
      traceK = prev.get(traceK);
    }
    const [nr, nc] = traceK.split('_').map(Number);
    return { r: nr, c: nc };
  };

  observeCurrentRoom(curR, curC);

  const MAX_STEPS = 220;
  let escaped = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    if (curR === layout.exit.r && curC === layout.exit.c) {
      escaped = true;
      break;
    }

    // Remove visited false exits from candidate list
    for (let i = remainingCandidates.length - 1; i >= 0; i--) {
      const cand = remainingCandidates[i];
      if (!cand.isReal && visited.has(keyOf(cand.r, cand.c))) {
        remainingCandidates.splice(i, 1);
        falseExitsChecked++;
      }
    }

    // Pick nearest remaining candidate exit by Manhattan distance
    remainingCandidates.sort(
      (a, b) =>
        Math.abs(a.r - curR) + Math.abs(a.c - curC) -
        (Math.abs(b.r - curR) + Math.abs(b.c - curC))
    );
    const target = remainingCandidates[0];
    if (!target) break;

    const next = pickNextStepToward(target);
    if (!next) break;

    // Open door & move into next room
    doorOpens++;
    curR = next.r;
    curC = next.c;

    // Dynamic radiation spread check
    if (
      spreadEveryDoors > 0 &&
      dynamicSpreads < CONFIG.RAD_SPREAD_MAX_EXTRA &&
      doorOpens % spreadEveryDoors === 0
    ) {
      const leaked = spreadDynamicRadiation(layout, { r: curR, c: curC }, simRng);
      if (leaked) {
        dynamicSpreads++;
        // Invalidate old cached "knownSafe" for unvisited rooms since a new leak appeared
        for (const k of Array.from(knownSafe)) {
          if (!visited.has(k)) knownSafe.delete(k);
        }
      }
    }

    const nextCell = layout.cells[curR][curC];
    if (nextCell.hasRadiationSource) {
      radRoomsEntered++;
      // Sprinting across a 16m radiation room (~1.6s at 24%/s => ~38% dose)
      radDose += 38;
      if (radDose >= CONFIG.RAD_DOSE_MAX) {
        break;
      }
    }

    observeCurrentRoom(curR, curC);
  }

  return {
    escaped,
    doorOpens,
    visitedCount: visited.size,
    radRoomsEntered,
    radDose,
    dynamicSpreads,
    falseExitsChecked,
    minShortestSteps: layout.exit.minSteps,
  };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function runBatch(runs = 500, spreadEveryDoors = 0) {
  const results = [];
  for (let i = 0; i < runs; i++) {
    results.push(simulateSingleRun(1000 + i * 17, spreadEveryDoors));
  }
  const escapedRuns = results.filter((r) => r.escaped);
  const opens = escapedRuns.map((r) => r.doorOpens).sort((a, b) => a - b);
  const visited = escapedRuns.map((r) => r.visitedCount);
  const shortest = results.map((r) => r.minShortestSteps);
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  return {
    spreadEveryDoors,
    runs,
    escapeRate: ((escapedRuns.length / runs) * 100).toFixed(1) + '%',
    avgShortestRoute: avg(shortest).toFixed(1),
    meanDoorOpens: avg(opens).toFixed(1),
    p25Opens: percentile(opens, 0.25),
    medianOpens: percentile(opens, 0.5),
    p75Opens: percentile(opens, 0.75),
    p90Opens: percentile(opens, 0.9),
    avgVisited: avg(visited).toFixed(1),
    avgRadEntered: avg(escapedRuns.map((r) => r.radRoomsEntered)).toFixed(2),
    avgSpreads: avg(escapedRuns.map((r) => r.dynamicSpreads)).toFixed(1),
    avgFalseExits: avg(escapedRuns.map((r) => r.falseExitsChecked)).toFixed(2),
  };
}

const N = Number(process.argv[2]) || 500;
console.log(`\n=== SECTOR 8x12 玩家推理逃生模拟 (N=${N}, 初始辐射源=${CONFIG.RADIATION_SOURCE_COUNT}, 3选1真假出口) ===\n`);

const configs = [0, 5, 6, 7, 8, 10, 12];
const rows = configs.map((k) => runBatch(N, k));
console.table(rows);

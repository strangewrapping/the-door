const STORAGE_KEY = 'sector8x12_telemetry_v1';
const MAX_HISTORY = 100;

export function formatDuration(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export class RunTelemetry {
  constructor() {
    this.reset(0);
    this.lastRecord = null;
  }

  reset(seed) {
    this.seed = seed;
    this.elapsedSec = 0;
    this.recorded = false;
    this.outcome = null;
    this.searchesCompleted = 0;
    this.lootFound = { battery: 0, antirad: 0, empty: 0 };
    this.itemsUsed = { battery: 0, antirad: 0 };
    this.camcorderRaises = 0;
    this.falseExitsVisited = new Set();
    this.radRoomsEntered = new Set();
  }

  tick(dt, active) {
    if (active && !this.recorded) {
      this.elapsedSec += dt;
    }
  }

  recordSearch(loot) {
    if (this.recorded) return;
    this.searchesCompleted++;
    if (loot === 'battery') this.lootFound.battery++;
    else if (loot === 'antirad') this.lootFound.antirad++;
    else this.lootFound.empty++;
  }

  recordItemUse(kind) {
    if (this.recorded) return;
    if (kind === 'battery') this.itemsUsed.battery++;
    else if (kind === 'antirad') this.itemsUsed.antirad++;
  }

  recordCamcorderRaise() {
    if (this.recorded) return;
    this.camcorderRaises++;
  }

  recordFalseExit(code) {
    if (this.recorded) return;
    this.falseExitsVisited.add(code);
  }

  recordRadRoom(code) {
    if (this.recorded) return;
    this.radRoomsEntered.add(code);
  }

  finalize(outcome, snapshot) {
    if (this.recorded && this.lastRecord) {
      return this.lastRecord;
    }
    this.recorded = true;
    this.outcome = outcome;

    const radDosePct = Number(Math.max(0, Math.min(100, snapshot.radDose)).toFixed(1));
    const healthRemainingPct = Number(Math.max(0, 100 - radDosePct).toFixed(1));
    const camBatteryPct = Number(Math.max(0, Math.min(100, snapshot.camBattery)).toFixed(1));
    const elapsedSec = Number(this.elapsedSec.toFixed(1));

    const record = {
      id: `run_${Date.now()}`,
      timestamp: new Date().toISOString(),
      outcome, // 'WIN' | 'DEATH'
      seed: this.seed,
      elapsedSec,
      elapsedFormatted: formatDuration(elapsedSec),
      roomsVisited: snapshot.visitedCount,
      doorsOpened: snapshot.doorOpenCount,
      radSpreads: snapshot.dynamicSpreadCount,
      falseExitsHit: this.falseExitsVisited.size,
      radRoomsEntered: this.radRoomsEntered.size,
      searchesCompleted: this.searchesCompleted,
      lootFound: { ...this.lootFound },
      itemsUsed: { ...this.itemsUsed },
      camcorderRaises: this.camcorderRaises,
      endState: {
        healthRemainingPct,
        radDosePct,
        camBatteryPct,
        invBattery: snapshot.invBattery,
        invAntirad: snapshot.invAntirad,
      },
    };

    this.lastRecord = record;
    this._saveToHistory(record);
    return record;
  }

  _saveToHistory(record) {
    try {
      const list = this.getHistory();
      list.push(record);
      if (list.length > MAX_HISTORY) {
        list.splice(0, list.length - MAX_HISTORY);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  getHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  getHistorySummary() {
    const list = this.getHistory();
    const wins = list.filter((r) => r.outcome === 'WIN').length;
    const deaths = list.filter((r) => r.outcome === 'DEATH').length;
    return { total: list.length, wins, deaths };
  }

  formatRecordText(rec) {
    if (!rec) return '';
    const status = rec.outcome === 'WIN' ? '通关' : '辐射致死';
    return [
      `[SECTOR 8x12 遥测] 结果:${status} | 种子:#${rec.seed} | 耗时:${rec.elapsedFormatted}`,
      `探索:${rec.roomsVisited}/96 房 | 开门:${rec.doorsOpened} 次 | 扩散:${rec.radSpreads} 次 | 假出口:${rec.falseExitsHit} | 进辐射房:${rec.radRoomsEntered}`,
      `搜刮:${rec.searchesCompleted} 次 (电池+${rec.lootFound.battery}, 针+${rec.lootFound.antirad}, 空:${rec.lootFound.empty})`,
      `消耗道具: 电池×${rec.itemsUsed.battery}, 抗辐射针×${rec.itemsUsed.antirad} | 举镜:${rec.camcorderRaises} 次`,
      `结算剩余: 健康 ${rec.endState.healthRemainingPct}% (辐射 ${rec.endState.radDosePct}%) | 录像机电量 ${rec.endState.camBatteryPct}% | 背包 电池×${rec.endState.invBattery} / 针×${rec.endState.invAntirad}`,
    ].join('\n');
  }

  renderSummaryHtml(rec) {
    if (!rec) return '';
    return `
      <div class="telemetry-title">本局数据记录 // RUN TELEMETRY (#${rec.seed})</div>
      <div class="telemetry-grid">
        <div class="tel-item"><span>消耗时间</span><b>${rec.elapsedFormatted}</b></div>
        <div class="tel-item"><span>探索 / 开门</span><b>${rec.roomsVisited} 房 / ${rec.doorsOpened} 门</b></div>
        <div class="tel-item"><span>搜刮次数</span><b>${rec.searchesCompleted} 次 (🔋${rec.lootFound.battery} 💉${rec.lootFound.antirad} 空${rec.lootFound.empty})</b></div>
        <div class="tel-item"><span>已使用道具</span><b>🔋×${rec.itemsUsed.battery} · 💉×${rec.itemsUsed.antirad}</b></div>
        <div class="tel-item"><span>结算血量 / 辐射</span><b>${rec.endState.healthRemainingPct}% (辐射 ${rec.endState.radDosePct}%)</b></div>
        <div class="tel-item"><span>剩余电量 / 背包</span><b>📹${rec.endState.camBatteryPct}% · 🔋${rec.endState.invBattery} · 💉${rec.endState.invAntirad}</b></div>
        <div class="tel-item"><span>录像机举镜</span><b>${rec.camcorderRaises} 次</b></div>
        <div class="tel-item"><span>辐射房 / 假出口</span><b>进 ${rec.radRoomsEntered} 间 · 踩 ${rec.falseExitsHit} 假</b></div>
      </div>
    `;
  }

  exportHistoryJson() {
    const list = this.getHistory();
    const payload = {
      exportedAt: new Date().toISOString(),
      totalRuns: list.length,
      runs: list,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    a.href = url;
    a.download = `sector8x12-telemetry-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return list.length;
  }
}

import { CONFIG } from './config.js';

/**
 * Unified item catalog for tools & consumables.
 * Future items only need an entry here — no extra dedicated hotkeys needed!
 */
export const ITEM_CATALOG = {
  keycard: {
    id: 'keycard',
    name: '权限门卡',
    short: '门卡',
    icon: '💳',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="2.5" y="5" width="19" height="14" rx="1.5"/><line x1="2.5" y1="9.2" x2="21.5" y2="9.2"/><rect x="5.5" y="12.2" width="4.5" height="3.4" stroke="#e5a445"/><line x1="12.5" y1="13" x2="18.5" y2="13"/><line x1="12.5" y1="15.5" x2="16.5" y2="15.5"/></svg>`,
    category: 'tool',
    stackable: false,
    desc: '对准防爆门或透明隔离门按对应鼠标键刷卡开关。',
  },
  camcorder: {
    id: 'camcorder',
    name: '废土录像机',
    short: '录像机',
    icon: '📹',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="2.5" y="7" width="13.5" height="10" rx="1"/><polygon points="16,9.5 21.5,7 21.5,17 16,14.5"/><circle cx="7.5" cy="12" r="2.2" stroke="#59c4d4"/><circle cx="13" cy="9.5" r="0.9" fill="#e04a3a" stroke="none"/><line x1="5" y1="4.5" x2="12" y2="4.5"/></svg>`,
    category: 'tool',
    stackable: false,
    chargeable: true,
    maxCharge: CONFIG.CAMCORDER_BATTERY_MAX,
    desc: '按对应鼠标键举起对准舱门探测辐射。可在背包内将「应急电池」拖到本道具上充电。',
  },
  map: {
    id: 'map',
    name: '战术地图',
    short: '地图',
    icon: '🗺️',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"><rect x="3" y="4" width="18" height="16" rx="1"/><line x1="9" y1="4" x2="9" y2="20" opacity="0.5"/><line x1="15" y1="4" x2="15" y2="20" opacity="0.5"/><line x1="3" y1="9.5" x2="21" y2="9.5" opacity="0.5"/><line x1="3" y1="14.5" x2="21" y2="14.5" opacity="0.5"/><polygon points="12,10.5 14,13.5 10,13.5" fill="#e5a445" stroke="none"/></svg>`,
    category: 'tool',
    stackable: false,
    desc: '按对应鼠标键举起查看 8×12 设施网格、已探索区域与线索标记。',
  },
  crowbar: {
    id: 'crowbar',
    name: '重型撬棍',
    short: '撬棍',
    icon: '🔧',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"><path d="M5 19 L16.5 7.5 C18 6 19.5 6 20.5 7.5" stroke="#e04a3a"/><path d="M4 20 L7 17" stroke="currentColor"/><path d="M16 5.5 L19.5 5.5" stroke="currentColor" stroke-width="1.6"/></svg>`,
    category: 'tool',
    stackable: false,
    desc: '按对应鼠标键挥击摧毁自动炮塔，持有时可极速撬开保险箱。',
  },
  battery: {
    id: 'battery',
    name: '应急电池',
    short: '电池',
    icon: '🔋',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="6" y="5.5" width="12" height="15" rx="1"/><rect x="9.5" y="3" width="5" height="2.5"/><path d="M12.5 9.2 L9.8 13.4 H12.4 L11.5 17.2 L14.4 12.6 H11.8 Z" fill="#e5a445" stroke="none"/></svg>`,
    category: 'consumable',
    stackable: false,
    dragToCharge: true,
    chargeAmount: CONFIG.BATTERY_RESTORE_AMOUNT,
    desc: '在背包中拖到带电道具（如录像机）上充能 +25%；拿在手上按鼠标键可给另一只手的用电道具充电。',
  },
  antirad: {
    id: 'antirad',
    name: '抗辐射针',
    short: '抗辐射',
    icon: '💉',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><line x1="17.5" y1="6.5" x2="21" y2="3"/><line x1="14.5" y1="5.5" x2="18.5" y2="9.5"/><path d="M15.5 8.5 L8.5 15.5 L6.5 13.5 L13.5 6.5 Z" stroke="#59c4d4"/><line x1="7.5" y1="14.5" x2="4" y2="18"/><line x1="3" y1="19" x2="5" y2="21"/></svg>`,
    category: 'consumable',
    stackable: false,
    dragToBody: true,
    bodyActionText: `清除 ${CONFIG.ANTIRAD_HEAL_AMOUNT}% 辐射剂量`,
    desc: `拖到身体状态上立即注射，或装备到手上按左右键注射，清除 ${CONFIG.ANTIRAD_HEAL_AMOUNT}% 辐射。`,
  },
  bandage: {
    id: 'bandage',
    name: '医用绷带',
    short: '绷带',
    icon: '🩹',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="4" y="5.5" width="16" height="13" rx="1.5"/><line x1="12" y1="8.5" x2="12" y2="15.5" stroke="#e04a3a" stroke-width="2.2"/><line x1="8.5" y1="12" x2="15.5" y2="12" stroke="#e04a3a" stroke-width="2.2"/></svg>`,
    category: 'consumable',
    stackable: false,
    dragToBody: true,
    bodyActionText: `恢复 ${CONFIG.BANDAGE_HEAL_AMOUNT} 点生命值`,
    desc: `拖到身体状态上立即包扎，或装备到手上按左右键使用，恢复 ${CONFIG.BANDAGE_HEAL_AMOUNT} 点生命值。`,
  },
  adrenaline: {
    id: 'adrenaline',
    name: '肾上腺素',
    short: '肾上腺素',
    icon: '⚡',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="8.5" y="4" width="7" height="14" rx="1"/><line x1="12" y1="18" x2="12" y2="21.5"/><path d="M12.6 6.8 L10 11.4 H12.4 L11.4 15.2 L14.2 10.6 H11.8 Z" fill="#e5a445" stroke="none"/></svg>`,
    category: 'consumable',
    stackable: false,
    dragToBody: true,
    bodyActionText: `${CONFIG.ADRENALINE_DURATION_SEC}s 移速与交互大幅加速`,
    desc: `拖到身体状态上立即注射，或装备到手上按左右键注射，${CONFIG.ADRENALINE_DURATION_SEC} 秒内大幅提速。`,
  },
  ball: {
    id: 'ball',
    name: '橡胶小球',
    short: '小球',
    icon: '🟠',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="6.5" stroke="#e5a445"/><path d="M7 9.5 C10 11 14 11 17 9.5" opacity="0.7"/><circle cx="12" cy="12" r="9.5" stroke-dasharray="2 3" opacity="0.45"/></svg>`,
    category: 'consumable',
    stackable: false,
    desc: '装备到左手或右手后按对应鼠标键掷出，落点声响可吸引听声辨位炮塔，落地后可走近按 E 拾回。',
  },
  decon_canister: {
    id: 'decon_canister',
    name: '正压封堵罐',
    short: '封堵罐',
    icon: '🧪',
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"><rect x="7" y="6.5" width="10" height="14" rx="1.5"/><path d="M9.5 6.5 V4 H14.5 V6.5"/><line x1="14.5" y1="4.8" x2="17.5" y2="3.5" stroke="#e5a445"/><path d="M12 10.5 L15 12.2 V15.2 C15 17 13.7 18.1 12 18.6 C10.3 18.1 9 17 9 15.2 V12.2 Z" stroke="#59c4d4"/></svg>`,
    category: 'consumable',
    stackable: false,
    desc: '装备到手上按对应鼠标键释放中和气溶胶：立即清除当前房间的蔓延污染，并永久阻断所有经过本房间的污染路径（无法清除原生辐射源）。',
  },
};

export class InventoryManager {
  constructor() {
    this.leftSize = 1;
    this.rightSize = 5;
    this.bagSize = 16;
    this.leftSlots = [];
    this.rightSlots = [];
    this.bagSlots = [];
    this.activeLeftIdx = 0;
    this.activeRightIdx = 0;
    this.reset();
  }

  reset() {
    this.leftSlots = Array(this.leftSize).fill(null);
    this.rightSlots = Array(this.rightSize).fill(null);
    this.bagSlots = Array(this.bagSize).fill(null);

    this.leftSlots[0] = { id: 'map', count: 1 };
    this.rightSlots[0] = { id: 'keycard', count: 1 };
    this.rightSlots[1] = { id: 'camcorder', count: 1 };
    this.bagSlots[0] = { id: 'decon_canister', count: 1 };

    this.activeLeftIdx = 0;
    this.activeRightIdx = 0;
  }

  _arr(zone) {
    if (zone === 'left') return this.leftSlots;
    if (zone === 'right') return this.rightSlots;
    return this.bagSlots;
  }

  getSlot(zone, idx) {
    const arr = this._arr(zone);
    if (idx < 0 || idx >= arr.length) return null;
    return arr[idx];
  }

  setSlot(zone, idx, item) {
    const arr = this._arr(zone);
    if (idx < 0 || idx >= arr.length) return;
    arr[idx] = item;
  }

  getActiveSlot(hand) {
    if (hand === 'left') return this.leftSlots[this.activeLeftIdx] || null;
    return this.rightSlots[this.activeRightIdx] || null;
  }

  getActiveItemId(hand) {
    const s = this.getActiveSlot(hand);
    return s ? s.id : null;
  }

  hasItem(itemId) {
    return this.getItemCount(itemId) > 0;
  }

  getItemCount(itemId) {
    let total = 0;
    for (const arr of [this.leftSlots, this.rightSlots, this.bagSlots]) {
      for (const s of arr) {
        if (s && s.id === itemId) total += s.count;
      }
    }
    return total;
  }

  addItem(itemId, count = 1) {
    const def = ITEM_CATALOG[itemId];
    if (!def || count <= 0) return false;

    if (def.category === 'tool') {
      if (this.hasItem(itemId)) return false;
      // Tools prefer empty right hand slot -> left hand slot -> bag
      for (const arr of [this.rightSlots, this.leftSlots, this.bagSlots]) {
        const empty = arr.findIndex((s) => !s);
        if (empty !== -1) {
          arr[empty] = { id: itemId, count: 1 };
          return true;
        }
      }
      return false;
    }

    // No stacking: each unit occupies its own individual slot (prefer empty right hand -> bag -> left)
    let added = 0;
    for (let k = 0; k < count; k++) {
      let placed = false;
      for (const arr of [this.rightSlots, this.bagSlots, this.leftSlots]) {
        const empty = arr.findIndex((s) => !s);
        if (empty !== -1) {
          arr[empty] = { id: itemId, count: 1 };
          added++;
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
    return added > 0;
  }

  consumeFromSlot(zone, idx, amount = 1) {
    const arr = this._arr(zone);
    const slot = arr[idx];
    if (!slot || slot.count < amount) return false;
    slot.count -= amount;
    if (slot.count <= 0) {
      arr[idx] = null;
    }
    return true;
  }

  consumeActiveHand(hand, amount = 1) {
    const idx = hand === 'left' ? this.activeLeftIdx : this.activeRightIdx;
    return this.consumeFromSlot(hand, idx, amount);
  }

  moveOrSwap(fromZone, fromIdx, toZone, toIdx) {
    if (fromZone === toZone && fromIdx === toIdx) return false;
    const src = this.getSlot(fromZone, fromIdx);
    const dst = this.getSlot(toZone, toIdx);
    if (!src) return false;

    // Strict 1-item-per-slot (no stacking)
    this.setSlot(toZone, toIdx, src);
    this.setSlot(fromZone, fromIdx, dst);
    return true;
  }

  quickTransfer(zone, idx) {
    const src = this.getSlot(zone, idx);
    if (!src) return false;
    const targetZones = zone === 'bag' ? ['right', 'left'] : ['bag'];

    // Strict 1-item-per-slot: move into first empty slot in target zone
    for (const tz of targetZones) {
      const arr = this._arr(tz);
      const emptyIdx = arr.findIndex((s) => !s);
      if (emptyIdx !== -1) {
        arr[emptyIdx] = src;
        this.setSlot(zone, idx, null);
        return true;
      }
    }
    return false;
  }

  selectHandSlot(hand, idx) {
    if (hand === 'left') {
      if (idx < 0 || idx >= this.leftSize) return false;
      this.activeLeftIdx = idx;
      return true;
    }
    if (idx < 0 || idx >= this.rightSize) return false;
    this.activeRightIdx = idx;
    return true;
  }

  cycleHand(hand, dir = 1) {
    const arr = hand === 'left' ? this.leftSlots : this.rightSlots;
    const cur = hand === 'left' ? this.activeLeftIdx : this.activeRightIdx;
    const nonEmpty = [];
    for (let i = 0; i < arr.length; i++) {
      if (arr[i]) nonEmpty.push(i);
    }
    if (nonEmpty.length === 0) return cur;
    const curPos = nonEmpty.indexOf(cur);
    let nextIdx;
    if (curPos === -1) {
      nextIdx = dir >= 0 ? nonEmpty[0] : nonEmpty[nonEmpty.length - 1];
    } else {
      nextIdx = nonEmpty[(curPos + dir + nonEmpty.length) % nonEmpty.length];
    }
    if (hand === 'left') this.activeLeftIdx = nextIdx;
    else this.activeRightIdx = nextIdx;
    return nextIdx;
  }

  swapActiveHands() {
    const tmp = this.leftSlots[this.activeLeftIdx];
    this.leftSlots[this.activeLeftIdx] = this.rightSlots[this.activeRightIdx];
    this.rightSlots[this.activeRightIdx] = tmp;
  }
}

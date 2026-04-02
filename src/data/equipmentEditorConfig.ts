/**
 * 模块：src/data/equipmentEditorConfig.ts
 * 作用：集中定义装备名称、基础价格以及可选的数值覆写项。
 * 说明：你可以直接在本文件修改装备显示名和属性，不需要改其他逻辑文件。
 */
import type { InventoryItem } from '../state/gameState';

export type EquipmentNumericStatKey =
  | 'attackBonus'
  | 'defenseBonus'
  | 'hpBonus'
  | 'armorBonus'
  | 'shieldBonus'
  | 'speedBonus'
  | 'attackSpeedBonus'
  | 'attackRangeBonus'
  | 'moveSpeedBonus'
  | 'cargoBonus'
  | 'energyBonus'
  | 'energyRegenBonus'
  | 'shieldRegenBonus'
  | 'shieldRegenRatioBonus'
  | 'shieldResistBonus'
  | 'armorResistBonus'
  | 'hullResistBonus'
  | 'hpRepairBonus'
  | 'armorRepairBonus'
  | 'shieldRepairBonus'
  | 'remoteShieldRepairBonus'
  | 'remoteArmorRepairBonus'
  | 'remoteEnergyRepairBonus'
  | 'energyDrainBonus'
  | 'activeEnergyCostPerSecond'
  | 'activePower'
  | 'value';

export interface EquipmentEditorEntry {
  displayName: string;
  basePrice?: number;
  basePriceMultiplier?: number;
  statFlat?: Partial<Record<EquipmentNumericStatKey, number>>;
  statPerLevel?: Partial<Record<EquipmentNumericStatKey, number>>;
  statMultiplier?: Partial<Record<EquipmentNumericStatKey, number>>;
}

/**
 * 装备编辑表：
 * - displayName：装备最终显示名
 * - basePrice：直接覆盖基础价格
 * - basePriceMultiplier：在基础价格上做倍率
 * - statFlat/statPerLevel/statMultiplier：可额外微调数值
 */
export const EQUIPMENT_EDITOR_CONFIG: Record<string, EquipmentEditorEntry> = {
  railgun: { displayName: '磁轨炮' },
  laser: { displayName: '激光炮' },
  bomb: { displayName: '范围炸弹' },
  missile: { displayName: '导弹' },
  chain_lightning: { displayName: '闪电链发射器' },
  mining_laser: { displayName: '采矿器' },
  remote_support: { displayName: '后勤远修模块' },
  bastion_module: { displayName: '堡垒模块', basePrice: 50000 },

  mid_shield_ext: { displayName: '护盾扩展装备' },
  mid_shield_resist: { displayName: '护盾抗性装备' },
  mid_shield_active: { displayName: '主动护盾回充器' },
  mid_capacitor: { displayName: '电池扩容单元' },
  mid_jammer: { displayName: '干扰压制器' },
  mid_propulsion: { displayName: '推进器' },
  mid_range: { displayName: '火控测距仪' },

  low_armor_plate: { displayName: '装甲板' },
  low_shield_regen: { displayName: '护盾被动回冲加速装备' },
  low_armor_repair: { displayName: '装甲回充器' },
  low_cap_recharge: { displayName: '电池回充阵列' },
  low_armor_resist: { displayName: '装甲抗性膜' },
  low_hull_reinforce: { displayName: '结构强化件' },
  low_cargo: { displayName: '仓库扩充舱' },
  low_drone_amp: { displayName: '无人机增幅器' },

  drone_scout: { displayName: '侦查无人机' },
  drone_assault: { displayName: '突击无人机' },
  drone_sniper: { displayName: '狙击无人机' },
  drone_missile: { displayName: '导弹无人机' },
  drone_chain: { displayName: '闪电链无人机' },
  drone_pickup: { displayName: '拾取无人机' },
  drone_mining: { displayName: '采矿无人机' },
  drone_repair: { displayName: '维修无人机' },

  rig_firecontrol: { displayName: '火控改装件' },
  rig_attack: { displayName: '攻击增幅改装件' },
  rig_propulsion: { displayName: '推进改装件' },
  rig_energy: { displayName: '能量改装件' },
  rig_defense: { displayName: '防护改装件' },

  uni_firecore: { displayName: '通用火控芯片' },
  uni_energycore: { displayName: '通用能源核心' },
  uni_stable_frame: { displayName: '通用稳态框架' },
  uni_repair_unit: { displayName: '通用维修单元' },
};

export function resolveEquipmentDisplayName(templateKey: string, fallback: string): string {
  const edited = EQUIPMENT_EDITOR_CONFIG[templateKey];
  const name = edited?.displayName?.trim();
  return name && name.length > 0 ? name : fallback;
}

export function resolveEquipmentBasePrice(templateKey: string, fallback: number): number {
  const edited = EQUIPMENT_EDITOR_CONFIG[templateKey];
  const base = isFiniteNumber(edited?.basePrice) ? (edited?.basePrice as number) : fallback;
  const multiplier = isFiniteNumber(edited?.basePriceMultiplier) ? (edited?.basePriceMultiplier as number) : 1;
  return Math.max(1, Math.round(base * multiplier));
}

export function applyEquipmentEditorStats(item: InventoryItem, templateKey: string, level: number): InventoryItem {
  const edited = EQUIPMENT_EDITOR_CONFIG[templateKey];
  if (!edited) {
    return item;
  }

  const next: InventoryItem = { ...item };
  const clampedLevel = Math.max(1, Math.floor(level) || 1);

  applyNumericMap(next, edited.statFlat, 1, false);
  applyNumericMap(next, edited.statPerLevel, clampedLevel, false);
  applyNumericMap(next, edited.statMultiplier, 1, true);

  return next;
}

function applyNumericMap(
  item: InventoryItem,
  map: Partial<Record<EquipmentNumericStatKey, number>> | undefined,
  factor: number,
  useMultiply: boolean,
): void {
  if (!map) {
    return;
  }
  for (const [key, rawValue] of Object.entries(map) as Array<[EquipmentNumericStatKey, number]>) {
    if (!isFiniteNumber(rawValue)) {
      continue;
    }
    const delta = rawValue * factor;
    const current = typeof item[key] === 'number' ? (item[key] as number) : undefined;
    if (useMultiply) {
      if (current === undefined) {
        continue;
      }
      item[key] = current * delta;
      continue;
    }
    item[key] = (current ?? 0) + delta;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

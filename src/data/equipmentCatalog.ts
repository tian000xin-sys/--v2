/**
 * 模块：src/data/equipmentCatalog.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import type { FixedSlotType, InventoryItem, PlayerWeaponType } from '../state/gameState';
import { CONFIG } from './config';
import { applyEquipmentEditorStats, resolveEquipmentBasePrice, resolveEquipmentDisplayName } from './equipmentEditorConfig';

export type MarketSlotCategory = 'high' | 'middle' | 'low' | 'drone' | 'rig' | 'universal';

export interface MarketDetailDescriptor {
  key: string;
  name: string;
  basePrice: number;
}

type CatalogSlotType = FixedSlotType | '通用';

export type EquipmentTemplateKey =
  | 'railgun'
  | 'laser'
  | 'bomb'
  | 'missile'
  | 'chain_lightning'
  | 'singularity_turret'
  | 'mining_laser'
  | 'remote_support'
  | 'bastion_module'
  | 'mid_shield_ext'
  | 'mid_shield_resist'
  | 'mid_shield_active'
  | 'mid_capacitor'
  | 'mid_jammer'
  | 'mid_propulsion'
  | 'mid_range'
  | 'low_armor_plate'
  | 'low_shield_regen'
  | 'low_armor_repair'
  | 'low_cap_recharge'
  | 'low_armor_resist'
  | 'low_hull_reinforce'
  | 'low_cargo'
  | 'low_drone_amp'
  | 'drone_scout'
  | 'drone_assault'
  | 'drone_sniper'
  | 'drone_missile'
  | 'drone_chain'
  | 'drone_pickup'
  | 'drone_mining'
  | 'drone_repair'
  | 'rig_firecontrol'
  | 'rig_attack'
  | 'rig_propulsion'
  | 'rig_energy'
  | 'rig_defense'
  | 'uni_firecore'
  | 'uni_energycore'
  | 'uni_stable_frame'
  | 'uni_repair_unit';

interface EquipmentTemplate {
  key: EquipmentTemplateKey;
  name: string;
  category: MarketSlotCategory;
  slotType: CatalogSlotType;
  basePrice: number;
  build: (level: number) => Partial<InventoryItem>;
}

interface CreateOptions {
  idPrefix?: string;
  namePrefix?: string;
}

type RandomSlotType = FixedSlotType | '通用' | '自由槽';

const LEVEL_COLOR_NAMES = ['白', '绿', '蓝', '紫', '黄', '红'];

const TEMPLATE_ORDER: Record<MarketSlotCategory, EquipmentTemplateKey[]> = {
  high: ['railgun', 'laser', 'bomb', 'missile', 'chain_lightning', 'singularity_turret', 'mining_laser', 'remote_support', 'bastion_module'],
  middle: ['mid_shield_ext', 'mid_shield_resist', 'mid_shield_active', 'mid_capacitor', 'mid_jammer', 'mid_propulsion', 'mid_range'],
  low: ['low_armor_plate', 'low_shield_regen', 'low_armor_repair', 'low_cap_recharge', 'low_armor_resist', 'low_hull_reinforce', 'low_cargo', 'low_drone_amp'],
  drone: ['drone_scout', 'drone_assault', 'drone_sniper', 'drone_missile', 'drone_chain', 'drone_pickup', 'drone_mining', 'drone_repair'],
  rig: ['rig_firecontrol', 'rig_attack', 'rig_propulsion', 'rig_energy', 'rig_defense'],
  universal: ['uni_firecore', 'uni_energycore', 'uni_stable_frame', 'uni_repair_unit'],
};

const SLOT_TO_CATEGORY: Record<CatalogSlotType, MarketSlotCategory> = {
  高槽: 'high',
  中槽: 'middle',
  低槽: 'low',
  无人机槽: 'drone',
  改装槽: 'rig',
  自由槽: 'universal',
  通用: 'universal',
};

const TEMPLATES: Record<EquipmentTemplateKey, EquipmentTemplate> = {
  railgun: {
    key: 'railgun',
    name: '磁轨炮',
    category: 'high',
    slotType: '高槽',
    basePrice: 280,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '磁轨炮',
      attackBonus: level + 3,
      attackSpeedBonus: level * 0.03,
      value: 120 + level * 48,
    }),
  },
  laser: {
    key: 'laser',
    name: '激光炮',
    category: 'high',
    slotType: '高槽',
    basePrice: 280,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '激光炮',
      attackBonus: level + 3,
      attackSpeedBonus: level * 0.05,
      value: 120 + level * 48,
    }),
  },
  bomb: {
    key: 'bomb',
    name: '范围炸弹',
    category: 'high',
    slotType: '高槽',
    basePrice: 295,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '范围炸弹',
      attackBonus: level + 3,
      attackSpeedBonus: level * 0.02,
      value: 120 + level * 48,
    }),
  },
  missile: {
    key: 'missile',
    name: '导弹',
    category: 'high',
    slotType: '高槽',
    basePrice: 300,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '导弹',
      attackBonus: level + 3,
      attackSpeedBonus: level * 0.02,
      value: 120 + level * 48,
    }),
  },
  mining_laser: {
    key: 'mining_laser',
    name: '采矿器',
    category: 'high',
    slotType: '高槽',
    basePrice: 230,
    build: (level) => ({
      moduleType: '采矿器',
      value: 90 + level * 42,
    }),
  },
  remote_support: {
    key: 'remote_support',
    name: '后勤远修模块',
    category: 'high',
    slotType: '高槽',
    basePrice: 290,
    build: (level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'remote_repair',
      activeEnergyCostPerSecond: 7 + level * 1.9,
      activePower: 7 + level * 2.7,
      remoteArmorRepairBonus: level * 6.2,
      remoteShieldRepairBonus: level * 6.6,
      remoteEnergyRepairBonus: level * 5.9,
      attackRangeBonus: level * 7,
      value: 125 + level * 52,
    }),
  },
  bastion_module: {
    key: 'bastion_module',
    name: '堡垒模块',
    category: 'high',
    slotType: '高槽',
    basePrice: 50000,
    build: (_level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'bastion_mode',
      activeEnergyCostPerSecond: CONFIG.BASTION_ENERGY_COST_PER_SEC,
      activePower: 0.5,
      value: 26000,
    }),
  },
  chain_lightning: {
    key: 'chain_lightning',
    name: '闪电链发射器',
    category: 'high',
    slotType: '高槽',
    basePrice: 340,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '闪电链',
      attackBonus: level + 4,
      attackSpeedBonus: level * 0.018,
      value: 145 + level * 56,
    }),
  },
  singularity_turret: {
    key: 'singularity_turret',
    name: '奇点炮台',
    category: 'high',
    slotType: '高槽',
    basePrice: 420,
    build: (level) => ({
      moduleType: '武器',
      weaponType: '奇点炮台',
      attackBonus: level + 5,
      attackSpeedBonus: level * 0.015,
      attackRangeBonus: level * 4,
      value: 168 + level * 64,
    }),
  },

  // 中槽新增：护盾扩展装备（大幅提升护盾），护盾抗性装备（提升护盾抗）
  mid_shield_ext: {
    key: 'mid_shield_ext',
    name: '护盾扩展装备',
    category: 'middle',
    slotType: '中槽',
    basePrice: 320,
    build: (level) => ({
      moduleType: '通用模块',
      shieldBonus: level * 180,
      value: 160 + level * 60,
    }),
  },
  mid_shield_resist: {
    key: 'mid_shield_resist',
    name: '护盾抗性装备',
    category: 'middle',
    slotType: '中槽',
    basePrice: 300,
    build: (level) => ({
      moduleType: '通用模块',
      shieldResistBonus: clamp(0.03 + level * 0.018, 0.03, 0.22),
      shieldBonus: level * 24,
      value: 150 + level * 54,
    }),
  },
  mid_shield_active: {
    key: 'mid_shield_active',
    name: '主动护盾回充器',
    category: 'middle',
    slotType: '中槽',
    basePrice: 250,
    build: (level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'repair_shield',
      activeEnergyCostPerSecond: 5 + level * 1.5,
      activePower: 5 + level * 2.4,
      shieldRepairBonus: level * 2.3,
      shieldRegenBonus: level * 1.4,
      value: 110 + level * 44,
    }),
  },
  mid_capacitor: {
    key: 'mid_capacitor',
    name: '电池扩容单元',
    category: 'middle',
    slotType: '中槽',
    basePrice: 250,
    build: (level) => ({
      moduleType: '通用模块',
      energyBonus: level * 14,
      energyRegenBonus: level * 0.8,
      value: 110 + level * 44,
    }),
  },
  mid_jammer: {
    key: 'mid_jammer',
    name: '干扰压制器',
    category: 'middle',
    slotType: '中槽',
    basePrice: 250,
    build: (level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'enemy_weaken',
      activeEnergyCostPerSecond: 5 + level * 1.4,
      activePower: clamp(0.08 + level * 0.04, 0.08, 0.45),
      energyDrainBonus: level * 1.1,
      attackRangeBonus: level * 4,
      value: 112 + level * 45,
    }),
  },
  mid_propulsion: {
    key: 'mid_propulsion',
    name: '推进器',
    category: 'middle',
    slotType: '中槽',
    basePrice: 250,
    build: (level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'speed_boost',
      activeEnergyCostPerSecond: 4 + level * 1.2,
      activePower: clamp(0.1 + level * 0.045, 0.1, 0.5),
      speedBonus: level * 4,
      moveSpeedBonus: level * 0.055,
      value: 112 + level * 45,
    }),
  },
  mid_range: {
    key: 'mid_range',
    name: '火控测距仪',
    category: 'middle',
    slotType: '中槽',
    basePrice: 250,
    build: (level) => ({
      moduleType: '通用模块',
      attackRangeBonus: level * 11,
      energyBonus: level * 4,
      value: 115 + level * 45,
    }),
  },

  // 低槽新增：装甲板（大幅提升装甲），护盾被动回冲加速装备（每件+1%最大护盾/秒）
  low_armor_plate: {
    key: 'low_armor_plate',
    name: '装甲板',
    category: 'low',
    slotType: '低槽',
    basePrice: 320,
    build: (level) => ({
      moduleType: '通用模块',
      armorBonus: level * 210,
      value: 165 + level * 62,
    }),
  },
  low_shield_regen: {
    key: 'low_shield_regen',
    name: '护盾被动回冲加速装备',
    category: 'low',
    slotType: '低槽',
    basePrice: 280,
    build: (level) => ({
      moduleType: '通用模块',
      shieldRegenRatioBonus: 0.01,
      shieldBonus: level * 20,
      value: 135 + level * 52,
    }),
  },
  low_armor_repair: {
    key: 'low_armor_repair',
    name: '装甲回充器',
    category: 'low',
    slotType: '低槽',
    basePrice: 260,
    build: (level) => ({
      moduleType: '通用模块',
      moduleMode: 'active',
      activeEffect: 'repair_armor',
      activeEnergyCostPerSecond: 6 + level * 1.6,
      activePower: 5 + level * 2.3,
      armorBonus: level * 8,
      armorRepairBonus: level * 2.4,
      value: 120 + level * 48,
    }),
  },
  low_cap_recharge: {
    key: 'low_cap_recharge',
    name: '电池回充阵列',
    category: 'low',
    slotType: '低槽',
    basePrice: 260,
    build: (level) => ({
      moduleType: '通用模块',
      energyRegenBonus: level * 1.35,
      energyBonus: level * 4,
      value: 120 + level * 48,
    }),
  },
  low_armor_resist: {
    key: 'low_armor_resist',
    name: '装甲抗性膜',
    category: 'low',
    slotType: '低槽',
    basePrice: 260,
    build: (level) => ({
      moduleType: '通用模块',
      armorResistBonus: clamp(0.02 + level * 0.012, 0.02, 0.14),
      hullResistBonus: clamp(0.01 + level * 0.009, 0.01, 0.11),
      attackRangeBonus: level * 6,
      value: 122 + level * 49,
    }),
  },
  low_hull_reinforce: {
    key: 'low_hull_reinforce',
    name: '结构强化件',
    category: 'low',
    slotType: '低槽',
    basePrice: 260,
    build: (level) => ({
      moduleType: '通用模块',
      hpBonus: level * 17,
      hullResistBonus: clamp(0.01 + level * 0.008, 0.01, 0.1),
      value: 122 + level * 49,
    }),
  },
  low_cargo: {
    key: 'low_cargo',
    name: '仓库扩充舱',
    category: 'low',
    slotType: '低槽',
    basePrice: 260,
    build: (level) => ({
      moduleType: '通用模块',
      cargoBonus: level * 28,
      hpBonus: level * 6,
      value: 118 + level * 46,
    }),
  },
  low_drone_amp: {
    key: 'low_drone_amp',
    name: '无人机增幅器',
    category: 'low',
    slotType: '低槽',
    basePrice: 320,
    build: (level) => ({
      moduleType: '通用模块',
      attackBonus: level * 1.2,
      attackSpeedBonus: level * 0.02,
      shieldBonus: level * 16,
      value: 150 + level * 54,
    }),
  },

  drone_scout: {
    key: 'drone_scout',
    name: '侦查无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 280,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'attack', droneWeaponType: 'laser', attackBonus: level + 2, attackSpeedBonus: level * 0.03, value: 130 + level * 50 }),
  },
  drone_assault: {
    key: 'drone_assault',
    name: '突击无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 280,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'attack', droneWeaponType: 'bullet', attackBonus: level + 2, attackSpeedBonus: level * 0.03, value: 130 + level * 50 }),
  },
  drone_sniper: {
    key: 'drone_sniper',
    name: '狙击无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 280,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'attack', droneWeaponType: 'rail', attackBonus: level + 2, attackSpeedBonus: level * 0.03, value: 130 + level * 50 }),
  },
  drone_missile: {
    key: 'drone_missile',
    name: '导弹无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 280,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'attack', droneWeaponType: 'missile', attackBonus: level + 2, attackSpeedBonus: level * 0.03, value: 130 + level * 50 }),
  },
  drone_chain: {
    key: 'drone_chain',
    name: '闪电链无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 350,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'attack', droneWeaponType: 'chain', attackBonus: level + 3, attackSpeedBonus: level * 0.026, value: 150 + level * 58 }),
  },
  drone_pickup: {
    key: 'drone_pickup',
    name: '拾取无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 260,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'pickup', droneWeaponType: 'bullet', moveSpeedBonus: level * 0.06, value: 120 + level * 42 }),
  },
  drone_mining: {
    key: 'drone_mining',
    name: '采矿无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 300,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'mining', droneWeaponType: 'bullet', value: 130 + level * 50 }),
  },
  drone_repair: {
    key: 'drone_repair',
    name: '维修无人机',
    category: 'drone',
    slotType: '无人机槽',
    basePrice: 320,
    build: (level) => ({ moduleType: '无人机模块', droneRole: 'repair', droneWeaponType: 'laser', armorRepairBonus: level * 1.4, shieldRepairBonus: level * 1.4, value: 135 + level * 52 }),
  },

  rig_firecontrol: { key: 'rig_firecontrol', name: '火控改装件', category: 'rig', slotType: '改装槽', basePrice: 270, build: (level) => ({ moduleType: '通用模块', attackBonus: level + 1, attackSpeedBonus: level * 0.04, attackRangeBonus: level * 7, value: 130 + level * 50 }) },
  rig_attack: {
    key: 'rig_attack',
    name: '攻击增幅改装件',
    category: 'rig',
    slotType: '改装槽',
    basePrice: 320,
    build: (level) => ({
      moduleType: '通用模块',
      attackBonus: level * 2 + 3,
      attackSpeedBonus: level * 0.018,
      value: 150 + level * 58,
    }),
  },
  rig_propulsion: { key: 'rig_propulsion', name: '推进改装件', category: 'rig', slotType: '改装槽', basePrice: 270, build: (level) => ({ moduleType: '通用模块', speedBonus: level * 5, moveSpeedBonus: level * 0.05, value: 130 + level * 50 }) },
  rig_energy: { key: 'rig_energy', name: '能量改装件', category: 'rig', slotType: '改装槽', basePrice: 270, build: (level) => ({ moduleType: '通用模块', energyBonus: level * 14, energyRegenBonus: level * 0.65, value: 130 + level * 50 }) },
  rig_defense: {
    key: 'rig_defense',
    name: '防护改装件',
    category: 'rig',
    slotType: '改装槽',
    basePrice: 270,
    build: (level) => ({ moduleType: '通用模块', shieldResistBonus: clamp(0.015 + level * 0.01, 0.015, 0.12), armorResistBonus: clamp(0.015 + level * 0.01, 0.015, 0.12), hullResistBonus: clamp(0.01 + level * 0.008, 0.01, 0.1), shieldBonus: level * 9, armorBonus: level * 9, hpBonus: level * 8, value: 130 + level * 50 }),
  },

  uni_firecore: { key: 'uni_firecore', name: '通用火控芯片', category: 'universal', slotType: '通用', basePrice: 220, build: (level) => ({ moduleType: '通用模块', attackBonus: level, attackSpeedBonus: level * 0.02, value: 100 + level * 40 }) },
  uni_energycore: { key: 'uni_energycore', name: '通用能源核心', category: 'universal', slotType: '通用', basePrice: 220, build: (level) => ({ moduleType: '通用模块', energyBonus: level * 16, energyRegenBonus: level * 0.55, value: 100 + level * 40 }) },
  uni_stable_frame: { key: 'uni_stable_frame', name: '通用稳态框架', category: 'universal', slotType: '通用', basePrice: 220, build: (level) => ({ moduleType: '通用模块', hullResistBonus: clamp(0.01 + level * 0.008, 0.01, 0.1), armorResistBonus: clamp(0.01 + level * 0.008, 0.01, 0.1), shieldResistBonus: clamp(0.01 + level * 0.008, 0.01, 0.1), cargoBonus: level * 20, value: 100 + level * 40 }) },
  uni_repair_unit: {
    key: 'uni_repair_unit',
    name: '通用维修单元',
    category: 'universal',
    slotType: '通用',
    basePrice: 220,
    build: (level) => ({ moduleType: '通用模块', moduleMode: 'active', activeEffect: 'repair_hp', activeEnergyCostPerSecond: 6 + level * 1.6, activePower: 4 + level * 2.1, hpRepairBonus: level * 1.9, armorRepairBonus: level * 1.9, value: 100 + level * 40 }),
  },
};

const WEAPON_KEY_BY_TYPE: Record<PlayerWeaponType, EquipmentTemplateKey> = {
  磁轨炮: 'railgun',
  激光炮: 'laser',
  范围炸弹: 'bomb',
  导弹: 'missile',
  闪电链: 'chain_lightning',
  奇点炮台: 'singularity_turret',
};

const WORMHOLE_REWARD_POOL: EquipmentTemplateKey[] = ['laser', 'chain_lightning', 'mid_shield_active', 'low_armor_repair', 'drone_assault', 'drone_chain', 'rig_firecontrol', 'rig_attack', 'uni_repair_unit'];

const STARTER_EQUIPMENT: Array<{ id: string; key: EquipmentTemplateKey; level: number }> = [
  { id: 'eq-h-rail-1', key: 'railgun', level: 1 },
  { id: 'eq-h-laser-1', key: 'laser', level: 1 },
  { id: 'eq-h-bomb-1', key: 'bomb', level: 1 },
  { id: 'eq-h-missile-1', key: 'missile', level: 1 },
  { id: 'eq-h-chain-1', key: 'chain_lightning', level: 1 },
  { id: 'eq-h-singularity-1', key: 'singularity_turret', level: 1 },
  { id: 'eq-h-miner-1', key: 'mining_laser', level: 1 },
  { id: 'eq-m-1', key: 'mid_propulsion', level: 2 },
  { id: 'eq-l-1', key: 'low_armor_repair', level: 3 },
  { id: 'eq-d-1', key: 'drone_scout', level: 1 },
  { id: 'eq-r-1', key: 'rig_firecontrol', level: 5 },
  { id: 'eq-u-1', key: 'uni_firecore', level: 2 },
];

export function levelName(level: number): string {
  const index = clamp(Math.floor(level), 1, 6) - 1;
  return LEVEL_COLOR_NAMES[index] ?? LEVEL_COLOR_NAMES[0];
}

export function getWeaponTemplateKey(weaponType: PlayerWeaponType): EquipmentTemplateKey {
  return WEAPON_KEY_BY_TYPE[weaponType];
}

export function isEquipmentTemplateKey(key: string): key is EquipmentTemplateKey {
  return Object.prototype.hasOwnProperty.call(TEMPLATES, key);
}

export function getAllEquipmentTemplateKeys(): EquipmentTemplateKey[] {
  return Object.keys(TEMPLATES) as EquipmentTemplateKey[];
}

export function getEquipmentDisplayNameByKey(key: string): string {
  if (!isEquipmentTemplateKey(key)) {
    return key;
  }
  const template = TEMPLATES[key];
  return resolveEquipmentDisplayName(key, template.name);
}

export function getEquipmentCategoryByKey(key: string): MarketSlotCategory | null {
  if (!isEquipmentTemplateKey(key)) {
    return null;
  }
  return TEMPLATES[key].category;
}

export function getMarketDetailDescriptors(category: MarketSlotCategory): MarketDetailDescriptor[] {
  return TEMPLATE_ORDER[category].map((key) => {
    const entry = TEMPLATES[key];
    return {
      key,
      name: resolveEquipmentDisplayName(key, entry.name),
      basePrice: resolveEquipmentBasePrice(key, entry.basePrice),
    };
  });
}

export function createMarketEquipmentItem(category: MarketSlotCategory, key: string, level: number): InventoryItem | null {
  const templateKeys = TEMPLATE_ORDER[category];
  if (!templateKeys.includes(key as EquipmentTemplateKey)) {
    return null;
  }
  return createEquipmentByTemplateKey(key as EquipmentTemplateKey, level);
}

export function createEquipmentByTemplateKey(key: EquipmentTemplateKey, level: number, options?: CreateOptions): InventoryItem {
  const template = TEMPLATES[key];
  const clampedLevel = clamp(Math.floor(level), 1, 6);
  const built = template.build(clampedLevel);
  const displayName = resolveEquipmentDisplayName(key, template.name);

  const item: InventoryItem = applyEquipmentEditorStats(
    {
      id: buildId(options?.idPrefix ?? key),
      name: `Lv${clampedLevel}${displayName}`,
      kind: '装备',
      level: clampedLevel,
      equipType: template.slotType === '通用' ? '通用' : template.slotType,
      moduleType: '通用模块',
      value: 70 + clampedLevel * 36,
      ...built,
    },
    key,
    clampedLevel,
  );
  applyModuleLevelGrowth(item, clampedLevel);

  if (options?.namePrefix) {
    item.name = `${options.namePrefix}${item.name}`;
  }
  return item;
}

/**
 * 通用等级成长：确保所有模块在更高等级时都有稳定增幅。
 * 说明：在模板原始成长基础上再叠加小幅统一成长，避免出现“个别模块等级不涨属性”。
 */
function applyModuleLevelGrowth(item: InventoryItem, level: number): void {
  if (item.kind !== '装备') {
    return;
  }
  const lv = clamp(Math.floor(level), 1, 6);
  if (lv <= 1) {
    return;
  }

  const linear = 1 + (lv - 1) * 0.08;
  const ratio = 1 + (lv - 1) * 0.045;
  const scale = (key: keyof InventoryItem, factor: number): void => {
    const bag = item as unknown as Record<string, unknown>;
    const current = bag[key as string];
    if (typeof current !== 'number' || Math.abs(current) < 0.0001) {
      return;
    }
    bag[key as string] = Number((current * factor).toFixed(4));
  };

  // 数值型属性：使用线性成长倍率。
  scale('attackBonus', linear);
  scale('defenseBonus', linear);
  scale('hpBonus', linear);
  scale('armorBonus', linear);
  scale('shieldBonus', linear);
  scale('speedBonus', linear);
  scale('attackRangeBonus', linear);
  scale('cargoBonus', linear);
  scale('energyBonus', linear);
  scale('energyRegenBonus', linear);
  scale('shieldRegenBonus', linear);
  scale('hpRepairBonus', linear);
  scale('armorRepairBonus', linear);
  scale('shieldRepairBonus', linear);
  scale('remoteShieldRepairBonus', linear);
  scale('remoteArmorRepairBonus', linear);
  scale('remoteEnergyRepairBonus', linear);
  scale('energyDrainBonus', linear);
  scale('activePower', linear);

  // 比例型属性：使用较缓成长，防止爆表。
  scale('attackSpeedBonus', ratio);
  scale('moveSpeedBonus', ratio);
  scale('shieldRegenRatioBonus', ratio);
  scale('shieldResistBonus', ratio);
  scale('armorResistBonus', ratio);
  scale('hullResistBonus', ratio);

  // 价值随成长微调，保证高等级装备更值钱。
  if (typeof item.value === 'number') {
    item.value = Math.max(1, Math.round(item.value * (1 + (lv - 1) * 0.06)));
  }
}

export function createRandomCatalogEquipment(
  level: number,
  forcedSlotType?: RandomSlotType,
  options?: { prefix?: string; allowMining?: boolean },
): InventoryItem {
  const slotCandidates: RandomSlotType[] = ['高槽', '中槽', '低槽', '无人机槽', '改装槽', '通用'];
  const slot = forcedSlotType && forcedSlotType !== '自由槽' ? forcedSlotType : pickRandom(slotCandidates);
  const category = SLOT_TO_CATEGORY[slot === '自由槽' ? '通用' : (slot as CatalogSlotType)];

  if (category === 'high') {
    const roll = Math.random();
    if ((options?.allowMining ?? true) && roll < 0.16) {
      return createEquipmentByTemplateKey('mining_laser', level, { idPrefix: options?.prefix ?? 'drop-mining' });
    }
    if (roll < 0.38) {
      return createEquipmentByTemplateKey('remote_support', level, { idPrefix: options?.prefix ?? 'drop-remote' });
    }
    const weaponPool: EquipmentTemplateKey[] = ['railgun', 'laser', 'bomb', 'missile', 'chain_lightning', 'singularity_turret'];
    return createEquipmentByTemplateKey(pickRandom(weaponPool), level, { idPrefix: options?.prefix ?? 'drop-weapon' });
  }

  return createEquipmentByTemplateKey(pickRandom(TEMPLATE_ORDER[category]), level, { idPrefix: options?.prefix ?? `drop-${category}` });
}

export function createWormholeCatalogEquipment(level: number): InventoryItem {
  const key = pickRandom(WORMHOLE_REWARD_POOL);
  const item = createEquipmentByTemplateKey(key, level, { idPrefix: 'wormhole-reward' });
  item.name = `虫洞${item.name}`;
  item.value = Math.max(1, Math.round(item.value * 1.15));
  return item;
}

export function createMutaplasmidItem(tier: 'low' | 'mid' | 'high'): InventoryItem {
  const config = tier === 'low'
    ? { id: 'mutaplasmid-low', name: '低级突变质体', value: 2600, consumableId: 'mutaplasmid_low' as const }
    : tier === 'mid'
      ? { id: 'mutaplasmid-mid', name: '中级突变质体', value: 7600, consumableId: 'mutaplasmid_mid' as const }
      : { id: 'mutaplasmid-high', name: '高级突变质体', value: 22000, consumableId: 'mutaplasmid_high' as const };

  return {
    id: `${config.id}-${Date.now()}-${Math.random()}`,
    name: config.name,
    kind: '货物',
    level: 1,
    value: config.value,
    consumableId: config.consumableId,
    usable: true,
  };
}

export function createStarterCatalogItems(): InventoryItem[] {
  const starter: InventoryItem[] = [{ id: 'mat-1', name: '基础矿石', kind: '材料', level: 1, value: 15 }];
  for (const entry of STARTER_EQUIPMENT) {
    const item = createEquipmentByTemplateKey(entry.key, entry.level, { idPrefix: 'starter' });
    starter.push({ ...item, id: entry.id });
  }
  return starter;
}

function buildId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random()}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pickRandom<T>(arr: T[]): T {
  if (arr.length === 0) {
    throw new Error('随机池不能为空');
  }
  return arr[Math.floor(Math.random() * arr.length)];
}

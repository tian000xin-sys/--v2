/**
 * 模块：src/state/gameState.ts
 * 作用：维护全局状态、装备计算、槽位/背包/仓库、无人机与突变等核心数据逻辑。
 * 说明：本文件是游戏数值与状态的单一事实来源，新增机制优先在此扩展，避免分散状态导致不同步。
 */
import { CONFIG, SCENE_KEYS, SceneKey, SLOT_COUNTS, WormholeTier, WORMHOLE_TIER_WEIGHT_TABLE } from '../data/config';
import { createStarterCatalogItems } from '../data/equipmentCatalog';

export type SwitchState = 'Idle' | 'Switching' | 'Ready';
export type DroneWeaponType = 'bullet' | 'laser' | 'rail' | 'missile' | 'chain';
export type DroneRole = 'attack' | 'pickup' | 'mining' | 'repair';
export type ActiveModuleEffect =
  | 'repair_hp'
  | 'repair_armor'
  | 'repair_shield'
  | 'remote_repair'
  | 'speed_boost'
  | 'enemy_weaken'
  | 'bastion_mode';
export type ModuleMode = 'passive' | 'active';
export type ConsumableId =
  | 'slot_discount_serum'
  | 'booster_crash'
  | 'booster_overclocker'
  | 'booster_mindflood'
  | 'booster_bluepill'
  | 'fiber'
  | 'mutaplasmid_low'
  | 'mutaplasmid_mid'
  | 'mutaplasmid_high';
export type ConsumableBuffType = 'combat' | 'mobility' | 'energy' | 'shield';

export type EquipCategory = '高槽' | '中槽' | '低槽' | '无人机槽' | '改装槽' | '自由槽' | '通用';
export type FixedSlotType = Exclude<EquipCategory, '通用'>;
export type PlayerWeaponType = '磁轨炮' | '激光炮' | '范围炸弹' | '导弹' | '闪电链' | '奇点炮台';

export const PLAYER_WEAPON_TYPES: PlayerWeaponType[] = ['磁轨炮', '激光炮', '范围炸弹', '导弹', '闪电链', '奇点炮台'];

export interface InventoryItem {
  id: string;
  name: string;
  kind: '装备' | '材料' | '货物';
  level: number;
  blueprintKey?: string;
  blueprintTier?: 'low' | 'mid' | 'high';
  isCrafted?: boolean;
  craftedFromBlueprintKey?: string;
  craftedStatMultiplier?: number;
  consumableId?: ConsumableId;
  usable?: boolean;
  equipType?: EquipCategory;
  moduleType?: '武器' | '采矿器' | '无人机模块' | '通用模块';
  weaponType?: PlayerWeaponType;
  attackBonus?: number;
  defenseBonus?: number;
  hpBonus?: number;
  armorBonus?: number;
  shieldBonus?: number;
  speedBonus?: number;
  attackSpeedBonus?: number;
  attackRangeBonus?: number;
  moveSpeedBonus?: number;
  cargoBonus?: number;
  energyBonus?: number;
  energyRegenBonus?: number;
  shieldRegenBonus?: number;
  shieldRegenRatioBonus?: number;
  shieldResistBonus?: number;
  armorResistBonus?: number;
  hullResistBonus?: number;
  hpRepairBonus?: number;
  armorRepairBonus?: number;
  shieldRepairBonus?: number;
  remoteShieldRepairBonus?: number;
  remoteArmorRepairBonus?: number;
  remoteEnergyRepairBonus?: number;
  energyDrainBonus?: number;
  moduleMode?: ModuleMode;
  activeEffect?: ActiveModuleEffect;
  activeEnergyCostPerSecond?: number;
  activePower?: number;
  droneWeaponType?: DroneWeaponType;
  droneRole?: DroneRole;
  isMutated?: boolean;
  mutationTier?: 'low' | 'mid' | 'high';
  mutationDeltaText?: string[];
  value: number;
}

export interface ActiveConsumableEffect {
  id: ConsumableId;
  name: string;
  buffType: ConsumableBuffType;
  expiresAt: number;
  attackMultiplier?: number;
  attackSpeedMultiplier?: number;
  moveSpeedMultiplier?: number;
  attackRangeBonus?: number;
  maxEnergyMultiplier?: number;
  energyRegenMultiplier?: number;
  maxShieldMultiplier?: number;
  shieldRegenMultiplier?: number;
  shieldResistBonus?: number;
}

export interface PendingFiberWormholeState {
  sourceId: string;
  entryX: number;
  entryY: number;
}

export interface EquipmentSlotState {
  id: string;
  slotType: FixedSlotType;
  label: string;
  item: InventoryItem | null;
}

export interface CombatStats {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  shield: number;
  maxShield: number;
  shieldResist: number;
  armorResist: number;
  hullResist: number;
  attack: number;
  attackSpeed: number;
  attackRange: number;
  defense: number;
  moveSpeed: number;
  cargo: number;
  energy: number;
  maxEnergy: number;
  energyRegen: number;
  shieldRegen: number;
  hpRepairPower: number;
  armorRepairPower: number;
  shieldRepairPower: number;
  remoteRepairPower: number;
  speed: number;
}

export interface ActiveModuleRuntimeState {
  slotId: string;
  name: string;
  effect: ActiveModuleEffect;
  energyCostPerSecond: number;
  power: number;
  active: boolean;
}

export interface DroneModuleRuntime {
  slotId: string;
  level: number;
  weaponType: DroneWeaponType;
  role: DroneRole;
  item: InventoryItem;
}

export interface WormholeNodeState {
  id: string;
  x: number;
  y: number;
  tier: WormholeTier;
  active: boolean;
}

export interface WormholeSettlementSummary {
  sourceWormholeId: string;
  tier: WormholeTier;
  defeatedEnemies: number;
  moneyReward: number;
  bonusReward: number;
  overflowMoney: number;
  itemRewards: InventoryItem[];
  summaryText: string;
}

export interface GameState {
  money: number;
  nextSlotUpgradeCost: number;
  basePlayerStats: CombatStats;
  playerStats: CombatStats;
  inventory: InventoryItem[];
  equipmentSlots: EquipmentSlotState[];
  currentScene: SceneKey;
  stationPositionInSpace: { x: number; y: number };
  playerSpacePosition: { x: number; y: number };
  playerStationPosition: { x: number; y: number };
  playerTargetEnemyId: string | null;
  playerAutoAttackEnabled: boolean;
  autoAttackResumeAt: number;
  droneDeployed: boolean;
  isWarping: boolean;
  lastWarpAt: number;
  switchState: SwitchState;
  switchToken: number | null;
  wormholeNode: WormholeNodeState;
  pendingWormholeSettlement: WormholeSettlementSummary | null;
  pendingFiberWormhole: PendingFiberWormholeState | null;
  slotUpgradeCostMultiplier: number;
  activeConsumableEffects: ActiveConsumableEffect[];
  activeModuleStates: Record<string, boolean>;
  activeSpeedMultiplier: number;
  enemyOutgoingDamageMultiplier: number;
  playerAttackSpeedMultiplier: number;
  playerAttackSpeedCap: number;
  playerAttackRangeMultiplier: number;
  playerResistMultiplier: number;
  playerDefenseRegenMultiplier: number;
  playerMovementLocked: boolean;
  enemySpeedDebuffMultiplier: number;
  enemyResistDebuff: number;
  playerLastDamagedAt: number;
}

function createEquipmentSlots(): EquipmentSlotState[] {
  const slots: EquipmentSlotState[] = [];

  (Object.keys(SLOT_COUNTS) as FixedSlotType[]).forEach((type) => {
    const count = SLOT_COUNTS[type];
    for (let i = 0; i < count; i += 1) {
      slots.push({
        id: `${type}-${i + 1}`,
        slotType: type,
        label: `${type}${i + 1}`,
        item: null,
      });
    }
  });

  return slots;
}

function randomInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

export function rollRandomWormholeTier(): WormholeTier {
  const total = WORMHOLE_TIER_WEIGHT_TABLE.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * Math.max(1, total);
  for (const item of WORMHOLE_TIER_WEIGHT_TABLE) {
    roll -= item.weight;
    if (roll <= 0) {
      return item.tier;
    }
  }
  return 1;
}

function createWormholeNode(x: number, y: number, tier: WormholeTier): WormholeNodeState {
  return {
    id: 'wormhole-' + Date.now() + '-' + Math.floor(Math.random() * 100000),
    x,
    y,
    tier,
    active: true,
  };
}

export function createInitialWormholeNode(): WormholeNodeState {
  const tier = rollRandomWormholeTier();
  return createWormholeNode(
    CONFIG.SPACE_STATION_X + 650,
    CONFIG.SPACE_STATION_Y + 240,
    tier,
  );
}

export function createRandomWormholeNode(exclude?: { x: number; y: number }): WormholeNodeState {
  const margin = CONFIG.WORMHOLE_RESPAWN_EDGE_MARGIN;
  const stationBuffer = CONFIG.WORMHOLE_RESPAWN_STATION_BUFFER;

  for (let attempt = 0; attempt < 140; attempt += 1) {
    const x = randomInt(margin, CONFIG.SPACE_WIDTH - margin);
    const y = randomInt(margin, CONFIG.SPACE_HEIGHT - margin);

    const stationDist = Math.hypot(x - CONFIG.SPACE_STATION_X, y - CONFIG.SPACE_STATION_Y);
    if (stationDist < stationBuffer) {
      continue;
    }

    if (exclude) {
      const oldDist = Math.hypot(x - exclude.x, y - exclude.y);
      if (oldDist < stationBuffer * 0.65) {
        continue;
      }
    }

    return createWormholeNode(x, y, rollRandomWormholeTier());
  }

  const fallbackX = CONFIG.SPACE_WIDTH - margin;
  const fallbackY = CONFIG.SPACE_HEIGHT - margin;
  return createWormholeNode(fallbackX, fallbackY, rollRandomWormholeTier());
}

const STARTER_ITEMS: InventoryItem[] = createStarterCatalogItems();

const CONSUMABLE_DISPLAY_NAMES: Record<ConsumableId, string> = {
  slot_discount_serum: '槽位优化注射剂',
  booster_crash: '狂飙注射剂（Crash）',
  booster_overclocker: '推进超载注射剂',
  booster_mindflood: '心智泛洪注射剂',
  booster_bluepill: '蓝色药丸增效剂',
  fiber: '纤维',
  mutaplasmid_low: '低级突变质体',
  mutaplasmid_mid: '中级突变质体',
  mutaplasmid_high: '高级突变质体',
};

interface ConsumableEffectTemplate {
  id: ConsumableId;
  name: string;
  buffType: ConsumableBuffType;
  attackMultiplier?: number;
  attackSpeedMultiplier?: number;
  moveSpeedMultiplier?: number;
  attackRangeBonus?: number;
  maxEnergyMultiplier?: number;
  energyRegenMultiplier?: number;
  maxShieldMultiplier?: number;
  shieldRegenMultiplier?: number;
  shieldResistBonus?: number;
}

const TIMED_CONSUMABLE_EFFECTS: Record<Extract<ConsumableId, 'booster_crash' | 'booster_overclocker' | 'booster_mindflood' | 'booster_bluepill'>, ConsumableEffectTemplate> = {
  booster_crash: {
    id: 'booster_crash',
    name: '狂飙注射剂（Crash）',
    buffType: 'combat',
    attackMultiplier: 1.32,
    attackSpeedMultiplier: 1.22,
  },
  booster_overclocker: {
    id: 'booster_overclocker',
    name: '推进超载注射剂',
    buffType: 'mobility',
    moveSpeedMultiplier: 1.35,
    attackRangeBonus: 52,
  },
  booster_mindflood: {
    id: 'booster_mindflood',
    name: '心智泛洪注射剂',
    buffType: 'energy',
    maxEnergyMultiplier: 1.55,
    energyRegenMultiplier: 1.85,
  },
  booster_bluepill: {
    id: 'booster_bluepill',
    name: '蓝色药丸增效剂',
    buffType: 'shield',
    maxShieldMultiplier: 1.28,
    shieldRegenMultiplier: 1.8,
    shieldResistBonus: 0.08,
  },
};

function getConsumableDisplayName(id: ConsumableId): string {
  return CONSUMABLE_DISPLAY_NAMES[id] ?? '未知药剂';
}

function inferWeaponTypeByName(name: string): PlayerWeaponType | undefined {
  if (name.includes('磁轨')) {
    return '磁轨炮';
  }
  if (name.includes('激光')) {
    return '激光炮';
  }
  if (name.includes('范围炸弹') || name.includes('炸弹')) {
    return '范围炸弹';
  }
  if (name.includes('导弹')) {
    return '导弹';
  }
  if (name.includes('闪电链')) {
    return '闪电链';
  }
  if (name.includes('奇点炮台') || name.includes('奇点')) {
    return '奇点炮台';
  }
  return undefined;
}

function inferEquipTypeByName(name: string): EquipCategory {
  if (
    name.includes('采矿器') ||
    name.includes('磁轨') ||
    name.includes('激光') ||
    name.includes('范围炸弹') ||
    name.includes('闪电链') ||
    name.includes('奇点') ||
    name.includes('导弹') ||
    name.includes('远程维修') ||
    name.includes('远程护盾') ||
    name.includes('远程装甲') ||
    name.includes('远程供能')
  ) {
    return '高槽';
  }
  if (name.includes('无人机')) {
    return '无人机槽';
  }
  if (name.includes('改装') || name.includes('喷嘴') || name.includes('冷却') || name.includes('校准')) {
    return '改装槽';
  }
  if (name.includes('装甲') || name.includes('结构') || name.includes('修复') || name.includes('维修') || name.includes('仓库扩展') || name.includes('无人机增幅')) {
    return '低槽';
  }
  if (name.includes('护盾') || name.includes('能量') || name.includes('电容') || name.includes('推进') || name.includes('干扰') || name.includes('抑制')) {
    return '中槽';
  }
  if (name.includes('通用')) {
    return '通用';
  }
  return '通用';
}

function inferDroneWeaponTypeByName(name: string): DroneWeaponType {
  if (name.includes('闪电链')) {
    return 'chain';
  }
  if (name.includes('导弹')) {
    return 'missile';
  }
  if (name.includes('狙击')) {
    return 'rail';
  }
  if (name.includes('侦查')) {
    return 'laser';
  }
  if (name.includes('激光')) {
    return 'laser';
  }
  if (name.includes('磁轨')) {
    return 'rail';
  }
  return 'bullet';
}

function inferDroneRoleByName(name: string): DroneRole {
  if (name.includes('拾取')) {
    return 'pickup';
  }
  if (name.includes('采矿')) {
    return 'mining';
  }
  if (name.includes('修复') || name.includes('维修')) {
    return 'repair';
  }
  return 'attack';
}

function inferActiveEffectByName(name: string): ActiveModuleEffect | undefined {
  if (name.includes('远程维修') || name.includes('远修') || name.includes('后勤投射')) {
    return 'remote_repair';
  }

  if (name.includes('护盾回充') || name.includes('护盾注入') || name.includes('护盾修复') || name.includes('护盾维修')) {
    return 'repair_shield';
  }

  if (name.includes('装甲回充') || name.includes('装甲重构') || name.includes('装甲维修')) {
    return 'repair_armor';
  }

  if (name.includes('纳米') || name.includes('维修') || name.includes('修复')) {
    if (name.includes('护盾')) {
      return 'repair_shield';
    }
    if (name.includes('装甲')) {
      return 'repair_armor';
    }
    return 'repair_hp';
  }

  if (name.includes('护盾')) {
    return 'repair_shield';
  }

  if (name.includes('装甲重构')) {
    return 'repair_armor';
  }

  if (name.includes('推进') || name.includes('加力')) {
    return 'speed_boost';
  }

  if (name.includes('堡垒')) {
    return 'bastion_mode';
  }

  if (name.includes('干扰') || name.includes('压制') || name.includes('抑制') || name.includes('迟滞')) {
    return 'enemy_weaken';
  }

  return undefined;
}

function inferModuleMode(item: InventoryItem): ModuleMode {
  if (item.moduleType !== '通用模块') {
    return 'passive';
  }
  return inferActiveEffectByName(item.name) ? 'active' : 'passive';
}

function looksMojibakeText(text: string): boolean {
  return /[瑁鍙绛妯鏃闃鑳绉灞]/.test(text) || /Ã|Â/.test(text);
}

function buildEquipmentDisplayName(item: InventoryItem): string {
  if (item.moduleType === '武器') {
    return item.weaponType ?? '磁轨炮';
  }
  if (item.moduleType === '采矿器') {
    return '采矿器';
  }
  if (item.moduleType === '无人机模块') {
    if (item.droneRole === 'pickup') {
      return '拾取无人机';
    }
    if (item.droneRole === 'mining') {
      return '采矿无人机';
    }
    if (item.droneRole === 'repair') {
      return '维修无人机';
    }
    switch (item.droneWeaponType) {
      case 'laser':
        return '侦查无人机';
      case 'rail':
        return '狙击无人机';
      case 'missile':
        return '导弹无人机';
      case 'chain':
        return '闪电链无人机';
      default:
        return '突击无人机';
    }
  }

  if (item.equipType === '高槽') {
    if (item.activeEffect === 'bastion_mode') {
      return '堡垒模块';
    }
    if (item.activeEffect === 'remote_repair' || (item.remoteShieldRepairBonus ?? 0) > 0 || (item.remoteArmorRepairBonus ?? 0) > 0) {
      return '后勤远修模块';
    }
    return '高槽模块';
  }
  if (item.equipType === '中槽') {
    if ((item.shieldResistBonus ?? 0) > 0) {
      return '护盾抗性装备';
    }
    if ((item.shieldBonus ?? 0) > 0) {
      return '护盾扩展装备';
    }
    if (item.activeEffect === 'repair_shield') {
      return '主动护盾回充器';
    }
    if (item.activeEffect === 'enemy_weaken') {
      return '干扰压制器';
    }
    if (item.activeEffect === 'speed_boost' || (item.moveSpeedBonus ?? 0) > 0 || (item.speedBonus ?? 0) > 0) {
      return '推进器';
    }
    if ((item.attackRangeBonus ?? 0) > 0) {
      return '火控测距仪';
    }
    if ((item.energyBonus ?? 0) > 0 || (item.energyRegenBonus ?? 0) > 0) {
      return '电池扩容单元';
    }
    return '中槽模块';
  }
  if (item.equipType === '低槽') {
    if (item.name.includes('无人机增幅器')) {
      return '无人机增幅器';
    }
    if ((item.shieldRegenRatioBonus ?? 0) > 0) {
      return '护盾被动回冲加速装备';
    }
    if (item.activeEffect === 'repair_armor' || (item.armorRepairBonus ?? 0) > 0) {
      return '装甲回充器';
    }
    if ((item.armorResistBonus ?? 0) > 0) {
      return '装甲抗性膜';
    }
    if ((item.cargoBonus ?? 0) > 0) {
      return '仓库扩充舱';
    }
    if ((item.energyRegenBonus ?? 0) > 0) {
      return '电池回充阵列';
    }
    if ((item.hpBonus ?? 0) > 0 && (item.armorBonus ?? 0) <= 0) {
      return '结构强化件';
    }
    if ((item.armorBonus ?? 0) > 0) {
      return '装甲板';
    }
    return '低槽模块';
  }
  if (item.equipType === '改装槽') {
    if ((item.attackBonus ?? 0) > 0 || (item.attackSpeedBonus ?? 0) > 0) {
      return '火控改装件';
    }
    if ((item.speedBonus ?? 0) > 0 || (item.moveSpeedBonus ?? 0) > 0) {
      return '推进改装件';
    }
    if ((item.energyBonus ?? 0) > 0 || (item.energyRegenBonus ?? 0) > 0) {
      return '能量改装件';
    }
    return '防护改装件';
  }
  if (item.equipType === '自由槽' || item.equipType === '通用') {
    if (item.moduleMode === 'active') {
      return '通用维修单元';
    }
    if ((item.attackBonus ?? 0) > 0 || (item.attackSpeedBonus ?? 0) > 0) {
      return '通用火控芯片';
    }
    if ((item.energyBonus ?? 0) > 0 || (item.energyRegenBonus ?? 0) > 0) {
      return '通用能源核心';
    }
    return '通用稳态框架';
  }

  return '通用模块';
}

export function normalizeInventoryItem(item: InventoryItem): InventoryItem {
  const next: InventoryItem = { ...item };
  if (next.level <= 0 || Number.isNaN(next.level)) {
    next.level = 1;
  }
  if (Number.isNaN(next.value) || next.value === undefined || next.value === null) {
    next.value = 50;
  }

  if (next.kind !== '装备') {
    if (next.consumableId) {
      next.usable = true;
      if (!next.name || looksMojibakeText(next.name)) {
        next.name = getConsumableDisplayName(next.consumableId);
      }
      return next;
    }
    if (looksMojibakeText(next.name)) {
      if (next.kind === '材料') {
        next.name = `${levelColorName(next.level)}级矿簇`;
      } else if (next.kind === '货物') {
        next.name = `${levelColorName(next.level)}级货物`;
      }
    }
    return next;
  }

  if (!next.equipType) {
    next.equipType = inferEquipTypeByName(next.name);
  }

  if (!next.weaponType) {
    next.weaponType = inferWeaponTypeByName(next.name);
  }

  if (!next.moduleType) {
    if (next.name.includes('采矿器')) {
      next.moduleType = '采矿器';
    } else if (next.weaponType) {
      next.moduleType = '武器';
    } else if (next.equipType === '无人机槽' || next.name.includes('无人机')) {
      next.moduleType = '无人机模块';
    } else {
      next.moduleType = '通用模块';
    }
  }

  if (!next.moduleMode) {
    next.moduleMode = inferModuleMode(next);
  }

  if (next.moduleType === '无人机模块' && !next.droneWeaponType) {
    next.droneWeaponType = inferDroneWeaponTypeByName(next.name);
  }
  if (next.moduleType === '无人机模块' && !next.droneRole) {
    next.droneRole = inferDroneRoleByName(next.name);
  }

  if (!next.name || looksMojibakeText(next.name)) {
    next.name = `${levelColorName(next.level)}级${buildEquipmentDisplayName(next)}`;
  }
  if (next.isCrafted && !next.name.startsWith('制造的')) {
    next.name = `制造的${next.name}`;
  }
  if (next.isMutated && !next.name.startsWith('突变的')) {
    next.name = `突变的${next.name}`;
  }

  if (next.moduleMode === 'active') {
    const effect = next.activeEffect ?? inferActiveEffectByName(next.name) ?? 'repair_hp';
    next.activeEffect = effect;
    if (effect === 'bastion_mode') {
      // 堡垒模块耗能始终走配置，兼容旧存档中遗留的历史数值。
      next.activeEnergyCostPerSecond = CONFIG.BASTION_ENERGY_COST_PER_SEC;
    } else if (next.activeEnergyCostPerSecond === undefined) {
      switch (effect) {
        case 'repair_hp':
          next.activeEnergyCostPerSecond = Math.max(2, 5 + next.level * 1.6);
          break;
        case 'repair_armor':
          next.activeEnergyCostPerSecond = Math.max(2, 6 + next.level * 1.7);
          break;
        case 'repair_shield':
          next.activeEnergyCostPerSecond = Math.max(2, 6 + next.level * 1.5);
          break;
        case 'remote_repair':
          next.activeEnergyCostPerSecond = Math.max(2, 8 + next.level * 1.8);
          break;
        case 'speed_boost':
          next.activeEnergyCostPerSecond = Math.max(2, 4 + next.level * 1.2);
          break;
        case 'enemy_weaken':
          next.activeEnergyCostPerSecond = Math.max(2, 6 + next.level * 1.3);
          break;
      }
    }
    if (next.activePower === undefined) {
      switch (effect) {
        case 'repair_hp':
          next.activePower = Math.max(1, 4 + next.level * 2.4);
          break;
        case 'repair_armor':
          next.activePower = Math.max(1, 5 + next.level * 2.2);
          break;
        case 'repair_shield':
          next.activePower = Math.max(1, 5 + next.level * 2.1);
          break;
        case 'remote_repair':
          next.activePower = Math.max(1, 6 + next.level * 2.6);
          break;
        case 'speed_boost':
          next.activePower = Phaser.Math.Clamp(0.1 + next.level * 0.045, 0.1, 0.55);
          break;
        case 'enemy_weaken':
          next.activePower = Phaser.Math.Clamp(0.08 + next.level * 0.04, 0.08, 0.48);
          break;
        case 'bastion_mode':
          next.activePower = 0.5;
          break;
      }
    }
  } else {
    next.activeEffect = undefined;
    next.activeEnergyCostPerSecond = undefined;
    next.activePower = undefined;
  }

  return next;
}

export const createDefaultGameState = (): GameState => {
  const state: GameState = {
    money: 300,
    nextSlotUpgradeCost: 100,
    basePlayerStats: {
      hp: CONFIG.PLAYER_BASE_HP,
      maxHp: CONFIG.PLAYER_BASE_HP,
      armor: CONFIG.PLAYER_BASE_ARMOR,
      maxArmor: CONFIG.PLAYER_BASE_ARMOR,
      shield: CONFIG.PLAYER_BASE_SHIELD,
      maxShield: CONFIG.PLAYER_BASE_SHIELD,
      shieldResist: 0,
      armorResist: 0,
      hullResist: 0,
      attack: CONFIG.PLAYER_BASE_ATTACK,
      attackSpeed: CONFIG.PLAYER_BASE_ATTACK_SPEED,
      attackRange: CONFIG.PLAYER_ATTACK_RANGE,
      defense: CONFIG.PLAYER_BASE_DEFENSE,
      moveSpeed: CONFIG.PLAYER_BASE_MOVE_SPEED,
      cargo: CONFIG.PLAYER_BASE_CARGO,
      energy: CONFIG.PLAYER_BASE_ENERGY,
      maxEnergy: CONFIG.PLAYER_BASE_ENERGY,
      energyRegen: CONFIG.PLAYER_BASE_ENERGY_REGEN,
      shieldRegen: CONFIG.PLAYER_BASE_SHIELD * CONFIG.PLAYER_SHIELD_REGEN_RATIO_PER_SEC,
      hpRepairPower: CONFIG.ACTIVE_HP_REPAIR_BASE,
      armorRepairPower: CONFIG.ACTIVE_ARMOR_REPAIR_BASE,
      shieldRepairPower: CONFIG.ACTIVE_ARMOR_REPAIR_BASE,
      remoteRepairPower: 0,
      speed: CONFIG.PLAYER_BASE_SPEED,
    },
    playerStats: {
      hp: CONFIG.PLAYER_BASE_HP,
      maxHp: CONFIG.PLAYER_BASE_HP,
      armor: CONFIG.PLAYER_BASE_ARMOR,
      maxArmor: CONFIG.PLAYER_BASE_ARMOR,
      shield: CONFIG.PLAYER_BASE_SHIELD,
      maxShield: CONFIG.PLAYER_BASE_SHIELD,
      shieldResist: 0,
      armorResist: 0,
      hullResist: 0,
      attack: CONFIG.PLAYER_BASE_ATTACK,
      attackSpeed: CONFIG.PLAYER_BASE_ATTACK_SPEED,
      attackRange: CONFIG.PLAYER_ATTACK_RANGE,
      defense: CONFIG.PLAYER_BASE_DEFENSE,
      moveSpeed: CONFIG.PLAYER_BASE_MOVE_SPEED,
      cargo: CONFIG.PLAYER_BASE_CARGO,
      energy: CONFIG.PLAYER_BASE_ENERGY,
      maxEnergy: CONFIG.PLAYER_BASE_ENERGY,
      energyRegen: CONFIG.PLAYER_BASE_ENERGY_REGEN,
      shieldRegen: CONFIG.PLAYER_BASE_SHIELD * CONFIG.PLAYER_SHIELD_REGEN_RATIO_PER_SEC,
      hpRepairPower: CONFIG.ACTIVE_HP_REPAIR_BASE,
      armorRepairPower: CONFIG.ACTIVE_ARMOR_REPAIR_BASE,
      shieldRepairPower: CONFIG.ACTIVE_ARMOR_REPAIR_BASE,
      remoteRepairPower: 0,
      speed: CONFIG.PLAYER_BASE_SPEED,
    },
    inventory: STARTER_ITEMS.map((item) => normalizeInventoryItem(item)),
    equipmentSlots: createEquipmentSlots(),
    currentScene: SCENE_KEYS.STATION,
    stationPositionInSpace: { x: CONFIG.SPACE_STATION_X, y: CONFIG.SPACE_STATION_Y },
    playerSpacePosition: { x: CONFIG.SPACE_STATION_X, y: CONFIG.SPACE_STATION_Y + CONFIG.STATION_ENTITY_RADIUS + 120 },
    playerStationPosition: { x: CONFIG.STATION_CENTER_X, y: CONFIG.STATION_CENTER_Y },
    playerTargetEnemyId: null,
    playerAutoAttackEnabled: true,
    autoAttackResumeAt: 0,
    droneDeployed: false,
    isWarping: false,
    lastWarpAt: 0,
    switchState: 'Idle',
    switchToken: null,
    wormholeNode: createInitialWormholeNode(),
    pendingWormholeSettlement: null,
    pendingFiberWormhole: null,
    slotUpgradeCostMultiplier: 1,
    activeConsumableEffects: [],
    activeModuleStates: {},
    activeSpeedMultiplier: 1,
    enemyOutgoingDamageMultiplier: 1,
    playerAttackSpeedMultiplier: 1,
    playerAttackSpeedCap: CONFIG.PLAYER_ATTACK_SPEED_CAP,
    playerAttackRangeMultiplier: 1,
    playerResistMultiplier: 1,
    playerDefenseRegenMultiplier: 1,
    playerMovementLocked: false,
    enemySpeedDebuffMultiplier: 1,
    enemyResistDebuff: 0,
    playerLastDamagedAt: 0,
  };

  autoFitStarterLoadout(state);
  recalculatePlayerStatsForState(state);
  return state;
};

function autoFitStarterLoadout(state: GameState): void {
  const findIndex = (matcher: (item: InventoryItem) => boolean): number => state.inventory.findIndex((item) => matcher(item));
  const tryFit = (slotType: FixedSlotType, matcher: (item: InventoryItem) => boolean): void => {
    const slot = state.equipmentSlots.find((s) => s.slotType === slotType && !s.item);
    if (!slot) {
      return;
    }
    const idx = findIndex(matcher);
    if (idx < 0) {
      return;
    }
    const item = state.inventory.splice(idx, 1)[0];
    slot.item = normalizeInventoryItem(item);
  };

  tryFit('高槽', (item) => item.kind === '装备' && item.weaponType === '磁轨炮');
  tryFit('中槽', (item) => item.kind === '装备' && item.equipType === '中槽');
  tryFit('低槽', (item) => item.kind === '装备' && item.equipType === '低槽');
  tryFit('无人机槽', (item) => item.kind === '装备' && item.equipType === '无人机槽');
  tryFit('改装槽', (item) => item.kind === '装备' && item.equipType === '改装槽');
  tryFit('自由槽', (item) => item.kind === '装备' && item.equipType === '通用');
}

export let gameState: GameState = createDefaultGameState();

export function replaceGameState(next: GameState): void {
  gameState = {
    ...next,
    pendingFiberWormhole: next.pendingFiberWormhole ?? null,
    slotUpgradeCostMultiplier: Phaser.Math.Clamp(next.slotUpgradeCostMultiplier ?? 1, 0.001, 1),
    activeConsumableEffects: Array.isArray(next.activeConsumableEffects) ? next.activeConsumableEffects : [],
    activeModuleStates: next.activeModuleStates ?? {},
    activeSpeedMultiplier: next.activeSpeedMultiplier ?? 1,
    enemyOutgoingDamageMultiplier: next.enemyOutgoingDamageMultiplier ?? 1,
    playerAttackSpeedMultiplier: next.playerAttackSpeedMultiplier ?? 1,
    playerAttackSpeedCap: next.playerAttackSpeedCap ?? CONFIG.PLAYER_ATTACK_SPEED_CAP,
    playerAttackRangeMultiplier: next.playerAttackRangeMultiplier ?? 1,
    playerResistMultiplier: next.playerResistMultiplier ?? 1,
    playerDefenseRegenMultiplier: next.playerDefenseRegenMultiplier ?? 1,
    playerMovementLocked: next.playerMovementLocked ?? false,
    enemySpeedDebuffMultiplier: next.enemySpeedDebuffMultiplier ?? 1,
    enemyResistDebuff: next.enemyResistDebuff ?? 0,
    playerLastDamagedAt: next.playerLastDamagedAt ?? 0,
  };
  recalculatePlayerStatsFromEquipment();
}

export function resetPlayerToStationCenter(): void {
  gameState.playerStationPosition.x = CONFIG.STATION_CENTER_X;
  gameState.playerStationPosition.y = CONFIG.STATION_CENTER_Y;
}

export function clampPlayerStats(): void {
  gameState.playerStats.hp = Math.max(0, Math.min(gameState.playerStats.hp, gameState.playerStats.maxHp));
  gameState.playerStats.armor = Math.max(0, Math.min(gameState.playerStats.armor, gameState.playerStats.maxArmor));
  gameState.playerStats.shield = Math.max(0, Math.min(gameState.playerStats.shield, gameState.playerStats.maxShield));
  gameState.playerStats.energy = Math.max(0, Math.min(gameState.playerStats.energy, gameState.playerStats.maxEnergy));
}

function clampStatsInState(state: GameState): void {
  state.playerStats.hp = Math.max(0, Math.min(state.playerStats.hp, state.playerStats.maxHp));
  state.playerStats.armor = Math.max(0, Math.min(state.playerStats.armor, state.playerStats.maxArmor));
  state.playerStats.shield = Math.max(0, Math.min(state.playerStats.shield, state.playerStats.maxShield));
  state.playerStats.energy = Math.max(0, Math.min(state.playerStats.energy, state.playerStats.maxEnergy));
}

function canEquipToSlot(item: InventoryItem, slotType: FixedSlotType): boolean {
  const normalized = normalizeInventoryItem(item);
  if (item.kind !== '装备') {
    return false;
  }
  if (!normalized.equipType) {
    return false;
  }
  if (slotType === '自由槽') {
    return true;
  }
  return normalized.equipType === slotType;
}

export function getEquipmentSlot(slotId: string): EquipmentSlotState | null {
  return gameState.equipmentSlots.find((slot) => slot.id === slotId) ?? null;
}

export function tryEquipFromInventory(inventoryIndex: number, slotId: string): string | null {
  const rawItem = gameState.inventory[inventoryIndex];
  const item = rawItem ? normalizeInventoryItem(rawItem) : undefined;
  if (item) {
    gameState.inventory[inventoryIndex] = item;
  }
  const slot = getEquipmentSlot(slotId);

  if (!item || !slot) {
    return '装备失败：目标不存在';
  }

  if (!canEquipToSlot(item, slot.slotType)) {
    return `该装备不能放入${slot.slotType}`;
  }

  const equipped = normalizeInventoryItem(gameState.inventory.splice(inventoryIndex, 1)[0]);
  const old = slot.item;
  slot.item = equipped;

  if (old) {
    if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
      slot.item = old;
      gameState.inventory.splice(inventoryIndex, 0, equipped);
      return '背包已满，无法替换';
    }
    gameState.inventory.push(old);
  }

  recalculatePlayerStatsFromEquipment();
  return null;
}

export function tryAutoEquipInventoryItem(inventoryIndex: number): string | null {
  const rawItem = gameState.inventory[inventoryIndex];
  const item = rawItem ? normalizeInventoryItem(rawItem) : undefined;
  if (item) {
    gameState.inventory[inventoryIndex] = item;
  }
  if (!item || item.kind !== '装备') {
    return '该物品不可装备';
  }
  if (!item.equipType) {
    return '该装备缺少槽位类型';
  }

  const preferredOrder: FixedSlotType[] = [];
  if (item.equipType === '通用') {
    preferredOrder.push('自由槽');
  } else {
    preferredOrder.push(item.equipType as FixedSlotType, '自由槽');
  }

  for (const slotType of preferredOrder) {
    const candidates = gameState.equipmentSlots.filter((slot) => slot.slotType === slotType && canEquipToSlot(item, slot.slotType));
    if (candidates.length === 0) {
      continue;
    }
    const empty = candidates.find((slot) => !slot.item);
    const targetSlot = empty ?? candidates[0];
    return tryEquipFromInventory(inventoryIndex, targetSlot.id);
  }

  return '没有可用槽位可装备该物品';
}

export function tryUnequipToInventory(slotId: string): string | null {
  const slot = getEquipmentSlot(slotId);
  if (!slot) {
    return '卸下失败：槽位不存在';
  }

  if (!slot.item) {
    return '该槽位没有装备';
  }

  if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
    return '背包已满，无法卸下';
  }

  gameState.inventory.push(slot.item);
  slot.item = null;
  recalculatePlayerStatsFromEquipment();
  return null;
}

export function tryMoveSlotToSlot(fromSlotId: string, toSlotId: string): string | null {
  if (fromSlotId === toSlotId) {
    return null;
  }

  const from = getEquipmentSlot(fromSlotId);
  const to = getEquipmentSlot(toSlotId);
  if (!from || !to) {
    return '移动失败：槽位不存在';
  }

  if (!from.item) {
    return '来源槽位没有装备';
  }
  from.item = normalizeInventoryItem(from.item);
  if (to.item) {
    to.item = normalizeInventoryItem(to.item);
  }

  if (!canEquipToSlot(from.item, to.slotType)) {
    return `该装备不能放入${to.slotType}`;
  }

  if (to.item && !canEquipToSlot(to.item, from.slotType)) {
    return `目标装备不能放回${from.slotType}`;
  }

  const temp = to.item;
  to.item = from.item;
  from.item = temp;

  recalculatePlayerStatsFromEquipment();
  return null;
}

export function swapInventoryItems(a: number, b: number): void {
  if (a === b) {
    return;
  }
  const i1 = gameState.inventory[a];
  const i2 = gameState.inventory[b];
  if (!i1 || !i2) {
    return;
  }
  gameState.inventory[a] = i2;
  gameState.inventory[b] = i1;
}

export function sortInventoryByRarityAndType(): void {
  const kindPriority = (kind: InventoryItem['kind']): number => {
    if (kind === '装备') {
      return 3;
    }
    if (kind === '材料') {
      return 2;
    }
    return 1;
  };

  const slotPriority = (equipType?: EquipCategory): number => {
    switch (equipType) {
      case '高槽':
        return 7;
      case '中槽':
        return 6;
      case '低槽':
        return 5;
      case '无人机槽':
        return 4;
      case '改装槽':
        return 3;
      case '自由槽':
        return 2;
      case '通用':
        return 1;
      default:
        return 0;
    }
  };

  const modulePriority = (moduleType?: InventoryItem['moduleType']): number => {
    switch (moduleType) {
      case '武器':
        return 4;
      case '无人机模块':
        return 3;
      case '采矿器':
        return 2;
      case '通用模块':
        return 1;
      default:
        return 0;
    }
  };

  gameState.inventory.sort((a, b) => {
    if (b.level !== a.level) {
      return b.level - a.level;
    }
    const kindDiff = kindPriority(b.kind) - kindPriority(a.kind);
    if (kindDiff !== 0) {
      return kindDiff;
    }
    const slotDiff = slotPriority(b.equipType) - slotPriority(a.equipType);
    if (slotDiff !== 0) {
      return slotDiff;
    }
    const modDiff = modulePriority(b.moduleType) - modulePriority(a.moduleType);
    if (modDiff !== 0) {
      return modDiff;
    }
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
}

export function getSlotCountByType(slotType: FixedSlotType): number {
  return gameState.equipmentSlots.filter((slot) => slot.slotType === slotType).length;
}

export function levelColorName(level: number): string {
  const names = ['白', '绿', '蓝', '紫', '黄', '红'];
  return names[Math.max(0, Math.min(5, Math.floor(level) - 1))];
}

export function buildWeaponName(level: number, weaponType: PlayerWeaponType): string {
  return `${levelColorName(level)}级${weaponType}`;
}

export function resolveWeaponType(item: InventoryItem | null | undefined): PlayerWeaponType | null {
  if (!item || item.kind !== '装备' || item.equipType !== '高槽' || item.moduleType !== '武器') {
    return null;
  }
  return item.weaponType ?? '磁轨炮';
}

export function getEquippedHighSlotWeapons(): Array<{
  slotId: string;
  level: number;
  item: InventoryItem;
  weaponType: PlayerWeaponType;
}> {
  const weapons: Array<{ slotId: string; level: number; item: InventoryItem; weaponType: PlayerWeaponType }> = [];
  for (const slot of gameState.equipmentSlots) {
    if (slot.slotType !== '高槽' || !slot.item) {
      continue;
    }
    const weaponType = resolveWeaponType(slot.item);
    if (!weaponType) {
      continue;
    }
    weapons.push({
      slotId: slot.id,
      level: Math.max(1, slot.item.level || 1),
      item: slot.item,
      weaponType,
    });
  }
  return weapons;
}

export function getCurrentSlotUpgradeCost(baseCost = gameState.nextSlotUpgradeCost): number {
  const normalizedBase = Math.max(100, Math.floor(baseCost));
  const multiplier = Phaser.Math.Clamp(gameState.slotUpgradeCostMultiplier ?? 1, 0.001, 1);
  return Math.max(1, Math.floor(normalizedBase * multiplier));
}

export function tryUpgradeSlotCount(slotType: FixedSlotType): string | null {
  const baseCost = Math.max(100, Math.floor(gameState.nextSlotUpgradeCost));
  const cost = getCurrentSlotUpgradeCost(baseCost);
  if (gameState.money < cost) {
    return `金钱不足，升级需要${cost}`;
  }

  gameState.money -= cost;
  gameState.nextSlotUpgradeCost = baseCost * 2;

  const nextIndex = getSlotCountByType(slotType) + 1;
  gameState.equipmentSlots.push({
    id: `${slotType}-${nextIndex}-${Date.now()}`,
    slotType,
    label: `${slotType}${nextIndex}`,
    item: null,
  });

  return null;
}

function pruneExpiredConsumableEffects(nowMs: number): boolean {
  const before = gameState.activeConsumableEffects.length;
  gameState.activeConsumableEffects = gameState.activeConsumableEffects.filter((effect) => effect.expiresAt > nowMs);
  return gameState.activeConsumableEffects.length !== before;
}

function upsertTimedConsumableEffect(consumableId: Extract<ConsumableId, 'booster_crash' | 'booster_overclocker' | 'booster_mindflood' | 'booster_bluepill'>, nowMs: number): void {
  const template = TIMED_CONSUMABLE_EFFECTS[consumableId];
  const expiresAt = nowMs + CONFIG.BOOSTER_DEFAULT_DURATION_MS;
  const idx = gameState.activeConsumableEffects.findIndex((item) => item.id === consumableId);

  if (idx >= 0) {
    gameState.activeConsumableEffects[idx] = {
      ...gameState.activeConsumableEffects[idx],
      ...template,
      expiresAt: Math.max(gameState.activeConsumableEffects[idx].expiresAt, expiresAt),
    };
    return;
  }

  gameState.activeConsumableEffects.push({
    ...template,
    expiresAt,
  });
}

export function getActiveConsumableEffects(nowMs = Date.now()): ActiveConsumableEffect[] {
  pruneExpiredConsumableEffects(nowMs);
  return [...gameState.activeConsumableEffects].sort((a, b) => a.expiresAt - b.expiresAt);
}

export function updateConsumableEffects(nowMs = Date.now()): boolean {
  const changed = pruneExpiredConsumableEffects(nowMs);
  if (changed) {
    recalculatePlayerStatsFromEquipment();
  }
  return changed;
}

export function tryUseInventoryItem(inventoryIndex: number, nowMs = Date.now()): string {
  const item = gameState.inventory[inventoryIndex];
  if (!item) {
    return '物品不存在';
  }

  const normalized = normalizeInventoryItem(item);
  gameState.inventory[inventoryIndex] = normalized;
  const consumableId = normalized.consumableId;
  if (!consumableId) {
    return '该物品不可使用';
  }

  if (consumableId === 'fiber') {
    if (gameState.currentScene !== SCENE_KEYS.SPACE) {
      return '纤维只能在太空中使用';
    }
    if (gameState.pendingFiberWormhole) {
      return '纤维虫洞正在开启中';
    }

    const entryX = gameState.playerSpacePosition.x;
    const entryY = gameState.playerSpacePosition.y;
    gameState.pendingFiberWormhole = {
      sourceId: `fiber-${nowMs}-${Math.floor(Math.random() * 100000)}`,
      entryX,
      entryY,
    };
    gameState.inventory.splice(inventoryIndex, 1);
    return '纤维已激活，正在开启深层裂隙';
  }

  if (consumableId === 'slot_discount_serum') {
    gameState.slotUpgradeCostMultiplier = Math.max(
      0.001,
      gameState.slotUpgradeCostMultiplier * CONFIG.SLOT_UPGRADE_PERMANENT_DISCOUNT_MULTIPLIER,
    );
    gameState.inventory.splice(inventoryIndex, 1);
    return `永久生效：槽位升级费用再次降低，当前倍率 ${gameState.slotUpgradeCostMultiplier.toFixed(4)}`;
  }

  if (
    consumableId === 'mutaplasmid_low' ||
    consumableId === 'mutaplasmid_mid' ||
    consumableId === 'mutaplasmid_high'
  ) {
    return '请在背包或仓库中右键突变质体，打开突变界面后再使用';
  }

  upsertTimedConsumableEffect(consumableId, nowMs);
  gameState.inventory.splice(inventoryIndex, 1);
  recalculatePlayerStatsFromEquipment();
  return `已使用：${getConsumableDisplayName(consumableId)}（持续${Math.round(CONFIG.BOOSTER_DEFAULT_DURATION_MS / 60000)}分钟）`;
}

export function recalculatePlayerStatsFromEquipment(): void {
  recalculatePlayerStatsForState(gameState);
  const modules = getEquippedActiveModules();
  refreshActiveDerivedMultipliers(modules);
}

const RESIST_STACK_FACTORS = [1, 0.87, 0.57, 0.28, 0.11, 0.03];

function applyStackingPenalty(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => b - a);
  let total = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const factor = RESIST_STACK_FACTORS[i] ?? 0.01;
    total += sorted[i] * factor;
  }
  return total;
}

function combineResistance(base: number, bonuses: number[]): number {
  const stacked = Math.max(0, applyStackingPenalty(bonuses));
  const combined = 1 - (1 - base) * (1 - stacked);
  return Phaser.Math.Clamp(combined, 0, 0.85);
}

function diminishingBonus(sum: number, factor = 0.35): number {
  const positive = Math.max(0, sum);
  if (positive <= 0) {
    return 0;
  }
  return positive / (1 + factor * positive);
}

function applyConsumableEffectsToState(state: GameState): void {
  if (state.activeConsumableEffects.length <= 0) {
    return;
  }

  const nowMs = Date.now();
  state.activeConsumableEffects = state.activeConsumableEffects.filter((effect) => effect.expiresAt > nowMs);
  if (state.activeConsumableEffects.length <= 0) {
    return;
  }

  let attackMultiplier = 1;
  let attackSpeedMultiplier = 1;
  let moveSpeedMultiplier = 1;
  let attackRangeBonus = 0;
  let maxEnergyMultiplier = 1;
  let energyRegenMultiplier = 1;
  let maxShieldMultiplier = 1;
  let shieldRegenMultiplier = 1;
  let shieldResistBonus = 0;

  for (const effect of state.activeConsumableEffects) {
    attackMultiplier *= effect.attackMultiplier ?? 1;
    attackSpeedMultiplier *= effect.attackSpeedMultiplier ?? 1;
    moveSpeedMultiplier *= effect.moveSpeedMultiplier ?? 1;
    attackRangeBonus += effect.attackRangeBonus ?? 0;
    maxEnergyMultiplier *= effect.maxEnergyMultiplier ?? 1;
    energyRegenMultiplier *= effect.energyRegenMultiplier ?? 1;
    maxShieldMultiplier *= effect.maxShieldMultiplier ?? 1;
    shieldRegenMultiplier *= effect.shieldRegenMultiplier ?? 1;
    shieldResistBonus += effect.shieldResistBonus ?? 0;
  }

  state.playerStats.attack *= attackMultiplier;
  state.playerStats.attackSpeed *= attackSpeedMultiplier;
  state.playerStats.moveSpeed *= moveSpeedMultiplier;
  state.playerStats.attackRange += attackRangeBonus;
  state.playerStats.maxEnergy *= maxEnergyMultiplier;
  state.playerStats.energyRegen *= energyRegenMultiplier;
  state.playerStats.maxShield *= maxShieldMultiplier;
  state.playerStats.shieldRegen *= shieldRegenMultiplier;
  state.playerStats.shieldResist = Phaser.Math.Clamp(state.playerStats.shieldResist + shieldResistBonus, 0, 0.85);
}

function recalculatePlayerStatsForState(state: GameState): void {
  const oldMaxHp = state.playerStats.maxHp;
  const oldMaxArmor = state.playerStats.maxArmor;
  const oldMaxShield = state.playerStats.maxShield;
  const oldMaxEnergy = state.playerStats.maxEnergy;
  const hpRatio = oldMaxHp > 0 ? state.playerStats.hp / oldMaxHp : 1;
  const armorRatio = oldMaxArmor > 0 ? state.playerStats.armor / oldMaxArmor : 1;
  const shieldRatio = oldMaxShield > 0 ? state.playerStats.shield / oldMaxShield : 1;
  const energyRatio = oldMaxEnergy > 0 ? state.playerStats.energy / oldMaxEnergy : 1;

  let attackBonus = 0;
  let hpBonus = 0;
  let armorBonus = 0;
  let shieldBonus = 0;
  let speedBonus = 0;
  let attackSpeedBonus = 0;
  let attackRangeBonus = 0;
  let moveSpeedBonus = 0;
  let cargoBonus = 0;
  let energyBonus = 0;
  let energyRegenBonus = 0;
  let shieldRegenBonus = 0;
  let shieldRegenRatioBonus = 0;
  let hpRepairBonus = 0;
  let armorRepairBonus = 0;
  let shieldRepairBonus = 0;
  let remoteRepairBonus = 0;

  const shieldResistBonuses: number[] = [];
  const armorResistBonuses: number[] = [];
  const hullResistBonuses: number[] = [];

  for (const slot of state.equipmentSlots) {
    const item = slot.item ? normalizeInventoryItem(slot.item) : null;
    if (item) {
      slot.item = item;
    }
    if (!item) {
      continue;
    }
    attackBonus += item.attackBonus ?? 0;
    hpBonus += item.hpBonus ?? 0;
    armorBonus += item.armorBonus ?? 0;
    shieldBonus += item.shieldBonus ?? 0;
    speedBonus += item.speedBonus ?? 0;
    attackSpeedBonus += item.attackSpeedBonus ?? 0;
    attackRangeBonus += item.attackRangeBonus ?? 0;
    moveSpeedBonus += item.moveSpeedBonus ?? 0;
    cargoBonus += item.cargoBonus ?? 0;
    energyBonus += item.energyBonus ?? 0;
    energyRegenBonus += item.energyRegenBonus ?? 0;
    shieldRegenBonus += item.shieldRegenBonus ?? 0;
    shieldRegenRatioBonus += item.shieldRegenRatioBonus ?? 0;
    hpRepairBonus += item.hpRepairBonus ?? 0;
    armorRepairBonus += item.armorRepairBonus ?? 0;
    shieldRepairBonus += item.shieldRepairBonus ?? 0;
    remoteRepairBonus += (item.remoteShieldRepairBonus ?? 0) + (item.remoteArmorRepairBonus ?? 0) + (item.remoteEnergyRepairBonus ?? 0);
    if ((item.shieldResistBonus ?? 0) > 0) {
      shieldResistBonuses.push(item.shieldResistBonus ?? 0);
    }
    if ((item.armorResistBonus ?? 0) > 0) {
      armorResistBonuses.push(item.armorResistBonus ?? 0);
    }
    if ((item.hullResistBonus ?? 0) > 0) {
      hullResistBonuses.push(item.hullResistBonus ?? 0);
    }
  }

  state.playerStats.attack = state.basePlayerStats.attack + attackBonus;
  state.playerStats.maxHp = state.basePlayerStats.maxHp + hpBonus;
  state.playerStats.maxArmor = state.basePlayerStats.maxArmor + armorBonus;
  state.playerStats.maxShield = state.basePlayerStats.maxShield + shieldBonus;
  state.playerStats.attackSpeed = Math.max(
    0.2,
    state.basePlayerStats.attackSpeed * (1 + Math.max(0, attackSpeedBonus)),
  );
  state.playerStats.attackRange = Math.max(CONFIG.PLAYER_ATTACK_RANGE, state.basePlayerStats.attackRange + attackRangeBonus);
  state.playerStats.moveSpeed = Math.max(0.3, state.basePlayerStats.moveSpeed + moveSpeedBonus);
  state.playerStats.cargo = Math.max(100, state.basePlayerStats.cargo + cargoBonus);
  state.playerStats.maxEnergy = Math.max(20, state.basePlayerStats.maxEnergy + energyBonus);
  state.playerStats.energyRegen = Math.max(0, state.basePlayerStats.energyRegen + energyRegenBonus);
  state.playerStats.shieldRegen = Math.max(
    state.basePlayerStats.maxShield * CONFIG.PLAYER_SHIELD_REGEN_RATIO_PER_SEC,
    state.basePlayerStats.shieldRegen + shieldRegenBonus + state.playerStats.maxShield * Math.max(0, shieldRegenRatioBonus),
  );
  state.playerStats.hpRepairPower = Math.max(1, state.basePlayerStats.hpRepairPower + hpRepairBonus);
  state.playerStats.armorRepairPower = Math.max(1, state.basePlayerStats.armorRepairPower + armorRepairBonus);
  state.playerStats.shieldRepairPower = Math.max(1, state.basePlayerStats.shieldRepairPower + shieldRepairBonus);
  state.playerStats.remoteRepairPower = Math.max(0, state.basePlayerStats.remoteRepairPower + remoteRepairBonus);
  state.playerStats.shieldResist = combineResistance(0, shieldResistBonuses);
  state.playerStats.armorResist = combineResistance(0, armorResistBonuses);
  state.playerStats.hullResist = combineResistance(0, hullResistBonuses);
  state.playerStats.defense = 0;
  applyConsumableEffectsToState(state);
  state.playerStats.attackRange = Math.max(CONFIG.PLAYER_ATTACK_RANGE, state.playerStats.attackRange);
  state.playerStats.speed = Math.max(80, state.basePlayerStats.speed * state.playerStats.moveSpeed + speedBonus);

  state.playerStats.hp = Math.round(state.playerStats.maxHp * hpRatio);
  state.playerStats.armor = Math.round(state.playerStats.maxArmor * armorRatio);
  state.playerStats.shield = Math.round(state.playerStats.maxShield * shieldRatio);
  state.playerStats.energy = Math.round(state.playerStats.maxEnergy * energyRatio);
  clampStatsInState(state);
}

export function getEquippedDroneModules(): DroneModuleRuntime[] {
  const modules: DroneModuleRuntime[] = [];
  for (const slot of gameState.equipmentSlots) {
    if (!slot.item) {
      continue;
    }
    const normalized = normalizeInventoryItem(slot.item);
    if (!(slot.slotType === '无人机槽' || normalized.equipType === '无人机槽')) {
      continue;
    }
    modules.push({
      slotId: slot.id,
      level: Math.max(1, normalized.level || 1),
      weaponType: normalized.droneWeaponType ?? inferDroneWeaponTypeByName(normalized.name),
      role: normalized.droneRole ?? inferDroneRoleByName(normalized.name),
      item: normalized,
    });
  }
  return modules;
}

export function hasDroneModuleEquipped(): boolean {
  return gameState.equipmentSlots.some((slot) => {
    if (!slot.item) {
      return false;
    }
    if (slot.slotType === '无人机槽') {
      return true;
    }
    return slot.item.equipType === '无人机槽';
  });
}

export function getEquippedDroneModuleCount(): number {
  let count = 0;
  for (const slot of gameState.equipmentSlots) {
    if (!slot.item) {
      continue;
    }

    const normalized = normalizeInventoryItem(slot.item);
    if (slot.slotType === '无人机槽' || normalized.equipType === '无人机槽') {
      count += 1;
    }
  }

  return count;
}

export interface DroneRuntimeBonuses {
  attackDamageMultiplier: number;
  attackSpeedMultiplier: number;
  moveSpeedMultiplier: number;
  miningMultiplier: number;
  repairMultiplier: number;
  controlRange: number;
}

function calcDroneAmplifierScalar(): number {
  let scalar = 0;
  for (const slot of gameState.equipmentSlots) {
    const item = slot.item;
    if (!item || item.kind !== '装备') {
      continue;
    }
    if (slot.slotType !== '低槽') {
      continue;
    }
    if (!item.name.includes('无人机增幅器')) {
      continue;
    }
    scalar += Math.max(1, item.level || 1) * CONFIG.DRONE_LOW_SLOT_AMPLIFIER_PER_LEVEL;
  }
  return Math.max(0, scalar);
}

export function getDroneRuntimeBonuses(): DroneRuntimeBonuses {
  const amp = calcDroneAmplifierScalar();
  const bastionBonus = gameState.playerMovementLocked ? CONFIG.BASTION_DRONE_BONUS_MULTIPLIER : 1;
  const base = 1 + amp;

  return {
    attackDamageMultiplier: Phaser.Math.Clamp(base * bastionBonus, 1, 8),
    attackSpeedMultiplier: Phaser.Math.Clamp(base * bastionBonus, 1, 8),
    moveSpeedMultiplier: Phaser.Math.Clamp((1 + amp * 0.85) * bastionBonus, 1, 8),
    miningMultiplier: Phaser.Math.Clamp((1 + amp * 0.9) * bastionBonus, 1, 8),
    repairMultiplier: Phaser.Math.Clamp((1 + amp * 0.9) * bastionBonus, 1, 8),
    controlRange: Math.max(
      96,
      (CONFIG.DRONE_OPERATION_RANGE_BASE + amp * 90) * (gameState.playerMovementLocked ? 1.15 : 1),
    ),
  };
}

function refreshActiveDerivedMultipliers(modules: ActiveModuleRuntimeState[]): void {
  let speedMultiplier = 1;
  let enemyDamageMultiplier = 1;
  let bastionActive = false;
  let bastionPower = 0;

  for (const module of modules) {
    if (!module.active) {
      continue;
    }
    if (module.effect === 'speed_boost') {
      speedMultiplier += module.power;
      continue;
    }
    if (module.effect === 'enemy_weaken') {
      enemyDamageMultiplier *= Math.max(0.5, 1 - module.power);
      continue;
    }
    if (module.effect === 'bastion_mode') {
      bastionActive = true;
      bastionPower = Math.max(bastionPower, module.power);
    }
  }

  gameState.activeSpeedMultiplier = Phaser.Math.Clamp(speedMultiplier, 1, 2.8);
  gameState.enemyOutgoingDamageMultiplier = Phaser.Math.Clamp(enemyDamageMultiplier, 0.3, 1);
  const attackSpeedMultiplier = bastionActive ? 1 + Math.max(0, bastionPower) : 1;
  gameState.playerAttackSpeedMultiplier = Phaser.Math.Clamp(attackSpeedMultiplier, 1, 3);
  gameState.playerAttackSpeedCap = bastionActive ? CONFIG.PLAYER_ATTACK_SPEED_CAP_BASTION : CONFIG.PLAYER_ATTACK_SPEED_CAP;
  const attackRangeMultiplier = bastionActive ? 1 + Math.max(0, bastionPower) : 1;
  gameState.playerAttackRangeMultiplier = Phaser.Math.Clamp(attackRangeMultiplier, 1, 3);
  gameState.playerMovementLocked = bastionActive;
  const resistScale = bastionActive ? 1 + Math.max(0, bastionPower) : 1;
  gameState.playerResistMultiplier = Phaser.Math.Clamp(resistScale, 1, 2.2);
  gameState.playerDefenseRegenMultiplier = bastionActive ? CONFIG.BASTION_DEFENSE_REGEN_MULTIPLIER : 1;
}

function sanitizeActiveModuleStates(modules: ActiveModuleRuntimeState[]): void {
  const valid = new Set(modules.map((item) => item.slotId));
  for (const key of Object.keys(gameState.activeModuleStates)) {
    if (!valid.has(key)) {
      delete gameState.activeModuleStates[key];
    }
  }
}

export function getEquippedActiveModules(): ActiveModuleRuntimeState[] {
  const modules: ActiveModuleRuntimeState[] = [];

  for (const slot of gameState.equipmentSlots) {
    if (!slot.item) {
      continue;
    }
    const item = normalizeInventoryItem(slot.item);
    slot.item = item;
    if (item.moduleMode !== 'active' || !item.activeEffect) {
      continue;
    }

    modules.push({
      slotId: slot.id,
      name: item.name,
      effect: item.activeEffect,
      energyCostPerSecond: Math.max(1, item.activeEnergyCostPerSecond ?? 5),
      power: Math.max(0.01, item.activePower ?? 0.1),
      active: Boolean(gameState.activeModuleStates[slot.id]),
    });
  }

  sanitizeActiveModuleStates(modules);
  return modules.slice(0, CONFIG.ACTIVE_MODULE_MAX_HOTKEYS);
}

export function toggleActiveModule(slotId: string): string {
  const modules = getEquippedActiveModules();
  const target = modules.find((item) => item.slotId === slotId);
  if (!target) {
    return '该槽位没有可切换的主动装备';
  }

  const nextActive = !target.active;
  if (nextActive && gameState.playerStats.energy <= 0) {
    return `能量不足，无法开启：${target.name}`;
  }

  if (nextActive) {
    gameState.activeModuleStates[slotId] = true;
  } else {
    delete gameState.activeModuleStates[slotId];
  }

  const nextModules = getEquippedActiveModules();
  refreshActiveDerivedMultipliers(nextModules);
  clampPlayerStats();
  return `${nextActive ? '已开启' : '已关闭'}：${target.name}`;
}

export function toggleActiveModuleByIndex(index: number): string {
  const modules = getEquippedActiveModules();
  if (index < 0 || index >= modules.length) {
    return `快捷位${index + 1}没有主动装备`;
  }
  return toggleActiveModule(modules[index].slotId);
}

export function deactivateAllActiveModules(): void {
  gameState.activeModuleStates = {};
  gameState.activeSpeedMultiplier = 1;
  gameState.enemyOutgoingDamageMultiplier = 1;
  gameState.playerAttackSpeedMultiplier = 1;
  gameState.playerAttackSpeedCap = CONFIG.PLAYER_ATTACK_SPEED_CAP;
  gameState.playerAttackRangeMultiplier = 1;
  gameState.playerResistMultiplier = 1;
  gameState.playerDefenseRegenMultiplier = 1;
  gameState.playerMovementLocked = false;
}

export function updateActiveModules(deltaMs: number): void {
  const modules = getEquippedActiveModules();
  if (modules.length === 0) {
    gameState.activeSpeedMultiplier = 1;
    gameState.enemyOutgoingDamageMultiplier = 1;
    gameState.playerAttackSpeedMultiplier = 1;
    gameState.playerAttackSpeedCap = CONFIG.PLAYER_ATTACK_SPEED_CAP;
    gameState.playerAttackRangeMultiplier = 1;
    gameState.playerResistMultiplier = 1;
    gameState.playerDefenseRegenMultiplier = 1;
    gameState.playerMovementLocked = false;
    return;
  }

  const deltaSec = Math.max(0, deltaMs) / 1000;
  const regenMultiplier = Phaser.Math.Clamp(gameState.playerDefenseRegenMultiplier, 1, 3);
  let statesChanged = false;
  for (const module of modules) {
    if (!module.active) {
      continue;
    }

    const cost = module.energyCostPerSecond * deltaSec;
    if (cost > 0 && gameState.playerStats.energy < cost) {
      delete gameState.activeModuleStates[module.slotId];
      statesChanged = true;
      continue;
    }

    if (cost > 0) {
      gameState.playerStats.energy = Math.max(0, gameState.playerStats.energy - cost);
    }

    if (module.effect === 'repair_hp') {
      gameState.playerStats.hp = Math.min(gameState.playerStats.maxHp, gameState.playerStats.hp + module.power * deltaSec);
      continue;
    }
    if (module.effect === 'repair_armor') {
      gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + module.power * deltaSec * regenMultiplier);
      continue;
    }
    if (module.effect === 'repair_shield') {
      gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + module.power * deltaSec * regenMultiplier);
      continue;
    }
    if (module.effect === 'remote_repair') {
      const shared = module.power * deltaSec * 0.45;
      gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + shared);
      gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + shared);
    }
  }

  const runtimeModules = statesChanged ? getEquippedActiveModules() : modules;
  refreshActiveDerivedMultipliers(runtimeModules);
  clampPlayerStats();
}

export function getCurrentPlayerSpeed(): number {
  return Math.max(
    80,
    gameState.playerStats.speed
      * Math.max(1, gameState.activeSpeedMultiplier)
      * Phaser.Math.Clamp(gameState.enemySpeedDebuffMultiplier, 0.3, 1),
  );
}

export function getCurrentPlayerAttackSpeed(): number {
  const cap = Math.max(0.2, gameState.playerAttackSpeedCap || CONFIG.PLAYER_ATTACK_SPEED_CAP);
  const multiplier = Phaser.Math.Clamp(gameState.playerAttackSpeedMultiplier || 1, 1, 3);
  return Phaser.Math.Clamp(gameState.playerStats.attackSpeed * multiplier, 0.2, cap);
}

export function getCurrentPlayerAttackRange(): number {
  const multiplier = Phaser.Math.Clamp(gameState.playerAttackRangeMultiplier || 1, 1, 3);
  return Math.max(CONFIG.PLAYER_ATTACK_RANGE, gameState.playerStats.attackRange * multiplier);
}

export function getCurrentPlayerLayerResists(): { shield: number; armor: number; hull: number } {
  const scale = Phaser.Math.Clamp(gameState.playerResistMultiplier || 1, 1, 2.5);
  const bastionFlat = gameState.playerMovementLocked ? CONFIG.BASTION_FLAT_RESIST_BONUS : 0;
  return {
    shield: Phaser.Math.Clamp(gameState.playerStats.shieldResist * scale + bastionFlat, 0, 0.9),
    armor: Phaser.Math.Clamp(gameState.playerStats.armorResist * scale + bastionFlat, 0, 0.9),
    hull: Phaser.Math.Clamp(gameState.playerStats.hullResist * scale + bastionFlat, 0, 0.9),
  };
}

export function isPlayerMovementLocked(): boolean {
  return Boolean(gameState.playerMovementLocked);
}

export function getEnemyOutgoingDamageMultiplier(): number {
  return Phaser.Math.Clamp(gameState.enemyOutgoingDamageMultiplier, 0.3, 1);
}

export function getEquippedMiningLaserLevel(): number {
  let best = 0;
  for (const slot of gameState.equipmentSlots) {
    const item = slot.item;
    if (!item || slot.slotType !== '高槽') {
      continue;
    }
    if (item.moduleType !== '采矿器') {
      continue;
    }
    if (item.level > best) {
      best = item.level;
    }
  }
  return best;
}

export function hasMiningLaserEquipped(): boolean {
  return getEquippedMiningLaserLevel() > 0;
}

function hasActiveRepairModule(kind: 'hp' | 'armor'): boolean {
  const allowedSlotTypes: FixedSlotType[] = kind === 'hp' ? ['低槽', '改装槽', '自由槽'] : ['中槽', '改装槽', '自由槽'];
  return gameState.equipmentSlots.some((slot) => {
    if (!slot.item) {
      return false;
    }
    return allowedSlotTypes.includes(slot.slotType) && slot.item.moduleType === '通用模块';
  });
}

export function regeneratePlayerEnergy(deltaMs: number): void {
  if (deltaMs <= 0) {
    return;
  }
  const deltaSec = deltaMs / 1000;

  if (gameState.playerStats.energy < gameState.playerStats.maxEnergy) {
    const gain = gameState.playerStats.energyRegen * deltaSec;
    gameState.playerStats.energy = Math.min(gameState.playerStats.maxEnergy, gameState.playerStats.energy + gain);
  }

  if (gameState.playerStats.shield < gameState.playerStats.maxShield) {
    const regenScale = Phaser.Math.Clamp(gameState.playerDefenseRegenMultiplier, 1, 3);
    const ratioRegen = gameState.playerStats.maxShield * CONFIG.PLAYER_SHIELD_REGEN_RATIO_PER_SEC * deltaSec * regenScale;
    const flatRegen = gameState.playerStats.shieldRegen * deltaSec * regenScale;
    const gain = Math.max(ratioRegen, flatRegen);
    gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + gain);
  }
}

export function tryUseActiveRepair(kind: 'hp' | 'armor'): string {
  if (!hasActiveRepairModule(kind)) {
    return kind === 'hp' ? '未安装生命修复模块（低槽/改装/自由中的通用模块）' : '未安装装甲修复模块（中槽/改装/自由中的通用模块）';
  }

  const energyCost = kind === 'hp' ? CONFIG.ACTIVE_HP_REPAIR_ENERGY_COST : CONFIG.ACTIVE_ARMOR_REPAIR_ENERGY_COST;
  if (gameState.playerStats.energy < energyCost) {
    return `能量不足，至少需要${energyCost}`;
  }

  if (kind === 'hp' && gameState.playerStats.hp >= gameState.playerStats.maxHp) {
    return '生命值已满';
  }
  if (kind === 'armor' && gameState.playerStats.armor >= gameState.playerStats.maxArmor) {
    return '装甲值已满';
  }

  gameState.playerStats.energy -= energyCost;
  if (kind === 'hp') {
    gameState.playerStats.hp = Math.min(gameState.playerStats.maxHp, gameState.playerStats.hp + gameState.playerStats.hpRepairPower);
    clampPlayerStats();
    return `生命修复成功（-${energyCost}能量）`;
  }

  gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + gameState.playerStats.armorRepairPower);
  clampPlayerStats();
  return `装甲修复成功（-${energyCost}能量）`;
}

export type MutationTier = 'low' | 'mid' | 'high';

const MUTATION_STAT_KEYS: Array<keyof InventoryItem> = [
  'attackBonus',
  'defenseBonus',
  'hpBonus',
  'armorBonus',
  'shieldBonus',
  'speedBonus',
  'attackSpeedBonus',
  'attackRangeBonus',
  'moveSpeedBonus',
  'cargoBonus',
  'energyBonus',
  'energyRegenBonus',
  'shieldRegenBonus',
  'shieldRegenRatioBonus',
  'shieldResistBonus',
  'armorResistBonus',
  'hullResistBonus',
  'hpRepairBonus',
  'armorRepairBonus',
  'shieldRepairBonus',
  'remoteShieldRepairBonus',
  'remoteArmorRepairBonus',
  'remoteEnergyRepairBonus',
  'energyDrainBonus',
  'activeEnergyCostPerSecond',
  'activePower',
  'value',
];

function rollMutationDelta(tier: MutationTier): number {
  const roll = Math.random();
  if (tier === 'low') {
    return roll < 0.72 ? Phaser.Math.FloatBetween(-0.3, 0.06) : Phaser.Math.FloatBetween(0.06, 0.3);
  }
  if (tier === 'high') {
    return roll < 0.72 ? Phaser.Math.FloatBetween(0.02, 0.3) : Phaser.Math.FloatBetween(-0.3, 0.02);
  }
  return Phaser.Math.FloatBetween(-0.3, 0.3);
}

function mutationStatLabel(key: keyof InventoryItem): string {
  const map: Partial<Record<keyof InventoryItem, string>> = {
    attackBonus: '攻击',
    defenseBonus: '防御',
    hpBonus: '生命',
    armorBonus: '装甲',
    shieldBonus: '护盾',
    speedBonus: '速度',
    attackSpeedBonus: '攻速',
    attackRangeBonus: '射程',
    moveSpeedBonus: '移速',
    cargoBonus: '货舱',
    energyBonus: '能量上限',
    energyRegenBonus: '能量回复',
    shieldRegenBonus: '护盾回冲',
    shieldRegenRatioBonus: '护盾回冲比例',
    shieldResistBonus: '护盾抗性',
    armorResistBonus: '装甲抗性',
    hullResistBonus: '结构抗性',
    hpRepairBonus: '生命修复',
    armorRepairBonus: '装甲修复',
    shieldRepairBonus: '护盾修复',
    remoteShieldRepairBonus: '远程护盾维修',
    remoteArmorRepairBonus: '远程装甲维修',
    remoteEnergyRepairBonus: '远程能量维修',
    energyDrainBonus: '中和能力',
    activeEnergyCostPerSecond: '主动耗能',
    activePower: '主动功率',
    value: '价值',
  };
  return map[key] ?? String(key);
}

export function mutateEquipmentItem(item: InventoryItem, tier: MutationTier): InventoryItem {
  const normalized = normalizeInventoryItem(item);
  if (normalized.kind !== '装备') {
    return normalized;
  }

  const next: InventoryItem = { ...normalized };
  const deltaTexts: string[] = [];

  for (const key of MUTATION_STAT_KEYS) {
    const current = next[key];
    if (typeof current !== 'number' || !Number.isFinite(current) || Math.abs(current) < 0.00001) {
      continue;
    }
    const delta = rollMutationDelta(tier);
    const mutated = current * (1 + delta);
    next[key] = mutated as never;
    deltaTexts.push(`${mutationStatLabel(key)} ${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%`);
  }

  const baseName = normalized.name.startsWith('突变的') ? normalized.name.slice(3) : normalized.name;
  next.name = `突变的${baseName}`;
  next.isMutated = true;
  next.mutationTier = tier;
  next.mutationDeltaText = deltaTexts;
  return normalizeInventoryItem(next);
}



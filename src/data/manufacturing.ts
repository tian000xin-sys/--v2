/**
 * 模块：src/data/manufacturing.ts
 * 作用：制造系统与蓝图系统的数据定义、配方生成、制造产物计算。
 * 说明：本文件只负责“规则与数据”，不处理场景输入与UI绘制。
 */
import type { InventoryItem } from '../state/gameState';
import {
  createEquipmentByTemplateKey,
  EquipmentTemplateKey,
  getAllEquipmentTemplateKeys,
  getEquipmentCategoryByKey,
  getEquipmentDisplayNameByKey,
  isEquipmentTemplateKey,
  MarketSlotCategory,
} from './equipmentCatalog';

export type BlueprintTier = 'low' | 'mid' | 'high';

export interface ManufacturingMaterialRequirement {
  id: string;
  minLevel: number;
  label: string;
}

export interface ManufacturingRecipe {
  blueprintKey: EquipmentTemplateKey;
  blueprintName: string;
  category: MarketSlotCategory;
  tier: BlueprintTier;
  craftTimeMs: number;
  requirements: ManufacturingMaterialRequirement[];
  statMultiplier: number;
}

export interface BlueprintCatalogEntry {
  key: EquipmentTemplateKey;
  name: string;
  category: MarketSlotCategory;
  categoryLabel: string;
}

const CATEGORY_LABELS: Record<MarketSlotCategory, string> = {
  high: '高槽装备',
  middle: '中槽装备',
  low: '低槽装备',
  drone: '无人机装备',
  rig: '改装件',
  universal: '自由/通用',
};

const CRAFT_BOOST_MULTIPLIER = 1.5;

const BOOST_KEYS: Array<keyof InventoryItem> = [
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
  'activePower',
];

export function getBlueprintTierLabel(tier: BlueprintTier): string {
  if (tier === 'low') {
    return '低级';
  }
  if (tier === 'high') {
    return '高级';
  }
  return '中级';
}

export function getBlueprintTierLevel(tier: BlueprintTier): number {
  if (tier === 'low') {
    return 3;
  }
  if (tier === 'high') {
    return 6;
  }
  return 4;
}

export function getManufacturingBlueprintCatalogEntries(): BlueprintCatalogEntry[] {
  return getAllEquipmentTemplateKeys().map((key) => {
    const category = getEquipmentCategoryByKey(key) ?? 'universal';
    return {
      key,
      name: getEquipmentDisplayNameByKey(key),
      category,
      categoryLabel: CATEGORY_LABELS[category],
    };
  });
}

export function isManufacturingBlueprintItem(item: InventoryItem | null | undefined): item is InventoryItem & { blueprintKey: EquipmentTemplateKey } {
  if (!item || typeof item !== 'object') {
    return false;
  }
  return Boolean(item.blueprintKey && isEquipmentTemplateKey(String(item.blueprintKey)));
}

export function createManufacturingBlueprintItem(
  key: EquipmentTemplateKey,
  tier: BlueprintTier = 'mid',
  sourcePrefix = '商店',
): InventoryItem {
  const tierLabel = getBlueprintTierLabel(tier);
  const displayName = getEquipmentDisplayNameByKey(key);
  return {
    id: `bp-${key}-${Date.now()}-${Math.random()}`,
    name: `${sourcePrefix}${tierLabel}制造蓝图-${displayName}`,
    kind: '货物',
    level: getBlueprintTierLevel(tier),
    blueprintKey: key,
    blueprintTier: tier,
    value: 110000,
    usable: false,
  };
}

export function buildManufacturingRecipeFromBlueprint(item: InventoryItem): ManufacturingRecipe | null {
  if (!isManufacturingBlueprintItem(item)) {
    return null;
  }
  const key = item.blueprintKey;
  const category = getEquipmentCategoryByKey(key);
  if (!category) {
    return null;
  }

  const tier = item.blueprintTier ?? 'mid';
  const baseSlotCount = tier === 'low' ? 8 : tier === 'high' ? 14 : 11;
  const categoryBonus = category === 'high' ? 2 : category === 'middle' ? 1 : category === 'low' ? 1 : category === 'drone' ? 1 : 0;
  const requirementCount = clamp(baseSlotCount + categoryBonus, 6, 14);
  const tierMin = tier === 'low' ? 1 : tier === 'high' ? 3 : 2;

  const requirements: ManufacturingMaterialRequirement[] = [];
  for (let i = 0; i < requirementCount; i += 1) {
    const segment = Math.floor((i / Math.max(1, requirementCount - 1)) * 2);
    const minLevel = clamp(tierMin + segment + ((i + 1) % 5 === 0 ? 1 : 0), 1, 6);
    requirements.push({
      id: `mat-${i + 1}`,
      minLevel,
      label: `${minLevel}级及以上材料`,
    });
  }

  const baseTime = tier === 'low' ? 24000 : tier === 'high' ? 56000 : 38000;
  const timeBonus = category === 'high' ? 12000 : category === 'middle' ? 8000 : category === 'drone' ? 6000 : 4500;

  return {
    blueprintKey: key,
    blueprintName: getEquipmentDisplayNameByKey(key),
    category,
    tier,
    craftTimeMs: baseTime + timeBonus,
    requirements,
    statMultiplier: CRAFT_BOOST_MULTIPLIER,
  };
}

export function createManufacturedEquipmentFromBlueprint(item: InventoryItem): InventoryItem | null {
  const recipe = buildManufacturingRecipeFromBlueprint(item);
  if (!recipe) {
    return null;
  }

  const base = createEquipmentByTemplateKey(recipe.blueprintKey, 6, { idPrefix: 'crafted' });
  const crafted: InventoryItem = {
    ...base,
    id: `crafted-${recipe.blueprintKey}-${Date.now()}-${Math.random()}`,
    name: `制造的${recipe.blueprintName}`,
    level: 6,
    isCrafted: true,
    craftedFromBlueprintKey: recipe.blueprintKey,
    craftedStatMultiplier: recipe.statMultiplier,
    value: Math.max(1, Math.round((base.value ?? 1) * 2.5)),
  };

  for (const key of BOOST_KEYS) {
    const current = crafted[key];
    if (typeof current !== 'number' || !Number.isFinite(current) || Math.abs(current) < 0.00001) {
      continue;
    }
    crafted[key] = Number((current * recipe.statMultiplier).toFixed(4)) as never;
  }

  return crafted;
}

export function pickRandomBlueprintKey(): EquipmentTemplateKey {
  const keys = getAllEquipmentTemplateKeys();
  return keys[Math.floor(Math.random() * keys.length)];
}

export function pickRandomBlueprintTier(): BlueprintTier {
  const roll = Math.random();
  if (roll < 0.45) {
    return 'low';
  }
  if (roll < 0.8) {
    return 'mid';
  }
  return 'high';
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

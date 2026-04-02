/**
 * 模块：src/data/assetManifest.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { COLORS } from './config';

export interface AssetEntry {
  key: string;
  url: string;
  fallbackTexture: string;
}

export const assetManifest: AssetEntry[] = [
  // 统一素材目录：public/assets/sprites/
  // 你可以直接覆盖这些 png 文件；缺失时会自动回退占位圆，不会中断流程。
  { key: 'player_ship', url: 'assets/sprites/player_ship.png', fallbackTexture: 'circle_player' },
  { key: 'station', url: 'assets/sprites/station.png', fallbackTexture: 'circle_station' },
  { key: 'station_service', url: 'assets/sprites/station_service.png', fallbackTexture: 'circle_station' },
  { key: 'npc_friendly', url: 'assets/sprites/npc_friendly.png', fallbackTexture: 'circle_npc' },
  { key: 'chest', url: 'assets/sprites/chest.png', fallbackTexture: 'circle_chest' },
  { key: 'ore', url: 'assets/sprites/ore.png', fallbackTexture: 'circle_ore' },
  { key: 'wormhole', url: 'assets/sprites/wormhole.png', fallbackTexture: 'ring_wormhole' },
  { key: 'enemy_lv1', url: 'assets/sprites/enemy_lv1.png', fallbackTexture: 'circle_enemy_lv1' },
  { key: 'enemy_lv2', url: 'assets/sprites/enemy_lv2.png', fallbackTexture: 'circle_enemy_lv2' },
  { key: 'enemy_lv3', url: 'assets/sprites/enemy_lv3.png', fallbackTexture: 'circle_enemy_lv3' },
  { key: 'enemy_lv4', url: 'assets/sprites/enemy_lv4.png', fallbackTexture: 'circle_enemy_lv4' },
  { key: 'enemy_lv5', url: 'assets/sprites/enemy_lv5.png', fallbackTexture: 'circle_enemy_lv5' },
  { key: 'enemy_lv6', url: 'assets/sprites/enemy_lv6.png', fallbackTexture: 'circle_enemy_lv6' },
  { key: 'hostile_station', url: 'assets/sprites/hostile_station.png', fallbackTexture: 'circle_hostile_station' },
  { key: 'enemy_turret', url: 'assets/sprites/enemy_turret.png', fallbackTexture: 'turret_hostile' },
  { key: 'enemy_spaceport', url: 'assets/sprites/enemy_spaceport.png', fallbackTexture: 'circle_spaceport' },
  { key: 'turret_basic', url: 'assets/sprites/turret_basic.png', fallbackTexture: 'turret_basic' },
  { key: 'turret_hostile', url: 'assets/sprites/turret_hostile.png', fallbackTexture: 'turret_hostile' },
  { key: 'fx_tail_flame', url: 'assets/sprites/fx_tail_flame.png', fallbackTexture: 'fx_tail_flame' },
  // 对话立绘（Galgame 风格）：HUD 会在未指定 portraitKey 时随机选择。
  { key: 'npc_portrait_01', url: 'assets/portraits/npc_portrait_01.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_02', url: 'assets/portraits/npc_portrait_02.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_03', url: 'assets/portraits/npc_portrait_03.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_04', url: 'assets/portraits/npc_portrait_04.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_05', url: 'assets/portraits/npc_portrait_05.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_06', url: 'assets/portraits/npc_portrait_06.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_07', url: 'assets/portraits/npc_portrait_07.png', fallbackTexture: 'npc_friendly' },
  { key: 'npc_portrait_08', url: 'assets/portraits/npc_portrait_08.png', fallbackTexture: 'npc_friendly' },
  // 物品/装备图标（背包与槽位使用）
  { key: 'icon_item_weapon_rail', url: 'assets/item_icons/icon_item_weapon_rail.png', fallbackTexture: 'icon_item_weapon_rail' },
  { key: 'icon_item_weapon_laser', url: 'assets/item_icons/icon_item_weapon_laser.png', fallbackTexture: 'icon_item_weapon_laser' },
  { key: 'icon_item_weapon_bomb', url: 'assets/item_icons/icon_item_weapon_bomb.png', fallbackTexture: 'icon_item_weapon_bomb' },
  { key: 'icon_item_weapon_missile', url: 'assets/item_icons/icon_item_weapon_missile.png', fallbackTexture: 'icon_item_weapon_missile' },
  { key: 'icon_item_weapon_chain', url: 'assets/item_icons/icon_item_weapon_chain.png', fallbackTexture: 'icon_item_weapon_chain' },
  { key: 'icon_item_weapon_singularity', url: 'assets/item_icons/icon_item_weapon_singularity.png', fallbackTexture: 'icon_item_weapon_singularity' },
  { key: 'icon_item_mining', url: 'assets/item_icons/icon_item_mining.png', fallbackTexture: 'icon_item_mining' },
  { key: 'icon_item_support', url: 'assets/item_icons/icon_item_support.png', fallbackTexture: 'icon_item_support' },
  { key: 'icon_item_mid', url: 'assets/item_icons/icon_item_mid.png', fallbackTexture: 'icon_item_mid' },
  { key: 'icon_item_low', url: 'assets/item_icons/icon_item_low.png', fallbackTexture: 'icon_item_low' },
  { key: 'icon_item_drone_attack', url: 'assets/item_icons/icon_item_drone_attack.png', fallbackTexture: 'icon_item_drone_attack' },
  { key: 'icon_item_drone_pickup', url: 'assets/item_icons/icon_item_drone_pickup.png', fallbackTexture: 'icon_item_drone_pickup' },
  { key: 'icon_item_drone_mining', url: 'assets/item_icons/icon_item_drone_mining.png', fallbackTexture: 'icon_item_drone_mining' },
  { key: 'icon_item_drone_repair', url: 'assets/item_icons/icon_item_drone_repair.png', fallbackTexture: 'icon_item_drone_repair' },
  { key: 'icon_item_rig', url: 'assets/item_icons/icon_item_rig.png', fallbackTexture: 'icon_item_rig' },
  { key: 'icon_item_universal', url: 'assets/item_icons/icon_item_universal.png', fallbackTexture: 'icon_item_universal' },
  { key: 'icon_item_material', url: 'assets/item_icons/icon_item_material.png', fallbackTexture: 'icon_item_material' },
  { key: 'icon_item_cargo', url: 'assets/item_icons/icon_item_cargo.png', fallbackTexture: 'icon_item_cargo' },
  { key: 'icon_item_misc', url: 'assets/item_icons/icon_item_misc.png', fallbackTexture: 'icon_item_misc' },
];

export const placeholderColorMap = {
  player: COLORS.PLAYER,
  npc: COLORS.FRIENDLY_NPC,
  station: COLORS.STATION,
  chest: COLORS.CHEST,
  wormhole: COLORS.WORMHOLE,
  ore: COLORS.ORE,
  enemyLevel: COLORS.ENEMY_LEVEL,
  equipmentLevel: COLORS.EQUIPMENT_LEVEL,
};

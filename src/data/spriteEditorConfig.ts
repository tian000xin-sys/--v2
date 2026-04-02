/**
 * 模块：src/data/spriteEditorConfig.ts
 * 作用：统一管理可替换贴图资源的键与文件路径，方便你直接替换素材。
 * 说明：当前项目默认支持 64x64 像素贴图；飞船贴图“正上方=船头”。
 */
export interface SpriteEditorEntry {
  key: string;
  file: string;
  defaultSize: string;
  note: string;
}

export const SPRITE_EDITOR_CONFIG: SpriteEditorEntry[] = [
  { key: 'player_ship', file: 'public/assets/sprites/player_ship.png', defaultSize: '64x64', note: '玩家飞船，正上方为船头' },
  { key: 'station', file: 'public/assets/sprites/station.png', defaultSize: '64x64 或 128x128', note: '友方空间站外观' },
  { key: 'station_service', file: 'public/assets/sprites/station_service.png', defaultSize: '64x64', note: '站内服务点/NPC通用' },
  { key: 'npc_friendly', file: 'public/assets/sprites/npc_friendly.png', defaultSize: '64x64', note: '友方NPC实体' },
  { key: 'chest', file: 'public/assets/sprites/chest.png', defaultSize: '64x64', note: '宝箱掉落物' },
  { key: 'ore', file: 'public/assets/sprites/ore.png', defaultSize: '64x64', note: '矿石掉落物' },
  { key: 'wormhole', file: 'public/assets/sprites/wormhole.png', defaultSize: '64x64 或 128x128', note: '虫洞主体' },
  { key: 'enemy_lv1', file: 'public/assets/sprites/enemy_lv1.png', defaultSize: '64x64', note: '1级敌人' },
  { key: 'enemy_lv2', file: 'public/assets/sprites/enemy_lv2.png', defaultSize: '64x64', note: '2级敌人' },
  { key: 'enemy_lv3', file: 'public/assets/sprites/enemy_lv3.png', defaultSize: '64x64', note: '3级敌人' },
  { key: 'enemy_lv4', file: 'public/assets/sprites/enemy_lv4.png', defaultSize: '64x64', note: '4级敌人' },
  { key: 'enemy_lv5', file: 'public/assets/sprites/enemy_lv5.png', defaultSize: '64x64', note: '5级敌人' },
  { key: 'enemy_lv6', file: 'public/assets/sprites/enemy_lv6.png', defaultSize: '64x64', note: '6级敌人' },
  { key: 'hostile_station', file: 'public/assets/sprites/hostile_station.png', defaultSize: '128x128', note: '敌对空间站' },
  { key: 'enemy_turret', file: 'public/assets/sprites/enemy_turret.png', defaultSize: '64x64', note: '敌对炮塔建筑' },
  { key: 'enemy_spaceport', file: 'public/assets/sprites/enemy_spaceport.png', defaultSize: '64x64 或 96x96', note: '敌对空港' },
  { key: 'turret_basic', file: 'public/assets/sprites/turret_basic.png', defaultSize: '64x64', note: '友方通用炮塔' },
  { key: 'turret_hostile', file: 'public/assets/sprites/turret_hostile.png', defaultSize: '64x64', note: '敌方通用炮塔' },
  { key: 'fx_tail_flame', file: 'public/assets/sprites/fx_tail_flame.png', defaultSize: '64x64', note: '尾焰特效' },
  { key: 'npc_portrait_01', file: 'public/assets/portraits/npc_portrait_01.png', defaultSize: '384x512', note: 'NPC对话立绘1' },
  { key: 'npc_portrait_02', file: 'public/assets/portraits/npc_portrait_02.png', defaultSize: '384x512', note: 'NPC对话立绘2' },
  { key: 'npc_portrait_03', file: 'public/assets/portraits/npc_portrait_03.png', defaultSize: '384x512', note: 'NPC对话立绘3' },
  { key: 'npc_portrait_04', file: 'public/assets/portraits/npc_portrait_04.png', defaultSize: '384x512', note: 'NPC对话立绘4' },
  { key: 'npc_portrait_05', file: 'public/assets/portraits/npc_portrait_05.png', defaultSize: '384x512', note: 'NPC对话立绘5' },
  { key: 'npc_portrait_06', file: 'public/assets/portraits/npc_portrait_06.png', defaultSize: '384x512', note: 'NPC对话立绘6' },
  { key: 'npc_portrait_07', file: 'public/assets/portraits/npc_portrait_07.png', defaultSize: '384x512', note: 'NPC对话立绘7' },
  { key: 'npc_portrait_08', file: 'public/assets/portraits/npc_portrait_08.png', defaultSize: '384x512', note: 'NPC对话立绘8' },
];


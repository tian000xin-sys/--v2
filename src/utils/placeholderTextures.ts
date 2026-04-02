/**
 * 模块：src/utils/placeholderTextures.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { COLORS, CONFIG } from '../data/config';

function createCircleTexture(scene: Phaser.Scene, key: string, radius: number, color: number): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const g = scene.add.graphics();
  g.fillStyle(color, 1);
  g.fillCircle(radius, radius, radius);
  g.generateTexture(key, radius * 2, radius * 2);
  g.destroy();
}

function createRingTexture(scene: Phaser.Scene, key: string, radius: number, lineWidth: number, color: number): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const g = scene.add.graphics();
  g.lineStyle(lineWidth, color, 1);
  g.strokeCircle(radius, radius, radius - lineWidth);
  g.generateTexture(key, radius * 2, radius * 2);
  g.destroy();
}

function createPlayerArrowTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists('ship_arrow_white')) {
    return;
  }

  const g = scene.add.graphics();
  g.fillStyle(COLORS.PLAYER, 1);
  g.beginPath();
  g.moveTo(30, 16);
  g.lineTo(6, 4);
  g.lineTo(12, 16);
  g.lineTo(6, 28);
  g.closePath();
  g.fillPath();

  g.fillStyle(0x9ca3af, 1);
  g.fillTriangle(10, 13, 4, 16, 10, 19);

  g.generateTexture('ship_arrow_white', 32, 32);
  g.destroy();
}

function createTailFlameTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists('fx_tail_flame')) {
    return;
  }
  const g = scene.add.graphics();
  g.fillStyle(0xffd166, 1);
  g.fillTriangle(2, 8, 16, 2, 16, 14);
  g.fillStyle(0xff7b00, 0.9);
  g.fillTriangle(5, 8, 14, 5, 14, 11);
  g.generateTexture('fx_tail_flame', 18, 16);
  g.destroy();
}

function createTurretTexture(scene: Phaser.Scene, key: string, baseColor: number, barrelColor: number): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const g = scene.add.graphics();
  g.fillStyle(baseColor, 1);
  g.fillCircle(12, 12, 10);
  g.lineStyle(2, 0x0f172a, 0.55);
  g.strokeCircle(12, 12, 10);

  g.fillStyle(barrelColor, 1);
  g.fillRoundedRect(10, 1, 4, 12, 2);
  g.fillStyle(0xffffff, 0.75);
  g.fillCircle(12, 12, 2);

  g.generateTexture(key, 24, 24);
  g.destroy();
}

function createItemIconTexture(scene: Phaser.Scene, key: string, primary: number, accent: number): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const g = scene.add.graphics();
  g.fillStyle(0x0b1220, 1);
  g.fillRoundedRect(0, 0, 24, 24, 4);
  g.lineStyle(2, primary, 1);
  g.strokeRoundedRect(1, 1, 22, 22, 4);
  g.fillStyle(primary, 0.95);
  g.fillCircle(12, 12, 5);
  g.fillStyle(accent, 0.95);
  g.fillRoundedRect(10, 4, 4, 16, 2);
  g.generateTexture(key, 24, 24);
  g.destroy();
}

export function ensurePlaceholderTextures(scene: Phaser.Scene): void {
  createCircleTexture(scene, 'circle_player', CONFIG.PLAYER_RADIUS, COLORS.PLAYER);
  createPlayerArrowTexture(scene);
  createTailFlameTexture(scene);
  createTurretTexture(scene, 'turret_basic', 0x475569, 0xe2e8f0);
  createTurretTexture(scene, 'turret_hostile', 0x7f1d1d, 0xfca5a5);

  createCircleTexture(scene, 'circle_npc', 12, COLORS.FRIENDLY_NPC);
  createCircleTexture(scene, 'circle_station', CONFIG.STATION_ENTITY_RADIUS, COLORS.STATION);
  createCircleTexture(scene, 'circle_spaceport', 18, 0x6b7280);
  createCircleTexture(scene, 'circle_chest', 10, COLORS.CHEST);
  createCircleTexture(scene, 'circle_ore', 10, COLORS.ORE);
  createCircleTexture(scene, 'circle_hostile_station', CONFIG.HOSTILE_STATION_RADIUS, 0x6b7280);
  createRingTexture(scene, 'ring_wormhole', CONFIG.WORMHOLE_RADIUS, 6, COLORS.WORMHOLE);
  createCircleTexture(scene, 'circle_bullet', CONFIG.BULLET_RADIUS, 0xffffff);
  createCircleTexture(scene, 'circle_drone', 8, COLORS.FRIENDLY_NPC);

  for (let level = 1; level <= 6; level += 1) {
    createCircleTexture(scene, `circle_enemy_lv${level}`, 12, COLORS.ENEMY_LEVEL[level]);
    createCircleTexture(scene, `circle_equip_lv${level}`, 8, COLORS.EQUIPMENT_LEVEL[level]);
  }

  createItemIconTexture(scene, 'icon_item_weapon_rail', 0x7dd3fc, 0xe2e8f0);
  createItemIconTexture(scene, 'icon_item_weapon_laser', 0xfb7185, 0xfef3c7);
  createItemIconTexture(scene, 'icon_item_weapon_bomb', 0xfbbf24, 0xf97316);
  createItemIconTexture(scene, 'icon_item_weapon_missile', 0xf87171, 0xfee2e2);
  createItemIconTexture(scene, 'icon_item_weapon_chain', 0xa78bfa, 0xe9d5ff);
  createItemIconTexture(scene, 'icon_item_weapon_singularity', 0x22d3ee, 0x67e8f9);
  createItemIconTexture(scene, 'icon_item_mining', 0x8b5a2b, 0xfacc15);
  createItemIconTexture(scene, 'icon_item_support', 0x34d399, 0xd1fae5);
  createItemIconTexture(scene, 'icon_item_mid', 0x38bdf8, 0xbfdbfe);
  createItemIconTexture(scene, 'icon_item_low', 0xfca5a5, 0xfecaca);
  createItemIconTexture(scene, 'icon_item_drone_attack', 0x67e8f9, 0xe0f2fe);
  createItemIconTexture(scene, 'icon_item_drone_pickup', 0xfacc15, 0xfef9c3);
  createItemIconTexture(scene, 'icon_item_drone_mining', 0xa16207, 0xfde68a);
  createItemIconTexture(scene, 'icon_item_drone_repair', 0x22d3ee, 0xcffafe);
  createItemIconTexture(scene, 'icon_item_rig', 0x93c5fd, 0xdbeafe);
  createItemIconTexture(scene, 'icon_item_universal', 0x4ade80, 0xdcfce7);
  createItemIconTexture(scene, 'icon_item_material', 0xd6d3d1, 0xf5f5f4);
  createItemIconTexture(scene, 'icon_item_cargo', 0xfbbf24, 0xfff7ed);
  createItemIconTexture(scene, 'icon_item_misc', 0x94a3b8, 0xe2e8f0);
}

export function resolveTexture(scene: Phaser.Scene, assetKey: string, fallbackKey: string): string {
  return scene.textures.exists(assetKey) ? assetKey : fallbackKey;
}

/**
 * 模块：src/game.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import Phaser from 'phaser';
import { BootScene } from './scene/BootScene';
import { SpaceScene } from './scene/SpaceScene';
import { StationScene } from './scene/StationScene';
import { WormholeScene } from './scene/WormholeScene';

export function createGame(parent: string): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#050816',
    width: window.innerWidth,
    height: window.innerHeight,
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 0 },
        debug: false,
      },
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [BootScene, SpaceScene, StationScene, WormholeScene],
  });
}

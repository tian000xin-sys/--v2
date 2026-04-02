/**
 * 模块：src/scene/BootScene.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { assetManifest } from '../data/assetManifest';
import { SCENE_KEYS } from '../data/config';
import { gameState } from '../state/gameState';
import { SaveSystem } from '../systems/SaveSystem';
import { ensurePlaceholderTextures } from '../utils/placeholderTextures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload(): void {
    this.load.on('loaderror', () => {
      // 资源缺失时自动回退到占位圆，不中断流程
    });

    assetManifest.forEach((entry) => {
      this.load.image(entry.key, entry.url);
    });
  }

  create(): void {
    SaveSystem.tryLoad();
    ensurePlaceholderTextures(this);

    const next = gameState.currentScene || SCENE_KEYS.STATION;
    this.scene.start(next);
  }
}

/**
 * 模块：src/utils/sceneSwitch.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, SceneKey } from '../data/config';
import { gameState } from '../state/gameState';

export function resetInputState(scene: Phaser.Scene): void {
  scene.input.keyboard?.resetKeys();
  // Avoid resetting pointer internals during pointer callbacks; this can cause unstable input state on some browsers.
  scene.input.mouse?.disableContextMenu();
}

export function beginSceneSwitch(
  scene: Phaser.Scene,
  targetScene: SceneKey,
  data: Record<string, unknown> = {},
  onTimeout?: () => void,
): boolean {
  if (gameState.switchState === 'Switching') {
    return false;
  }

  gameState.switchState = 'Switching';
  resetInputState(scene);

  if (gameState.switchToken !== null) {
    window.clearTimeout(gameState.switchToken);
    gameState.switchToken = null;
  }

  gameState.switchToken = window.setTimeout(() => {
    if (gameState.switchState === 'Switching') {
      gameState.switchState = 'Ready';
      try {
        const canInvokeTimeout = scene.sys?.isActive() ?? false;
        if (canInvokeTimeout) {
          onTimeout?.();
        }
      } catch (error) {
        console.error('场景切换超时回调失败：', error);
      }
      window.setTimeout(() => {
        if (gameState.switchState !== 'Switching') {
          gameState.switchState = 'Idle';
        }
      }, 80);
    }
  }, CONFIG.SCENE_SWITCH_TIMEOUT_MS);

  // Defer scene.start to break out of pointer/input callback stack.
  window.setTimeout(() => {
    if (gameState.switchState !== 'Switching') {
      return;
    }
    try {
      scene.scene.start(targetScene, data);
    } catch (error) {
      console.error('场景切换失败：', error);
      gameState.switchState = 'Ready';
      window.setTimeout(() => {
        if (gameState.switchState !== 'Switching') {
          gameState.switchState = 'Idle';
        }
      }, 80);
    }
  }, 0);

  return true;
}

export function markSceneReady(scene: Phaser.Scene): void {
  if (gameState.switchToken !== null) {
    window.clearTimeout(gameState.switchToken);
    gameState.switchToken = null;
  }
  gameState.switchState = 'Ready';
  resetInputState(scene);

  scene.time.delayedCall(80, () => {
    gameState.switchState = 'Idle';
  });
}

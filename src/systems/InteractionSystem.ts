/**
 * 模块：src/systems/InteractionSystem.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { HUD, ContextMenuItem } from '../ui/HUD';

export class InteractionSystem {
  private rightClickHandler?: (pointer: Phaser.Input.Pointer) => void;
  private readonly pointerDownHandler: (pointer: Phaser.Input.Pointer) => void;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly hud: HUD,
  ) {
    this.scene.input.mouse?.disableContextMenu();

    this.pointerDownHandler = (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) {
        this.rightClickHandler?.(pointer);
      } else {
        if (this.hud.tryHandleContextMenuClick(pointer.x, pointer.y)) {
          return;
        }
        this.hud.hideContextMenu();
      }
    };
    this.scene.input.on('pointerdown', this.pointerDownHandler);
  }

  onRightClick(handler: (pointer: Phaser.Input.Pointer) => void): void {
    this.rightClickHandler = handler;
  }

  openMenu(pointer: Phaser.Input.Pointer, items: ContextMenuItem[]): void {
    if (items.length === 0) {
      this.hud.hideContextMenu();
      return;
    }
    this.hud.showContextMenu(pointer.x, pointer.y, items);
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.pointerDownHandler);
    this.rightClickHandler = undefined;
  }

  static isWithinRange(source: Phaser.Math.Vector2 | { x: number; y: number }, target: Phaser.Math.Vector2 | { x: number; y: number }, range: number): boolean {
    return Phaser.Math.Distance.Between(source.x, source.y, target.x, target.y) <= range;
  }
}

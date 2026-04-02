/**
 * 模块：src/entities/TurretRig.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
export interface TurretMountOffset {
  x: number;
  y: number;
}

interface TurretHost {
  x: number;
  y: number;
  rotation: number;
  active: boolean;
  depth?: number;
}

interface TurretMount {
  localOffset: TurretMountOffset;
  sprite: Phaser.GameObjects.Image;
}

export interface TurretRigOptions {
  textureKey?: string;
  mountOffsets: TurretMountOffset[];
  tint?: number;
  scale?: number;
  depth?: number;
}

export class TurretRig {
  private readonly scene: Phaser.Scene;
  private readonly host: TurretHost;
  private readonly mounts: TurretMount[] = [];
  private readonly fallbackAimDistance = 48;
  private visible = true;
  private aimedWorldX = 0;
  private aimedWorldY = 0;

  constructor(scene: Phaser.Scene, host: TurretHost, options: TurretRigOptions) {
    this.scene = scene;
    this.host = host;
    this.aimedWorldX = host.x + Math.cos(host.rotation) * this.fallbackAimDistance;
    this.aimedWorldY = host.y + Math.sin(host.rotation) * this.fallbackAimDistance;

    const textureKey = options.textureKey ?? 'turret_basic';
    const tint = options.tint ?? 0xe2e8f0;
    const scale = options.scale ?? 1;
    const depth = options.depth ?? ((host.depth ?? 20) + 2);

    for (const offset of options.mountOffsets) {
      const sprite = this.scene.add.image(host.x, host.y, textureKey).setDepth(depth);
      sprite.setScale(scale);
      sprite.setTint(tint);
      sprite.setVisible(this.visible);
      this.mounts.push({
        localOffset: { x: offset.x, y: offset.y },
        sprite,
      });
    }

    this.update();
  }

  update(targetX?: number, targetY?: number): void {
    if (!this.host.active) {
      this.setVisible(false);
      return;
    }

    if (typeof targetX === 'number' && typeof targetY === 'number') {
      this.aimedWorldX = targetX;
      this.aimedWorldY = targetY;
    } else {
      this.aimedWorldX = this.host.x + Math.cos(this.host.rotation) * this.fallbackAimDistance;
      this.aimedWorldY = this.host.y + Math.sin(this.host.rotation) * this.fallbackAimDistance;
    }

    const cos = Math.cos(this.host.rotation);
    const sin = Math.sin(this.host.rotation);

    for (const mount of this.mounts) {
      const lx = mount.localOffset.x;
      const ly = mount.localOffset.y;
      const wx = this.host.x + lx * cos - ly * sin;
      const wy = this.host.y + lx * sin + ly * cos;

      mount.sprite.setPosition(wx, wy);
      mount.sprite.setRotation(Phaser.Math.Angle.Between(wx, wy, this.aimedWorldX, this.aimedWorldY));
      mount.sprite.setVisible(this.visible);
    }
  }

  getMuzzleWorldPoints(muzzleLength = 12): Phaser.Math.Vector2[] {
    const points: Phaser.Math.Vector2[] = [];
    for (const mount of this.mounts) {
      const sx = mount.sprite.x;
      const sy = mount.sprite.y;
      const angle = mount.sprite.rotation;
      points.push(new Phaser.Math.Vector2(
        sx + Math.cos(angle) * muzzleLength,
        sy + Math.sin(angle) * muzzleLength,
      ));
    }
    return points;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const mount of this.mounts) {
      mount.sprite.setVisible(visible);
    }
  }

  destroy(): void {
    for (const mount of this.mounts) {
      mount.sprite.destroy();
    }
    this.mounts.length = 0;
  }
}


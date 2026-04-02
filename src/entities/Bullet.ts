/**
 * 模块：src/entities/Bullet.ts
 * 作用：统一管理子弹/导弹的飞行、索敌、射程回收逻辑。
 */
import { CONFIG } from '../data/config';

export type BulletOwnerType = 'player' | 'enemy' | 'drone';
export type BulletTargetType = 'enemy' | 'player';
export type ProjectileType = '普通' | '磁轨' | '炸弹' | '导弹';

export interface BulletFireOptions {
  projectileType?: ProjectileType;
  speed?: number;
  explosionRadius?: number;
  homingTarget?: Phaser.GameObjects.GameObject | null;
  homingTurnRate?: number;
  acquireHomingTarget?: (() => Phaser.GameObjects.GameObject | null) | null;
  penetration?: number;
  tint?: number;
}

export class Bullet extends Phaser.Physics.Arcade.Image {
  public ownerType: BulletOwnerType = 'player';
  public sourceId: string | null = null;
  public damage = 0;
  public targetType: BulletTargetType = 'enemy';
  public projectileType: ProjectileType = '普通';
  public explosionRadius = 0;
  public remainingPenetration = 0;

  private spawnX = 0;
  private spawnY = 0;
  private spawnAtMs = 0;
  private maxDistance = 0;
  private speed = CONFIG.BULLET_SPEED;
  private homingTarget: Phaser.GameObjects.GameObject | null = null;
  private homingTurnRate = 0;
  private acquireHomingTarget: (() => Phaser.GameObjects.GameObject | null) | null = null;
  private readonly hitTargetIds = new Set<string>();

  constructor(scene: Phaser.Scene) {
    super(scene, -100, -100, 'circle_bullet');

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(25);
    this.setActive(false);
    this.setVisible(false);

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setCircle(CONFIG.BULLET_RADIUS);
    body.setOffset(0, 0);
  }

  fire(
    x: number,
    y: number,
    direction: Phaser.Math.Vector2,
    damage: number,
    range: number,
    ownerType: BulletOwnerType | string,
    targetType: BulletTargetType | string,
    sourceId: string | null,
    options?: BulletFireOptions,
  ): void {
    this.spawnX = x;
    this.spawnY = y;
    this.spawnAtMs = this.scene.time.now;
    this.maxDistance = range;
    this.damage = damage;
    this.ownerType = this.normalizeOwnerType(ownerType);
    this.sourceId = sourceId;
    this.targetType = this.normalizeTargetType(targetType);
    this.projectileType = options?.projectileType ?? '普通';
    this.speed = options?.speed ?? CONFIG.BULLET_SPEED;
    this.explosionRadius = options?.explosionRadius ?? 0;
    this.homingTarget = options?.homingTarget ?? null;
    this.homingTurnRate = options?.homingTurnRate ?? 0;
    this.acquireHomingTarget = options?.acquireHomingTarget ?? null;
    this.remainingPenetration = Math.max(0, options?.penetration ?? 0);
    this.hitTargetIds.clear();

    this.setActive(true);
    this.setVisible(true);
    this.setPosition(x, y);
    this.setVelocity(direction.x * this.speed, direction.y * this.speed);
    this.setTint(options?.tint ?? 0xffffff);
  }

  update(): void {
    if (!this.active) {
      return;
    }

    if (this.projectileType === '导弹' && (!this.homingTarget || !this.homingTarget.active) && this.acquireHomingTarget) {
      this.homingTarget = this.acquireHomingTarget();
    }

    if (this.projectileType === '导弹' && this.homingTarget && this.homingTarget.active) {
      const target = this.homingTarget as Phaser.GameObjects.GameObject & { x: number; y: number };
      const desired = new Phaser.Math.Vector2(target.x - this.x, target.y - this.y);
      if (desired.lengthSq() > 0.001) {
        desired.normalize();
        const current = new Phaser.Math.Vector2(this.body.velocity.x, this.body.velocity.y);
        if (current.lengthSq() < 0.001) {
          current.set(desired.x, desired.y);
        } else {
          current.normalize();
        }
        current.lerp(desired, Phaser.Math.Clamp(this.homingTurnRate, 0.01, 0.55)).normalize();
        this.setVelocity(current.x * this.speed, current.y * this.speed);
      }
    }

    if (this.projectileType === '导弹' && this.scene.time.now - this.spawnAtMs >= CONFIG.MISSILE_MAX_LIFETIME_MS) {
      this.recycle();
      return;
    }

    const traveled = Phaser.Math.Distance.Between(this.spawnX, this.spawnY, this.x, this.y);
    if (traveled >= this.maxDistance) {
      this.recycle();
    }
  }

  canHitTarget(targetId: string): boolean {
    return !this.hitTargetIds.has(targetId);
  }

  markTargetHit(targetId: string): void {
    this.hitTargetIds.add(targetId);
  }

  recycle(): void {
    this.setActive(false);
    this.setVisible(false);
    this.setVelocity(0, 0);
    this.setPosition(-100, -100);
    this.clearTint();

    this.projectileType = '普通';
    this.explosionRadius = 0;
    this.remainingPenetration = 0;
    this.spawnAtMs = 0;
    this.homingTarget = null;
    this.homingTurnRate = 0;
    this.acquireHomingTarget = null;
    this.hitTargetIds.clear();
  }

  private normalizeOwnerType(raw: string): BulletOwnerType {
    const value = String(raw ?? '').trim().toLowerCase();
    if (value === 'enemy' || value === '敌人') {
      return 'enemy';
    }
    if (value === 'drone' || value === '无人机') {
      return 'drone';
    }
    return 'player';
  }

  private normalizeTargetType(raw: string): BulletTargetType {
    const value = String(raw ?? '').trim().toLowerCase();
    if (value === 'player' || value === '玩家') {
      return 'player';
    }
    return 'enemy';
  }
}

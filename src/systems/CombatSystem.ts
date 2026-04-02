/**
 * 模块：src/systems/CombatSystem.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { Bullet, ProjectileType } from '../entities/Bullet';
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { CONFIG } from '../data/config';
import {
  DroneWeaponType,
  gameState,
  getDroneRuntimeBonuses,
  getCurrentPlayerAttackRange,
  getCurrentPlayerAttackSpeed,
  getCurrentPlayerLayerResists,
  getEnemyOutgoingDamageMultiplier,
  getEquippedHighSlotWeapons,
  PlayerWeaponType,
} from '../state/gameState';

interface CombatOptions {
  scene: Phaser.Scene;
  player: Player;
  enemies: Phaser.Physics.Arcade.Group;
  onEnemyKilled?: (enemy: Enemy) => void;
  onEnemyDamaged?: (enemy: Enemy, damage: number, killed: boolean) => void;
  onPlayerDeath?: () => void;
  onPlayerDamaged?: (damage: number) => void;
  notify?: (text: string) => void;
}

interface PlayerWeaponProfile {
  weaponType: PlayerWeaponType;
  intervalMs: number;
  damage: number;
  range: number;
  projectileSpeed: number;
  projectileTint: number;
  explosionRadius: number;
  penetration: number;
  homingTurnRate: number;
}

interface DroneWeaponProfile {
  weaponType: DroneWeaponType;
  intervalMs: number;
  damage: number;
  range: number;
  projectileType: ProjectileType | '激光' | '链电';
  speed: number;
  tint: number;
  explosionRadius: number;
  homingTurnRate: number;
}

interface LayerRatios {
  shield: number;
  armor: number;
  hp: number;
}

interface AllyTurretFireOptions {
  intervalMs?: number;
  damage?: number;
  range?: number;
  tint?: number;
  projectileType?: ProjectileType;
  speed?: number;
}

interface SingularityLockState {
  targetEnemyId: string;
  damageMultiplier: number;
}

interface SingularityDamageResult {
  damage: number;
  multiplierUsed: number;
}

export class CombatSystem {
  public readonly bullets: Phaser.Physics.Arcade.Group;
  private static readonly BUILTIN_WEAPON_SLOT_ID = '__builtin_ship_weapon__';

  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly enemies: Phaser.Physics.Arcade.Group;
  private readonly onEnemyKilled?: (enemy: Enemy) => void;
  private readonly onEnemyDamaged?: (enemy: Enemy, damage: number, killed: boolean) => void;
  private readonly onPlayerDeath?: () => void;
  private readonly onPlayerDamaged?: (damage: number) => void;
  private readonly notify?: (text: string) => void;

  private readonly playerWeaponLastShotAt = new Map<string, number>();
  private readonly droneWeaponLastShotAt = new Map<string, number>();
  private readonly allyTurretLastShotAt = new Map<string, number>();
  private readonly singularityLockStates = new Map<string, SingularityLockState>();
  private readonly singularityHintLastAt = new Map<string, number>();
  private readonly floatingDamageTexts = new Set<Phaser.GameObjects.Text>();
  private lastEnemySupportTick = 0;
  private destroyerDebuffExpiresAt = 0;
  private destroyed = false;

  constructor(options: CombatOptions) {
    this.scene = options.scene;
    this.player = options.player;
    this.enemies = options.enemies;
    this.onEnemyKilled = options.onEnemyKilled;
    this.onEnemyDamaged = options.onEnemyDamaged;
    this.onPlayerDeath = options.onPlayerDeath;
    this.onPlayerDamaged = options.onPlayerDamaged;
    this.notify = options.notify;

    this.bullets = this.scene.physics.add.group({
      classType: Bullet,
      maxSize: 360,
      runChildUpdate: true,
    });

    this.scene.physics.add.overlap(
      this.bullets,
      this.enemies,
      this.handleBulletVsEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
      undefined,
      this,
    );
    this.scene.physics.add.overlap(
      this.bullets,
      this.player,
      this.handleBulletVsPlayer as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
      undefined,
      this,
    );
  }

  getEnemyById(enemyId: string | null): Enemy | null {
    if (!enemyId) {
      return null;
    }

    const enemy = this.enemies
      .getChildren()
      .map((item) => item as Enemy)
      .find((item) => item.enemyId === enemyId && item.active);
    return enemy ?? null;
  }

  setPlayerTarget(enemy: Enemy | null, lockAuto = true): void {
    gameState.playerTargetEnemyId = enemy?.enemyId ?? null;
    if (!enemy && !lockAuto) {
      gameState.playerAutoAttackEnabled = false;
      gameState.autoAttackResumeAt = this.scene.time.now + 1200;
      return;
    }
    gameState.playerAutoAttackEnabled = true;
  }

  togglePlayerTarget(enemy: Enemy): void {
    if (gameState.playerTargetEnemyId === enemy.enemyId) {
      this.setPlayerTarget(null, false);
      this.notify?.('已取消攻击目标');
      return;
    }
    this.setPlayerTarget(enemy, true);
    this.notify?.('已锁定新目标');
  }

  getPlayerAutoAttackRange(): number {
    const weapons = getEquippedHighSlotWeapons();
    if (weapons.length === 0) {
      return getCurrentPlayerAttackRange();
    }

    let maxRange = getCurrentPlayerAttackRange();
    for (const weapon of weapons) {
      const profile = this.getPlayerWeaponProfile(weapon.weaponType, weapon.level);
      if (profile.range > maxRange) {
        maxRange = profile.range;
      }
    }
    return maxRange;
  }

  getSingularityLockInfo(): string | null {
    if (this.singularityLockStates.size <= 0) {
      return null;
    }

    let bestEnemy: Enemy | null = null;
    let bestMultiplier = 0;
    let activeLocks = 0;
    for (const lock of this.singularityLockStates.values()) {
      const enemy = this.getEnemyById(lock.targetEnemyId);
      if (!enemy || !enemy.active || !enemy.isAlive()) {
        continue;
      }
      activeLocks += 1;
      if (lock.damageMultiplier > bestMultiplier) {
        bestMultiplier = lock.damageMultiplier;
        bestEnemy = enemy;
      }
    }

    if (!bestEnemy || activeLocks <= 0) {
      return null;
    }

    const hullName =
      bestEnemy.hullClass === 'frigate'
        ? '护卫舰'
        : bestEnemy.hullClass === 'destroyer'
          ? '驱逐舰'
          : bestEnemy.hullClass === 'cruiser'
            ? '巡洋舰'
            : bestEnemy.hullClass === 'battlecruiser'
              ? '战巡'
              : bestEnemy.hullClass === 'titan'
                ? '泰坦'
                : bestEnemy.hullClass === 'fortress'
                  ? '敌对空间站'
                  : bestEnemy.hullClass === 'spaceport'
                    ? '敌对空港'
                    : '敌对炮塔';
    return `奇点锁定：${hullName} Lv${bestEnemy.level} 叠层 ${Math.round(bestMultiplier * 100)}%（${activeLocks}）`;
  }

  tryFirePlayer(target: Enemy, time: number): boolean {
    if (!this.canPlayerAct() || !target.active || !target.isAlive()) {
      return false;
    }

    const weapons = getEquippedHighSlotWeapons();
    if (weapons.length === 0) {
      return this.tryFireBuiltInWeapon(target, time);
    }

    let anyFired = false;
    for (const weapon of weapons) {
      const profile = this.getPlayerWeaponProfile(weapon.weaponType, weapon.level);
      const effectiveTarget =
        profile.weaponType === '奇点炮台'
          ? this.resolveSingularityTarget(weapon.slotId, profile.range, target)
          : target;
      if (!effectiveTarget) {
        continue;
      }
      const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, effectiveTarget.x, effectiveTarget.y);
      if (dist > profile.range) {
        if (profile.weaponType === '奇点炮台') {
          this.singularityLockStates.delete(weapon.slotId);
        }
        continue;
      }

      const lastShotAt = this.playerWeaponLastShotAt.get(weapon.slotId) ?? 0;
      const interval = profile.intervalMs / Math.max(0.2, getCurrentPlayerAttackSpeed());
      if (time - lastShotAt < interval) {
        continue;
      }

      if (!this.firePlayerWeapon(effectiveTarget, profile, weapon.slotId)) {
        continue;
      }
      anyFired = true;
      this.playerWeaponLastShotAt.set(weapon.slotId, time);
    }

    return anyFired;
  }

  private tryFireBuiltInWeapon(target: Enemy, time: number): boolean {
    const baseRange = getCurrentPlayerAttackRange();
    const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, target.x, target.y);
    if (dist > baseRange) {
      return false;
    }

    const lastShotAt = this.playerWeaponLastShotAt.get(CombatSystem.BUILTIN_WEAPON_SLOT_ID) ?? 0;
    const interval = CONFIG.PLAYER_FIRE_INTERVAL_MS / Math.max(0.2, getCurrentPlayerAttackSpeed());
    if (time - lastShotAt < interval) {
      return false;
    }

    this.player.aimTurretsAt(target.x, target.y);
    const muzzles = this.getPlayerMuzzlesTowards(target.x, target.y);
    const bulletCount = Math.max(1, muzzles.length);
    const totalDamage = Math.max(1, Math.round(gameState.playerStats.attack * 0.72));
    const perShotDamage = Math.max(1, Math.round(totalDamage / bulletCount));

    let fired = false;
    for (const muzzle of muzzles) {
      const bullet = this.acquireBullet();
      if (!bullet) {
        continue;
      }
      const direction = new Phaser.Math.Vector2(target.x - muzzle.x, target.y - muzzle.y).normalize();
      bullet.fire(muzzle.x, muzzle.y, direction, perShotDamage, baseRange, '玩家', '敌人', null, {
        projectileType: '普通',
        speed: CONFIG.BULLET_SPEED,
        tint: 0xffffff,
      });
      this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0xffffff);
      fired = true;
    }

    if (fired) {
      this.playerWeaponLastShotAt.set(CombatSystem.BUILTIN_WEAPON_SLOT_ID, time);
    }
    return fired;
  }

  tryFireDrone(
    target: Enemy,
    time: number,
    droneX: number,
    droneY: number,
    droneId = 'drone-0',
    weaponType: DroneWeaponType = 'bullet',
    droneLevel = 1,
    droneIndex?: number,
  ): boolean {
    if (!this.canPlayerAct() || !target.active || !target.isAlive()) {
      return false;
    }

    const droneBonuses = getDroneRuntimeBonuses();
    const profile = this.getDroneWeaponProfile(weaponType, droneLevel);
    const lastDroneShotAt = this.droneWeaponLastShotAt.get(droneId) ?? 0;
    const interval = profile.intervalMs / Math.max(1, droneBonuses.attackSpeedMultiplier);
    if (time - lastDroneShotAt < interval) {
      return false;
    }

    const effectiveRange = profile.range + droneBonuses.controlRange * 0.25;
    const dist = Phaser.Math.Distance.Between(droneX, droneY, target.x, target.y);
    if (dist > effectiveRange) {
      return false;
    }

    this.droneWeaponLastShotAt.set(droneId, time);

    const muzzlePoints = typeof droneIndex === 'number' ? this.player.getDroneTurretMuzzles(droneIndex, 9) : [];
    const origin = muzzlePoints[0] ?? new Phaser.Math.Vector2(droneX, droneY);
    const dealtDamage = Math.max(1, Math.round(profile.damage * droneBonuses.attackDamageMultiplier));

    if (profile.projectileType === '激光') {
      const damageColor = this.getDamageColorForDroneWeapon(weaponType);
      this.fireDroneLaser(target, dealtDamage, origin.x, origin.y, profile.tint, damageColor);
      return true;
    }
    if (profile.projectileType === '链电') {
      const damageColor = this.getDamageColorForDroneWeapon(weaponType);
      this.fireChainLightning(
        target,
        dealtDamage,
        origin.x,
        origin.y,
        damageColor,
        CONFIG.CHAIN_LIGHTNING_MAX_BOUNCES,
      );
      return true;
    }

    const direction = new Phaser.Math.Vector2(target.x - origin.x, target.y - origin.y).normalize();
    const bullet = this.acquireBullet();
    if (!bullet) {
      return false;
    }

    bullet.fire(origin.x, origin.y, direction, dealtDamage, effectiveRange, '无人机', '敌人', null, {
      projectileType: profile.projectileType,
      speed: profile.speed,
      explosionRadius: profile.explosionRadius,
      homingTarget: profile.projectileType === '导弹' ? target : null,
      acquireHomingTarget:
        profile.projectileType === '导弹'
          ? () => this.findNearestEnemy(origin.x, origin.y, effectiveRange)
          : null,
      homingTurnRate: profile.homingTurnRate,
      penetration: profile.projectileType === '磁轨' ? Math.max(0, Math.floor(droneLevel / 4)) : 0,
      tint: profile.tint,
    });
    this.spawnMuzzleFlash(origin.x, origin.y, profile.tint);
    return true;
  }

  tryFireEnemy(enemy: Enemy, time: number): boolean {
    if (!enemy.active || !enemy.isAlive()) {
      return false;
    }
    if (!enemy.isAggroed()) {
      return false;
    }
    if (gameState.switchState === 'Switching' || gameState.isWarping || !this.player.isAlive()) {
      return false;
    }

    const dist = Phaser.Math.Distance.Between(enemy.x, enemy.y, this.player.x, this.player.y);
    if (dist > enemy.attackRange) {
      return false;
    }

    const enemyRate = Phaser.Math.Clamp(enemy.stats.attackSpeed, 0.05, CONFIG.ENEMY_MAX_ATTACK_RATE_PER_SEC);
    const minIntervalByRate = 1000 / Math.max(0.01, enemyRate);
    const interval = Math.max(CONFIG.ENEMY_FIRE_INTERVAL_MS, minIntervalByRate);
    if (time - enemy.lastShotAt < interval) {
      return false;
    }

    enemy.lastShotAt = time;
    enemy.aimTurretsAt(this.player.x, this.player.y);
    const muzzles = enemy.getTurretMuzzles(enemy.hullClass === 'fortress' ? 20 : 12);
    const firePoints = muzzles.length > 0 ? muzzles : [new Phaser.Math.Vector2(enemy.x, enemy.y)];
    const bulletCount = Math.max(1, firePoints.length);
    const totalDamage = Math.max(1, Math.round(enemy.stats.attack * getEnemyOutgoingDamageMultiplier()));
    const perBulletDamage = Math.max(CONFIG.ENEMY_BULLET_MIN_DAMAGE, Math.round(totalDamage / bulletCount));

    let fired = false;
    for (const muzzle of firePoints) {
      const bullet = this.acquireBullet();
      if (!bullet) {
        continue;
      }
      const direction = new Phaser.Math.Vector2(this.player.x - muzzle.x, this.player.y - muzzle.y).normalize();
      bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, enemy.attackRange, '敌人', '玩家', enemy.enemyId, {
        projectileType: '普通',
        speed: CONFIG.BULLET_SPEED,
        tint: 0xfca5a5,
      });
      this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0xfca5a5);
      fired = true;
    }

    return fired;
  }

  tryFireAllyTurret(
    shooterId: string,
    muzzlePoints: Phaser.Math.Vector2[],
    target: Enemy | null,
    time: number,
    options: AllyTurretFireOptions = {},
  ): boolean {
    if (!this.canPlayerAct() || !target || !target.active || !target.isAlive()) {
      return false;
    }
    if (muzzlePoints.length === 0) {
      return false;
    }

    const range = Math.max(32, options.range ?? CONFIG.PLAYER_ATTACK_RANGE);
    const dist = Phaser.Math.Distance.Between(muzzlePoints[0].x, muzzlePoints[0].y, target.x, target.y);
    if (dist > range) {
      return false;
    }

    const interval = Math.max(120, options.intervalMs ?? 850);
    const last = this.allyTurretLastShotAt.get(shooterId) ?? 0;
    if (time - last < interval) {
      return false;
    }

    const projectileType = options.projectileType ?? '普通';
    const totalDamage = Math.max(1, Math.round(options.damage ?? Math.max(1, gameState.playerStats.attack * 0.42)));
    const perBulletDamage = Math.max(1, Math.round(totalDamage / Math.max(1, muzzlePoints.length)));
    const speed = Math.max(120, options.speed ?? CONFIG.BULLET_SPEED);
    const tint = options.tint ?? 0x67e8f9;

    let fired = false;
    for (const muzzle of muzzlePoints) {
      const direction = new Phaser.Math.Vector2(target.x - muzzle.x, target.y - muzzle.y).normalize();
      const bullet = this.acquireBullet();
      if (!bullet) {
        continue;
      }
      bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, range, '玩家', '敌人', null, {
        projectileType,
        speed,
        tint,
      });
      this.spawnMuzzleFlash(muzzle.x, muzzle.y, tint);
      fired = true;
    }

    if (fired) {
      this.allyTurretLastShotAt.set(shooterId, time);
    }
    return fired;
  }

  update(): void {
    if (this.destroyed) {
      return;
    }

    if (this.destroyerDebuffExpiresAt > 0 && this.scene.time.now >= this.destroyerDebuffExpiresAt) {
      this.destroyerDebuffExpiresAt = 0;
      gameState.enemySpeedDebuffMultiplier = 1;
      gameState.enemyResistDebuff = 0;
    }

    if (this.scene.time.now - this.lastEnemySupportTick >= 700) {
      this.lastEnemySupportTick = this.scene.time.now;
      this.applyEnemySupportPulse();
    }

    for (const child of this.bullets.getChildren()) {
      const bullet = child as Bullet;
      if (bullet.active) {
        bullet.update();
      }
    }

    this.resolveEnemyBulletsVsPlayerFallback();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.destroyerDebuffExpiresAt = 0;
    gameState.enemySpeedDebuffMultiplier = 1;
    gameState.enemyResistDebuff = 0;
    this.playerWeaponLastShotAt.clear();
    this.droneWeaponLastShotAt.clear();
    this.allyTurretLastShotAt.clear();
    this.singularityLockStates.clear();
    this.singularityHintLastAt.clear();
    this.floatingDamageTexts.forEach((text) => {
      this.scene.tweens.killTweensOf(text);
      text.destroy();
    });
    this.floatingDamageTexts.clear();

    const group = this.bullets as unknown as {
      children?: { size?: number };
      getChildren?: () => unknown[];
      clear?: (removeFromScene?: boolean, destroyChild?: boolean) => void;
      destroy?: (destroyChildren?: boolean) => void;
    };

    try {
      if (group.children && typeof group.clear === 'function') {
        group.clear(true, true);
      } else if (typeof group.getChildren === 'function') {
        for (const child of group.getChildren()) {
          const bullet = child as Bullet;
          bullet?.destroy?.();
        }
      }
    } catch (error) {
      console.warn('CombatSystem bullets cleanup skipped:', error);
    }

    try {
      if (typeof group.destroy === 'function') {
        group.destroy(true);
      }
    } catch (error) {
      console.warn('CombatSystem bullets group destroy skipped:', error);
    }
  }

  private firePlayerWeapon(target: Enemy, profile: PlayerWeaponProfile, slotId?: string): boolean {
    this.player.aimTurretsAt(target.x, target.y);
    const muzzles = this.getPlayerMuzzlesTowards(target.x, target.y);

    if (profile.weaponType === '激光炮') {
      const damageColor = this.getDamageColorForPlayerWeapon(profile.weaponType);
      this.fireLaserBurst(target, profile.damage, muzzles, 0xff5f7a, damageColor);
      return true;
    }
    if (profile.weaponType === '闪电链') {
      const origin = muzzles[0] ?? new Phaser.Math.Vector2(this.player.x, this.player.y);
      const damageColor = this.getDamageColorForPlayerWeapon(profile.weaponType);
      this.fireChainLightning(
        target,
        profile.damage,
        origin.x,
        origin.y,
        damageColor,
        CONFIG.CHAIN_LIGHTNING_MAX_BOUNCES,
      );
      return true;
    }
    if (profile.weaponType === '奇点炮台') {
      const origin = muzzles[0] ?? new Phaser.Math.Vector2(this.player.x, this.player.y);
      const stack = this.consumeSingularityDamage(slotId ?? CombatSystem.BUILTIN_WEAPON_SLOT_ID, target, profile.damage);
      const damageColor = this.getDamageColorForPlayerWeapon(profile.weaponType);
      this.fireSingularityBeam(target, stack.damage, [origin], 0x22d3ee, damageColor);
      this.maybeShowSingularityStackHint(target, stack.multiplierUsed);
      return true;
    }

    const bulletCount = Math.max(1, muzzles.length);
    const perBulletDamage = Math.max(1, Math.round(profile.damage / bulletCount));
    let fired = false;

    for (const muzzle of muzzles) {
      const direction = new Phaser.Math.Vector2(target.x - muzzle.x, target.y - muzzle.y).normalize();
      const bullet = this.acquireBullet();
      if (!bullet) {
        continue;
      }

      if (profile.weaponType === '磁轨炮') {
        bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, profile.range, '玩家', '敌人', null, {
          projectileType: '磁轨',
          speed: profile.projectileSpeed,
          penetration: profile.penetration,
          tint: profile.projectileTint,
        });
        this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0x7dd3fc);
      } else if (profile.weaponType === '范围炸弹') {
        bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, profile.range, '玩家', '敌人', null, {
          projectileType: '炸弹',
          speed: profile.projectileSpeed,
          explosionRadius: profile.explosionRadius,
          tint: profile.projectileTint,
        });
        this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0xfbbf24);
      } else if (profile.weaponType === '导弹') {
        bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, profile.range, '玩家', '敌人', null, {
          projectileType: '导弹',
          speed: profile.projectileSpeed,
          explosionRadius: profile.explosionRadius,
          homingTarget: target,
          acquireHomingTarget: () => this.findNearestEnemy(muzzle.x, muzzle.y, profile.range),
          homingTurnRate: profile.homingTurnRate,
          tint: profile.projectileTint,
        });
        this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0xf87171);
      } else {
        bullet.fire(muzzle.x, muzzle.y, direction, perBulletDamage, profile.range, '玩家', '敌人', null, {
          projectileType: '普通',
          speed: profile.projectileSpeed,
          tint: profile.projectileTint,
        });
        this.spawnMuzzleFlash(muzzle.x, muzzle.y, profile.projectileTint);
      }

      fired = true;
    }

    return fired;
  }

  private fireLaserBurst(
    target: Enemy,
    totalDamage: number,
    muzzles: Phaser.Math.Vector2[],
    color: number,
    damageColor = color,
  ): void {
    if (!target.active || !target.isAlive()) {
      return;
    }
    const points = muzzles.length > 0 ? muzzles : [new Phaser.Math.Vector2(this.player.x, this.player.y)];
    for (const muzzle of points) {
      const line = this.scene.add
        .line(0, 0, muzzle.x, muzzle.y, target.x, target.y, color, 0.95)
        .setOrigin(0, 0)
        .setLineWidth(2, 5)
        .setDepth(33);

      this.scene.tweens.add({
        targets: line,
        alpha: 0,
        duration: CONFIG.LASER_BEAM_DURATION_MS,
        onComplete: () => line.destroy(),
      });
      this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0xfda4af);
    }
    this.applyDamageToEnemy(target, totalDamage, damageColor);
  }

  private fireSingularityBeam(
    target: Enemy,
    totalDamage: number,
    muzzles: Phaser.Math.Vector2[],
    color: number,
    damageColor = color,
  ): void {
    if (!target.active || !target.isAlive()) {
      return;
    }
    for (const muzzle of muzzles) {
      const line = this.scene.add
        .line(0, 0, muzzle.x, muzzle.y, target.x, target.y, color, 0.9)
        .setOrigin(0, 0)
        .setLineWidth(3, 7)
        .setDepth(34);
      const core = this.scene.add
        .line(0, 0, muzzle.x, muzzle.y, target.x, target.y, 0xe0f2fe, 0.95)
        .setOrigin(0, 0)
        .setLineWidth(1.2, 2.2)
        .setDepth(35);

      this.scene.tweens.add({
        targets: [line, core],
        alpha: 0,
        duration: CONFIG.SINGULARITY_BEAM_DURATION_MS,
        onComplete: () => {
          line.destroy();
          core.destroy();
        },
      });
      this.spawnMuzzleFlash(muzzle.x, muzzle.y, 0x67e8f9);
    }
    const burn = this.scene.add.circle(target.x, target.y, 5, 0x22d3ee, 0.5).setDepth(36);
    this.scene.tweens.add({
      targets: burn,
      alpha: 0,
      scaleX: 2,
      scaleY: 2,
      duration: 120,
      onComplete: () => burn.destroy(),
    });
    this.applyDamageToEnemy(target, totalDamage, damageColor);
  }

  private fireDroneLaser(
    target: Enemy,
    damage: number,
    startX: number,
    startY: number,
    color: number,
    damageColor = color,
  ): void {
    if (!target.active || !target.isAlive()) {
      return;
    }

    const line = this.scene.add
      .line(0, 0, startX, startY, target.x, target.y, color, 0.9)
      .setOrigin(0, 0)
      .setLineWidth(1, 3)
      .setDepth(33);
    this.scene.tweens.add({
      targets: line,
      alpha: 0,
      duration: Math.max(70, CONFIG.LASER_BEAM_DURATION_MS - 30),
      onComplete: () => line.destroy(),
    });

    this.spawnMuzzleFlash(startX, startY, color);
    this.applyDamageToEnemy(target, damage, damageColor);
  }

  private getPlayerMuzzlesTowards(targetX: number, targetY: number): Phaser.Math.Vector2[] {
    const points = this.player.getTurretMuzzles(12);
    if (points.length > 0) {
      return points;
    }
    const direction = new Phaser.Math.Vector2(targetX - this.player.x, targetY - this.player.y).normalize();
    return [new Phaser.Math.Vector2(
      this.player.x + direction.x * (this.player.radius + 8),
      this.player.y + direction.y * (this.player.radius + 8),
    )];
  }

  private getPlayerWeaponProfile(weaponType: PlayerWeaponType, weaponLevel: number): PlayerWeaponProfile {
    const level = Math.max(1, weaponLevel);
    const attackBase = Math.max(1, gameState.playerStats.attack);
    const baseRange = getCurrentPlayerAttackRange();

    if (weaponType === '磁轨炮') {
      return {
        weaponType,
        intervalMs: Math.max(220, 760 - level * 46),
        damage: Math.round(attackBase * (1.18 + level * 0.15)),
        range: baseRange + 126,
        projectileSpeed: CONFIG.RAILGUN_BULLET_SPEED + level * 20,
        projectileTint: 0x7dd3fc,
        explosionRadius: 0,
        penetration: CONFIG.RAILGUN_PENETRATION + Math.floor(level / 3),
        homingTurnRate: 0,
      };
    }

    if (weaponType === '激光炮') {
      return {
        weaponType,
        intervalMs: Math.max(170, 540 - level * 34),
        damage: Math.round(attackBase * (1.02 + level * 0.13)),
        range: baseRange + 62,
        projectileSpeed: 0,
        projectileTint: 0xff5f7a,
        explosionRadius: 0,
        penetration: 0,
        homingTurnRate: 0,
      };
    }

    if (weaponType === '范围炸弹') {
      return {
        weaponType,
        intervalMs: Math.max(700, CONFIG.BOMB_FIRE_INTERVAL_MS - level * 70),
        damage: Math.round(attackBase * (1.08 + level * 0.14)),
        range: baseRange + 20,
        projectileSpeed: CONFIG.BOMB_BULLET_SPEED + level * 8,
        projectileTint: 0xfbbf24,
        explosionRadius: CONFIG.BOMB_EXPLOSION_RADIUS + level * 5,
        penetration: 0,
        homingTurnRate: 0,
      };
    }

    if (weaponType === '导弹') {
      return {
        weaponType,
        intervalMs: Math.max(430, 980 - level * 48),
        damage: Math.round(attackBase * (1.2 + level * 0.16)),
        range: baseRange + 118,
        projectileSpeed: CONFIG.MISSILE_BULLET_SPEED + level * 9,
        projectileTint: 0xf87171,
        explosionRadius: CONFIG.MISSILE_EXPLOSION_RADIUS + level * 4,
        penetration: 0,
        homingTurnRate: CONFIG.MISSILE_TURN_RATE + level * 0.004,
      };
    }

    if (weaponType === '闪电链') {
      return {
        weaponType,
        intervalMs: Math.max(380, 960 - level * 48),
        damage: Math.round(attackBase * (0.95 + level * 0.1)),
        range: baseRange + 56,
        projectileSpeed: 0,
        projectileTint: 0xa78bfa,
        explosionRadius: 0,
        penetration: 0,
        homingTurnRate: 0,
      };
    }

    if (weaponType === '奇点炮台') {
      return {
        weaponType,
        intervalMs: Math.max(110, CONFIG.SINGULARITY_FIRE_INTERVAL_MS - level * 12),
        damage: Math.max(1, Math.round(attackBase * (0.32 + level * 0.055))),
        range: baseRange + CONFIG.SINGULARITY_RANGE_BONUS + level * 4,
        projectileSpeed: 0,
        projectileTint: 0x22d3ee,
        explosionRadius: 0,
        penetration: 0,
        homingTurnRate: 0,
      };
    }

    return {
      weaponType,
      intervalMs: Math.max(420, CONFIG.PLAYER_FIRE_INTERVAL_MS - level * 35),
      damage: Math.round(attackBase * (0.84 + level * 0.09)),
      range: baseRange + 16,
      projectileSpeed: CONFIG.BULLET_SPEED + level * 6,
      projectileTint: 0xffffff,
      explosionRadius: 0,
      penetration: 0,
      homingTurnRate: 0,
    };
  }

  private getDamageColorForPlayerWeapon(weaponType: PlayerWeaponType): number {
    switch (weaponType) {
      case '磁轨炮':
        return 0x7dd3fc;
      case '激光炮':
        return 0xff5f7a;
      case '范围炸弹':
        return 0xfbbf24;
      case '导弹':
        return 0xf87171;
      case '闪电链':
        return 0xa78bfa;
      case '奇点炮台':
        return 0x22d3ee;
      default:
        return 0xfff176;
    }
  }

  private getDamageColorForDroneWeapon(weaponType: DroneWeaponType): number {
    switch (weaponType) {
      case 'laser':
        return 0x22d3ee;
      case 'rail':
        return 0x38bdf8;
      case 'missile':
        return 0xfb7185;
      case 'chain':
        return 0xa78bfa;
      case 'bullet':
      default:
        return 0x5eead4;
    }
  }

  private resolveDamageColorFromProjectile(projectileType: ProjectileType, ownerType: Bullet['ownerType']): number {
    switch (projectileType) {
      case '磁轨':
        return ownerType === 'drone' ? this.getDamageColorForDroneWeapon('rail') : 0x7dd3fc;
      case '炸弹':
        return 0xfbbf24;
      case '导弹':
        return ownerType === 'drone' ? this.getDamageColorForDroneWeapon('missile') : 0xf87171;
      case '普通':
      default:
        if (ownerType === 'drone') {
          return this.getDamageColorForDroneWeapon('bullet');
        }
        return 0xfff176;
    }
  }

  private resolveSingularityTarget(slotId: string, range: number, preferredTarget: Enemy): Enemy | null {
    const lock = this.singularityLockStates.get(slotId);
    if (lock) {
      const lockedEnemy = this.getEnemyById(lock.targetEnemyId);
      if (lockedEnemy && lockedEnemy.active && lockedEnemy.isAlive()) {
        const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, lockedEnemy.x, lockedEnemy.y);
        if (dist <= range) {
          return lockedEnemy;
        }
      }
    }

    let candidate: Enemy | null = null;
    const preferredDist = Phaser.Math.Distance.Between(this.player.x, this.player.y, preferredTarget.x, preferredTarget.y);
    if (preferredTarget.active && preferredTarget.isAlive() && preferredDist <= range) {
      candidate = preferredTarget;
    }

    const highestHp = this.findHighestHpEnemyInRange(this.player.x, this.player.y, range);
    if (highestHp && (!candidate || highestHp.stats.hp > candidate.stats.hp + 0.001)) {
      candidate = highestHp;
    }

    if (!candidate) {
      this.singularityLockStates.delete(slotId);
      return null;
    }

    if (!lock || lock.targetEnemyId !== candidate.enemyId) {
      this.singularityLockStates.set(slotId, {
        targetEnemyId: candidate.enemyId,
        damageMultiplier: 1,
      });
    }
    return candidate;
  }

  private findHighestHpEnemyInRange(x: number, y: number, range: number): Enemy | null {
    let best: Enemy | null = null;
    let bestHp = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const obj of this.enemies.getChildren()) {
      const enemy = obj as Enemy;
      if (!enemy.active || !enemy.isAlive()) {
        continue;
      }
      const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
      if (dist > range) {
        continue;
      }
      const hp = Math.max(0, enemy.stats.hp);
      if (hp > bestHp + 0.001 || (Math.abs(hp - bestHp) <= 0.001 && dist < bestDist)) {
        best = enemy;
        bestHp = hp;
        bestDist = dist;
      }
    }
    return best;
  }

  private consumeSingularityDamage(slotId: string, target: Enemy, baseDamage: number): SingularityDamageResult {
    const current = this.singularityLockStates.get(slotId);
    const activeState =
      current && current.targetEnemyId === target.enemyId
        ? current
        : { targetEnemyId: target.enemyId, damageMultiplier: 1 };

    const multiplierUsed = activeState.damageMultiplier;
    const dealt = Math.max(1, Math.round(baseDamage * multiplierUsed));
    activeState.damageMultiplier = Math.min(
      CONFIG.SINGULARITY_STACK_MAX_MULTIPLIER,
      activeState.damageMultiplier + CONFIG.SINGULARITY_STACK_STEP,
    );
    this.singularityLockStates.set(slotId, activeState);
    return { damage: dealt, multiplierUsed };
  }

  private clearSingularityLocksForEnemy(enemyId: string): void {
    for (const [slotId, state] of this.singularityLockStates.entries()) {
      if (state.targetEnemyId === enemyId) {
        this.singularityLockStates.delete(slotId);
      }
    }
    this.singularityHintLastAt.delete(enemyId);
  }

  private maybeShowSingularityStackHint(target: Enemy, multiplierUsed: number): void {
    if (!target.active || !target.isAlive()) {
      return;
    }
    const now = this.scene.time.now;
    const key = target.enemyId;
    const last = this.singularityHintLastAt.get(key) ?? 0;
    if (now - last < 260) {
      return;
    }
    this.singularityHintLastAt.set(key, now);

    const percent = Math.round(multiplierUsed * 100);
    const text = this.scene.add
      .text(target.x + Phaser.Math.Between(-8, 8), target.y - 48, `奇点灼烧 x${percent}%`, {
        fontFamily: 'Microsoft YaHei, Arial',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#67e8f9',
        stroke: '#082f49',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(86)
      .setAlpha(0.96)
      .setScale(1.06);

    this.floatingDamageTexts.add(text);
    this.scene.tweens.add({
      targets: text,
      y: text.y - 18,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.Out',
      onComplete: () => {
        this.floatingDamageTexts.delete(text);
        text.destroy();
      },
    });
  }

  private getDroneWeaponProfile(weaponType: DroneWeaponType, droneLevel: number): DroneWeaponProfile {
    const level = Math.max(1, droneLevel);
    const attackBase = Math.max(1, gameState.playerStats.attack);
    const droneRangeMultiplier = CONFIG.DRONE_ATTACK_RANGE_MULTIPLIER;

    if (weaponType === 'laser') {
      return {
        weaponType,
        intervalMs: Math.max(260, CONFIG.DRONE_LASER_FIRE_INTERVAL_MS - level * 24),
        damage: Math.max(1, Math.round(attackBase * (CONFIG.DRONE_LASER_DAMAGE_SCALE + level * 0.06))),
        range: (CONFIG.DRONE_RANGE + 36) * droneRangeMultiplier,
        projectileType: '激光',
        speed: 0,
        tint: 0xfda4af,
        explosionRadius: 0,
        homingTurnRate: 0,
      };
    }

    if (weaponType === 'rail') {
      return {
        weaponType,
        intervalMs: Math.max(420, CONFIG.DRONE_RAIL_FIRE_INTERVAL_MS - level * 28),
        damage: Math.max(1, Math.round(attackBase * (CONFIG.DRONE_RAIL_DAMAGE_SCALE + level * 0.07))),
        range: (CONFIG.DRONE_RANGE + 50) * droneRangeMultiplier,
        projectileType: '磁轨',
        speed: CONFIG.RAILGUN_BULLET_SPEED - 80 + level * 16,
        tint: 0x93c5fd,
        explosionRadius: 0,
        homingTurnRate: 0,
      };
    }

    if (weaponType === 'missile') {
      return {
        weaponType,
        intervalMs: Math.max(560, CONFIG.DRONE_MISSILE_FIRE_INTERVAL_MS - level * 24),
        damage: Math.max(1, Math.round(attackBase * (CONFIG.DRONE_MISSILE_DAMAGE_SCALE + level * 0.06))),
        range: (CONFIG.DRONE_RANGE + 70) * droneRangeMultiplier,
        projectileType: '导弹',
        speed: CONFIG.MISSILE_BULLET_SPEED - 30 + level * 12,
        tint: 0xfca5a5,
        explosionRadius: CONFIG.DRONE_MISSILE_EXPLOSION_RADIUS + level * 3,
        homingTurnRate: CONFIG.DRONE_MISSILE_TURN_RATE + level * 0.006,
      };
    }

    if (weaponType === 'chain') {
      return {
        weaponType,
        intervalMs: Math.max(520, 980 - level * 34),
        damage: Math.max(1, Math.round(attackBase * (0.74 + level * 0.06))),
        range: (CONFIG.DRONE_RANGE + 40) * droneRangeMultiplier,
        projectileType: '链电',
        speed: 0,
        tint: 0xa78bfa,
        explosionRadius: 0,
        homingTurnRate: 0,
      };
    }

    return {
      weaponType: 'bullet',
      intervalMs: Math.max(300, CONFIG.DRONE_FIRE_INTERVAL_MS - level * 20),
      damage: Math.max(1, Math.round(attackBase * (0.52 + level * 0.05))),
      range: CONFIG.DRONE_RANGE * droneRangeMultiplier,
      projectileType: '普通',
      speed: CONFIG.BULLET_SPEED + level * 10,
      tint: 0x67e8f9,
      explosionRadius: 0,
      homingTurnRate: 0,
    };
  }

  private findNearestEnemy(x: number, y: number, range: number, excludeIds?: Set<string>): Enemy | null {
    const enemies = this.enemies.getChildren() as Enemy[];
    let target: Enemy | null = null;
    let minDist = range;
    for (const enemy of enemies) {
      if (!enemy.active || !enemy.isAlive()) {
        continue;
      }
      if (excludeIds?.has(enemy.enemyId)) {
        continue;
      }
      const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
      if (dist < minDist) {
        minDist = dist;
        target = enemy;
      }
    }
    return target;
  }

  private fireChainLightning(
    firstTarget: Enemy,
    damage: number,
    startX: number,
    startY: number,
    color: number,
    maxBounces: number,
  ): void {
    const hitIds = new Set<string>();
    let sourceX = startX;
    let sourceY = startY;
    let target: Enemy | null = firstTarget;
    let currentDamage = Math.max(1, Math.round(damage));

    for (let bounce = 0; bounce < Math.max(1, maxBounces); bounce += 1) {
      if (!target || !target.active || !target.isAlive()) {
        break;
      }
      this.spawnChainRefractionEffect(sourceX, sourceY, target.x, target.y, color, bounce);

      this.applyDamageToEnemy(target, currentDamage, color);
      hitIds.add(target.enemyId);
      sourceX = target.x;
      sourceY = target.y;
      currentDamage = Math.max(1, Math.round(currentDamage * (1 - CONFIG.CHAIN_LIGHTNING_DECAY)));

      target = this.findNearestEnemy(sourceX, sourceY, CONFIG.CHAIN_LIGHTNING_BOUNCE_RANGE, hitIds);
    }
  }

  /**
   * 闪电链弹道折射特效：
   * - 主电弧：锯齿折线路径
   * - 内芯：高亮细电流
   * - 流光：沿折线路径快速掠过，强化“弹道折射”观感
   */
  private spawnChainRefractionEffect(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    color: number,
    bounceIndex: number,
  ): void {
    const points = this.buildChainRefractionPoints(startX, startY, endX, endY);
    if (points.length < 2) {
      return;
    }

    const outer = this.scene.add.graphics().setDepth(34);
    outer.lineStyle(3, color, 0.4);
    this.strokePolyline(outer, points);

    const inner = this.scene.add.graphics().setDepth(35);
    inner.lineStyle(1.4, 0xf8fafc, 0.95);
    this.strokePolyline(inner, points);

    const branch = this.scene.add.graphics().setDepth(34);
    const midIndex = Math.max(1, Math.floor(points.length / 2));
    const branchStart = points[midIndex];
    const branchEnd = this.buildLightningBranchEnd(points[Math.max(0, midIndex - 1)], branchStart, points[Math.min(points.length - 1, midIndex + 1)]);
    branch.lineStyle(1.2, color, 0.45);
    branch.beginPath();
    branch.moveTo(branchStart.x, branchStart.y);
    branch.lineTo(branchEnd.x, branchEnd.y);
    branch.strokePath();

    const spark = this.scene.add.circle(startX, startY, 2.2, 0xffffff, 0.98).setDepth(36);
    const carrier = { t: 0 };
    this.scene.tweens.add({
      targets: carrier,
      t: 1,
      ease: 'Cubic.Out',
      duration: 105 + bounceIndex * 18,
      onUpdate: () => {
        const p = this.getPointOnPolyline(points, carrier.t);
        spark.setPosition(p.x, p.y);
      },
      onComplete: () => spark.destroy(),
    });

    const fadeDuration = 145 + bounceIndex * 22;
    this.scene.tweens.add({
      targets: [outer, inner, branch],
      alpha: 0,
      duration: fadeDuration,
      onComplete: () => {
        outer.destroy();
        inner.destroy();
        branch.destroy();
      },
    });

    const hitFlash = this.scene.add.circle(endX, endY, 4.5, color, 0.7).setDepth(36);
    this.scene.tweens.add({
      targets: hitFlash,
      alpha: 0,
      scaleX: 1.9,
      scaleY: 1.9,
      duration: 120,
      onComplete: () => hitFlash.destroy(),
    });
  }

  private buildChainRefractionPoints(startX: number, startY: number, endX: number, endY: number): Phaser.Math.Vector2[] {
    const points: Phaser.Math.Vector2[] = [new Phaser.Math.Vector2(startX, startY)];
    const dir = new Phaser.Math.Vector2(endX - startX, endY - startY);
    const dist = dir.length();
    if (dist < 0.001) {
      points.push(new Phaser.Math.Vector2(endX, endY));
      return points;
    }
    dir.normalize();
    const normal = new Phaser.Math.Vector2(-dir.y, dir.x);
    const segmentCount = Phaser.Math.Clamp(Math.round(dist / 26), 3, 9);

    for (let i = 1; i < segmentCount; i += 1) {
      const t = i / segmentCount;
      const centerX = Phaser.Math.Linear(startX, endX, t);
      const centerY = Phaser.Math.Linear(startY, endY, t);
      const bell = Phaser.Math.Clamp(1 - Math.abs(0.5 - t) * 1.9, 0.15, 1);
      const jitterMax = Math.min(18, dist * 0.12) * bell;
      const side = Phaser.Math.FloatBetween(-jitterMax, jitterMax);
      const forward = Phaser.Math.FloatBetween(-3.2, 3.2);
      points.push(
        new Phaser.Math.Vector2(
          centerX + normal.x * side + dir.x * forward,
          centerY + normal.y * side + dir.y * forward,
        ),
      );
    }
    points.push(new Phaser.Math.Vector2(endX, endY));
    return points;
  }

  private strokePolyline(gfx: Phaser.GameObjects.Graphics, points: Phaser.Math.Vector2[]): void {
    if (points.length < 2) {
      return;
    }
    gfx.beginPath();
    gfx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      gfx.lineTo(points[i].x, points[i].y);
    }
    gfx.strokePath();
  }

  private getPointOnPolyline(points: Phaser.Math.Vector2[], t: number): Phaser.Math.Vector2 {
    const clamped = Phaser.Math.Clamp(t, 0, 1);
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
      total += Phaser.Math.Distance.Between(points[i - 1].x, points[i - 1].y, points[i].x, points[i].y);
    }
    if (total <= 0.0001) {
      const tail = points[points.length - 1];
      return new Phaser.Math.Vector2(tail.x, tail.y);
    }
    let remain = total * clamped;
    for (let i = 1; i < points.length; i += 1) {
      const ax = points[i - 1].x;
      const ay = points[i - 1].y;
      const bx = points[i].x;
      const by = points[i].y;
      const seg = Phaser.Math.Distance.Between(ax, ay, bx, by);
      if (remain <= seg) {
        const ratio = seg <= 0.0001 ? 0 : remain / seg;
        return new Phaser.Math.Vector2(
          Phaser.Math.Linear(ax, bx, ratio),
          Phaser.Math.Linear(ay, by, ratio),
        );
      }
      remain -= seg;
    }
    const tail = points[points.length - 1];
    return new Phaser.Math.Vector2(tail.x, tail.y);
  }

  private buildLightningBranchEnd(
    prev: Phaser.Math.Vector2,
    mid: Phaser.Math.Vector2,
    next: Phaser.Math.Vector2,
  ): Phaser.Math.Vector2 {
    const tangent = new Phaser.Math.Vector2(next.x - prev.x, next.y - prev.y);
    if (tangent.lengthSq() < 0.001) {
      return new Phaser.Math.Vector2(mid.x + Phaser.Math.Between(-8, 8), mid.y + Phaser.Math.Between(-8, 8));
    }
    tangent.normalize();
    const normal = new Phaser.Math.Vector2(-tangent.y, tangent.x);
    const branchLen = Phaser.Math.Between(9, 16);
    const side = Phaser.Math.FloatBetween(-1, 1) >= 0 ? 1 : -1;
    return new Phaser.Math.Vector2(
      mid.x + normal.x * branchLen * side + tangent.x * Phaser.Math.Between(-5, 2),
      mid.y + normal.y * branchLen * side + tangent.y * Phaser.Math.Between(-5, 2),
    );
  }

  private acquireBullet(): Bullet | null {
    const bullet = this.bullets.get() as Bullet | null;
    return bullet ?? null;
  }

  private handleBulletVsEnemy(bulletGO: Phaser.GameObjects.GameObject, enemyGO: Phaser.GameObjects.GameObject): void {
    const bullet = bulletGO as Bullet;
    const enemy = enemyGO as Enemy;

    if (!bullet.active || !enemy.active || bullet.targetType !== 'enemy') {
      return;
    }
    if (gameState.isWarping || gameState.switchState === 'Switching') {
      bullet.recycle();
      return;
    }

    if (!bullet.canHitTarget(enemy.enemyId)) {
      return;
    }
    bullet.markTargetHit(enemy.enemyId);

    if (bullet.projectileType === '炸弹' || bullet.projectileType === '导弹') {
      this.explodeProjectile(bullet, enemy.x, enemy.y);
      return;
    }

    const hitColor = this.resolveDamageColorFromProjectile(bullet.projectileType, bullet.ownerType);
    this.applyDamageToEnemy(enemy, bullet.damage, hitColor);
    if (bullet.projectileType === '磁轨' && bullet.remainingPenetration > 0) {
      bullet.remainingPenetration -= 1;
      return;
    }

    bullet.recycle();
  }

  private explodeProjectile(bullet: Bullet, x: number, y: number): void {
    const radius = Math.max(20, bullet.explosionRadius);
    const ring = this.scene.add
      .circle(x, y, 12, bullet.projectileType === '导弹' ? 0xfda4af : 0xfbbf24, 0.75)
      .setDepth(35);
    this.scene.tweens.add({
      targets: ring,
      alpha: 0,
      scaleX: radius / 12,
      scaleY: radius / 12,
      duration: bullet.projectileType === '导弹' ? 250 : 300,
      onComplete: () => ring.destroy(),
    });

    const enemies = this.enemies.getChildren() as Enemy[];
    for (const enemy of enemies) {
      if (!enemy.active || !enemy.isAlive()) {
        continue;
      }

      const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
      if (dist > radius) {
        continue;
      }
      const ratio = Phaser.Math.Clamp(1 - dist / radius, 0.2, 1);
      const aoeDamage = Math.max(1, Math.round(bullet.damage * (0.45 + ratio * 0.55)));
      const aoeColor = this.resolveDamageColorFromProjectile(bullet.projectileType, bullet.ownerType);
      this.applyDamageToEnemy(enemy, aoeDamage, aoeColor);
    }

    bullet.recycle();
  }

  private applyDamageToEnemy(enemy: Enemy, rawDamage: number, damageColor = 0xfff176): void {
    if (!enemy.active || !enemy.isAlive()) {
      return;
    }

    enemy.markAggro();
    const dealt = enemy.takeDamage(rawDamage);
    if (dealt <= 0) {
      return;
    }
    this.spawnFloatingDamageText(enemy.x, enemy.y - 26, dealt, damageColor);

    const killed = !enemy.isAlive();
    this.onEnemyDamaged?.(enemy, dealt, killed);
    if (killed) {
      this.clearSingularityLocksForEnemy(enemy.enemyId);
      this.onEnemyKilled?.(enemy);
    }
  }

  private handleBulletVsPlayer(bulletGO: Phaser.GameObjects.GameObject): void {
    const bullet = bulletGO as Bullet;

    if (!bullet.active || bullet.targetType !== 'player' || bullet.ownerType !== 'enemy') {
      return;
    }
    if (gameState.isWarping || gameState.switchState === 'Switching') {
      bullet.recycle();
      return;
    }

    const sourceEnemy = this.getEnemyById(bullet.sourceId);
    if (sourceEnemy?.hullClass === 'destroyer') {
      this.applyDestroyerDebuff(sourceEnemy);
    }

    const dealt = this.applyLayeredDamageToPlayer(Math.max(1, bullet.damage));
    bullet.recycle();

    if (dealt > 0) {
      gameState.playerLastDamagedAt = Date.now();
      this.spawnFloatingDamageText(this.player.x, this.player.y - 30, dealt, 0xf87171);
      this.onPlayerDamaged?.(dealt);
    }
    if (gameState.playerStats.hp <= 0) {
      gameState.playerStats.hp = 0;
      this.notify?.('飞船损毁，正在复位');
      this.onPlayerDeath?.();
    }
  }

  private resolveEnemyBulletsVsPlayerFallback(): void {
    if (gameState.isWarping || gameState.switchState === 'Switching' || !this.player.active) {
      return;
    }
    const hitRadius = this.player.radius + CONFIG.BULLET_RADIUS + 6;
    const hitRadiusSq = hitRadius * hitRadius;
    for (const child of this.bullets.getChildren()) {
      const bullet = child as Bullet;
      if (!bullet.active || bullet.targetType !== 'player' || bullet.ownerType !== 'enemy') {
        continue;
      }
      const dx = bullet.x - this.player.x;
      const dy = bullet.y - this.player.y;
      if (dx * dx + dy * dy <= hitRadiusSq) {
        this.handleBulletVsPlayer(bullet);
      }
    }
  }

  private spawnMuzzleFlash(x: number, y: number, color: number): void {
    const flash = this.scene.add.circle(x, y, 6, color, 0.95).setDepth(30);
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scaleX: 2.2,
      scaleY: 2.2,
      duration: 120,
      onComplete: () => flash.destroy(),
    });
  }

  private spawnFloatingDamageText(x: number, y: number, damage: number, color: number): void {
    const value = Math.max(1, Math.round(damage));
    const colorHex = `#${color.toString(16).padStart(6, '0')}`;
    const damageTextSizeScale = 1.5;
    const fontPx = Math.round(20 * damageTextSizeScale);
    const startJitterX = 14;
    const startJitterYMin = -12;
    const startJitterYMax = 6;
    const riseDistance = Math.round(CONFIG.DAMAGE_FLOAT_RISE_PX * 1.22);
    const shakeX = Math.max(1, Math.round(CONFIG.DAMAGE_FLOAT_SHAKE_X * 1.45));
    const text = this.scene.add
      .text(x + Phaser.Math.Between(-startJitterX, startJitterX), y + Phaser.Math.Between(startJitterYMin, startJitterYMax), `-${value}`, {
        fontFamily: 'Microsoft YaHei, Arial',
        fontSize: `${fontPx}px`,
        fontStyle: 'bold',
        color: colorHex,
        stroke: '#020617',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(85)
      .setAlpha(1)
      .setScale(1.28);

    this.floatingDamageTexts.add(text);

    this.scene.tweens.add({
      targets: text,
      y: text.y - riseDistance,
      alpha: 0,
      scale: 0.9,
      duration: CONFIG.DAMAGE_FLOAT_DURATION_MS,
      ease: 'Cubic.Out',
      onComplete: () => {
        this.floatingDamageTexts.delete(text);
        text.destroy();
      },
    });

    this.scene.tweens.add({
      targets: text,
      scale: 1,
      duration: 120,
      ease: 'Back.Out',
    });

    this.scene.tweens.add({
      targets: text,
      x: text.x + Phaser.Math.Between(-shakeX, shakeX),
      duration: 85,
      yoyo: true,
      repeat: Math.max(4, Math.floor(CONFIG.DAMAGE_FLOAT_DURATION_MS / 120)),
      ease: 'Sine.InOut',
    });
  }

  private applyLayeredDamageToPlayer(rawDamage: number): number {
    let remainRaw = Math.max(CONFIG.ENEMY_BULLET_MIN_DAMAGE, rawDamage);
    let totalDealt = 0;
    const layerResists = getCurrentPlayerLayerResists();

    const applyLayer = (current: number, resist: number): { current: number; remainRaw: number; dealt: number } => {
      if (remainRaw <= 0 || current <= 0) {
        return { current, remainRaw, dealt: 0 };
      }
      const effectiveResist = Phaser.Math.Clamp(resist - Math.max(0, gameState.enemyResistDebuff), 0, 0.85);
      const effective = remainRaw * (1 - effectiveResist);
      if (effective <= current) {
        return { current: current - effective, remainRaw: 0, dealt: effective };
      }
      const overflowEffective = effective - current;
      const overflowRaw = overflowEffective / Math.max(0.01, 1 - effectiveResist);
      return { current: 0, remainRaw: overflowRaw, dealt: current };
    };

    const shield = applyLayer(gameState.playerStats.shield, layerResists.shield);
    gameState.playerStats.shield = shield.current;
    remainRaw = shield.remainRaw;
    totalDealt += shield.dealt;

    const armor = applyLayer(gameState.playerStats.armor, layerResists.armor);
    gameState.playerStats.armor = armor.current;
    remainRaw = armor.remainRaw;
    totalDealt += armor.dealt;

    const hull = applyLayer(gameState.playerStats.hp, layerResists.hull);
    gameState.playerStats.hp = hull.current;
    remainRaw = hull.remainRaw;
    totalDealt += hull.dealt;

    return Math.max(0, totalDealt);
  }

  private applyDestroyerDebuff(enemy: Enemy): void {
    const now = this.scene.time.now;
    const durationMs = 2200 + enemy.level * 120;
    this.destroyerDebuffExpiresAt = now + durationMs;

    const slow = Phaser.Math.Clamp(1 - (0.12 + enemy.level * 0.012), 0.55, 0.9);
    const resistBreak = Phaser.Math.Clamp(0.05 + enemy.level * 0.01, 0.05, 0.28);

    gameState.enemySpeedDebuffMultiplier = Math.min(gameState.enemySpeedDebuffMultiplier, slow);
    gameState.enemyResistDebuff = Math.max(gameState.enemyResistDebuff, resistBreak);

    const neutralize = Math.max(8, Math.round(enemy.level * 9 + enemy.stats.attack * 0.05));
    if (neutralize > 0) {
      gameState.playerStats.energy = Math.max(0, gameState.playerStats.energy - neutralize);
    }
  }

  private applyEnemySupportPulse(): void {
    const livingEnemies = this.enemies.getChildren().filter((obj) => (obj as Enemy).active && (obj as Enemy).isAlive()) as Enemy[];
    if (livingEnemies.length === 0) {
      return;
    }

    for (const healer of livingEnemies) {
      if (!healer.isSupportShip() || healer.stats.remoteRepairPower <= 0 || healer.stats.energy <= 0) {
        continue;
      }

      const energyCost = Math.max(2, healer.stats.remoteRepairPower * 0.06);
      if (healer.stats.energy < energyCost) {
        continue;
      }
      healer.stats.energy -= energyCost;

      for (const ally of livingEnemies) {
        if (ally === healer) {
          continue;
        }
        const dist = Phaser.Math.Distance.Between(healer.x, healer.y, ally.x, ally.y);
        if (dist > healer.stats.remoteRepairRange) {
          continue;
        }
        ally.repairShield(healer.stats.remoteRepairPower * 0.45);
        ally.repairArmor(healer.stats.remoteRepairPower * 0.32);
        ally.repairEnergy(healer.stats.remoteRepairPower * 0.38);
      }
    }
  }

  private canPlayerAct(): boolean {
    return gameState.switchState !== 'Switching' && !gameState.isWarping && this.player.isAlive();
  }
}


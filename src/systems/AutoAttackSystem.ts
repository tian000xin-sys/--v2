/**
 * 模块：src/systems/AutoAttackSystem.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { CONFIG } from '../data/config';
import { gameState, getDroneRuntimeBonuses, getEquippedDroneModules } from '../state/gameState';
import { CollisionSystem } from './CollisionSystem';
import { CombatSystem } from './CombatSystem';

export class AutoAttackSystem {
  constructor(
    private readonly player: Player,
    private readonly enemies: Phaser.Physics.Arcade.Group,
    private readonly combatSystem: CombatSystem,
  ) {}

  update(time: number): void {
    if (gameState.switchState === 'Switching') {
      return;
    }

    const livingEnemies = CollisionSystem.collectLivingEnemies(this.enemies);
    if (livingEnemies.length === 0) {
      gameState.playerTargetEnemyId = null;
      this.player.idleTurrets();
      this.player.idleAllDroneTurrets();
      return;
    }

    // 自动开火总开关（R键）关闭时：玩家与无人机不自动射击，但敌人仍会照常进攻。
    if (!gameState.playerAutoAttackEnabled || (gameState.autoAttackResumeAt > 0 && time < gameState.autoAttackResumeAt)) {
      gameState.playerTargetEnemyId = null;
      this.player.idleTurrets();
      this.player.idleAllDroneTurrets();
      for (const enemy of livingEnemies) {
        this.combatSystem.tryFireEnemy(enemy, time);
      }
      return;
    }
    gameState.autoAttackResumeAt = 0;

    const autoRange = this.combatSystem.getPlayerAutoAttackRange();
    const nearest = this.findNearestEnemyInRange(this.player.x, this.player.y, autoRange, livingEnemies);
    gameState.playerTargetEnemyId = nearest?.enemyId ?? null;

    if (nearest) {
      this.player.aimTurretsAt(nearest.x, nearest.y);
      this.combatSystem.tryFirePlayer(nearest, time);
    } else {
      this.player.idleTurrets();
    }

    for (const enemy of livingEnemies) {
      this.combatSystem.tryFireEnemy(enemy, time);
    }

    if (gameState.droneDeployed && this.player.droneSprites.length > 0) {
      const droneModules = getEquippedDroneModules();
      const droneBonuses = getDroneRuntimeBonuses();
      const droneDetectRange = CONFIG.DRONE_RANGE * CONFIG.DRONE_ATTACK_RANGE_MULTIPLIER + droneBonuses.controlRange * 0.4;
      for (let i = 0; i < this.player.droneSprites.length; i += 1) {
        const drone = this.player.droneSprites[i];
        if (!drone.active) {
          continue;
        }
        const module = droneModules[i];
        const role = module?.role ?? 'attack';
        if (role !== 'attack') {
          this.player.idleDroneTurret(i);
          continue;
        }
        const droneTarget = this.findNearestEnemyInRange(drone.x, drone.y, droneDetectRange, livingEnemies);
        if (droneTarget) {
          this.player.aimDroneTurretAt(i, droneTarget.x, droneTarget.y);
          const angle = this.sceneTimeAngle(time, i);
          this.player.setDroneDesiredPosition(
            i,
            droneTarget.x + Math.cos(angle) * 26,
            droneTarget.y + Math.sin(angle) * 26,
            CONFIG.DRONE_BASE_MOVE_SPEED * droneBonuses.moveSpeedMultiplier,
            droneBonuses.controlRange,
          );
          this.combatSystem.tryFireDrone(
            droneTarget,
            time,
            drone.x,
            drone.y,
            `drone-${i}`,
            module?.weaponType ?? 'bullet',
            module?.level ?? 1,
            i,
          );
        } else {
          const fallbackAngle = this.sceneTimeAngle(time, i);
          this.player.setDroneDesiredPosition(
            i,
            this.player.x + Math.cos(fallbackAngle) * (CONFIG.DRONE_OFFSET + 16),
            this.player.y + Math.sin(fallbackAngle) * (CONFIG.DRONE_OFFSET + 16),
            CONFIG.DRONE_BASE_MOVE_SPEED * 0.9 * droneBonuses.moveSpeedMultiplier,
            droneBonuses.controlRange,
          );
          this.player.idleDroneTurret(i);
        }
      }
    } else {
      this.player.idleAllDroneTurrets();
    }
  }

  private sceneTimeAngle(time: number, index: number): number {
    return time * 0.002 + index * 0.95;
  }
  private findNearestEnemyInRange(x: number, y: number, range: number, enemies: Enemy[]): Enemy | null {
    let nearest: Enemy | null = null;
    let nearestDist = Number.POSITIVE_INFINITY;

    for (const enemy of enemies) {
      const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
      if (dist <= range && dist < nearestDist) {
        nearest = enemy;
        nearestDist = dist;
      }
    }

    return nearest;
  }
}

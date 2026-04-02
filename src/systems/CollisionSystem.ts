/**
 * 模块：src/systems/CollisionSystem.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { CONFIG } from '../data/config';

export interface WarpObstacle {
  x: number;
  y: number;
  radius: number;
}

export class CollisionSystem {
  constructor(private readonly scene: Phaser.Scene) {}

  setupSpaceCollisions(
    player: Player,
    enemies: Phaser.Physics.Arcade.Group,
    staticObstacles: Phaser.GameObjects.GameObject[],
  ): void {
    for (const obstacle of staticObstacles) {
      this.scene.physics.add.collider(player, obstacle);
      this.scene.physics.add.collider(enemies, obstacle);
    }

    this.scene.physics.add.collider(player, enemies);
    if (CONFIG.SPACE_ENABLE_ENEMY_ENEMY_COLLIDER) {
      this.scene.physics.add.collider(enemies, enemies);
    }
  }

  setupStationCollisions(
    player: Player,
    stationObjects: Phaser.GameObjects.GameObject[],
  ): void {
    for (const object of stationObjects) {
      this.scene.physics.add.collider(player, object);
    }
  }

  static collectLivingEnemies(group: Phaser.Physics.Arcade.Group): Enemy[] {
    return group.getChildren().filter((enemy) => (enemy as Enemy).active) as Enemy[];
  }

  static isPointBlocked(
    x: number,
    y: number,
    obstacles: WarpObstacle[],
    actorRadius: number,
  ): boolean {
    for (const obstacle of obstacles) {
      const dist = Phaser.Math.Distance.Between(x, y, obstacle.x, obstacle.y);
      if (dist <= obstacle.radius + actorRadius + 4) {
        return true;
      }
    }
    return false;
  }
}

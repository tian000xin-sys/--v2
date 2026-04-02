/**
 * 模块：src/entities/Player.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG } from '../data/config';
import { DroneRole, gameState, getCurrentPlayerSpeed, getEquippedDroneModules, isPlayerMovementLocked } from '../state/gameState';
import { resolveTexture } from '../utils/placeholderTextures';
import { TurretRig } from './TurretRig';

export class Player extends Phaser.Physics.Arcade.Sprite {
  public readonly radius = CONFIG.PLAYER_RADIUS;
  public lastShotAt = 0;
  public readonly droneSprites: Phaser.GameObjects.Image[] = [];
  public readonly droneTurretRigs: TurretRig[] = [];

  private readonly thruster: Phaser.GameObjects.Image;
  private readonly turretRig: TurretRig;
  private readonly bastionOuterRing: Phaser.GameObjects.Arc;
  private readonly bastionInnerRing: Phaser.GameObjects.Arc;
  private readonly bastionIconBg: Phaser.GameObjects.Arc;
  private readonly bastionIconText: Phaser.GameObjects.Text;
  private readonly droneAimTargets: Array<Phaser.Math.Vector2 | null> = [];
  private turretAimTarget: Phaser.Math.Vector2 | null = null;
  private readonly onPostUpdate: () => void;
  private pointerMoveTarget: Phaser.Math.Vector2 | null = null;
  private bastionVisualActive = false;
  private bastionOuterTween?: Phaser.Tweens.Tween;
  private bastionInnerTween?: Phaser.Tweens.Tween;
  private bastionIconTween?: Phaser.Tweens.Tween;
  private readonly spriteForwardOffset = CONFIG.PLAYER_TEXTURE_FORWARD_OFFSET_RAD;
  private readonly visualRadius = CONFIG.PLAYER_SPRITE_TARGET_SIZE * 0.5;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, resolveTexture(scene, 'player_ship', 'ship_arrow_white'));

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(20);
    this.setCollideWorldBounds(true);

    this.thruster = scene.add.image(x, y, 'fx_tail_flame').setDepth(18).setVisible(false);
    this.turretRig = new TurretRig(scene, this, {
      textureKey: 'turret_basic',
      mountOffsets: [
        // 玩家飞船双炮：左右舷挂点（贴图正上方为船头时仍保持左右分布）
        { x: -18, y: 0 },
        { x: 18, y: 0 },
      ],
      tint: 0xe2e8f0,
      scale: 0.56,
      depth: 24,
    });
    this.bastionOuterRing = scene.add
      .circle(x, y, this.visualRadius + 6, 0x67e8f9, 0.04)
      .setStrokeStyle(2, 0x67e8f9, 0.9)
      .setDepth(19)
      .setVisible(false);
    this.bastionInnerRing = scene.add
      .circle(x, y, this.visualRadius + 2, 0xfacc15, 0.06)
      .setStrokeStyle(1, 0xfacc15, 0.95)
      .setDepth(19)
      .setVisible(false);
    this.bastionIconBg = scene.add
      .circle(x, y - this.visualRadius - 22, 9, 0x0f172a, 0.92)
      .setStrokeStyle(1, 0xfacc15, 1)
      .setDepth(28)
      .setVisible(false);
    this.bastionIconText = scene.add
      .text(x, y - this.visualRadius - 22, '堡', {
        fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
        fontSize: '12px',
        color: '#fde68a',
        stroke: '#020617',
        strokeThickness: 2,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(29)
      .setVisible(false);

    this.refreshBodySize();
    this.idleTurrets();
    this.onPostUpdate = () => this.syncAttachmentVisuals();
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.onPostUpdate);
  }

  refreshBodySize(): void {
    const sourceW = Math.max(1, this.frame.realWidth || this.width || CONFIG.PLAYER_SPRITE_TARGET_SIZE);
    const sourceH = Math.max(1, this.frame.realHeight || this.height || CONFIG.PLAYER_SPRITE_TARGET_SIZE);
    const sourceMax = Math.max(sourceW, sourceH);
    const scale = CONFIG.PLAYER_SPRITE_TARGET_SIZE / sourceMax;
    this.setScale(scale);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(this.radius);
    const offsetX = Math.max(0, Math.round((this.displayWidth - this.radius * 2) * 0.5));
    const offsetY = Math.max(0, Math.round((this.displayHeight - this.radius * 2) * 0.5));
    body.setOffset(offsetX, offsetY);
  }

  updateMovement(keys: { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key }): void {
    const body = this.body as Phaser.Physics.Arcade.Body;

    if (gameState.switchState === 'Switching' || gameState.isWarping || isPlayerMovementLocked()) {
      this.setVelocity(body.velocity.x * 0.8, body.velocity.y * 0.8);
      this.pointerMoveTarget = null;
      this.thruster.setVisible(false);
      this.idleTurrets();
      return;
    }

    let vx = 0;
    let vy = 0;

    if (keys.left.isDown) {
      vx -= 1;
    }
    if (keys.right.isDown) {
      vx += 1;
    }
    if (keys.up.isDown) {
      vy -= 1;
    }
    if (keys.down.isDown) {
      vy += 1;
    }

    const vec = new Phaser.Math.Vector2(vx, vy);
    if (vec.lengthSq() > 0) {
      const targetVelocity = vec.normalize().scale(getCurrentPlayerSpeed());
      const smooth = 0.22;
      body.velocity.x = Phaser.Math.Linear(body.velocity.x, targetVelocity.x, smooth);
      body.velocity.y = Phaser.Math.Linear(body.velocity.y, targetVelocity.y, smooth);

      this.rotation = Math.atan2(body.velocity.y, body.velocity.x) + this.spriteForwardOffset;
      this.updateThruster(true, body.velocity.length());
      this.idleTurrets();
      return;
    }

    const pointerTarget = this.pointerMoveTarget;
    if (pointerTarget) {
      const toTarget = new Phaser.Math.Vector2(pointerTarget.x - this.x, pointerTarget.y - this.y);
      const dist = toTarget.length();
      if (dist > 10) {
        const targetVelocity = toTarget.normalize().scale(getCurrentPlayerSpeed());
        const smooth = 0.24;
        body.velocity.x = Phaser.Math.Linear(body.velocity.x, targetVelocity.x, smooth);
        body.velocity.y = Phaser.Math.Linear(body.velocity.y, targetVelocity.y, smooth);
        this.rotation = Math.atan2(targetVelocity.y, targetVelocity.x) + this.spriteForwardOffset;
        this.updateThruster(true, body.velocity.length());
        this.idleTurrets();
        return;
      }
      this.pointerMoveTarget = null;
    }

    body.velocity.x = Phaser.Math.Linear(body.velocity.x, 0, 0.24);
    body.velocity.y = Phaser.Math.Linear(body.velocity.y, 0, 0.24);
    const moving = body.velocity.lengthSq() > 20;
    this.updateThruster(moving, body.velocity.length());
    this.idleTurrets();
  }

  setWarping(active: boolean): void {
    gameState.isWarping = active;
    if (active) {
      this.pointerMoveTarget = null;
    }
    this.setAlpha(active ? 0.35 : 1);
    const body = this.body as Phaser.Physics.Arcade.Body;
    if (active) {
      this.setVelocity(0, 0);
      body.enable = false;
      body.checkCollision.none = true;
    } else {
      body.enable = true;
      body.checkCollision.none = false;
      body.moves = true;
      body.reset(this.x, this.y);
    }
    this.thruster.setVisible(!active && body.velocity.lengthSq() > 0);
    this.idleTurrets();
  }

  setPointerMoveTarget(x: number, y: number): void {
    this.pointerMoveTarget = new Phaser.Math.Vector2(x, y);
  }

  clearPointerMoveTarget(stopImmediately = false): void {
    const hadPointerMoveTarget = this.pointerMoveTarget !== null;
    this.pointerMoveTarget = null;
    if (!stopImmediately || !hadPointerMoveTarget) {
      return;
    }
    const body = this.body as Phaser.Physics.Arcade.Body | undefined;
    if (!body) {
      return;
    }
    body.setVelocity(0, 0);
    this.updateThruster(false, 0);
  }

  aimTurretsAt(targetX: number, targetY: number): void {
    this.turretAimTarget = new Phaser.Math.Vector2(targetX, targetY);
    this.turretRig.update(targetX, targetY);
  }

  idleTurrets(): void {
    this.turretAimTarget = null;
    this.turretRig.update();
  }

  getTurretMuzzles(muzzleLength = 12): Phaser.Math.Vector2[] {
    return this.turretRig.getMuzzleWorldPoints(muzzleLength);
  }

  toggleDrone(scene: Phaser.Scene): boolean {
    if (!gameState.droneDeployed) {
      const modules = getEquippedDroneModules();
      if (modules.length <= 0) {
        return false;
      }

      this.rebuildDrones(scene, modules);
      gameState.droneDeployed = this.droneSprites.length > 0;
      return gameState.droneDeployed;
    }

    this.clearDrones();
    gameState.droneDeployed = false;
    return false;
  }

  updateDrone(time: number): void {
    if (!gameState.droneDeployed) {
      return;
    }

    const modules = getEquippedDroneModules();
    if (modules.length <= 0) {
      this.clearDrones();
      gameState.droneDeployed = false;
      return;
    }

    if (this.droneSprites.length !== modules.length) {
      this.rebuildDrones(this.scene, modules);
    }

    const deltaSec = Math.max(0.001, this.scene.game.loop.delta / 1000);
    for (let i = 0; i < this.droneSprites.length; i += 1) {
      const sprite = this.droneSprites[i];
      if (!sprite.active) {
        continue;
      }
      const desired = sprite.getData('desiredPos') as Phaser.Math.Vector2 | undefined;
      const controlRange = Number(sprite.getData('controlRange')) || CONFIG.DRONE_OPERATION_RANGE_BASE;
      const moveSpeed = Number(sprite.getData('moveSpeed')) || CONFIG.DRONE_BASE_MOVE_SPEED;
      const holdDistance = Number(sprite.getData('holdDistance')) || 0;

      if (desired) {
        const toDesired = new Phaser.Math.Vector2(desired.x - sprite.x, desired.y - sprite.y);
        const dist = toDesired.length();
        if (dist > Math.max(2, holdDistance)) {
          const step = Math.min(dist, moveSpeed * deltaSec);
          toDesired.normalize().scale(step);
          sprite.setPosition(sprite.x + toDesired.x, sprite.y + toDesired.y);
          sprite.setRotation(Math.atan2(toDesired.y, toDesired.x) + Math.PI / 2);
        } else if (dist <= holdDistance + 1) {
          sprite.setData('arrivedAtDesired', true);
          if (holdDistance <= 0) {
            sprite.setData('desiredPos', undefined);
          }
        }
      } else {
        const angle = time * 0.0028 + (Math.PI * 2 * i) / this.droneSprites.length;
        const radius = CONFIG.DRONE_OFFSET + i * 4;
        sprite.setPosition(this.x + Math.cos(angle) * radius, this.y + Math.sin(angle) * radius);
        sprite.setRotation(angle + Math.PI / 2);
      }

      const toPlayer = new Phaser.Math.Vector2(sprite.x - this.x, sprite.y - this.y);
      const distToPlayer = toPlayer.length();
      if (distToPlayer > controlRange) {
        const clampedX = this.x + (toPlayer.x / distToPlayer) * controlRange;
        const clampedY = this.y + (toPlayer.y / distToPlayer) * controlRange;
        const pull = new Phaser.Math.Vector2(clampedX - sprite.x, clampedY - sprite.y);
        const pullLen = pull.length();
        if (pullLen > 0.01) {
          const correctionSpeed = moveSpeed * 1.6;
          const correctionStep = Math.min(pullLen, correctionSpeed * deltaSec);
          pull.normalize().scale(correctionStep);
          sprite.setPosition(sprite.x + pull.x, sprite.y + pull.y);
          if (Math.abs(pull.x) > 0.01 || Math.abs(pull.y) > 0.01) {
            sprite.setRotation(Math.atan2(pull.y, pull.x) + Math.PI / 2);
          }
        }
      }

      const rig = this.droneTurretRigs[i];
      if (!rig) {
        continue;
      }
      const aim = this.droneAimTargets[i];
      if (aim) {
        rig.update(aim.x, aim.y);
      } else {
        rig.update();
      }
    }
  }

  isAlive(): boolean {
    return gameState.playerStats.hp > 0;
  }

  respawnAtStation(): void {
    gameState.playerStats.hp = gameState.playerStats.maxHp;
    gameState.playerStats.armor = gameState.playerStats.maxArmor;
    gameState.playerStats.shield = gameState.playerStats.maxShield;
    gameState.playerStats.energy = gameState.playerStats.maxEnergy;
    this.setPosition(CONFIG.STATION_CENTER_X, CONFIG.STATION_CENTER_Y);
    this.setVelocity(0, 0);
    this.thruster.setVisible(false);
    this.pointerMoveTarget = null;
    this.clearDrones();
    gameState.droneDeployed = false;
    this.idleTurrets();
  }

  forceClearDrones(): void {
    this.clearDrones();
    gameState.droneDeployed = false;
  }

  aimDroneTurretAt(index: number, targetX: number, targetY: number): void {
    this.droneAimTargets[index] = new Phaser.Math.Vector2(targetX, targetY);
    this.droneTurretRigs[index]?.update(targetX, targetY);
  }

  idleDroneTurret(index: number): void {
    this.droneAimTargets[index] = null;
    this.droneTurretRigs[index]?.update();
  }

  idleAllDroneTurrets(): void {
    for (let i = 0; i < this.droneAimTargets.length; i += 1) {
      this.droneAimTargets[i] = null;
    }
    for (const rig of this.droneTurretRigs) {
      rig.update();
    }
  }

  getDroneTurretMuzzles(index: number, muzzleLength = 8): Phaser.Math.Vector2[] {
    return this.droneTurretRigs[index]?.getMuzzleWorldPoints(muzzleLength) ?? [];
  }

  setDroneDesiredPosition(index: number, x: number, y: number, moveSpeed: number, controlRange: number): void {
    const sprite = this.droneSprites[index];
    if (!sprite || !sprite.active) {
      return;
    }
    sprite.setData('desiredPos', new Phaser.Math.Vector2(x, y));
    sprite.setData('moveSpeed', Math.max(40, moveSpeed));
    sprite.setData('controlRange', Math.max(60, controlRange));
    sprite.setData('arrivedAtDesired', false);
  }

  clearDroneDesiredPosition(index: number): void {
    const sprite = this.droneSprites[index];
    if (!sprite || !sprite.active) {
      return;
    }
    sprite.setData('desiredPos', undefined);
    sprite.setData('holdDistance', 0);
    sprite.setData('arrivedAtDesired', false);
  }

  setDroneHoldDistance(index: number, distance: number): void {
    const sprite = this.droneSprites[index];
    if (!sprite || !sprite.active) {
      return;
    }
    sprite.setData('holdDistance', Math.max(0, distance));
  }

  hasDroneArrived(index: number): boolean {
    const sprite = this.droneSprites[index];
    if (!sprite || !sprite.active) {
      return false;
    }
    return Boolean(sprite.getData('arrivedAtDesired'));
  }

  getDroneRole(index: number): DroneRole | null {
    const sprite = this.droneSprites[index];
    if (!sprite || !sprite.active) {
      return null;
    }
    return (sprite.getData('droneRole') as DroneRole | undefined) ?? 'attack';
  }

  private rebuildDrones(scene: Phaser.Scene, modules: Array<{ level: number; weaponType: 'bullet' | 'laser' | 'rail' | 'missile' | 'chain'; role: DroneRole }>): void {
    this.clearDrones();
    for (let i = 0; i < modules.length; i += 1) {
      const mod = modules[i];
      const sprite = scene.add.image(this.x + CONFIG.DRONE_OFFSET, this.y, 'circle_drone');
      sprite.setDepth(19);
      const tint =
        mod.role === 'pickup'
          ? 0xfacc15
          : mod.role === 'mining'
            ? 0x8b5a2b
            : mod.role === 'repair'
              ? 0x22d3ee
              : mod.weaponType === 'laser'
                ? 0xfda4af
                : mod.weaponType === 'rail'
                  ? 0x93c5fd
                  : mod.weaponType === 'missile'
                    ? 0xfca5a5
                    : mod.weaponType === 'chain'
                      ? 0xa78bfa
                      : 0x67e8f9;
      sprite.setTint(tint);
      sprite.setScale(Phaser.Math.Clamp(0.9 + mod.level * 0.03, 0.9, 1.2));
      sprite.setData('droneRole', mod.role);
      this.droneSprites.push(sprite);
      const turretRig = new TurretRig(scene, sprite as unknown as Phaser.GameObjects.Image & { active: boolean; depth?: number }, {
        textureKey: 'turret_basic',
        mountOffsets: [{ x: 0, y: 0 }],
        tint,
        scale: 0.34,
        depth: 22,
      });
      turretRig.update();
      this.droneTurretRigs.push(turretRig);
      this.droneAimTargets.push(null);
    }
  }

  private clearDrones(): void {
    for (const rig of this.droneTurretRigs) {
      rig.destroy();
    }
    this.droneTurretRigs.length = 0;
    this.droneAimTargets.length = 0;
    for (const sprite of this.droneSprites) {
      sprite.destroy();
    }
    this.droneSprites.length = 0;
  }

  private syncAttachmentVisuals(): void {
    if (!this.active) {
      return;
    }

    if (this.turretAimTarget) {
      this.turretRig.update(this.turretAimTarget.x, this.turretAimTarget.y);
    } else {
      this.turretRig.update();
    }

    for (let i = 0; i < this.droneTurretRigs.length; i += 1) {
      const rig = this.droneTurretRigs[i];
      const aim = this.droneAimTargets[i];
      if (aim) {
        rig.update(aim.x, aim.y);
      } else {
        rig.update();
      }
    }

    this.updateBastionVisuals();
  }

  private updateBastionVisuals(): void {
    const active = isPlayerMovementLocked() && !gameState.isWarping;
    this.setBastionVisualState(active);
    if (!active) {
      return;
    }

    const iconY = this.y - this.visualRadius - 22;
    this.bastionOuterRing.setPosition(this.x, this.y);
    this.bastionInnerRing.setPosition(this.x, this.y);
    this.bastionIconBg.setPosition(this.x, iconY);
    this.bastionIconText.setPosition(this.x, iconY);
  }

  private setBastionVisualState(active: boolean): void {
    if (this.bastionVisualActive === active) {
      return;
    }
    this.bastionVisualActive = active;

    if (!active) {
      this.stopBastionTweens();
      this.bastionOuterRing.setVisible(false).setScale(1).setAlpha(1);
      this.bastionInnerRing.setVisible(false).setScale(1).setAlpha(1);
      this.bastionIconBg.setVisible(false).setAlpha(1);
      this.bastionIconText.setVisible(false).setAlpha(1);
      return;
    }

    this.bastionOuterRing.setVisible(true).setScale(1).setAlpha(1);
    this.bastionInnerRing.setVisible(true).setScale(1).setAlpha(1);
    this.bastionIconBg.setVisible(true).setAlpha(1);
    this.bastionIconText.setVisible(true).setAlpha(1);

    this.stopBastionTweens();
    this.bastionOuterTween = this.scene.tweens.add({
      targets: this.bastionOuterRing,
      scaleX: 1.18,
      scaleY: 1.18,
      alpha: 0.35,
      duration: 680,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
    this.bastionInnerTween = this.scene.tweens.add({
      targets: this.bastionInnerRing,
      scaleX: 1.1,
      scaleY: 1.1,
      alpha: 0.42,
      duration: 520,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
    this.bastionIconTween = this.scene.tweens.add({
      targets: [this.bastionIconBg, this.bastionIconText],
      y: '-=2',
      duration: 460,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
  }

  private stopBastionTweens(): void {
    this.bastionOuterTween?.remove();
    this.bastionInnerTween?.remove();
    this.bastionIconTween?.remove();
    this.bastionOuterTween = undefined;
    this.bastionInnerTween = undefined;
    this.bastionIconTween = undefined;
  }

  private updateThruster(active: boolean, speed: number): void {
    if (!active) {
      this.thruster.setVisible(false);
      return;
    }

    const headingAngle = this.rotation - this.spriteForwardOffset;
    const thrustOffset = Math.max(this.radius + 8, this.visualRadius + 4);
    const backX = this.x - Math.cos(headingAngle) * thrustOffset;
    const backY = this.y - Math.sin(headingAngle) * thrustOffset;

    this.thruster.setVisible(true);
    this.thruster.setPosition(backX, backY);
    this.thruster.setRotation(headingAngle);

    const stretch = Phaser.Math.Clamp(0.8 + speed / 360, 0.9, 1.6);
    this.thruster.setScale(stretch, 1);
    this.thruster.setAlpha(0.86);
  }

  override destroy(fromScene?: boolean): void {
    const scene = this.scene;
    if (scene?.events) {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.onPostUpdate);
    }
    this.stopBastionTweens();
    this.bastionOuterRing.destroy();
    this.bastionInnerRing.destroy();
    this.bastionIconBg.destroy();
    this.bastionIconText.destroy();
    this.clearDrones();
    this.turretRig.destroy();
    super.destroy(fromScene);
  }
}

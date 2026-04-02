/**
 * 模块：src/entities/NPC.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG } from '../data/config';
import { resolveTexture } from '../utils/placeholderTextures';
import { TurretRig } from './TurretRig';

export type NPCType = '友好NPC' | '维修点' | '仓库' | '市场' | '制造车间' | '出站通道';

export interface NPCLayerStats {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  shield: number;
  maxShield: number;
  shieldResist: number;
  armorResist: number;
  hullResist: number;
}

interface NPCOptions {
  mobile?: boolean;
  roamRadius?: number;
  roamSpeed?: number;
}

export class NPC extends Phaser.Physics.Arcade.Sprite {
  public readonly npcType: NPCType;
  public readonly actionLabel: string;
  public readonly stats: NPCLayerStats;

  private readonly turretRig: TurretRig;
  private readonly mobile: boolean;
  private readonly homeX: number;
  private readonly homeY: number;
  private readonly roamRadius: number;
  private readonly roamSpeed: number;
  private readonly wanderTarget = new Phaser.Math.Vector2();
  private readonly maneuverSeed = Math.random() * Math.PI * 2;
  private readonly spriteForwardOffset = CONFIG.PLAYER_TEXTURE_FORWARD_OFFSET_RAD;
  private wanderTimer = 0;
  private orbitClockwise = Math.random() < 0.5;
  private orbitSwitchTimer = Phaser.Math.Between(1200, 2200);
  private dialogPaused = false;

  constructor(scene: Phaser.Scene, x: number, y: number, npcType: NPCType, actionLabel: string, options?: NPCOptions) {
    const useNpcColor = npcType === '友好NPC';
    super(scene, x, y, resolveTexture(scene, useNpcColor ? 'npc_friendly' : 'station_service', useNpcColor ? 'circle_npc' : 'circle_station'));

    this.npcType = npcType;
    this.actionLabel = actionLabel;
    this.stats = this.createDefaultLayerStats(npcType);
    this.mobile = useNpcColor && Boolean(options?.mobile);
    this.homeX = x;
    this.homeY = y;
    this.roamRadius = Math.max(80, options?.roamRadius ?? 260);
    this.roamSpeed = Math.max(50, options?.roamSpeed ?? 120);
    this.wanderTarget.set(x, y);

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(15);
    const spriteSize = useNpcColor ? CONFIG.NPC_FRIENDLY_SPRITE_SIZE : CONFIG.NPC_SERVICE_SPRITE_SIZE;
    this.setDisplaySize(spriteSize, spriteSize);
    this.setRotation(this.spriteForwardOffset);

    const body = this.body as Phaser.Physics.Arcade.Body;
    const collisionRadius = useNpcColor ? 12 : 11;
    body.setCircle(collisionRadius);
    const offset = Math.max(0, Math.round((spriteSize - collisionRadius * 2) * 0.5));
    body.setOffset(offset, offset);
    body.setAllowGravity(false);
    body.pushable = false;
    if (this.mobile) {
      body.setImmovable(false);
      body.moves = true;
      this.setImmovable(false);
      this.setCollideWorldBounds(true);
    } else {
      body.setImmovable(true);
      body.moves = false;
      this.setImmovable(true);
    }

    this.setInteractive({ cursor: 'pointer' });

    const mountScale = spriteSize / (useNpcColor ? 24 : 22);
    this.turretRig = new TurretRig(scene, this, {
      textureKey: 'turret_basic',
      mountOffsets: useNpcColor
        ? [{ x: 4 * mountScale, y: 0 }]
        : [
            { x: 2 * mountScale, y: -5 * mountScale },
            { x: 2 * mountScale, y: 5 * mountScale },
          ],
      tint: useNpcColor ? 0x67e8f9 : 0xcbd5e1,
      scale: useNpcColor ? 0.62 : 0.56,
      depth: 19,
    });
    this.idleTurret();
  }

  updateAmbientAI(player: Phaser.GameObjects.Sprite, deltaMs: number, nearbyThreat?: Phaser.GameObjects.Sprite | null): void {
    if (!this.mobile || !this.active) {
      return;
    }

    const body = this.body as Phaser.Physics.Arcade.Body | undefined;
    if (!body || !body.enable) {
      return;
    }
    if (this.dialogPaused) {
      body.setVelocity(0, 0);
      this.idleTurret();
      return;
    }

    this.orbitSwitchTimer -= deltaMs;
    if (this.orbitSwitchTimer <= 0) {
      this.orbitClockwise = Math.random() < 0.5;
      this.orbitSwitchTimer = Phaser.Math.Between(1200, 2200);
    }

    const distToPlayer = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    const distToHome = Phaser.Math.Distance.Between(this.x, this.y, this.homeX, this.homeY);
    const desired = new Phaser.Math.Vector2(0, 0);

    if (distToPlayer < 340) {
      const toPlayer = new Phaser.Math.Vector2(player.x - this.x, player.y - this.y);
      if (toPlayer.lengthSq() > 0.001) {
        toPlayer.normalize();
      }

      const tangent = this.orbitClockwise ? new Phaser.Math.Vector2(-toPlayer.y, toPlayer.x) : new Phaser.Math.Vector2(toPlayer.y, -toPlayer.x);
      if (distToPlayer > 210) {
        desired.add(toPlayer.scale(this.roamSpeed * 0.72));
      } else if (distToPlayer < 130) {
        desired.add(toPlayer.scale(-this.roamSpeed * 0.4));
      }

      const weave = 0.3 + 0.12 * Math.sin(this.scene.time.now * 0.002 + this.maneuverSeed);
      desired.add(tangent.scale(this.roamSpeed * weave));
    } else {
      this.wanderTimer -= deltaMs;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = Phaser.Math.Between(1100, 2600);
        this.wanderTarget.set(
          this.homeX + Phaser.Math.Between(-this.roamRadius, this.roamRadius),
          this.homeY + Phaser.Math.Between(-this.roamRadius, this.roamRadius),
        );
      }

      if (distToHome > this.roamRadius * 1.15) {
        desired.set(this.homeX - this.x, this.homeY - this.y).normalize().scale(this.roamSpeed * 0.9);
      } else {
        const toWander = new Phaser.Math.Vector2(this.wanderTarget.x - this.x, this.wanderTarget.y - this.y);
        if (toWander.lengthSq() > 20 * 20) {
          desired.copy(toWander.normalize().scale(this.roamSpeed * 0.62));
        }
      }
    }

    const deltaSec = Math.max(0, deltaMs) / 1000;
    const smooth = Phaser.Math.Clamp(0.11 + deltaSec * 2.6, 0.11, 0.28);
    body.velocity.x = Phaser.Math.Linear(body.velocity.x, desired.x, smooth);
    body.velocity.y = Phaser.Math.Linear(body.velocity.y, desired.y, smooth);

    if (body.velocity.lengthSq() > 9) {
      this.rotation = Math.atan2(body.velocity.y, body.velocity.x) + this.spriteForwardOffset;
    }

    if (nearbyThreat?.active) {
      this.aimTurretAt(nearbyThreat.x, nearbyThreat.y);
      return;
    }
    if (distToPlayer < 380) {
      this.aimTurretAt(player.x, player.y);
      return;
    }
    if (body.velocity.lengthSq() > 20) {
      this.aimTurretAt(this.x + body.velocity.x * 1.5, this.y + body.velocity.y * 1.5);
      return;
    }
    this.idleTurret();
  }

  aimTurretAt(targetX: number, targetY: number): void {
    this.turretRig.update(targetX, targetY);
  }

  idleTurret(): void {
    this.turretRig.update();
  }

  getTurretMuzzles(muzzleLength = 10): Phaser.Math.Vector2[] {
    return this.turretRig.getMuzzleWorldPoints(muzzleLength);
  }

  setDialogPaused(paused: boolean): void {
    this.dialogPaused = paused;
    const body = this.body as Phaser.Physics.Arcade.Body | undefined;
    if (body) {
      body.setVelocity(0, 0);
    }
    if (paused) {
      this.idleTurret();
    }
  }

  private createDefaultLayerStats(npcType: NPCType): NPCLayerStats {
    const base =
      npcType === '友好NPC'
        ? { hp: 380, armor: 620, shield: 620 }
        : npcType === '出站通道'
          ? { hp: 900, armor: 1200, shield: 1200 }
          : { hp: 520, armor: 820, shield: 820 };

    return {
      hp: base.hp,
      maxHp: base.hp,
      armor: base.armor,
      maxArmor: base.armor,
      shield: base.shield,
      maxShield: base.shield,
      shieldResist: 0,
      armorResist: 0,
      hullResist: 0,
    };
  }

  override destroy(fromScene?: boolean): void {
    this.turretRig.destroy();
    super.destroy(fromScene);
  }
}

/**
 * 模块：src/entities/Enemy.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, UNIT } from '../data/config';
import { resolveTexture } from '../utils/placeholderTextures';
import { TurretRig, TurretMountOffset } from './TurretRig';

export type EnemyKind =
  | 'normal'
  | 'fast_chaser'
  | 'fortress'
  | 'turret'
  | 'spaceport'
  | 'frigate'
  | 'destroyer'
  | 'cruiser'
  | 'battlecruiser'
  | 'titan';
export type EnemyHullClass = 'frigate' | 'destroyer' | 'cruiser' | 'battlecruiser' | 'titan' | 'fortress' | 'turret' | 'spaceport';
export type EnemyTankType = 'shield' | 'armor';

export interface EnemyStats {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  shield: number;
  maxShield: number;
  attack: number;
  attackSpeed: number;
  shieldResist: number;
  armorResist: number;
  hullResist: number;
  energy: number;
  maxEnergy: number;
  energyRegen: number;
  remoteRepairPower: number;
  remoteRepairRange: number;
}

export interface EnemySlotLayout {
  highSlots: number;
  midSlots: number;
  lowSlots: number;
}

interface HullProfile {
  hpMul: number;
  armorMul: number;
  shieldMul: number;
  attackMul: number;
  moveSpeed: number;
  attackRate: number;
  rangeBonus: number;
  detectionRange: number;
  leashRadius: number;
  size: number;
  slotLayout: EnemySlotLayout;
  remoteRepairPower: number;
  remoteRepairRange: number;
  turretOffsets: TurretMountOffset[];
}

const STACKING_RESIST_CAP = 0.85;

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  public readonly enemyId: string;
  public readonly level: number;
  public readonly kind: EnemyKind;
  public readonly hullClass: EnemyHullClass;
  public readonly tankType: EnemyTankType;
  public readonly moveSpeed: number;
  public readonly detectionRange: number;
  public attackRange: number;
  public readonly slotLayout: EnemySlotLayout;
  public stats: EnemyStats;
  public lastShotAt = 0;
  public wanderTimer = 0;
  public wanderDirection = new Phaser.Math.Vector2(1, 0);
  private aggro = false;
  private strafeClockwise = Math.random() < 0.5;
  private strafeSwitchAt = 0;
  private readonly maneuverSeed = Math.random() * Math.PI * 2;
  private readonly spriteForwardOffset = CONFIG.PLAYER_TEXTURE_FORWARD_OFFSET_RAD;
  private readonly homeX: number;
  private readonly homeY: number;
  private readonly leashRadius: number;
  private readonly returnSpeed: number;
  private readonly turretRig: TurretRig;
  private forceChasePlayer = false;

  constructor(scene: Phaser.Scene, x: number, y: number, level: number, kind: EnemyKind = 'normal', tankType?: EnemyTankType) {
    const hullClass: EnemyHullClass =
      kind === 'normal'
        ? 'cruiser'
        : kind === 'fast_chaser'
          ? 'frigate'
          : kind;
    const profile = Enemy.getHullProfile(hullClass);
    const selectedTank = tankType ?? (Math.random() < 0.5 ? 'shield' : 'armor');
    const texture =
      hullClass === 'fortress'
        ? resolveTexture(scene, 'hostile_station', 'circle_hostile_station')
        : hullClass === 'turret'
          ? resolveTexture(scene, 'enemy_turret', 'turret_hostile')
          : hullClass === 'spaceport'
            ? resolveTexture(scene, 'enemy_spaceport', 'circle_spaceport')
            : resolveTexture(scene, `enemy_lv${level}`, `circle_enemy_lv${Math.max(1, Math.min(6, level))}`);

    super(scene, x, y, texture);

    this.enemyId = Phaser.Utils.String.UUID();
    this.level = level;
    this.kind = kind;
    this.hullClass = hullClass;
    this.tankType = selectedTank;
    this.slotLayout = profile.slotLayout;
    this.attackRange =
      hullClass === 'fortress'
        ? CONFIG.HOSTILE_STATION_ATTACK_RANGE
        : Math.max(3 * UNIT, CONFIG.ENEMY_ATTACK_RANGE + profile.rangeBonus);
    this.moveSpeed = profile.moveSpeed;
    this.detectionRange = hullClass === 'fortress' ? CONFIG.HOSTILE_STATION_DETECTION_RANGE : profile.detectionRange;
    this.homeX = x;
    this.homeY = y;
    this.leashRadius = Enemy.isImmobileHull(hullClass) ? 0 : profile.leashRadius;
    this.returnSpeed = Enemy.isImmobileHull(hullClass) ? 0 : Math.max(80, profile.moveSpeed * 0.82);

    const levelScale = 0.85 + level * 0.4;
    const hullHp = CONFIG.PLAYER_BASE_HP * profile.hpMul * levelScale;
    const hullArmor = CONFIG.PLAYER_BASE_ARMOR * profile.armorMul * levelScale;
    const hullShield = CONFIG.PLAYER_BASE_SHIELD * profile.shieldMul * levelScale;
    const hp = hullHp;
    const armor = selectedTank === 'armor' ? hullArmor * 1.35 : hullArmor * 0.82;
    const shield = selectedTank === 'shield' ? hullShield * 1.35 : hullShield * 0.82;

    this.stats = {
      hp,
      maxHp: hp,
      armor,
      maxArmor: armor,
      shield,
      maxShield: shield,
      attack: Math.max(8, CONFIG.PLAYER_BASE_ATTACK * 18 * levelScale * profile.attackMul),
      attackSpeed: Phaser.Math.Clamp(profile.attackRate + level * 0.01, 0.06, CONFIG.ENEMY_MAX_ATTACK_RATE_PER_SEC),
      shieldResist: Phaser.Math.Clamp(selectedTank === 'shield' ? 0.12 + level * 0.02 : 0.04 + level * 0.012, 0, STACKING_RESIST_CAP),
      armorResist: Phaser.Math.Clamp(selectedTank === 'armor' ? 0.12 + level * 0.02 : 0.04 + level * 0.012, 0, STACKING_RESIST_CAP),
      hullResist: Phaser.Math.Clamp(0.02 + level * 0.01, 0, STACKING_RESIST_CAP),
      energy: 120 + level * 60,
      maxEnergy: 120 + level * 60,
      energyRegen: 3 + level * 0.9,
      remoteRepairPower: profile.remoteRepairPower * (1 + level * 0.12),
      remoteRepairRange: profile.remoteRepairRange,
    };

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setDepth(12);
    const renderSize = Enemy.getRenderSize(hullClass, profile.size);
    this.setDisplaySize(renderSize, renderSize);
    this.setRotation(this.spriteForwardOffset);
    const body = this.body as Phaser.Physics.Arcade.Body;
    const radius = hullClass === 'fortress' ? CONFIG.HOSTILE_STATION_RADIUS : Math.max(11, Math.round(profile.size * 0.44));
    body.setCircle(radius);
    const offset = Math.max(0, Math.round((renderSize - radius * 2) * 0.5));
    body.setOffset(offset, offset);
    if (Enemy.isImmobileHull(hullClass)) {
      body.setImmovable(true);
      body.pushable = false;
      body.moves = false;
      this.setImmovable(true);
    }
    this.setCollideWorldBounds(true);

    const mountScale = renderSize / Math.max(1, profile.size);
    const turretTint =
      hullClass === 'fortress' || hullClass === 'spaceport' || hullClass === 'turret'
        ? 0xfca5a5
        : 0xd1d5db;
    this.turretRig = new TurretRig(scene, this, {
      textureKey: hullClass === 'turret' ? 'turret_hostile' : 'turret_basic',
      mountOffsets: profile.turretOffsets.map((offsetDef) => ({
        x: offsetDef.x * mountScale,
        y: offsetDef.y * mountScale,
      })),
      tint: turretTint,
      scale:
        hullClass === 'fortress'
          ? 1.15
          : hullClass === 'spaceport'
            ? 1.05
            : hullClass === 'titan'
              ? 0.95
              : 0.78,
      depth: 18,
    });
    this.idleTurrets();
  }

  isAggroed(): boolean {
    return this.aggro;
  }

  markAggro(): void {
    this.aggro = true;
    this.wanderTimer = 0;
  }

  setForceChasePlayer(active: boolean): void {
    this.forceChasePlayer = active;
    if (active) {
      this.aggro = true;
      this.wanderTimer = 0;
    }
  }

  isSupportShip(): boolean {
    return this.hullClass === 'battlecruiser' || this.hullClass === 'fortress' || this.hullClass === 'spaceport';
  }

  updateAI(player: Phaser.GameObjects.Sprite, delta: number): void {
    if (!this.active || this.stats.hp <= 0) {
      this.setVelocity(0, 0);
      return;
    }

    this.regenerateShieldAndEnergy(delta);

    if (Enemy.isImmobileHull(this.hullClass)) {
      const distToPlayer = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
      this.aggro = distToPlayer <= this.detectionRange;
      this.setVelocity(0, 0);
      if (this.aggro) {
        this.aimTurretsAt(player.x, player.y);
      } else {
        this.idleTurrets();
      }
      return;
    }

    const dist = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    const homeDist = Phaser.Math.Distance.Between(this.x, this.y, this.homeX, this.homeY);
    if (this.forceChasePlayer) {
      this.aggro = true;
      this.updateCombatMove(player, dist, delta, homeDist);
      this.aimTurretsAt(player.x, player.y);
      return;
    }

    if (dist <= this.detectionRange && homeDist <= this.leashRadius + 160) {
      this.aggro = true;
    }
    if (this.aggro && (dist > this.attackRange * 1.85 || homeDist > this.leashRadius * 1.3)) {
      this.aggro = false;
    }

    if (this.aggro) {
      this.updateCombatMove(player, dist, delta, homeDist);
      this.aimTurretsAt(player.x, player.y);
      return;
    }

    if (homeDist > this.leashRadius) {
      const back = new Phaser.Math.Vector2(this.homeX - this.x, this.homeY - this.y).normalize().scale(this.returnSpeed);
      this.setVelocity(back.x, back.y);
      this.rotation = back.angle() + this.spriteForwardOffset;
      this.idleTurrets();
      return;
    }

    this.wanderTimer -= delta;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = Phaser.Math.Between(900, 2300);
      const targetX = this.homeX + Phaser.Math.Between(-this.leashRadius * 0.72, this.leashRadius * 0.72);
      const targetY = this.homeY + Phaser.Math.Between(-this.leashRadius * 0.72, this.leashRadius * 0.72);
      this.wanderDirection = new Phaser.Math.Vector2(targetX - this.x, targetY - this.y);
      if (this.wanderDirection.lengthSq() < 0.01) {
        this.wanderDirection.set(1, 0);
      }
      this.wanderDirection.normalize();
    }

    const wanderScale = this.hullClass === 'frigate' ? 0.52 : this.hullClass === 'destroyer' ? 0.42 : 0.34;
    const wanderSpeed = this.moveSpeed * wanderScale;
    this.setVelocity(this.wanderDirection.x * wanderSpeed, this.wanderDirection.y * wanderSpeed);
    this.rotation = this.wanderDirection.angle() + this.spriteForwardOffset;
    this.idleTurrets();
  }

  aimTurretsAt(targetX: number, targetY: number): void {
    this.turretRig.update(targetX, targetY);
  }

  idleTurrets(): void {
    this.turretRig.update();
  }

  getTurretMuzzles(muzzleLength = 12): Phaser.Math.Vector2[] {
    return this.turretRig.getMuzzleWorldPoints(muzzleLength);
  }

  private regenerateShieldAndEnergy(deltaMs: number): void {
    const deltaSec = Math.max(0, deltaMs) / 1000;
    if (this.stats.energy < this.stats.maxEnergy) {
      this.stats.energy = Math.min(this.stats.maxEnergy, this.stats.energy + this.stats.energyRegen * deltaSec);
    }
    if (this.stats.shield < this.stats.maxShield) {
      const shieldGain = this.stats.maxShield * 0.0035 * deltaSec;
      this.stats.shield = Math.min(this.stats.maxShield, this.stats.shield + shieldGain);
    }
  }

  private updateCombatMove(player: Phaser.GameObjects.Sprite, dist: number, delta: number, homeDist: number): void {
    const toPlayerDir = new Phaser.Math.Vector2(player.x - this.x, player.y - this.y);
    if (toPlayerDir.lengthSq() < 0.001) {
      this.setVelocity(0, 0);
      return;
    }
    toPlayerDir.normalize();

    this.strafeSwitchAt -= delta;
    if (this.strafeSwitchAt <= 0) {
      this.strafeClockwise = Math.random() < 0.5;
      this.strafeSwitchAt = Phaser.Math.Between(650, 1550);
    }

    const strafeDir =
      this.strafeClockwise
        ? new Phaser.Math.Vector2(-toPlayerDir.y, toPlayerDir.x)
        : new Phaser.Math.Vector2(toPlayerDir.y, -toPlayerDir.x);
    const tolerance = this.hullClass === 'frigate' ? 12 : this.hullClass === 'titan' ? 32 : 22;

    let velocity = new Phaser.Math.Vector2(0, 0);
    if (this.hullClass === 'frigate') {
      if (dist > this.attackRange + tolerance) {
        velocity = toPlayerDir.clone().scale(this.moveSpeed * 0.8);
      } else if (dist < this.attackRange * 0.62) {
        velocity = toPlayerDir.clone().scale(-this.moveSpeed * 0.28);
      } else {
        velocity = strafeDir.clone().scale(this.moveSpeed * 0.58);
      }
    } else if (this.hullClass === 'destroyer') {
      if (dist > this.attackRange * 1.1) {
        velocity = toPlayerDir.clone().scale(this.moveSpeed * 0.62);
      } else {
        velocity = strafeDir.clone().scale(this.moveSpeed * 0.44);
      }
    } else if (this.hullClass === 'battlecruiser') {
      if (dist < this.attackRange * 0.75) {
        velocity = toPlayerDir.clone().scale(-this.moveSpeed * 0.5);
      } else if (dist > this.attackRange * 1.05) {
        velocity = toPlayerDir.clone().scale(this.moveSpeed * 0.46);
      } else {
        velocity = strafeDir.clone().scale(this.moveSpeed * 0.24);
      }
    } else if (this.hullClass === 'titan') {
      if (dist > this.attackRange * 0.95) {
        velocity = toPlayerDir.clone().scale(this.moveSpeed * 0.5);
      } else {
        velocity = strafeDir.clone().scale(this.moveSpeed * 0.14);
      }
    } else {
      if (dist > this.attackRange + tolerance) {
        velocity = toPlayerDir.clone().scale(this.moveSpeed * 0.42);
      } else if (dist < this.attackRange - tolerance) {
        velocity = toPlayerDir.clone().scale(-this.moveSpeed * 0.3);
      } else {
        velocity = strafeDir.clone().scale(this.moveSpeed * 0.34);
      }
    }

    if (homeDist > this.leashRadius * 1.25 && dist > this.attackRange) {
      const backHome = new Phaser.Math.Vector2(this.homeX - this.x, this.homeY - this.y);
      if (backHome.lengthSq() > 0.001) {
        backHome.normalize().scale(this.returnSpeed * 0.4);
        velocity.add(backHome);
      }
    }

    const rhythm = 0.96 + 0.05 * Math.sin(this.scene.time.now * 0.0022 + this.maneuverSeed);
    velocity.scale(rhythm);
    if (!Enemy.isImmobileHull(this.hullClass) && velocity.lengthSq() > 1) {
      const pulse = 0.03 + 0.02 * Math.sin(this.scene.time.now * 0.003 + this.maneuverSeed * 1.7);
      velocity.add(strafeDir.clone().scale(this.moveSpeed * pulse));
    }

    const maxSpeed = this.hullClass === 'frigate' ? this.moveSpeed * 1.02 : this.moveSpeed * 0.96;
    if (velocity.lengthSq() > maxSpeed * maxSpeed) {
      velocity.setLength(maxSpeed);
    }

    this.setVelocity(velocity.x, velocity.y);
    if (velocity.lengthSq() > 1) {
      this.rotation = velocity.angle() + this.spriteForwardOffset;
    }
  }

  private applyLayerDamage(current: number, resist: number, remainRaw: number): { current: number; remainRaw: number; dealt: number } {
    if (remainRaw <= 0 || current <= 0) {
      return { current, remainRaw, dealt: 0 };
    }

    const clampedResist = Phaser.Math.Clamp(resist, 0, STACKING_RESIST_CAP);
    const effectiveDamage = remainRaw * (1 - clampedResist);
    if (effectiveDamage <= current) {
      return {
        current: current - effectiveDamage,
        remainRaw: 0,
        dealt: effectiveDamage,
      };
    }

    const overflowEffective = effectiveDamage - current;
    const overflowRaw = overflowEffective / Math.max(0.01, 1 - clampedResist);
    return {
      current: 0,
      remainRaw: overflowRaw,
      dealt: current,
    };
  }

  takeDamage(rawDamage: number): number {
    const incomingRaw = Math.max(1, rawDamage);
    let remainRaw = incomingRaw;
    let totalDealt = 0;

    const shieldStep = this.applyLayerDamage(this.stats.shield, this.stats.shieldResist, remainRaw);
    this.stats.shield = shieldStep.current;
    remainRaw = shieldStep.remainRaw;
    totalDealt += shieldStep.dealt;

    const armorStep = this.applyLayerDamage(this.stats.armor, this.stats.armorResist, remainRaw);
    this.stats.armor = armorStep.current;
    remainRaw = armorStep.remainRaw;
    totalDealt += armorStep.dealt;

    const hullStep = this.applyLayerDamage(this.stats.hp, this.stats.hullResist, remainRaw);
    this.stats.hp = hullStep.current;
    remainRaw = hullStep.remainRaw;
    totalDealt += hullStep.dealt;

    if (this.stats.hp <= 0) {
      this.stats.hp = 0;
      this.setVelocity(0, 0);
      this.disableBody(true, true);
      this.turretRig.setVisible(false);
    }

    return Math.max(0, totalDealt);
  }

  repairShield(amount: number): void {
    if (amount <= 0) {
      return;
    }
    this.stats.shield = Math.min(this.stats.maxShield, this.stats.shield + amount);
  }

  repairArmor(amount: number): void {
    if (amount <= 0) {
      return;
    }
    this.stats.armor = Math.min(this.stats.maxArmor, this.stats.armor + amount);
  }

  repairEnergy(amount: number): void {
    if (amount <= 0) {
      return;
    }
    this.stats.energy = Math.min(this.stats.maxEnergy, this.stats.energy + amount);
  }

  isAlive(): boolean {
    return this.stats.hp > 0;
  }

  override destroy(fromScene?: boolean): void {
    this.turretRig.destroy();
    super.destroy(fromScene);
  }

  private static isImmobileHull(hullClass: EnemyHullClass): boolean {
    return hullClass === 'fortress' || hullClass === 'turret' || hullClass === 'spaceport';
  }

  private static getRenderSize(hullClass: EnemyHullClass, logicalSize: number): number {
    if (hullClass === 'fortress') {
      return logicalSize;
    }
    const scaled = (CONFIG.ENEMY_RENDER_BASE_SIZE * logicalSize) / Math.max(1, CONFIG.ENEMY_RENDER_BASE_LOGICAL_SIZE);
    return Math.max(CONFIG.ENEMY_RENDER_MIN_SIZE, Math.round(scaled));
  }

  private static getHullProfile(hullClass: EnemyHullClass): HullProfile {
    if (hullClass === 'fortress') {
      return {
        hpMul: 6.8,
        armorMul: 6.8,
        shieldMul: 6.8,
        attackMul: 4.6,
        moveSpeed: 0,
        attackRate: 0.12,
        rangeBonus: 3 * UNIT,
        detectionRange: CONFIG.HOSTILE_STATION_DETECTION_RANGE,
        leashRadius: 0,
        size: CONFIG.HOSTILE_STATION_RADIUS * 2,
        slotLayout: { highSlots: 10, midSlots: 10, lowSlots: 10 },
        remoteRepairPower: 130,
        remoteRepairRange: 8 * UNIT,
        turretOffsets: [
          { x: 20, y: -24 },
          { x: 20, y: 24 },
          { x: -10, y: -28 },
          { x: -10, y: 28 },
        ],
      };
    }
    if (hullClass === 'spaceport') {
      return {
        hpMul: 3.9,
        armorMul: 3.8,
        shieldMul: 3.8,
        attackMul: 2.1,
        moveSpeed: 0,
        attackRate: 0.18,
        rangeBonus: 2.2 * UNIT,
        detectionRange: 22 * UNIT,
        leashRadius: 0,
        size: 48,
        slotLayout: { highSlots: 6, midSlots: 6, lowSlots: 6 },
        remoteRepairPower: 36,
        remoteRepairRange: 7 * UNIT,
        turretOffsets: [
          { x: 14, y: -16 },
          { x: 14, y: 16 },
          { x: -10, y: 0 },
        ],
      };
    }
    if (hullClass === 'turret') {
      return {
        hpMul: 1.86,
        armorMul: 1.72,
        shieldMul: 1.72,
        attackMul: 1.76,
        moveSpeed: 0,
        attackRate: 0.2,
        rangeBonus: 1.6 * UNIT,
        detectionRange: 16 * UNIT,
        leashRadius: 0,
        size: 34,
        slotLayout: { highSlots: 4, midSlots: 3, lowSlots: 3 },
        remoteRepairPower: 0,
        remoteRepairRange: 0,
        turretOffsets: [
          { x: 10, y: -8 },
          { x: 10, y: 8 },
        ],
      };
    }
    if (hullClass === 'frigate') {
      return {
        hpMul: 0.56,
        armorMul: 0.55,
        shieldMul: 0.62,
        attackMul: 0.95,
        moveSpeed: 246,
        attackRate: 0.24,
        rangeBonus: -16,
        detectionRange: 560,
        leashRadius: 480,
        size: 22,
        slotLayout: { highSlots: 3, midSlots: 3, lowSlots: 2 },
        remoteRepairPower: 0,
        remoteRepairRange: 0,
        turretOffsets: [{ x: 7, y: 0 }],
      };
    }
    if (hullClass === 'destroyer') {
      return {
        hpMul: 0.84,
        armorMul: 0.92,
        shieldMul: 0.92,
        attackMul: 0.86,
        moveSpeed: 188,
        attackRate: 0.22,
        rangeBonus: 12,
        detectionRange: 540,
        leashRadius: 430,
        size: 26,
        slotLayout: { highSlots: 4, midSlots: 5, lowSlots: 3 },
        remoteRepairPower: 0,
        remoteRepairRange: 0,
        // 非建筑敌人统一缩减为单炮台，降低场景实体与渲染压力。
        turretOffsets: [{ x: 7, y: 0 }],
      };
    }
    if (hullClass === 'battlecruiser') {
      return {
        hpMul: 1.72,
        armorMul: 1.6,
        shieldMul: 1.6,
        attackMul: 1.06,
        moveSpeed: 132,
        attackRate: 0.18,
        rangeBonus: 28,
        detectionRange: 560,
        leashRadius: 380,
        size: 34,
        slotLayout: { highSlots: 7, midSlots: 6, lowSlots: 5 },
        remoteRepairPower: 42,
        remoteRepairRange: 6 * UNIT,
        turretOffsets: [{ x: 9, y: 0 }],
      };
    }
    if (hullClass === 'titan') {
      return {
        hpMul: 4.3,
        armorMul: 4.1,
        shieldMul: 4.1,
        attackMul: 3.15,
        moveSpeed: 82,
        attackRate: 0.14,
        rangeBonus: 52,
        detectionRange: 620,
        leashRadius: 420,
        size: 52,
        slotLayout: { highSlots: 10, midSlots: 8, lowSlots: 8 },
        remoteRepairPower: 0,
        remoteRepairRange: 0,
        turretOffsets: [{ x: 14, y: 0 }],
      };
    }
    return {
      hpMul: 1.28,
      armorMul: 1.2,
      shieldMul: 1.2,
      attackMul: 1.36,
      moveSpeed: 146,
      attackRate: 0.21,
      rangeBonus: 20,
      detectionRange: 500,
      leashRadius: 360,
      size: 30,
      slotLayout: { highSlots: 5, midSlots: 4, lowSlots: 4 },
      remoteRepairPower: 0,
      remoteRepairRange: 0,
      turretOffsets: [{ x: 8, y: 0 }],
    };
  }
}

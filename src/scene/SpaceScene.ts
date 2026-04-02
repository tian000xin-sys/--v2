/**
 * 模块：src/scene/SpaceScene.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, SCENE_KEYS, WORMHOLE_TIER_CONFIG } from '../data/config';
import { Enemy, EnemyKind, EnemyTankType } from '../entities/Enemy';
import { createRandomCatalogEquipment } from '../data/equipmentCatalog';
import { createManufacturingBlueprintItem, pickRandomBlueprintKey, pickRandomBlueprintTier } from '../data/manufacturing';
import { NPC } from '../entities/NPC';
import { Player } from '../entities/Player';
import {
  createDefaultGameState,
  FixedSlotType,
  gameState,
  getDroneRuntimeBonuses,
  getEquippedDroneModules,
  getCurrentPlayerSpeed,
  getEquippedMiningLaserLevel,
  hasDroneModuleEquipped,
  InventoryItem,
  normalizeInventoryItem,
  regeneratePlayerEnergy,
  replaceGameState,
  updateConsumableEffects,
  updateActiveModules,
} from '../state/gameState';
import { AutoAttackSystem } from '../systems/AutoAttackSystem';
import { CollisionSystem, WarpObstacle } from '../systems/CollisionSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { InteractionSystem } from '../systems/InteractionSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { HUD, NpcDialogueOption } from '../ui/HUD';
import { ensurePlaceholderTextures, resolveTexture } from '../utils/placeholderTextures';
import { beginSceneSwitch, markSceneReady } from '../utils/sceneSwitch';

type PickupType = '宝箱' | '矿石' | '装备' | '道具';
type SpaceEnemyKind = Exclude<EnemyKind, 'normal' | 'fast_chaser'>;

interface WorldTag {
  label: Phaser.GameObjects.Text;
  layers?: Array<{
    bg: Phaser.GameObjects.Rectangle;
    fill: Phaser.GameObjects.Rectangle;
    color: number;
    yOffset: number;
  }>;
  barWidth: number;
  yOffset: number;
}

interface LayerRatios {
  shield: number;
  armor: number;
  hp: number;
}

interface MiningTask {
  targetOre: Phaser.Physics.Arcade.Image;
  finishAt: number;
  oreLevel: number;
  laserLevel: number;
}

interface OrbitTask {
  centerX: number;
  centerY: number;
  radius: number;
  angle: number;
  clockwise: boolean;
}

interface OreBeltState {
  id: string;
  centerX: number;
  centerY: number;
  nextRespawnAt: number;
}

export class SpaceScene extends Phaser.Scene {
  private static readonly SPACE_ENEMY_HARD_CAP = CONFIG.SPACE_ENEMY_HARD_CAP;
  private static readonly INITIAL_CHEST_COUNT = 2;

  private player!: Player;
  private enemies!: Phaser.Physics.Arcade.Group;
  private pickups!: Phaser.Physics.Arcade.Group;
  private stationEntity!: Phaser.Physics.Arcade.Image;
  private wormholeEntity!: Phaser.Physics.Arcade.Image;
  private friendlyNpcs: NPC[] = [];

  private hud!: HUD;
  private collisionSystem!: CollisionSystem;
  private combatSystem!: CombatSystem;
  private autoAttackSystem!: AutoAttackSystem;
  private interactionSystem!: InteractionSystem;
  private saveSystem!: SaveSystem;

  private moveKeys!: { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key };

  private playerTag!: WorldTag;
  private stationTag!: WorldTag;
  private wormholeTag!: WorldTag;
  private warpBanner!: Phaser.GameObjects.Text;
  private miningTask: MiningTask | null = null;
  private nextOreSpawnAt = 0;
  private nextEnemyReinforceAt = 0;
  private nextHostileStructureRefreshAt = 0;
  private impactOverlay!: Phaser.GameObjects.Rectangle;
  private lastEnemyImpactAt = 0;
  private attackRangeGfx!: Phaser.GameObjects.Graphics;
  private attackRangeDashPhase = 0;
  private orbitTask: OrbitTask | null = null;
  private onFKeyDown?: () => void;
  private onEscKeyDown?: () => void;
  private onRKeyDown?: () => void;
  private readonly spaceportSummonCooldowns = new Map<string, number>();
  private readonly droneActionCooldowns = new Map<string, number>();
  private readonly oreBelts: OreBeltState[] = [];
  private nextPickupCleanupAt = 0;
  private farEnemyTickAccumMs = 0;

  constructor() {
    super(SCENE_KEYS.SPACE);
  }

  create(): void {
    ensurePlaceholderTextures(this);
    gameState.currentScene = SCENE_KEYS.SPACE;
    gameState.isWarping = false;
    gameState.enemySpeedDebuffMultiplier = 1;
    gameState.enemyResistDebuff = 0;

    this.physics.world.setBounds(0, 0, CONFIG.SPACE_WIDTH, CONFIG.SPACE_HEIGHT);
    this.cameras.main.setBounds(0, 0, CONFIG.SPACE_WIDTH, CONFIG.SPACE_HEIGHT);

    this.createSpaceBackground();

    this.player = new Player(this, gameState.playerSpacePosition.x, gameState.playerSpacePosition.y);

    this.stationEntity = this.physics.add.staticImage(
      gameState.stationPositionInSpace.x,
      gameState.stationPositionInSpace.y,
      resolveTexture(this, 'station', 'circle_station'),
    );
    this.stationEntity.setDisplaySize(CONFIG.STATION_ENTITY_RADIUS * 2, CONFIG.STATION_ENTITY_RADIUS * 2);
    const stationBody = this.stationEntity.body as Phaser.Physics.Arcade.StaticBody;
    if (stationBody) {
      stationBody.setCircle(CONFIG.STATION_ENTITY_RADIUS);
      stationBody.updateFromGameObject();
    }
    this.stationEntity.setDepth(7);
    this.stationEntity.setData('layerStats', {
      hp: 3200,
      maxHp: 3200,
      armor: 4800,
      maxArmor: 4800,
      shield: 5200,
      maxShield: 5200,
      shieldResist: 0,
      armorResist: 0,
      hullResist: 0,
    });

    this.wormholeEntity = this.physics.add.staticImage(
      gameState.wormholeNode.x,
      gameState.wormholeNode.y,
      resolveTexture(this, 'wormhole', 'ring_wormhole'),
    );
    this.wormholeEntity.setDisplaySize(CONFIG.WORMHOLE_RADIUS * 2, CONFIG.WORMHOLE_RADIUS * 2);
    const wormholeBody = this.wormholeEntity.body as Phaser.Physics.Arcade.StaticBody;
    if (wormholeBody) {
      wormholeBody.setCircle(CONFIG.WORMHOLE_RADIUS);
      wormholeBody.updateFromGameObject();
    }
    this.wormholeEntity.setDepth(8);
    this.syncWormholeEntityFromState();

    this.enemies = this.physics.add.group();
    this.pickups = this.physics.add.group({ immovable: true, allowGravity: false });

    this.spawnEnemies();
    this.spawnHostileStations();
    this.spawnFriendlyNpcs();
    this.spawnInitialPickups();
    this.spawnOreBelts();
    this.spawnAnomalyStructures();

    this.hud = new HUD(this);
    this.hud.setZoomCompensation(this.cameras.main.zoom);
    this.interactionSystem = new InteractionSystem(this, this.hud);
    this.collisionSystem = new CollisionSystem(this);

    this.combatSystem = new CombatSystem({
      scene: this,
      player: this.player,
      enemies: this.enemies,
      onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
      onEnemyDamaged: (enemy, _damage, killed) => this.triggerEnemyImpactFeedback(enemy, killed),
      onPlayerDeath: () => this.onPlayerDeath(),
      onPlayerDamaged: () => this.hud.triggerDamageFlash(),
      notify: (text) => this.hud.showTip(text),
    });

    this.autoAttackSystem = new AutoAttackSystem(this.player, this.enemies, this.combatSystem);

    const staticObstacles = [this.stationEntity, ...(gameState.wormholeNode.active ? [this.wormholeEntity] : []), ...this.pickups.getChildren(), ...this.friendlyNpcs];
    this.collisionSystem.setupSpaceCollisions(this.player, this.enemies, staticObstacles);

    this.saveSystem = new SaveSystem(this, this.hud, () => ({
      ...gameState,
      currentScene: SCENE_KEYS.SPACE,
      playerSpacePosition: { x: this.player.x, y: this.player.y },
      playerStationPosition: { ...gameState.playerStationPosition },
    }));
    this.saveSystem.start();

    this.moveKeys = this.input.keyboard!.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key };

    this.onFKeyDown = () => {
      if (!gameState.droneDeployed && !hasDroneModuleEquipped()) {
        this.hud.showTip('未安装无人机装备（需装入无人机槽）');
        return;
      }
      const deployed = this.player.toggleDrone(this);
      this.hud.showTip(deployed ? '无人机已发射（F收回）' : '无人机已收回');
    };
    this.onEscKeyDown = () => {
      if (this.hud.handleEscape()) {
        return;
      }
      this.openSettingsMenu();
    };
    this.onRKeyDown = () => {
      gameState.playerAutoAttackEnabled = !gameState.playerAutoAttackEnabled;
      gameState.playerTargetEnemyId = null;
      gameState.autoAttackResumeAt = 0;
      this.player.idleTurrets();
      this.player.idleAllDroneTurrets();
      this.hud.showTip(`自动开火：${gameState.playerAutoAttackEnabled ? '开启' : '关闭'}（R切换）`);
    };
    this.input.keyboard?.on('keydown-F', this.onFKeyDown);
    this.input.keyboard?.on('keydown-ESC', this.onEscKeyDown);
    this.input.keyboard?.on('keydown-R', this.onRKeyDown);
    this.input.on('wheel', this.handleWheelZoom, this);

    this.interactionSystem.onRightClick((pointer) => this.handleRightClick(pointer));

    this.createEntityTags();
    this.createImpactOverlay();
    this.createWarpBanner();
    this.createAttackRangeIndicator();
    this.consumePendingWormholeSettlement();
    this.nextOreSpawnAt = this.time.now + CONFIG.ORE_RESPAWN_INTERVAL_MS;
    this.nextEnemyReinforceAt = this.time.now + CONFIG.ENEMY_REINFORCE_INTERVAL_MS;
    this.nextHostileStructureRefreshAt = this.time.now + CONFIG.HOSTILE_STRUCTURE_RESPAWN_INTERVAL_MS;
    this.nextPickupCleanupAt = this.time.now + 2500;
    this.scale.on('resize', this.handleViewportResize, this);

    this.cameras.main.startFollow(this.player, true, 0.16, 0.16);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.onFKeyDown) {
        this.input.keyboard?.off('keydown-F', this.onFKeyDown);
        this.onFKeyDown = undefined;
      }
      if (this.onEscKeyDown) {
        this.input.keyboard?.off('keydown-ESC', this.onEscKeyDown);
        this.onEscKeyDown = undefined;
      }
      if (this.onRKeyDown) {
        this.input.keyboard?.off('keydown-R', this.onRKeyDown);
        this.onRKeyDown = undefined;
      }
      this.interactionSystem.destroy();
      this.destroyAllTags();
      this.hud.destroy();
      this.saveSystem.stop();
      this.player?.forceClearDrones();
      this.combatSystem?.destroy();
      this.cancelMining();
      this.orbitTask = null;
      this.spaceportSummonCooldowns.clear();
      this.droneActionCooldowns.clear();
      this.oreBelts.length = 0;
      this.scale.off('resize', this.handleViewportResize, this);
      this.input.off('wheel', this.handleWheelZoom, this);
    });

    markSceneReady(this);
  }

  update(time: number, delta: number): void {
    if (gameState.droneDeployed && !hasDroneModuleEquipped()) {
      this.player.toggleDrone(this);
      this.hud.showTip('无人机装备已卸下，自动收回无人机');
    }

    updateConsumableEffects(Date.now());
    if (this.processPendingFiberWormhole()) {
      return;
    }

    this.updateOrbitMovement(delta);
    this.updateMouseHoldMoveTarget();
    this.player.updateMovement(this.moveKeys);

    this.player.updateDrone(time);

    const livingEnemies = CollisionSystem.collectLivingEnemies(this.enemies);
    this.farEnemyTickAccumMs += delta;
    const shouldTickFarEnemies = this.farEnemyTickAccumMs >= CONFIG.SPACE_FAR_ENEMY_TICK_MS;
    if (shouldTickFarEnemies) {
      this.farEnemyTickAccumMs = 0;
    }
    for (const enemy of livingEnemies) {
      const distToPlayer = Phaser.Math.Distance.Between(enemy.x, enemy.y, this.player.x, this.player.y);
      const isNearPlayer = distToPlayer <= CONFIG.SPACE_NEAR_SIMULATION_RADIUS;
      if (isNearPlayer || enemy.isAggroed() || shouldTickFarEnemies) {
        enemy.updateAI(this.player, delta);
      } else {
        enemy.setVelocity(0, 0);
        enemy.idleTurrets();
      }
    }
    this.updateFriendlyNpcAmbientAI(livingEnemies, delta);
    this.updateSpaceportSummons(time);
    this.ensureHostileStructures(time);

    this.autoAttackSystem.update(time);
    this.updateDroneUtilityAI(time, delta);
    this.combatSystem.update();
    regeneratePlayerEnergy(delta);
    updateActiveModules(delta);

    this.updateMiningTask(time);
    this.ensureEnemyPopulation(time);
    this.ensureOrePopulation(time);
    this.updateOreBelts(time);
    this.cleanupExpiredPickups(time);
    this.handleAutoPickup();
    this.updateEntityTags();
    this.updateAttackRangeIndicator(delta);

    gameState.playerSpacePosition.x = this.player.x;
    gameState.playerSpacePosition.y = this.player.y;
    this.hud.setZoomCompensation(this.cameras.main.zoom);

    this.hud.update({
      sceneTitle: '太空',
      playerX: this.player.x,
      playerY: this.player.y,
      worldWidth: CONFIG.SPACE_WIDTH,
      worldHeight: CONFIG.SPACE_HEIGHT,
      enemies: livingEnemies,
      singularityLockInfo: this.combatSystem.getSingularityLockInfo(),
      friendlies: this.friendlyNpcs.filter((npc) => npc.active).map((npc) => ({ x: npc.x, y: npc.y })),
      station: gameState.stationPositionInSpace,
      wormhole: gameState.wormholeNode.active
        ? {
            x: gameState.wormholeNode.x,
            y: gameState.wormholeNode.y,
            color: WORMHOLE_TIER_CONFIG[gameState.wormholeNode.tier]?.color ?? 0xaa33ff,
          }
        : undefined,
    });
  }

  private updateMouseHoldMoveTarget(): void {
    const pointer = this.input.activePointer;
    if (!pointer || !pointer.leftButtonDown()) {
      if (!this.orbitTask) {
        this.player.clearPointerMoveTarget(true);
      }
      return;
    }

    if (this.hud.isPointInUi(pointer.x, pointer.y)) {
      this.player.clearPointerMoveTarget(true);
      return;
    }

    this.player.setPointerMoveTarget(pointer.worldX, pointer.worldY);
  }

  private isManualMoveInputActive(): boolean {
    return (
      this.moveKeys.left.isDown ||
      this.moveKeys.right.isDown ||
      this.moveKeys.up.isDown ||
      this.moveKeys.down.isDown
    );
  }

  private startOrbit(centerX: number, centerY: number): void {
    if (gameState.switchState === 'Switching' || gameState.isWarping) {
      return;
    }
    const radius = Math.max(40, this.combatSystem.getPlayerAutoAttackRange());
    this.orbitTask = {
      centerX,
      centerY,
      radius,
      angle: Phaser.Math.Angle.Between(centerX, centerY, this.player.x, this.player.y),
      clockwise: Math.random() < 0.5,
    };
    gameState.playerTargetEnemyId = null;
    this.hud.showTip('已开始环绕，手动移动可取消');
  }

  private stopOrbit(showTip = false): void {
    if (!this.orbitTask) {
      return;
    }
    this.orbitTask = null;
    if (showTip) {
      this.hud.showTip('已取消环绕');
    }
  }

  private updateOrbitMovement(delta: number): void {
    const orbit = this.orbitTask;
    if (!orbit) {
      return;
    }

    if (gameState.switchState === 'Switching' || gameState.isWarping) {
      this.stopOrbit(false);
      return;
    }

    if (this.isManualMoveInputActive()) {
      this.stopOrbit(true);
      return;
    }

    orbit.radius = Math.max(40, this.combatSystem.getPlayerAutoAttackRange());
    const angularSpeed = Phaser.Math.Clamp(getCurrentPlayerSpeed() / Math.max(1, orbit.radius), 0.45, 2.6);
    const direction = orbit.clockwise ? 1 : -1;
    orbit.angle += direction * angularSpeed * (Math.max(0, delta) / 1000);

    const nextX = Phaser.Math.Clamp(orbit.centerX + Math.cos(orbit.angle) * orbit.radius, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_WIDTH - CONFIG.PLAYER_RADIUS);
    const nextY = Phaser.Math.Clamp(orbit.centerY + Math.sin(orbit.angle) * orbit.radius, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_HEIGHT - CONFIG.PLAYER_RADIUS);
    this.player.setPointerMoveTarget(nextX, nextY);
  }

  private createSpaceBackground(): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x050816, 1);
    bg.fillRect(0, 0, CONFIG.SPACE_WIDTH, CONFIG.SPACE_HEIGHT);

    for (let i = 0; i < 1200; i += 1) {
      const x = Phaser.Math.Between(0, CONFIG.SPACE_WIDTH);
      const y = Phaser.Math.Between(0, CONFIG.SPACE_HEIGHT);
      const size = Phaser.Math.Between(1, 2);
      bg.fillStyle(0xffffff, Phaser.Math.FloatBetween(0.2, 0.9));
      bg.fillCircle(x, y, size);
    }
  }

  private spawnEnemies(): void {
    const combatKinds: SpaceEnemyKind[] = ['frigate', 'destroyer', 'cruiser', 'battlecruiser', 'titan'];
    const tankTypes: EnemyTankType[] = ['shield', 'armor'];

    for (let level = 1; level <= 6; level += 1) {
      for (const tankType of tankTypes) {
        for (const kind of combatKinds) {
          const pos = this.findEnemySpawnPoint(620, 620);
          this.createEnemy(pos.x, pos.y, level, kind, this.getEnemyDisplayName(kind), undefined, tankType);
        }
      }
    }

    const seeded = combatKinds.length * tankTypes.length * 6;
    const extra = Math.max(0, CONFIG.SPACE_ENEMY_BASE_COUNT + CONFIG.SPACE_ENEMY_CHASER_COUNT - seeded);
    for (let i = 0; i < extra; i += 1) {
      const pos = this.findEnemySpawnPoint(620, 620);
      const kind = this.pickRandomCombatEnemyKind();
      this.createEnemy(
        pos.x,
        pos.y,
        Phaser.Math.Between(1, 6),
        kind,
        this.getEnemyDisplayName(kind),
        undefined,
        this.pickRandomEnemyTankType(),
      );
    }
  }

  private spawnFriendlyNpcs(): void {
    const positions = [
      { x: CONFIG.SPACE_STATION_X - 520, y: CONFIG.SPACE_STATION_Y + 460, label: '友好NPC-物流' },
      { x: CONFIG.SPACE_STATION_X + 760, y: CONFIG.SPACE_STATION_Y - 620, label: '友好NPC-情报' },
      { x: CONFIG.SPACE_STATION_X - 980, y: CONFIG.SPACE_STATION_Y - 740, label: '友好NPC-修理' },
      { x: CONFIG.SPACE_STATION_X + 1180, y: CONFIG.SPACE_STATION_Y + 520, label: '友好NPC-补给' },
      { x: CONFIG.SPACE_STATION_X - 1480, y: CONFIG.SPACE_STATION_Y + 120, label: '友好NPC-导航' },
      { x: CONFIG.SPACE_STATION_X + 340, y: CONFIG.SPACE_STATION_Y + 1380, label: '友好NPC-后勤' },
    ];

    const npcCount = Phaser.Math.Clamp(
      Phaser.Math.Between(CONFIG.SPACE_FRIENDLY_NPC_MIN_COUNT, CONFIG.SPACE_FRIENDLY_NPC_MAX_COUNT),
      1,
      positions.length,
    );
    const selected = Phaser.Utils.Array.Shuffle([...positions]).slice(0, npcCount);

    this.friendlyNpcs = selected.map((entry) => {
      const npc = new NPC(this, entry.x, entry.y, '友好NPC', entry.label, {
        mobile: true,
        roamRadius: Phaser.Math.Between(210, 360),
        roamSpeed: Phaser.Math.Between(90, 150),
      });
      npc.setData('tag', this.createTag(entry.label, 74, 30, false));
      return npc;
    });
  }

  private spawnHostileStations(): void {
    const count = Phaser.Math.Between(CONFIG.HOSTILE_STATION_MIN_COUNT, CONFIG.HOSTILE_STATION_MAX_COUNT);
    for (let i = 0; i < count; i += 1) {
      let sx = Phaser.Math.Between(1800, CONFIG.SPACE_WIDTH - 1800);
      let sy = Phaser.Math.Between(1800, CONFIG.SPACE_HEIGHT - 1800);
      for (let attempt = 0; attempt < 32; attempt += 1) {
        const tx = Phaser.Math.Between(1200, CONFIG.SPACE_WIDTH - 1200);
        const ty = Phaser.Math.Between(1200, CONFIG.SPACE_HEIGHT - 1200);
        const distToMainStation = Phaser.Math.Distance.Between(tx, ty, this.stationEntity.x, this.stationEntity.y);
        const distToPlayer = Phaser.Math.Distance.Between(tx, ty, this.player.x, this.player.y);
        if (distToMainStation > 1500 && distToPlayer > 1200) {
          sx = tx;
          sy = ty;
          break;
        }
      }

      const level = Phaser.Math.Between(5, 6);
      const station = this.createEnemy(sx, sy, level, 'fortress', '敌对空间站');
      station.setData('isHostileStation', true);
      this.spawnHostileStationGuards(station, level);
    }
  }

  private spawnHostileStationGuards(station: Enemy, stationLevel: number): void {
    const guardCount = Phaser.Math.Between(CONFIG.HOSTILE_STATION_GUARD_MIN, CONFIG.HOSTILE_STATION_GUARD_MAX);
    for (let i = 0; i < guardCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(CONFIG.HOSTILE_STATION_RADIUS + 120, CONFIG.HOSTILE_STATION_RADIUS + 360);
      const gx = Phaser.Math.Clamp(station.x + Math.cos(angle) * radius, 60, CONFIG.SPACE_WIDTH - 60);
      const gy = Phaser.Math.Clamp(station.y + Math.sin(angle) * radius, 60, CONFIG.SPACE_HEIGHT - 60);
      const guardLevel = Phaser.Math.Clamp(stationLevel + Phaser.Math.Between(-1, 1), 3, 6);
      const kind = this.pickRandomCombatEnemyKind();
      this.createEnemy(gx, gy, guardLevel, kind, `敌方护卫-${this.getEnemyDisplayName(kind)}`, undefined, this.pickRandomEnemyTankType());
    }
  }

  private spawnAnomalyStructures(): void {
    const turretCount = Phaser.Math.Between(CONFIG.HOSTILE_TURRET_MIN_COUNT, CONFIG.HOSTILE_TURRET_MAX_COUNT);
    const spaceportCount = Phaser.Math.Between(CONFIG.HOSTILE_SPACEPORT_MIN_COUNT, CONFIG.HOSTILE_SPACEPORT_MAX_COUNT);
    this.spawnStructureNearAnomaly('turret', turretCount);
    this.spawnStructureNearAnomaly('spaceport', spaceportCount);
  }

  private ensureHostileStructures(time: number): void {
    if (time < this.nextHostileStructureRefreshAt) {
      return;
    }
    this.nextHostileStructureRefreshAt = time + CONFIG.HOSTILE_STRUCTURE_RESPAWN_INTERVAL_MS;

    const activeTotal = this.enemies.countActive(true);
    if (activeTotal >= SpaceScene.SPACE_ENEMY_HARD_CAP) {
      return;
    }

    const turretCount = this.countHostileStructures('turret');
    const spaceportCount = this.countHostileStructures('spaceport');

    if (turretCount < CONFIG.HOSTILE_TURRET_MIN_COUNT) {
      this.spawnStructureNearAnomaly('turret', CONFIG.HOSTILE_TURRET_MIN_COUNT - turretCount);
    } else if (turretCount < CONFIG.HOSTILE_TURRET_MAX_COUNT && Math.random() < 0.24) {
      this.spawnStructureNearAnomaly('turret', 1);
    }

    if (spaceportCount < CONFIG.HOSTILE_SPACEPORT_MIN_COUNT) {
      this.spawnStructureNearAnomaly('spaceport', CONFIG.HOSTILE_SPACEPORT_MIN_COUNT - spaceportCount);
    } else if (spaceportCount < CONFIG.HOSTILE_SPACEPORT_MAX_COUNT && Math.random() < 0.18) {
      this.spawnStructureNearAnomaly('spaceport', 1);
    }
  }

  private countHostileStructures(hullClass: 'turret' | 'spaceport'): number {
    let count = 0;
    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      if (!enemy.active || !enemy.isAlive()) {
        return;
      }
      if (enemy.hullClass === hullClass) {
        count += 1;
      }
    });
    return count;
  }

  private collectAnomalyAnchors(): Array<{ x: number; y: number; radius: number }> {
    const anchors: Array<{ x: number; y: number; radius: number }> = [
      { x: this.stationEntity.x, y: this.stationEntity.y, radius: 520 },
    ];

    if (gameState.wormholeNode.active) {
      anchors.push({ x: this.wormholeEntity.x, y: this.wormholeEntity.y, radius: 420 });
    }

    this.pickups.getChildren().forEach((obj) => {
      const pickup = obj as Phaser.Physics.Arcade.Image;
      if (!pickup.active || pickup.getData('pickupType') !== '宝箱') {
        return;
      }
      anchors.push({ x: pickup.x, y: pickup.y, radius: 280 });
    });

    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      if (!enemy.active || !enemy.isAlive()) {
        return;
      }
      if (enemy.hullClass === 'fortress') {
        anchors.push({ x: enemy.x, y: enemy.y, radius: 360 });
      } else if (enemy.hullClass === 'spaceport') {
        anchors.push({ x: enemy.x, y: enemy.y, radius: 260 });
      }
    });

    return anchors;
  }

  private spawnStructureNearAnomaly(kind: 'turret' | 'spaceport', count: number): void {
    if (count <= 0) {
      return;
    }
    for (let i = 0; i < count; i += 1) {
      if (this.enemies.countActive(true) >= SpaceScene.SPACE_ENEMY_HARD_CAP) {
        return;
      }

      const anchors = this.collectAnomalyAnchors();
      const anchor = anchors.length > 0 ? anchors[Phaser.Math.Between(0, anchors.length - 1)] : { x: this.stationEntity.x, y: this.stationEntity.y, radius: 520 };
      const spawn = this.findStructureSpawnPoint(anchor.x, anchor.y, anchor.radius * 0.5, anchor.radius * 1.2, kind === 'spaceport' ? 28 : 22);
      if (!spawn) {
        continue;
      }

      const level = kind === 'spaceport' ? Phaser.Math.Between(3, 6) : Phaser.Math.Between(2, 6);
      const label = kind === 'spaceport' ? '敌对空港' : '敌对炮塔';
      const structure = this.createEnemy(spawn.x, spawn.y, level, kind, label, undefined, this.pickRandomEnemyTankType());
      structure.setData('isAnomalyStructure', true);
      if (kind === 'spaceport') {
        this.spaceportSummonCooldowns.set(structure.enemyId, this.time.now + Phaser.Math.Between(2600, 7600));
      }
    }
  }

  private findStructureSpawnPoint(
    centerX: number,
    centerY: number,
    minRadius: number,
    maxRadius: number,
    actorRadius: number,
  ): { x: number; y: number } | null {
    for (let attempt = 0; attempt < 26; attempt += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(Math.max(80, minRadius), Math.max(120, maxRadius));
      const x = Phaser.Math.Clamp(centerX + Math.cos(angle) * radius, 40, CONFIG.SPACE_WIDTH - 40);
      const y = Phaser.Math.Clamp(centerY + Math.sin(angle) * radius, 40, CONFIG.SPACE_HEIGHT - 40);

      if (Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) < 360) {
        continue;
      }

      const blocked = CollisionSystem.isPointBlocked(x, y, this.collectWarpObstacles(), actorRadius);
      if (!blocked) {
        return { x, y };
      }
    }

    return null;
  }

  private updateSpaceportSummons(time: number): void {
    const activeSpaceportIds = new Set<string>();
    const allEnemies = this.enemies.getChildren() as Enemy[];
    for (const enemy of allEnemies) {
      if (!enemy.active || !enemy.isAlive() || enemy.hullClass !== 'spaceport') {
        continue;
      }
      activeSpaceportIds.add(enemy.enemyId);
      const nextAt = this.spaceportSummonCooldowns.get(enemy.enemyId) ?? (time + CONFIG.SPACEPORT_SUMMON_INTERVAL_MS);
      if (!this.spaceportSummonCooldowns.has(enemy.enemyId)) {
        this.spaceportSummonCooldowns.set(enemy.enemyId, nextAt);
      }
      if (time < nextAt) {
        continue;
      }
      this.spaceportSummonCooldowns.set(enemy.enemyId, time + CONFIG.SPACEPORT_SUMMON_INTERVAL_MS);
      this.spawnSpaceportReinforcement(enemy);
    }

    const staleIds = [...this.spaceportSummonCooldowns.keys()].filter((id) => !activeSpaceportIds.has(id));
    staleIds.forEach((id) => this.spaceportSummonCooldowns.delete(id));
  }

  private spawnSpaceportReinforcement(spaceport: Enemy): void {
    const freeBudget = Math.max(0, SpaceScene.SPACE_ENEMY_HARD_CAP - this.enemies.countActive(true));
    if (freeBudget <= 0) {
      return;
    }

    const batch = Phaser.Math.Between(CONFIG.SPACEPORT_SUMMON_BATCH_MIN, CONFIG.SPACEPORT_SUMMON_BATCH_MAX);
    const count = Math.min(batch, freeBudget);
    if (count <= 0) {
      return;
    }

    const pulse = this.add.circle(spaceport.x, spaceport.y, 20, 0xfb7185, 0.72).setDepth(40);
    this.tweens.add({
      targets: pulse,
      alpha: 0,
      scaleX: 4.2,
      scaleY: 4.2,
      duration: 420,
      onComplete: () => pulse.destroy(),
    });

    for (let i = 0; i < count; i += 1) {
      const spawn = this.findStructureSpawnPoint(spaceport.x, spaceport.y, 120, 240, 12);
      if (!spawn) {
        continue;
      }
      const roll = Math.random();
      const kind: SpaceEnemyKind = roll < 0.42 ? 'frigate' : roll < 0.74 ? 'destroyer' : roll < 0.95 ? 'cruiser' : 'battlecruiser';
      const level = Phaser.Math.Clamp(spaceport.level + Phaser.Math.Between(-1, 1), 2, 6);
      const summon = this.createEnemy(
        spawn.x,
        spawn.y,
        level,
        kind,
        `空港援军-${this.getEnemyDisplayName(kind)}`,
        undefined,
        this.pickRandomEnemyTankType(),
      );
      if (Phaser.Math.Distance.Between(summon.x, summon.y, this.player.x, this.player.y) <= summon.detectionRange * 0.85) {
        summon.markAggro();
      }
    }
  }

  private updateFriendlyNpcAmbientAI(livingEnemies: Enemy[], delta: number): void {
    this.friendlyNpcs.forEach((npc, index) => {
      if (!npc.active) {
        return;
      }

      const threat = this.findNearestEnemyForFriendlyNpc(npc, livingEnemies);
      npc.updateAmbientAI(this.player, delta, threat);

      if (threat && threat.active && threat.isAlive()) {
        this.combatSystem.tryFireAllyTurret(`friendly-npc-${index}`, npc.getTurretMuzzles(8), threat, this.time.now, {
          intervalMs: 1280,
          damage: Math.max(6, Math.round(gameState.playerStats.attack * 0.35)),
          range: Math.max(110, CONFIG.PLAYER_ATTACK_RANGE * 0.9),
          tint: 0x67e8f9,
          speed: CONFIG.BULLET_SPEED * 0.9,
        });
      }
    });
  }

  private findNearestEnemyForFriendlyNpc(npc: NPC, livingEnemies: Enemy[]): Enemy | null {
    let target: Enemy | null = null;
    let bestDist = 260;
    for (const enemy of livingEnemies) {
      if (!enemy.active || !enemy.isAlive()) {
        continue;
      }
      const d = Phaser.Math.Distance.Between(npc.x, npc.y, enemy.x, enemy.y);
      if (d < bestDist) {
        bestDist = d;
        target = enemy;
      }
    }
    return target;
  }

  /**
   * 无人机工具逻辑：
   * - 拾取无人机：自动吸附拾取操作范围内可拾物
   * - 采矿无人机：自动飞向矿石并采集
   * - 维修无人机：周期性修复玩家护盾/装甲
   */
  private updateDroneUtilityAI(time: number, _delta: number): void {
    if (!gameState.droneDeployed || this.player.droneSprites.length <= 0) {
      return;
    }
    const modules = getEquippedDroneModules();
    if (modules.length <= 0) {
      return;
    }
    const bonuses = getDroneRuntimeBonuses();

    for (let i = 0; i < this.player.droneSprites.length; i += 1) {
      const drone = this.player.droneSprites[i];
      const module = modules[i];
      if (!drone?.active || !module) {
        continue;
      }

      const role = module.role ?? 'attack';
      const moveSpeed = CONFIG.DRONE_BASE_MOVE_SPEED * bonuses.moveSpeedMultiplier * (1 + module.level * 0.04);
      if (role === 'attack') {
        this.player.setDroneHoldDistance(i, 0);
        continue;
      }

      if (role === 'pickup') {
        const pickup = this.findNearestUtilityPickup(drone.x, drone.y, bonuses.controlRange);
        if (!pickup) {
          this.player.clearDroneDesiredPosition(i);
          this.player.idleDroneTurret(i);
          continue;
        }
        const safeRange = Math.max(10, CONFIG.DRONE_PICKUP_RANGE - 2);
        const approach = this.computeDroneApproachPoint(drone.x, drone.y, pickup.x, pickup.y, safeRange);
        this.player.setDroneDesiredPosition(i, approach.x, approach.y, moveSpeed * 1.25, bonuses.controlRange);
        this.player.setDroneHoldDistance(i, 3);
        this.player.idleDroneTurret(i);
        const cd = CONFIG.DRONE_PICKUP_ACTION_INTERVAL_MS / Math.max(1, bonuses.miningMultiplier * 1.05);
        const inRange = Phaser.Math.Distance.Between(drone.x, drone.y, pickup.x, pickup.y) <= CONFIG.DRONE_PICKUP_RANGE;
        if (inRange || this.player.hasDroneArrived(i)) {
          if (this.tryConsumeDroneCooldown(`pickup-${module.slotId}`, time, cd)) {
            this.collectPickupToInventory(pickup, '拾取无人机');
          }
        }
        continue;
      }

      if (role === 'mining') {
        const ore = this.findNearestOreForDrone(drone.x, drone.y, bonuses.controlRange);
        if (!ore) {
          this.player.clearDroneDesiredPosition(i);
          this.player.idleDroneTurret(i);
          continue;
        }
        const safeRange = Math.max(12, CONFIG.DRONE_MINING_RANGE - 3);
        const approach = this.computeDroneApproachPoint(drone.x, drone.y, ore.x, ore.y, safeRange);
        this.player.setDroneDesiredPosition(i, approach.x, approach.y, moveSpeed * 1.08, bonuses.controlRange);
        this.player.setDroneHoldDistance(i, 4);
        this.player.idleDroneTurret(i);
        const inRange = Phaser.Math.Distance.Between(drone.x, drone.y, ore.x, ore.y) <= CONFIG.DRONE_MINING_RANGE;
        if (inRange || this.player.hasDroneArrived(i)) {
          const interval = CONFIG.DRONE_MINING_ACTION_INTERVAL_MS / Math.max(1, bonuses.miningMultiplier * (1 + module.level * 0.08));
          if (this.tryConsumeDroneCooldown(`mining-${module.slotId}`, time, interval)) {
            const oreLevel = Number(ore.getData('level')) || 1;
            this.droneMineOre(ore, oreLevel, module.level, bonuses.miningMultiplier);
          }
        }
        continue;
      }

      if (role === 'repair') {
        const repairTarget = this.findDroneRepairTarget(drone.x, drone.y, bonuses.controlRange) ?? { kind: 'player' as const, target: this.player };
        const targetX = repairTarget.kind === 'player' ? this.player.x : repairTarget.target.x;
        const targetY = repairTarget.kind === 'player' ? this.player.y : repairTarget.target.y;
        const hoverAngle = time * 0.002 + i * 1.15;
        const tx = targetX + Math.cos(hoverAngle) * 22;
        const ty = targetY + Math.sin(hoverAngle) * 22;
        this.player.setDroneDesiredPosition(i, tx, ty, moveSpeed, bonuses.controlRange);
        this.player.setDroneHoldDistance(i, 5);
        this.player.aimDroneTurretAt(i, targetX, targetY);

        if (Phaser.Math.Distance.Between(drone.x, drone.y, targetX, targetY) <= CONFIG.DRONE_REPAIR_RANGE) {
          const interval = CONFIG.DRONE_REPAIR_ACTION_INTERVAL_MS / Math.max(1, bonuses.repairMultiplier);
          if (this.tryConsumeDroneCooldown(`repair-${module.slotId}`, time, interval)) {
            const power = (8 + module.level * 2.6) * bonuses.repairMultiplier;
            this.applyDroneRepairToTarget(repairTarget, power);
            const pulse = this.add.circle(targetX, targetY, 10, 0x22d3ee, 0.55).setDepth(73);
            this.tweens.add({
              targets: pulse,
              alpha: 0,
              scaleX: 2.4,
              scaleY: 2.4,
              duration: 220,
              onComplete: () => pulse.destroy(),
            });
          }
        }
      }
    }
  }

  private computeDroneApproachPoint(
    fromX: number,
    fromY: number,
    targetX: number,
    targetY: number,
    standOff: number,
  ): { x: number; y: number } {
    const dir = new Phaser.Math.Vector2(targetX - fromX, targetY - fromY);
    const len = dir.length();
    if (len < 0.001) {
      return { x: targetX, y: targetY };
    }
    dir.scale(1 / len);
    return {
      x: targetX - dir.x * standOff,
      y: targetY - dir.y * standOff,
    };
  }

  private tryConsumeDroneCooldown(key: string, now: number, intervalMs: number): boolean {
    const last = this.droneActionCooldowns.get(key) ?? 0;
    if (now - last < Math.max(60, intervalMs)) {
      return false;
    }
    this.droneActionCooldowns.set(key, now);
    return true;
  }

  /**
   * 维修无人机优先修理就近且受损最严重的友方目标：
   * 1) 玩家
   * 2) 友好NPC（可移动护航NPC）
   */
  private findDroneRepairTarget(
    droneX: number,
    droneY: number,
    range: number,
  ): { kind: 'player'; target: Player } | { kind: 'npc'; target: NPC } | null {
    let best: { kind: 'player'; target: Player } | { kind: 'npc'; target: NPC } | null = null;
    let bestScore = 0;
    let bestDist = Number.MAX_SAFE_INTEGER;

    const playerMissing =
      Math.max(0, gameState.playerStats.maxShield - gameState.playerStats.shield) +
      Math.max(0, gameState.playerStats.maxArmor - gameState.playerStats.armor);
    if (playerMissing > 0) {
      const d = Phaser.Math.Distance.Between(droneX, droneY, this.player.x, this.player.y);
      if (d <= range) {
        best = { kind: 'player', target: this.player };
        bestScore = playerMissing;
        bestDist = d;
      }
    }

    for (const npc of this.friendlyNpcs) {
      if (!npc.active || npc.npcType !== '友好NPC') {
        continue;
      }
      const missing = Math.max(0, npc.stats.maxShield - npc.stats.shield) + Math.max(0, npc.stats.maxArmor - npc.stats.armor);
      if (missing <= 0) {
        continue;
      }
      const d = Phaser.Math.Distance.Between(droneX, droneY, npc.x, npc.y);
      if (d > range) {
        continue;
      }
      if (missing > bestScore || (Math.abs(missing - bestScore) < 0.001 && d < bestDist)) {
        best = { kind: 'npc', target: npc };
        bestScore = missing;
        bestDist = d;
      }
    }

    return best;
  }

  private applyDroneRepairToTarget(targetRef: { kind: 'player'; target: Player } | { kind: 'npc'; target: NPC }, power: number): void {
    if (targetRef.kind === 'player') {
      gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + power);
      gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + power * 0.85);
      return;
    }
    const npc = targetRef.target;
    npc.stats.shield = Math.min(npc.stats.maxShield, npc.stats.shield + power);
    npc.stats.armor = Math.min(npc.stats.maxArmor, npc.stats.armor + power * 0.85);
  }

  private findNearestUtilityPickup(x: number, y: number, range: number): Phaser.Physics.Arcade.Image | null {
    let selected: Phaser.Physics.Arcade.Image | null = null;
    let minDist = range;
    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }
      const pickupType = item.getData('pickupType') as PickupType;
      if (pickupType !== '装备' && pickupType !== '道具') {
        return;
      }
      const d = Phaser.Math.Distance.Between(x, y, item.x, item.y);
      if (d < minDist) {
        minDist = d;
        selected = item;
      }
    });
    return selected;
  }

  private findNearestOreForDrone(x: number, y: number, range: number): Phaser.Physics.Arcade.Image | null {
    let selected: Phaser.Physics.Arcade.Image | null = null;
    let minDist = range;
    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active || item.getData('pickupType') !== '矿石') {
        return;
      }
      const d = Phaser.Math.Distance.Between(x, y, item.x, item.y);
      if (d < minDist) {
        minDist = d;
        selected = item;
      }
    });
    return selected;
  }

  private collectPickupToInventory(item: Phaser.Physics.Arcade.Image, sourceLabel: string): void {
    if (!item.active) {
      return;
    }
    if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
      this.hud.showTip('背包已满，拾取无人机无法回收物品');
      return;
    }

    const type = item.getData('pickupType') as PickupType;
    const level = Number(item.getData('level')) || 1;
    const predefined = item.getData('lootItem') as InventoryItem | undefined;
    const picked =
      type === '道具'
        ? predefined
        : predefined ?? this.createRandomEquipmentItem(level, undefined, { prefix: '无人机拾取' });
    if (!picked) {
      return;
    }

    gameState.inventory.unshift(normalizeInventoryItem({
      ...picked,
      id: `${picked.id}-${Date.now()}-${Math.random()}`,
    }));
    this.destroyTag(item.getData('tag') as WorldTag | undefined);
    item.destroy();
    this.hud.showTip(`${sourceLabel}：已回收 ${picked.name}`);
  }

  private droneMineOre(
    ore: Phaser.Physics.Arcade.Image,
    oreLevel: number,
    droneLevel: number,
    miningMultiplier: number,
  ): void {
    if (!ore.active) {
      return;
    }
    const yieldCount = Phaser.Math.Clamp(Math.round((1 + droneLevel * 0.35) * Math.max(1, miningMultiplier * 0.7)), 1, 4);
    const baseValue = 8 + oreLevel * 7;
    let added = 0;
    let overflow = 0;
    for (let i = 0; i < yieldCount; i += 1) {
      const chunk: InventoryItem = {
        id: `drone-mined-${Date.now()}-${i}-${Math.random()}`,
        name: `${oreLevel}级太空矿石`,
        kind: '材料',
        level: oreLevel,
        value: baseValue + Phaser.Math.Between(0, 8),
      };
      if (gameState.inventory.length < CONFIG.MAX_INVENTORY) {
        gameState.inventory.unshift(chunk);
        added += 1;
      } else {
        overflow += Math.floor(chunk.value * 0.55);
      }
    }
    if (overflow > 0) {
      gameState.money += overflow;
    }

    const pulse = this.add.circle(ore.x, ore.y, 10, 0x8b5a2b, 0.6).setDepth(72);
    this.tweens.add({
      targets: pulse,
      alpha: 0,
      scaleX: 2.5,
      scaleY: 2.5,
      duration: 200,
      onComplete: () => pulse.destroy(),
    });
    this.destroyTag(ore.getData('tag') as WorldTag | undefined);
    ore.destroy();
    this.hud.showTip(`采矿无人机：获得${added}块矿石${overflow > 0 ? `（折现${overflow}）` : ''}`);
  }

  private spawnInitialPickups(): void {
    for (let i = 0; i < SpaceScene.INITIAL_CHEST_COUNT; i += 1) {
      const x = Phaser.Math.Between(800, CONFIG.SPACE_WIDTH - 800);
      const y = Phaser.Math.Between(800, CONFIG.SPACE_HEIGHT - 800);
      this.spawnPickup('宝箱', x, y, Phaser.Math.Between(2, 6));
    }

    const oreCount = Phaser.Math.Between(CONFIG.ORE_MIN_COUNT, CONFIG.ORE_MAX_COUNT);
    for (let i = 0; i < oreCount; i += 1) {
      this.spawnOre();
    }
  }

  private spawnOreBelts(): void {
    const beltCount = Phaser.Math.Between(CONFIG.ORE_BELT_MIN_COUNT, CONFIG.ORE_BELT_MAX_COUNT);
    for (let i = 0; i < beltCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(620, CONFIG.SAFE_ZONE_RADIUS);
      const x = Phaser.Math.Clamp(
        this.stationEntity.x + Math.cos(angle) * radius,
        380,
        CONFIG.SPACE_WIDTH - 380,
      );
      const y = Phaser.Math.Clamp(
        this.stationEntity.y + Math.sin(angle) * radius,
        380,
        CONFIG.SPACE_HEIGHT - 380,
      );
      const belt: OreBeltState = {
        id: `ore-belt-${Date.now()}-${i}-${Math.floor(Math.random() * 100000)}`,
        centerX: x,
        centerY: y,
        nextRespawnAt: 0,
      };
      this.oreBelts.push(belt);
      this.spawnOreBeltCluster(belt, true);
    }
  }

  private spawnOreBeltCluster(belt: OreBeltState, firstSpawn = false): void {
    const oreCount = Phaser.Math.Between(CONFIG.ORE_BELT_CLUSTER_MIN, CONFIG.ORE_BELT_CLUSTER_MAX);
    for (let i = 0; i < oreCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(20, 220);
      const x = Phaser.Math.Clamp(belt.centerX + Math.cos(angle) * radius, 30, CONFIG.SPACE_WIDTH - 30);
      const y = Phaser.Math.Clamp(belt.centerY + Math.sin(angle) * radius, 30, CONFIG.SPACE_HEIGHT - 30);
      const level = firstSpawn ? Phaser.Math.Between(1, 3) : Phaser.Math.Between(1, 6);
      const ore = this.spawnPickup('矿石', x, y, level);
      ore.setData('oreBeltId', belt.id);
    }

    const guardCount = Phaser.Math.Between(CONFIG.ORE_BELT_GUARD_MIN, CONFIG.ORE_BELT_GUARD_MAX);
    for (let i = 0; i < guardCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(120, 280);
      const gx = Phaser.Math.Clamp(belt.centerX + Math.cos(angle) * radius, 40, CONFIG.SPACE_WIDTH - 40);
      const gy = Phaser.Math.Clamp(belt.centerY + Math.sin(angle) * radius, 40, CONFIG.SPACE_HEIGHT - 40);
      const level = firstSpawn ? Phaser.Math.Between(1, 3) : Phaser.Math.Between(1, 5);
      const kind = this.pickRandomCombatEnemyKind();
      this.createEnemy(gx, gy, level, kind, this.getEnemyDisplayName(kind), undefined, this.pickRandomEnemyTankType());
    }
  }

  private spawnPickup(type: PickupType, x: number, y: number, level = 1, lootItem?: InventoryItem): Phaser.Physics.Arcade.Image {
    const clampedLevel = Phaser.Math.Clamp(level, 1, 6);
    const texture = this.resolvePickupTexture(type, clampedLevel, lootItem);

    const item = this.physics.add.image(x, y, texture);
    item.setImmovable(true);
    item.setDepth(type === '宝箱' ? 11 : 10);

    const body = item.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);

    let collisionRadius = 10;
    if (type === '装备' || type === '道具') {
      const size = CONFIG.PICKUP_EQUIP_SPRITE_SIZE;
      collisionRadius = CONFIG.PICKUP_EQUIP_COLLIDER_RADIUS;
      item.setDisplaySize(size, size);
      body.setCircle(collisionRadius);
      const offset = Math.max(0, Math.round((size - collisionRadius * 2) * 0.5));
      body.setOffset(offset, offset);
    } else if (type === '矿石') {
      const size = CONFIG.PICKUP_ORE_SPRITE_BASE_SIZE + clampedLevel * CONFIG.PICKUP_ORE_SPRITE_LEVEL_STEP;
      const radius = Math.max(10, Math.round(size * 0.34));
      collisionRadius = radius;
      item.setDisplaySize(size, size);
      body.setCircle(radius);
      const offset = Math.max(0, Math.round((size - radius * 2) * 0.5));
      body.setOffset(offset, offset);
    } else {
      const size = CONFIG.PICKUP_CHEST_SPRITE_SIZE;
      collisionRadius = CONFIG.PICKUP_CHEST_COLLIDER_RADIUS;
      item.setDisplaySize(size, size);
      body.setCircle(collisionRadius);
      const offset = Math.max(0, Math.round((size - collisionRadius * 2) * 0.5));
      body.setOffset(offset, offset);
    }

    item.setData('pickupType', type);
    item.setData('collisionRadius', collisionRadius);
    item.setData('level', clampedLevel);
    item.setData('spawnedAt', this.time.now);
    if (lootItem) {
      item.setData('lootItem', lootItem);
    }

    let label: string = type;
    if (type === '装备') {
      label = lootItem ? lootItem.name : `装备Lv${clampedLevel}`;
    } else if (type === '道具') {
      label = lootItem?.name ?? '道具';
    } else if (type === '矿石') {
      label = `${clampedLevel}级矿石`;
    }
    item.setData('tag', this.createTag(label, 62, 26, false));

    if (type === '宝箱') {
      const chestId = Phaser.Utils.String.UUID();
      item.setData('chestId', chestId);
      item.setData('guardRing', this.createChestGuardRing(x, y));
      this.spawnChestGuards(chestId, x, y, clampedLevel);
    }

    this.pickups.add(item);
    return item;
  }

  private resolvePickupTexture(type: PickupType, level: number, lootItem?: InventoryItem): string {
    if (type === '宝箱') {
      return 'chest';
    }
    if (type === '矿石') {
      return 'ore';
    }

    const fallback = type === '装备' ? `circle_equip_lv${level}` : 'icon_item_misc';
    if (!lootItem) {
      return fallback;
    }

    const iconByItem = this.resolveItemIconTexture(lootItem);
    return this.textures.exists(iconByItem) ? iconByItem : fallback;
  }

  private resolveItemIconTexture(item: InventoryItem): string {
    if (item.kind === '材料') {
      return 'icon_item_material';
    }
    if (item.kind === '货物') {
      if (item.consumableId === 'fiber' || item.consumableId?.includes('mutaplasmid')) {
        return 'icon_item_support';
      }
      return 'icon_item_cargo';
    }

    if (item.moduleType === '武器') {
      if (item.weaponType === '磁轨炮') {
        return 'icon_item_weapon_rail';
      }
      if (item.weaponType === '激光炮') {
        return 'icon_item_weapon_laser';
      }
      if (item.weaponType === '范围炸弹') {
        return 'icon_item_weapon_bomb';
      }
      if (item.weaponType === '导弹') {
        return 'icon_item_weapon_missile';
      }
      if (item.weaponType === '闪电链') {
        return 'icon_item_weapon_chain';
      }
      if (item.weaponType === '奇点炮台') {
        return 'icon_item_weapon_singularity';
      }
      return 'icon_item_weapon_rail';
    }

    if (item.moduleType === '采矿器') {
      return 'icon_item_mining';
    }

    if (item.moduleType === '无人机模块') {
      if (item.droneRole === 'pickup') {
        return 'icon_item_drone_pickup';
      }
      if (item.droneRole === 'mining') {
        return 'icon_item_drone_mining';
      }
      if (item.droneRole === 'repair') {
        return 'icon_item_drone_repair';
      }
      return 'icon_item_drone_attack';
    }

    if (item.equipType === '中槽') {
      return 'icon_item_mid';
    }
    if (item.equipType === '低槽') {
      return 'icon_item_low';
    }
    if (item.equipType === '改装槽') {
      return 'icon_item_rig';
    }
    if (item.equipType === '高槽') {
      if (item.name.includes('采矿')) {
        return 'icon_item_mining';
      }
      if (item.name.includes('远修') || item.name.includes('后勤') || item.name.includes('堡垒')) {
        return 'icon_item_support';
      }
      return 'icon_item_weapon_rail';
    }
    if (item.equipType === '无人机槽') {
      return 'icon_item_drone_attack';
    }
    if (item.equipType === '自由槽' || item.equipType === '通用') {
      return 'icon_item_universal';
    }

    return 'icon_item_misc';
  }

  private handleRightClick(pointer: Phaser.Input.Pointer): void {
    if (gameState.switchState === 'Switching') {
      return;
    }
    if (this.hud.tryHandleInventoryRightClick(pointer.x, pointer.y)) {
      this.hud.hideContextMenu();
      return;
    }
    if (this.hud.isPointInInventoryPanel(pointer.x, pointer.y)) {
      this.hud.hideContextMenu();
      return;
    }

    if (this.hud.isPointInMiniMap(pointer.x, pointer.y)) {
      const target = this.hud.miniMapToWorld(pointer.x, pointer.y);
      if (target) {
        this.interactionSystem.openMenu(pointer, [
          {
            label: '跃迁到此处',
            onClick: () => this.startWarp(target.x, target.y),
          },
          {
            label: '环绕该点',
            onClick: () => this.startOrbit(target.x, target.y),
          },
        ]);
      }
      return;
    }

    if (this.hud.isPointInUi(pointer.x, pointer.y)) {
      this.hud.hideContextMenu();
      return;
    }

    const worldX = pointer.worldX;
    const worldY = pointer.worldY;

    const clickedFriendly = this.findFriendlyNpcAt(worldX, worldY);
    if (clickedFriendly) {
      const near = InteractionSystem.isWithinRange(this.player, clickedFriendly, CONFIG.INTERACTION_RADIUS);
      if (!near) {
        this.hud.showTip('请先靠近友方NPC后再交互');
        return;
      }
      this.openFriendlyNpcDialogue(clickedFriendly);
      return;
    }

    const clickedChest = this.findChestAt(worldX, worldY);
    if (clickedChest) {
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, clickedChest.x, clickedChest.y);
      if (distance > CONFIG.INTERACTION_RADIUS) {
        this.hud.showTip(`请靠近宝箱（${CONFIG.INTERACTION_RADIUS}px内）`);
        return;
      }

      const chestId = clickedChest.getData('chestId') as string | undefined;
      const guardianCount = chestId ? this.countAliveGuardians(chestId) : 0;

      if (guardianCount > 0) {
        this.interactionSystem.openMenu(pointer, [
          {
            label: `守卫未清除（${guardianCount}）`,
            onClick: () => this.hud.showTip(`还有${guardianCount}名守卫，无法开启`),
          },
        ]);
      } else {
        this.interactionSystem.openMenu(pointer, [
          {
            label: '开启宝箱',
            onClick: () => this.openChest(clickedChest),
          },
        ]);
      }
      return;
    }

    const clickedOre = this.findOreAt(worldX, worldY);
    if (clickedOre) {
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, clickedOre.x, clickedOre.y);
      if (distance > CONFIG.INTERACTION_RADIUS) {
        this.hud.showTip(`请靠近矿石（${CONFIG.INTERACTION_RADIUS}px内）`);
        return;
      }

      const oreLevel = Number(clickedOre.getData('level')) || 1;
      const laserLevel = getEquippedMiningLaserLevel();
      const mineTime = this.computeMiningDurationMs(oreLevel, laserLevel);

      if (laserLevel <= 0) {
        this.interactionSystem.openMenu(pointer, [
          {
            label: '未装备高槽采矿器',
            onClick: () => this.hud.showTip('请先在高槽装备采矿器'),
          },
        ]);
      } else {
        const isMiningCurrent = this.miningTask?.targetOre === clickedOre;
        this.interactionSystem.openMenu(pointer, [
          {
            label: `采集${oreLevel}级矿石（${(mineTime / 1000).toFixed(1)}秒）`,
            onClick: () => this.startMiningOre(clickedOre),
          },
          ...(isMiningCurrent
            ? [
                {
                  label: '取消采集',
                  onClick: () => this.cancelMining('已取消采矿'),
                },
              ]
            : []),
        ]);
      }
      return;
    }

    const clickedEnemy = this.findEnemyAt(worldX, worldY);
    if (clickedEnemy) {
      this.interactionSystem.openMenu(pointer, [
        {
        label: '攻击（自动攻击）',
          onClick: () => this.hud.showTip('目标已由自动攻击系统接管'),
        },
      ]);
      return;
    }

    const clickedStation = Phaser.Math.Distance.Between(worldX, worldY, this.stationEntity.x, this.stationEntity.y) <= CONFIG.STATION_ENTITY_RADIUS;
    if (clickedStation) {
      const canEnter = Phaser.Math.Distance.Between(this.player.x, this.player.y, this.stationEntity.x, this.stationEntity.y) <= CONFIG.ENTER_STATION_RADIUS;
      if (canEnter) {
        this.interactionSystem.openMenu(pointer, [
          {
            label: '进入空间站',
            onClick: () => this.enterStation(),
          },
        ]);
      } else {
        this.hud.showTip(`请靠近空间站（${CONFIG.ENTER_STATION_RADIUS}px内）`);
      }
      return;
    }

    const clickedWormhole = gameState.wormholeNode.active && Phaser.Math.Distance.Between(worldX, worldY, this.wormholeEntity.x, this.wormholeEntity.y) <= CONFIG.WORMHOLE_RADIUS;
    if (clickedWormhole) {
      this.interactionSystem.openMenu(pointer, [
        {
        label: '进入虫洞',
          onClick: () => this.enterWormhole(),
        },
      ]);
      return;
    }

    this.interactionSystem.openMenu(pointer, [
      {
        label: '跃迁到此处',
        onClick: () => this.startWarp(worldX, worldY),
      },
      {
        label: '环绕该点',
        onClick: () => this.startOrbit(worldX, worldY),
      },
    ]);
  }

  private openFriendlyNpcDialogue(npc: NPC): void {
    npc.setDialogPaused(true);
    const options: NpcDialogueOption[] = [
      {
        label: '应急维修（120金）',
        onClick: () => {
          if (gameState.money < 120) {
            this.hud.showTip('金钱不足，无法应急维修');
            return;
          }
          gameState.money -= 120;
          gameState.playerStats.hp = Math.min(gameState.playerStats.maxHp, gameState.playerStats.hp + gameState.playerStats.maxHp * 0.5);
          gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + gameState.playerStats.maxArmor * 0.5);
          gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + gameState.playerStats.maxShield * 0.45);
          gameState.playerStats.energy = Math.min(gameState.playerStats.maxEnergy, gameState.playerStats.energy + gameState.playerStats.maxEnergy * 0.4);
          this.hud.showTip('应急维修完成');
        },
      },
      {
        label: '刷新战术建议',
        onClick: () => {
          const lines = [
            '前方深空有敌对势力驻守，谨慎接敌。',
            '按住 Shift+左键可在交易界面快速出售。',
            '先清理外围护卫，再打敌对空间站更稳。',
          ];
          this.hud.showTip(lines[Phaser.Math.Between(0, lines.length - 1)]);
        },
      },
    ];

    this.hud.showNpcDialogue({
      npcName: npc.actionLabel,
      lines: [
        '指挥官，附近航道暂时安全。',
        '我能提供临时维修和战术情报。',
        '点击左侧头像可切换台词，ESC随时关闭。',
      ],
      options,
      onClose: () => npc.setDialogPaused(false),
    });
  }

  private openSettingsMenu(): void {
    const centerX = this.scale.width / 2 - 74;
    const centerY = this.scale.height / 2 - 70;
    this.hud.showContextMenu(centerX, centerY, [
      {
        label: '继续游戏',
        onClick: () => this.hud.hideContextMenu(),
      },
      {
        label: '操作说明',
        onClick: () => this.hud.showOperationGuide(),
      },
      {
        label: '清除存档并重开',
        onClick: () => this.openClearSaveConfirm(),
      },
    ]);
  }

  private openClearSaveConfirm(): void {
    const centerX = this.scale.width / 2 - 90;
    const centerY = this.scale.height / 2 - 72;
    this.hud.showContextMenu(centerX, centerY, [
      {
        label: '确认清除并重开',
        onClick: () => this.resetFromStation(),
      },
      {
        label: '取消',
        onClick: () => this.hud.hideContextMenu(),
      },
    ]);
  }

  private resetFromStation(): void {
    SaveSystem.clear();
    replaceGameState(createDefaultGameState());
    this.hud.hideContextMenu();
    this.hud.showTip('存档已清除，正在从空间站重新开始');
    beginSceneSwitch(this, SCENE_KEYS.STATION, { resetFromSettings: true }, () => {
      this.hud.showTip('重开切换超时，已回退可操作状态');
    });
  }

  private enterStation(): void {
    if (gameState.switchState === 'Switching') {
      return;
    }
    this.stopOrbit(false);
    this.hud.hideContextMenu();
    this.cancelMining();
    gameState.playerStationPosition.x = CONFIG.STATION_CENTER_X;
    gameState.playerStationPosition.y = CONFIG.STATION_CENTER_Y;

    beginSceneSwitch(this, SCENE_KEYS.STATION, { fromSpace: true }, () => {
      this.hud.showTip('进站切换超时，已回退可操作状态');
    });
  }

  private enterWormhole(): void {
    if (!gameState.wormholeNode.active) {
      this.hud.showTip('该虫洞已坍缩，正在刷新新虫洞');
      this.syncWormholeEntityFromState();
      return;
    }

    this.stopOrbit(false);
    this.hud.hideContextMenu();
    this.cancelMining();
    beginSceneSwitch(this, SCENE_KEYS.WORMHOLE, {
      returnX: this.player.x,
      returnY: this.player.y,
      wormholeId: gameState.wormholeNode.id,
      wormholeTier: gameState.wormholeNode.tier,
      mode: 'normal',
    });
  }

  private processPendingFiberWormhole(): boolean {
    const pending = gameState.pendingFiberWormhole;
    if (!pending) {
      return false;
    }
    if (gameState.switchState === 'Switching') {
      return true;
    }

    gameState.pendingFiberWormhole = null;
    this.stopOrbit(false);
    this.hud.hideContextMenu();
    this.cancelMining();
    this.showWarpBanner('纤维裂隙开启', '#67e8f9', 900);

    const switched = beginSceneSwitch(this, SCENE_KEYS.WORMHOLE, {
      returnX: pending.entryX,
      returnY: pending.entryY,
      wormholeId: pending.sourceId,
      wormholeTier: gameState.wormholeNode.tier,
      mode: 'fiber',
    });
    if (!switched) {
      gameState.pendingFiberWormhole = pending;
      this.hud.showTip('场景切换繁忙，纤维裂隙待命中');
      return false;
    }
    return true;
  }

  private startWarp(targetX: number, targetY: number): void {
    this.stopOrbit(false);
    if (gameState.isWarping) {
      this.hud.showTip('正在跃迁中，请稍候');
      return;
    }
    if (gameState.switchState === 'Switching') {
      this.hud.showTip('场景切换中，无法跃迁');
      return;
    }

    targetX = Phaser.Math.Clamp(targetX, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_WIDTH - CONFIG.PLAYER_RADIUS);
    targetY = Phaser.Math.Clamp(targetY, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_HEIGHT - CONFIG.PLAYER_RADIUS);

    const warpDist = Phaser.Math.Distance.Between(this.player.x, this.player.y, targetX, targetY);
    if (warpDist < CONFIG.WARP_MIN_DISTANCE) {
      this.hud.showTip('跃迁距离过短');
      this.showWarpBanner('跃迁距离过短', '#fca5a5', 700);
      return;
    }

    const destination = this.findValidWarpPoint(targetX, targetY);
    if (!destination) {
      this.hud.showTip('目标区域被障碍物占用，无法跃迁');
      this.showWarpBanner('目标点受阻，跃迁失败', '#fca5a5', 900);
      return;
    }

    this.cancelMining();
    gameState.playerTargetEnemyId = null;
    this.player.setWarping(true);
    this.hud.showTip('跃迁中：3秒内到达目标，期间无法攻击且不会受击');
    this.showWarpBanner('跃迁中（3秒）', '#a5f3fc');

    this.tweens.add({
      targets: this.player,
      x: destination.x,
      y: destination.y,
      duration: CONFIG.WARP_DURATION_MS,
      ease: 'Sine.InOut',
      onUpdate: () => {
        const dx = destination.x - this.player.x;
        const dy = destination.y - this.player.y;
        if (dx * dx + dy * dy > 0.1) {
          this.player.rotation = Math.atan2(dy, dx);
        }
      },
      onComplete: () => {
        this.player.setPosition(destination.x, destination.y);
        this.player.setWarping(false);
        gameState.lastWarpAt = this.time.now;
        this.showWarpBanner('跃迁完成', '#bbf7d0', 500);
      },
      onStop: () => {
        this.player.setWarping(false);
      },
    });
  }

  private findValidWarpPoint(targetX: number, targetY: number): { x: number; y: number } | null {
    const obstacles = this.collectWarpObstacles();

    const blocked = CollisionSystem.isPointBlocked(targetX, targetY, obstacles, CONFIG.PLAYER_RADIUS);
    if (!blocked) {
      return { x: targetX, y: targetY };
    }

    for (let radius = 32; radius <= 300; radius += 28) {
      for (let deg = 0; deg < 360; deg += 20) {
        const rad = Phaser.Math.DegToRad(deg);
        const x = Phaser.Math.Clamp(targetX + Math.cos(rad) * radius, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_WIDTH - CONFIG.PLAYER_RADIUS);
        const y = Phaser.Math.Clamp(targetY + Math.sin(rad) * radius, CONFIG.PLAYER_RADIUS, CONFIG.SPACE_HEIGHT - CONFIG.PLAYER_RADIUS);
        if (!CollisionSystem.isPointBlocked(x, y, obstacles, CONFIG.PLAYER_RADIUS)) {
          return { x, y };
        }
      }
    }

    return null;
  }

  private collectWarpObstacles(): WarpObstacle[] {
    const obstacles: WarpObstacle[] = [{ x: this.stationEntity.x, y: this.stationEntity.y, radius: CONFIG.STATION_ENTITY_RADIUS }];

    if (gameState.wormholeNode.active) {
      obstacles.push({ x: this.wormholeEntity.x, y: this.wormholeEntity.y, radius: CONFIG.WORMHOLE_RADIUS });
    }

    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }
      const radius = Number(item.getData('collisionRadius')) || Math.max(10, Math.floor(item.displayWidth / 2));
      obstacles.push({ x: item.x, y: item.y, radius });
    });

    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      if (!enemy.active) {
        return;
      }
      const radius =
        enemy.hullClass === 'fortress'
          ? CONFIG.HOSTILE_STATION_RADIUS
          : enemy.hullClass === 'spaceport'
            ? 28
            : enemy.hullClass === 'turret'
              ? 22
              : 12;
      obstacles.push({ x: enemy.x, y: enemy.y, radius });
    });

    for (const npc of this.friendlyNpcs) {
      if (!npc.active) {
        continue;
      }
      obstacles.push({ x: npc.x, y: npc.y, radius: 12 });
    }

    return obstacles;
  }

  private handleAutoPickup(): void {
    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }

      const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, item.x, item.y);
      if (dist > CONFIG.PICKUP_RADIUS) {
        return;
      }

      const type = item.getData('pickupType') as PickupType;
      const level = Number(item.getData('level')) || 1;

      if (type === '宝箱' || type === '矿石') {
        return;
      }
      if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
        this.hud.showTip(type === '道具' ? '背包已满，无法拾取道具' : '背包已满，无法拾取装备');
        return;
      }
      const predefined = item.getData('lootItem') as InventoryItem | undefined;
      let picked: InventoryItem;
      if (type === '道具') {
        if (!predefined) {
          return;
        }
        picked = predefined;
      } else {
        picked =
          predefined ??
          this.createRandomEquipmentItem(level, undefined, {
            prefix: '野外掉落',
          });
      }

      gameState.inventory.unshift(normalizeInventoryItem({
        ...picked,
        id: `${picked.id}-${Date.now()}-${Math.random()}`,
      }));
      this.hud.showTip(type === '道具' ? `自动拾取道具：${picked.name}` : `自动拾取：${picked.name}`);

      this.destroyTag(item.getData('tag') as WorldTag | undefined);
      item.destroy();
    });
  }

  private pickRandomCombatEnemyKind(): SpaceEnemyKind {
    const roll = Math.random();
    if (roll < 0.3) {
      return 'frigate';
    }
    if (roll < 0.5) {
      return 'destroyer';
    }
    if (roll < 0.78) {
      return 'cruiser';
    }
    if (roll < 0.94) {
      return 'battlecruiser';
    }
    return 'titan';
  }

  private pickRandomEnemyTankType(): EnemyTankType {
    return Math.random() < 0.5 ? 'shield' : 'armor';
  }

  private getEnemyDisplayName(kind: SpaceEnemyKind): string {
    switch (kind) {
      case 'frigate':
        return '护卫舰';
      case 'destroyer':
        return '驱逐舰';
      case 'cruiser':
        return '巡洋舰';
      case 'battlecruiser':
        return '战列巡洋舰';
      case 'titan':
        return '泰坦';
      default:
        return '敌人';
    }
  }

  private findEnemySpawnPoint(minEdge = 560, fallbackEdge = 560): { x: number; y: number } {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const x = Phaser.Math.Between(minEdge, CONFIG.SPACE_WIDTH - minEdge);
      const y = Phaser.Math.Between(minEdge, CONFIG.SPACE_HEIGHT - minEdge);
      const farFromPlayer = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) > 420;
      const farFromStation = Phaser.Math.Distance.Between(x, y, this.stationEntity.x, this.stationEntity.y) > CONFIG.SAFE_ZONE_RADIUS;
      if (farFromPlayer && farFromStation) {
        return { x, y };
      }
    }
    return {
      x: Phaser.Math.Between(fallbackEdge, CONFIG.SPACE_WIDTH - fallbackEdge),
      y: Phaser.Math.Between(fallbackEdge, CONFIG.SPACE_HEIGHT - fallbackEdge),
    };
  }

  private ensureEnemyPopulation(time: number): void {
    if (time < this.nextEnemyReinforceAt) {
      return;
    }
    this.nextEnemyReinforceAt = time + CONFIG.ENEMY_REINFORCE_INTERVAL_MS;

    const aliveEnemyCount = this.enemies.countActive(true);
    if (aliveEnemyCount >= CONFIG.SPACE_ENEMY_MIN_COUNT) {
      return;
    }

    const freeBudget = Math.max(0, SpaceScene.SPACE_ENEMY_HARD_CAP - aliveEnemyCount);
    if (freeBudget <= 0) {
      return;
    }

    const deficit = CONFIG.SPACE_ENEMY_MIN_COUNT - aliveEnemyCount;
    const batch = Phaser.Math.Between(CONFIG.ENEMY_REINFORCE_BATCH_MIN, CONFIG.ENEMY_REINFORCE_BATCH_MAX);
    const spawnCount = Math.min(freeBudget, Math.max(1, deficit), batch);

    for (let i = 0; i < spawnCount; i += 1) {
      const pos = this.findEnemySpawnPoint(560, 560);
      const kind = this.pickRandomCombatEnemyKind();
      this.createEnemy(
        pos.x,
        pos.y,
        Phaser.Math.Between(1, 6),
        kind,
        this.getEnemyDisplayName(kind),
        undefined,
        this.pickRandomEnemyTankType(),
      );
    }
  }

  private ensureOrePopulation(time: number): void {
    if (time < this.nextOreSpawnAt) {
      return;
    }
    this.nextOreSpawnAt = time + CONFIG.ORE_RESPAWN_INTERVAL_MS;

    const currentOre = this.countOreNodes();
    if (currentOre >= CONFIG.ORE_MAX_COUNT) {
      return;
    }
    const deficit = Math.max(1, CONFIG.ORE_MIN_COUNT - currentOre);
    const spawnCount = Math.min(Math.max(1, Math.min(4, deficit)), CONFIG.ORE_MAX_COUNT - currentOre);
    for (let i = 0; i < spawnCount; i += 1) {
      this.spawnOre();
    }
  }

  private updateOreBelts(time: number): void {
    for (const belt of this.oreBelts) {
      const hasOre = this.pickups.getChildren().some((obj) => {
        const item = obj as Phaser.Physics.Arcade.Image;
        return item.active && item.getData('pickupType') === '矿石' && item.getData('oreBeltId') === belt.id;
      });

      if (hasOre) {
        belt.nextRespawnAt = 0;
        continue;
      }

      if (belt.nextRespawnAt <= 0) {
        belt.nextRespawnAt = time + CONFIG.ORE_BELT_RESPAWN_MS;
        continue;
      }
      if (time < belt.nextRespawnAt) {
        continue;
      }

      belt.nextRespawnAt = 0;
      this.spawnOreBeltCluster(belt, false);
      this.hud.showTip('矿带已重新富集并刷新守卫');
    }
  }

  private cleanupExpiredPickups(time: number): void {
    if (time < this.nextPickupCleanupAt) {
      return;
    }
    this.nextPickupCleanupAt = time + 2500;

    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }
      const pickupType = item.getData('pickupType') as PickupType;
      if (pickupType === '宝箱') {
        return;
      }
      const spawnedAt = Number(item.getData('spawnedAt')) || 0;
      if (spawnedAt <= 0) {
        return;
      }
      if (time - spawnedAt < CONFIG.PICKUP_DESPAWN_MS) {
        return;
      }
      this.destroyTag(item.getData('tag') as WorldTag | undefined);
      item.destroy();
    });
  }

  private countOreNodes(): number {
    let count = 0;
    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }
      if (item.getData('pickupType') === '矿石') {
        count += 1;
      }
    });
    return count;
  }

  private spawnOre(x?: number, y?: number, level?: number): void {
    const oreLevel = Phaser.Math.Clamp(level ?? Phaser.Math.Between(1, 6), 1, 6);

    if (typeof x === 'number' && typeof y === 'number') {
      this.spawnPickup('矿石', x, y, oreLevel);
      return;
    }

    for (let attempt = 0; attempt < 26; attempt += 1) {
      const rx = Phaser.Math.Between(680, CONFIG.SPACE_WIDTH - 680);
      const ry = Phaser.Math.Between(680, CONFIG.SPACE_HEIGHT - 680);
      const farFromPlayer = Phaser.Math.Distance.Between(rx, ry, this.player.x, this.player.y) > 220;
      const farFromStation = Phaser.Math.Distance.Between(rx, ry, this.stationEntity.x, this.stationEntity.y) > CONFIG.STATION_ENTITY_RADIUS + 220;
      const farFromWormhole = !gameState.wormholeNode.active || Phaser.Math.Distance.Between(rx, ry, this.wormholeEntity.x, this.wormholeEntity.y) > CONFIG.WORMHOLE_RADIUS + 180;

      if (farFromPlayer && farFromStation && farFromWormhole) {
        this.spawnPickup('矿石', rx, ry, oreLevel);
        return;
      }
    }

    const fallbackX = Phaser.Math.Between(680, CONFIG.SPACE_WIDTH - 680);
    const fallbackY = Phaser.Math.Between(680, CONFIG.SPACE_HEIGHT - 680);
    this.spawnPickup('矿石', fallbackX, fallbackY, oreLevel);
  }

  private findOreAt(worldX: number, worldY: number): Phaser.Physics.Arcade.Image | null {
    let selected: Phaser.Physics.Arcade.Image | null = null;
    let minDist = Number.POSITIVE_INFINITY;

    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active || item.getData('pickupType') !== '矿石') {
        return;
      }

      const d = Phaser.Math.Distance.Between(worldX, worldY, item.x, item.y);
      const threshold = Math.max(28, item.displayWidth * 0.55);
      if (d <= threshold && d < minDist) {
        minDist = d;
        selected = item;
      }
    });

    return selected;
  }

  private startMiningOre(ore: Phaser.Physics.Arcade.Image): void {
    if (!ore.active) {
      return;
    }
    if (gameState.switchState === 'Switching' || gameState.isWarping) {
      this.hud.showTip('当前状态无法采矿');
      return;
    }

    const laserLevel = getEquippedMiningLaserLevel();
    if (laserLevel <= 0) {
      this.hud.showTip('请先在高槽装备采矿器');
      return;
    }

    const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, ore.x, ore.y);
    if (dist > CONFIG.INTERACTION_RADIUS) {
      this.hud.showTip('距离过远，无法采矿');
      return;
    }

    const oreLevel = Number(ore.getData('level')) || 1;
    const duration = this.computeMiningDurationMs(oreLevel, laserLevel);
    this.miningTask = {
      targetOre: ore,
      finishAt: this.time.now + duration,
      oreLevel,
      laserLevel,
    };

    this.hud.showTip(`开始采集${oreLevel}级矿石，预计${(duration / 1000).toFixed(1)}秒`);
  }

  private updateMiningTask(time: number): void {
    if (!this.miningTask) {
      return;
    }

    const task = this.miningTask;
    if (!task.targetOre.active) {
      this.cancelMining();
      return;
    }

    if (gameState.switchState === 'Switching' || gameState.isWarping) {
      this.cancelMining();
      return;
    }

    const laserLevel = getEquippedMiningLaserLevel();
    if (laserLevel <= 0) {
      this.cancelMining('采矿器已卸下，采矿中断');
      return;
    }

    const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, task.targetOre.x, task.targetOre.y);
    if (dist > CONFIG.INTERACTION_RADIUS + 8) {
      this.cancelMining('超出采矿范围，采矿中断');
      return;
    }

    if (time >= task.finishAt) {
      this.completeMining(task.targetOre, task.oreLevel, laserLevel);
    }
  }

  private completeMining(ore: Phaser.Physics.Arcade.Image, oreLevel: number, laserLevel: number): void {
    if (!ore.active) {
      this.cancelMining();
      return;
    }

    const rawYield = 1 + Math.floor((laserLevel + oreLevel) / 4);
    const yieldCount = Phaser.Math.Clamp(rawYield + Phaser.Math.Between(0, 1), 1, 3);
    const baseValue = 9 + oreLevel * 8;

    let added = 0;
    let overflow = 0;
    for (let i = 0; i < yieldCount; i += 1) {
      const chunk: InventoryItem = {
        id: `mined-ore-${Date.now()}-${i}-${Math.random()}`,
        name: `${oreLevel}级太空矿石`,
        kind: '材料',
        level: oreLevel,
        value: baseValue + Phaser.Math.Between(0, 10),
      };

      if (gameState.inventory.length < CONFIG.MAX_INVENTORY) {
        gameState.inventory.unshift(chunk);
        added += 1;
      } else {
        overflow += Math.floor(chunk.value * 0.55);
      }
    }

    if (overflow > 0) {
      gameState.money += overflow;
    }

    const pulse = this.add.circle(ore.x, ore.y, 16, 0x8b5a2b, 0.85).setDepth(70);
    this.tweens.add({
      targets: pulse,
      alpha: 0,
      scaleX: 3.2,
      scaleY: 3.2,
      duration: 280,
      onComplete: () => pulse.destroy(),
    });

    this.destroyTag(ore.getData('tag') as WorldTag | undefined);
    ore.destroy();

    this.miningTask = null;
    this.hud.showTip(`采矿完成：获得${added}块${oreLevel}级矿石${overflow > 0 ? `（折现${overflow}）` : ''}`);
  }

  private cancelMining(message?: string): void {
    if (!this.miningTask) {
      return;
    }
    this.miningTask = null;
    if (message) {
      this.hud.showTip(message);
    }
  }

  private computeMiningDurationMs(oreLevel: number, laserLevel: number): number {
    return Math.max(
      CONFIG.MINING_MIN_TIME_MS,
      CONFIG.MINING_BASE_TIME_MS + oreLevel * CONFIG.MINING_ORE_LEVEL_PENALTY_MS - laserLevel * CONFIG.MINING_LEVEL_REDUCTION_MS,
    );
  }

  private onEnemyKilled(enemy: Enemy): void {
    this.destroyTag(enemy.getData('tag') as WorldTag | undefined);
    if (enemy.hullClass === 'spaceport') {
      this.spaceportSummonCooldowns.delete(enemy.enemyId);
      this.hud.showTip('敌对空港已摧毁：援军通道中断');
    } else if (enemy.hullClass === 'turret') {
      this.hud.showTip('敌对炮塔已摧毁');
    }
    const classFactor =
      enemy.hullClass === 'titan'
        ? 7
        : enemy.hullClass === 'battlecruiser'
          ? 5
          : enemy.hullClass === 'cruiser'
            ? 4
            : enemy.hullClass === 'destroyer'
              ? 3
              : enemy.hullClass === 'frigate'
                ? 2
                : enemy.hullClass === 'fortress'
                  ? 12
                  : enemy.hullClass === 'spaceport'
                    ? 6
                    : 4;
    const moneyGain = Math.max(1, Math.round(CONFIG.ENEMY_KILL_MONEY_BASE + enemy.level * classFactor));
    gameState.money += moneyGain;

    const dropped = this.dropEnemyEquipmentLoot(enemy);
    if (Math.random() < CONFIG.FIBER_DROP_CHANCE) {
      this.dropFiberItem(enemy);
    }
    if (enemy.hullClass === 'fortress' || enemy.getData('isHostileStation')) {
      this.dropFortressRewards(enemy);
      this.hud.showTip(`敌对空间站被摧毁：获得据点奖励（装备掉落${dropped}，赏金+${moneyGain}）`);
      return;
    }
    this.hud.showTip(`击毁${this.getEnemyDisplayName(enemy.hullClass as SpaceEnemyKind)}：赏金+${moneyGain}`);
  }

  private dropFiberItem(enemy: Enemy): void {
    const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
    const radius = Phaser.Math.Between(14, 32);
    const x = Phaser.Math.Clamp(enemy.x + Math.cos(angle) * radius, 30, CONFIG.SPACE_WIDTH - 30);
    const y = Phaser.Math.Clamp(enemy.y + Math.sin(angle) * radius, 30, CONFIG.SPACE_HEIGHT - 30);
    this.spawnPickup('道具', x, y, 1, this.createFiberItem());
  }

  private createFiberItem(): InventoryItem {
    return {
      id: `fiber-${Date.now()}-${Math.random()}`,
      name: '纤维',
      kind: '货物',
      level: 1,
      consumableId: 'fiber',
      usable: true,
      value: 680,
    };
  }

  private dropFortressRewards(enemy: Enemy): void {
    const moneyReward = Phaser.Math.Between(1200, 2600);
    gameState.money += moneyReward;

    const equipmentCount = Phaser.Math.Between(10, 16);
    for (let i = 0; i < equipmentCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(24, 120);
      const level = Phaser.Math.Clamp(enemy.level + Phaser.Math.Between(-1, 1), 4, 6);
      const slotPick: Array<FixedSlotType | '通用'> = ['高槽', '中槽', '低槽', '改装槽', '无人机槽', '通用'];
      const slot = slotPick[Phaser.Math.Between(0, slotPick.length - 1)];
      const loot = this.createRandomEquipmentItem(level, slot, { prefix: '敌站战利品' });
      this.spawnPickup(
        '装备',
        Phaser.Math.Clamp(enemy.x + Math.cos(angle) * radius, 40, CONFIG.SPACE_WIDTH - 40),
        Phaser.Math.Clamp(enemy.y + Math.sin(angle) * radius, 40, CONFIG.SPACE_HEIGHT - 40),
        level,
        loot,
      );
    }

    if (Math.random() < CONFIG.FORTRESS_BLUEPRINT_DROP_CHANCE) {
      const tier = pickRandomBlueprintTier();
      const blueprint = createManufacturingBlueprintItem(pickRandomBlueprintKey(), tier, '战利品');
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(38, 132);
      this.spawnPickup(
        '道具',
        Phaser.Math.Clamp(enemy.x + Math.cos(angle) * radius, 40, CONFIG.SPACE_WIDTH - 40),
        Phaser.Math.Clamp(enemy.y + Math.sin(angle) * radius, 40, CONFIG.SPACE_HEIGHT - 40),
        blueprint.level,
        blueprint,
      );
      this.hud.showTip(`据点掉落：${blueprint.name}`);
    }
  }

  private levelName(level: number): string {
    const names = ['白', '绿', '蓝', '紫', '黄', '红'];
    return names[Phaser.Math.Clamp(Math.floor(level) - 1, 0, names.length - 1)];
  }

  private createRandomEquipmentItem(
    level: number,
    forcedSlotType?: FixedSlotType | '通用',
    options?: { prefix?: string; allowMining?: boolean },
  ): InventoryItem {
    return createRandomCatalogEquipment(level, forcedSlotType, options);
  }

  private generateEnemyEquipment(enemy: Enemy, guardian: boolean): InventoryItem[] {
    const gear: InventoryItem[] = [];
    const level = enemy.level;

    const pushBySlot = (slotType: FixedSlotType | '通用', count: number, fillChance: number): void => {
      for (let i = 0; i < count; i += 1) {
        if (Math.random() > fillChance) {
          continue;
        }
        const randomLevel = Phaser.Math.Clamp(level + Phaser.Math.Between(-1, guardian ? 2 : 1), 1, 6);
        gear.push(
          this.createRandomEquipmentItem(randomLevel, slotType, {
            prefix: guardian ? '守卫' : '敌方',
            allowMining: false,
          }),
        );
      }
    };

    const slotLayout = enemy.slotLayout;
    if (enemy.hullClass === 'fortress') {
      pushBySlot('高槽', slotLayout.highSlots, 1);
      pushBySlot('中槽', slotLayout.midSlots, 1);
      pushBySlot('低槽', slotLayout.lowSlots, 1);
      return gear;
    }

    const highFill = enemy.hullClass === 'titan' ? 0.95 : guardian ? 0.82 : 0.68;
    const midFill = enemy.hullClass === 'destroyer' ? 0.92 : guardian ? 0.76 : 0.62;
    const lowFill = enemy.tankType === 'armor' ? 0.86 : 0.7;

    pushBySlot('高槽', slotLayout.highSlots, highFill);
    pushBySlot('中槽', slotLayout.midSlots, midFill);
    pushBySlot('低槽', slotLayout.lowSlots, lowFill);

    const rigCount = enemy.hullClass === 'titan' ? 4 : enemy.hullClass === 'battlecruiser' ? 3 : 2;
    pushBySlot('改装槽', rigCount, guardian ? 0.65 : 0.48);
    if (enemy.hullClass === 'frigate' || enemy.hullClass === 'destroyer') {
      pushBySlot('无人机槽', Phaser.Math.Between(0, 1), 0.42);
    } else {
      pushBySlot('无人机槽', Phaser.Math.Between(1, 3), 0.52);
    }

    return gear;
  }

  private applyEnemyEquipmentBonuses(enemy: Enemy, equipment: InventoryItem[]): void {
    if (equipment.length === 0) {
      return;
    }

    let attackBonus = 0;
    let hpBonus = 0;
    let armorBonus = 0;
    let shieldBonus = 0;
    let rangeBonus = 0;
    let attackSpeedBonus = 0;
    let armorResistBonus = 0;
    let shieldResistBonus = 0;
    let hullResistBonus = 0;
    let remoteRepairBonus = 0;
    let energyBonus = 0;
    let energyRegenBonus = 0;

    for (const item of equipment) {
      attackBonus += item.attackBonus ?? 0;
      hpBonus += item.hpBonus ?? 0;
      armorBonus += item.armorBonus ?? 0;
      shieldBonus += item.shieldBonus ?? 0;
      rangeBonus += item.attackRangeBonus ?? 0;
      attackSpeedBonus += item.attackSpeedBonus ?? 0;
      armorResistBonus += item.armorResistBonus ?? 0;
      shieldResistBonus += item.shieldResistBonus ?? 0;
      hullResistBonus += item.hullResistBonus ?? 0;
      remoteRepairBonus += (item.remoteArmorRepairBonus ?? 0) + (item.remoteShieldRepairBonus ?? 0) + (item.remoteEnergyRepairBonus ?? 0);
      energyBonus += item.energyBonus ?? 0;
      energyRegenBonus += item.energyRegenBonus ?? 0;
    }

    enemy.stats.attack += attackBonus * 0.42;
    enemy.stats.maxHp += hpBonus * 0.74;
    enemy.stats.maxArmor += armorBonus * 0.78;
    enemy.stats.maxShield += shieldBonus * 0.78;
    enemy.attackRange = Math.max(CONFIG.ENEMY_ATTACK_RANGE, enemy.attackRange + rangeBonus * 0.55);
    enemy.stats.attackSpeed = Phaser.Math.Clamp(
      enemy.stats.attackSpeed + attackSpeedBonus * 0.015,
      0.05,
      CONFIG.ENEMY_MAX_ATTACK_RATE_PER_SEC,
    );
    enemy.stats.armorResist = Phaser.Math.Clamp(enemy.stats.armorResist + armorResistBonus * 0.16, 0, 0.85);
    enemy.stats.shieldResist = Phaser.Math.Clamp(enemy.stats.shieldResist + shieldResistBonus * 0.16, 0, 0.85);
    enemy.stats.hullResist = Phaser.Math.Clamp(enemy.stats.hullResist + hullResistBonus * 0.13, 0, 0.85);
    enemy.stats.remoteRepairPower += remoteRepairBonus * 0.28;
    enemy.stats.maxEnergy += energyBonus * 0.52;
    enemy.stats.energyRegen += energyRegenBonus * 0.2;
    enemy.stats.hp = enemy.stats.maxHp;
    enemy.stats.armor = enemy.stats.maxArmor;
    enemy.stats.shield = enemy.stats.maxShield;
    enemy.stats.energy = enemy.stats.maxEnergy;
  }

  private dropEnemyEquipmentLoot(enemy: Enemy): number {
    const equipment = (enemy.getData('npcEquipment') as InventoryItem[] | undefined) ?? [];
    if (equipment.length === 0) {
      return 0;
    }

    let dropped = 0;
    equipment.forEach((item, idx) => {
      const dropChance = item.level >= 5 ? CONFIG.ENEMY_DROP_CHANCE_HIGH_LEVEL : CONFIG.ENEMY_DROP_CHANCE_NORMAL;
      if (Math.random() > dropChance) {
        return;
      }
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const dist = Phaser.Math.Between(10, 34);
      const x = Phaser.Math.Clamp(enemy.x + Math.cos(angle) * dist, 20, CONFIG.SPACE_WIDTH - 20);
      const y = Phaser.Math.Clamp(enemy.y + Math.sin(angle) * dist, 20, CONFIG.SPACE_HEIGHT - 20);
      this.spawnPickup(
        '装备',
        x,
        y,
        item.level,
        {
          ...item,
          id: `loot-${enemy.enemyId}-${idx}-${Date.now()}-${Math.random()}`,
        },
      );
      dropped += 1;
    });

    return dropped;
  }

  private createEnemy(
    x: number,
    y: number,
    level: number,
    kind: SpaceEnemyKind,
    labelPrefix: string,
    guardianChestId?: string,
    tankType?: EnemyTankType,
  ): Enemy {
    const enemy = new Enemy(this, x, y, level, kind, tankType);
    const npcEquipment = this.generateEnemyEquipment(enemy, Boolean(guardianChestId) || kind === 'fortress');
    enemy.setData('npcEquipment', npcEquipment);
    this.applyEnemyEquipmentBonuses(enemy, npcEquipment);
    this.enemies.add(enemy);
    const isFortress = kind === 'fortress';
    const isStructure = kind === 'fortress' || kind === 'turret' || kind === 'spaceport';
    const tankSuffix = isStructure ? '' : enemy.tankType === 'shield' ? '（盾专精）' : '（甲专精）';
    const tagText = isFortress
      ? `敌对空间站Lv${enemy.level}`
      : guardianChestId
        ? `守卫Lv${enemy.level}${tankSuffix}`
        : `${labelPrefix}Lv${enemy.level}${tankSuffix}`;
    const tagWidth = isFortress ? 110 : kind === 'spaceport' ? 104 : kind === 'turret' ? 98 : guardianChestId ? 94 : 102;
    const tagOffset = isFortress ? CONFIG.HOSTILE_STATION_RADIUS + 22 : kind === 'spaceport' ? 34 : kind === 'turret' ? 28 : 30;
    enemy.setData('tag', this.createTag(tagText, tagWidth, tagOffset, true));

    if (guardianChestId) {
      enemy.setData('guardianChestId', guardianChestId);
    }

    return enemy;
  }

  private spawnChestGuards(chestId: string, x: number, y: number, chestLevel: number): void {
    const activeEnemies = this.enemies.countActive(true);
    const spawnBudget = Math.max(0, SpaceScene.SPACE_ENEMY_HARD_CAP - activeEnemies);
    if (spawnBudget <= 0) {
      return;
    }

    const guardCount = Math.min(Phaser.Math.Between(10, 30), spawnBudget);
    for (let i = 0; i < guardCount; i += 1) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const radius = Phaser.Math.Between(110, 230);
      const gx = Phaser.Math.Clamp(x + Math.cos(angle) * radius, 30, CONFIG.SPACE_WIDTH - 30);
      const gy = Phaser.Math.Clamp(y + Math.sin(angle) * radius, 30, CONFIG.SPACE_HEIGHT - 30);
      const guardLevel = Phaser.Math.Clamp(chestLevel + Phaser.Math.Between(-1, 2), 1, 6);
      const kind = this.pickRandomCombatEnemyKind();
      this.createEnemy(gx, gy, guardLevel, kind, `守卫-${this.getEnemyDisplayName(kind)}`, chestId, this.pickRandomEnemyTankType());
    }
  }

  private createChestGuardRing(x: number, y: number): Phaser.GameObjects.Arc {
    const ring = this.add.circle(x, y, CONFIG.CHEST_GUARD_RING_RADIUS, 0x000000, 0).setDepth(9);
    ring.setStrokeStyle(2, 0xf87171, 0.55);

    this.tweens.add({
      targets: ring,
      alpha: { from: 0.45, to: 0.85 },
      yoyo: true,
      repeat: -1,
      duration: 900,
    });

    return ring;
  }

  private findChestAt(worldX: number, worldY: number): Phaser.Physics.Arcade.Image | null {
    let selected: Phaser.Physics.Arcade.Image | null = null;
    let minDist = Number.POSITIVE_INFINITY;

    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      if (!item.active) {
        return;
      }
      if (item.getData('pickupType') !== '宝箱') {
        return;
      }
      const d = Phaser.Math.Distance.Between(worldX, worldY, item.x, item.y);
      const threshold = Math.max(24, item.displayWidth * 0.55);
      if (d <= threshold && d < minDist) {
        minDist = d;
        selected = item;
      }
    });

    return selected;
  }

  private countAliveGuardians(chestId: string): number {
    let alive = 0;
    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      if (!enemy.active || !enemy.isAlive()) {
        return;
      }
      if (enemy.getData('guardianChestId') === chestId) {
        alive += 1;
      }
    });
    return alive;
  }

  private openChest(chest: Phaser.Physics.Arcade.Image): void {
    if (!chest.active) {
      return;
    }

    const chestId = chest.getData('chestId') as string | undefined;
    const guards = chestId ? this.countAliveGuardians(chestId) : 0;
    if (guards > 0) {
      this.hud.showTip(`守卫未清理完成（剩余${guards}）`);
      return;
    }

    const moneyGain = Phaser.Math.Between(380, 920);
    gameState.money += moneyGain;

    let equipAdded = 0;
    let materialAdded = 0;
    let overflowValue = 0;

    const equipmentLoot = this.buildRichChestLoot();
    for (const loot of equipmentLoot) {
      if (gameState.inventory.length < CONFIG.MAX_INVENTORY) {
        gameState.inventory.unshift(loot);
        equipAdded += 1;
      } else {
        overflowValue += Math.floor(loot.value * 0.55);
      }
    }

    const materialCount = Phaser.Math.Between(3, 6);
    for (let i = 0; i < materialCount; i += 1) {
      const mat: InventoryItem = {
        id: `chest-mat-${Date.now()}-${Math.random()}`,
        name: '高能矿簇',
        kind: '材料',
        level: Phaser.Math.Between(3, 6),
        value: Phaser.Math.Between(24, 52),
      };
      if (gameState.inventory.length < CONFIG.MAX_INVENTORY) {
        gameState.inventory.unshift(mat);
        materialAdded += 1;
      } else {
        overflowValue += Math.floor(mat.value * 0.55);
      }
    }

    if (overflowValue > 0) {
      gameState.money += overflowValue;
    }

    const pulse = this.add.circle(chest.x, chest.y, 20, 0xffd700, 0.85).setDepth(70);
    this.tweens.add({
      targets: pulse,
      alpha: 0,
      scaleX: 5,
      scaleY: 5,
      duration: 380,
      onComplete: () => pulse.destroy(),
    });

    const guardRing = chest.getData('guardRing') as Phaser.GameObjects.Arc | undefined;
    guardRing?.destroy();
    this.destroyTag(chest.getData('tag') as WorldTag | undefined);
    chest.destroy();

    this.hud.showTip(
      `开启宝箱：金钱+${moneyGain}${overflowValue > 0 ? `（折现${overflowValue}）` : ''}，装备+${equipAdded}，材料+${materialAdded}`,
    );
  }

  private buildRichChestLoot(): InventoryItem[] {
    const loot: InventoryItem[] = [];
    const equipCount = Phaser.Math.Between(5, 9);
    const slotTypes: Array<FixedSlotType | '通用'> = ['高槽', '中槽', '低槽', '无人机槽', '改装槽', '通用'];

    for (let i = 0; i < equipCount; i += 1) {
      const level = i < 4 ? Phaser.Math.Between(5, 6) : Phaser.Math.Between(3, 6);
      const slot = slotTypes[Phaser.Math.Between(0, slotTypes.length - 1)];
      loot.push(
        this.createRandomEquipmentItem(level, slot, {
          prefix: '宝箱',
        }),
      );
    }

    return loot;
  }

  private onPlayerDeath(): void {
    gameState.playerStats.hp = gameState.playerStats.maxHp;
    gameState.playerStats.armor = gameState.playerStats.maxArmor;
    gameState.playerStats.shield = gameState.playerStats.maxShield;
    gameState.playerStats.energy = gameState.playerStats.maxEnergy;
    gameState.playerStationPosition = { x: CONFIG.STATION_CENTER_X, y: CONFIG.STATION_CENTER_Y };
    gameState.isWarping = false;

    beginSceneSwitch(this, SCENE_KEYS.STATION, { respawn: true }, () => {
      this.hud.showTip('复活切换超时，已回退可操作状态');
    });
  }

  private findEnemyAt(worldX: number, worldY: number): Enemy | null {
    let selected: Enemy | null = null;
    let minDist = Number.POSITIVE_INFINITY;

    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      if (!enemy.active) {
        return;
      }
      const d = Phaser.Math.Distance.Between(worldX, worldY, enemy.x, enemy.y);
      const threshold = enemy.kind === 'fortress' ? CONFIG.HOSTILE_STATION_RADIUS + 18 : Math.max(26, enemy.displayWidth * 0.45);
      if (d > threshold) {
        return;
      }
      if (d < minDist) {
        minDist = d;
        selected = enemy;
      }
    });

    return selected;
  }

  private findFriendlyNpcAt(worldX: number, worldY: number): NPC | null {
    let selected: NPC | null = null;
    let minDist = Number.POSITIVE_INFINITY;

    for (const npc of this.friendlyNpcs) {
      if (!npc.active) {
        continue;
      }
      const d = Phaser.Math.Distance.Between(worldX, worldY, npc.x, npc.y);
      const threshold = Math.max(24, npc.displayWidth * 0.45);
      if (d <= threshold && d < minDist) {
        minDist = d;
        selected = npc;
      }
    }

    return selected;
  }

  private createEntityTags(): void {
    this.playerTag = this.createTag('玩家飞船', 56, 34, true);
    this.stationTag = this.createTag('空间站', 66, 36, true);
    this.wormholeTag = this.createTag(this.getWormholeDisplayName(), 88, 36, true);

    this.updateTag(this.stationTag, this.stationEntity.x, this.stationEntity.y, 1);
    if (gameState.wormholeNode.active) {
      this.updateTag(this.wormholeTag, this.wormholeEntity.x, this.wormholeEntity.y, 1);
    } else {
      this.wormholeTag.label.setVisible(false);
      this.setTagLayersVisible(this.wormholeTag, false);
    }
  }

  private updateEntityTags(): void {
    const hidePlayerHpBars = gameState.playerMovementLocked;
    this.updateTag(this.playerTag, this.player.x, this.player.y, {
      shield: gameState.playerStats.shield / Math.max(1, gameState.playerStats.maxShield),
      armor: gameState.playerStats.armor / Math.max(1, gameState.playerStats.maxArmor),
      hp: gameState.playerStats.hp / Math.max(1, gameState.playerStats.maxHp),
    });
    this.setTagLayersVisible(this.playerTag, !hidePlayerHpBars);

    for (const npc of this.friendlyNpcs) {
      const tag = npc.getData('tag') as WorldTag | undefined;
      if (!tag || !npc.active) {
        continue;
      }
      this.updateTag(tag, npc.x, npc.y, 1);
    }

    this.enemies.getChildren().forEach((obj) => {
      const enemy = obj as Enemy;
      const tag = enemy.getData('tag') as WorldTag | undefined;
      if (!tag) {
        return;
      }

      if (!enemy.active || !enemy.isAlive()) {
        this.destroyTag(tag);
        enemy.setData('tag', undefined);
        return;
      }

      this.updateTag(tag, enemy.x, enemy.y, {
        shield: enemy.stats.shield / Math.max(1, enemy.stats.maxShield),
        armor: enemy.stats.armor / Math.max(1, enemy.stats.maxArmor),
        hp: enemy.stats.hp / Math.max(1, enemy.stats.maxHp),
      });
    });

    this.pickups.getChildren().forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      const tag = item.getData('tag') as WorldTag | undefined;
      const guardRing = item.getData('guardRing') as Phaser.GameObjects.Arc | undefined;
      if (!tag) {
        return;
      }
      if (!item.active) {
        this.destroyTag(tag);
        guardRing?.destroy();
        item.setData('tag', undefined);
        return;
      }
      const inCameraRange = this.isWorldPointNearCamera(item.x, item.y);
      tag.label.setVisible(inCameraRange);
      guardRing?.setVisible(inCameraRange);
      if (!inCameraRange) {
        return;
      }

      const type = item.getData('pickupType') as PickupType;
      if (type === '宝箱') {
        const chestId = item.getData('chestId') as string | undefined;
        const guards = chestId ? this.countAliveGuardians(chestId) : 0;
        tag.label.setText(guards > 0 ? `宝箱（守卫${guards}）` : '宝箱（可开启）');
        if (guardRing) {
          guardRing.setPosition(item.x, item.y);
          guardRing.setStrokeStyle(guards > 0 ? 2 : 2, guards > 0 ? 0xf87171 : 0x4ade80, guards > 0 ? 0.65 : 0.72);
        }
      } else if (type === '矿石') {
        const oreLevel = Number(item.getData('level')) || 1;
        if (this.miningTask?.targetOre === item) {
          const total = this.computeMiningDurationMs(oreLevel, this.miningTask.laserLevel);
          const remain = Math.max(0, this.miningTask.finishAt - this.time.now);
          const ratio = Phaser.Math.Clamp(1 - remain / total, 0, 1);
          tag.label.setText(`${oreLevel}级矿石（采集中${Math.round(ratio * 100)}%）`);
        } else {
          tag.label.setText(`${oreLevel}级矿石`);
        }
      }

      this.updateTag(tag, item.x, item.y, 1);
    });

    if (gameState.wormholeNode.active) {
      this.wormholeTag.label.setText(this.getWormholeDisplayName());
      this.wormholeTag.label.setVisible(true);
      this.setTagLayersVisible(this.wormholeTag, true);
      this.updateTag(this.wormholeTag, this.wormholeEntity.x, this.wormholeEntity.y, 1);
    } else {
      this.wormholeTag.label.setVisible(false);
      this.setTagLayersVisible(this.wormholeTag, false);
    }

    this.warpBanner.setPosition(this.scale.width / 2, 96);
  }

  private syncWormholeEntityFromState(): void {
    const node = gameState.wormholeNode;
    const tierCfg = WORMHOLE_TIER_CONFIG[node.tier] ?? WORMHOLE_TIER_CONFIG[1];

    this.wormholeEntity.setPosition(node.x, node.y);
    this.wormholeEntity.setTint(tierCfg.color);

    const body = this.wormholeEntity.body as Phaser.Physics.Arcade.StaticBody | undefined;
    if (node.active) {
      this.wormholeEntity.setActive(true).setVisible(true);
      if (body) {
        body.enable = true;
        body.updateFromGameObject();
      }
      return;
    }

    this.wormholeEntity.setActive(false).setVisible(false);
    if (body) {
      body.enable = false;
    }
  }

  private getWormholeDisplayName(): string {
    const cfg = WORMHOLE_TIER_CONFIG[gameState.wormholeNode.tier] ?? WORMHOLE_TIER_CONFIG[1];
    return `虫洞·${cfg.name}`;
  }

  private consumePendingWormholeSettlement(): void {
    const settlement = gameState.pendingWormholeSettlement;
    if (!settlement) {
      return;
    }

    this.hud.showTip(settlement.summaryText);
    this.showWarpBanner(settlement.summaryText, '#fde68a', 2100);
    gameState.pendingWormholeSettlement = null;
  }

  private createAttackRangeIndicator(): void {
    this.attackRangeGfx = this.add.graphics().setDepth(22);
  }

  private updateAttackRangeIndicator(delta: number): void {
    if (!this.attackRangeGfx || !this.player.active) {
      return;
    }

    const range = Math.max(CONFIG.PLAYER_ATTACK_RANGE, this.combatSystem.getPlayerAutoAttackRange());
    const activeModuleOn = Object.keys(gameState.activeModuleStates).length > 0;
    this.attackRangeDashPhase = (this.attackRangeDashPhase + delta * 0.0016) % (Math.PI * 2);
    this.drawDashedCircle(
      this.attackRangeGfx,
      this.player.x,
      this.player.y,
      range,
      this.attackRangeDashPhase,
      activeModuleOn ? 0x67e8f9 : 0xcbd5ff,
      activeModuleOn ? 0.55 : 0.24,
      activeModuleOn ? 1.6 : 1,
    );

    if (!activeModuleOn) {
      return;
    }

    const pulse = (Math.sin(this.attackRangeDashPhase * 2.2) + 1) * 0.5;
    this.attackRangeGfx.lineStyle(2.6, 0x34d399, 0.36 + pulse * 0.42);
    this.attackRangeGfx.strokeCircle(this.player.x, this.player.y, range);
    this.attackRangeGfx.lineStyle(1.4, 0xfef08a, 0.24 + pulse * 0.32);
    this.attackRangeGfx.strokeCircle(this.player.x, this.player.y, range + 7);
  }

  private drawDashedCircle(
    gfx: Phaser.GameObjects.Graphics,
    centerX: number,
    centerY: number,
    radius: number,
    phase: number,
    color: number,
    alpha: number,
    lineWidth = 1,
  ): void {
    gfx.clear();
    if (radius <= 0) {
      return;
    }

    const dashLength = 10;
    const gapLength = 8;
    const circumference = Math.max(1, Math.PI * 2 * radius);
    const stepCount = Math.max(32, Math.floor(circumference / (dashLength + gapLength)));
    const stepAngle = (Math.PI * 2) / stepCount;
    const dashAngle = stepAngle * (dashLength / (dashLength + gapLength));

    gfx.lineStyle(lineWidth, color, alpha);
    for (let i = 0; i < stepCount; i += 1) {
      const start = phase + i * stepAngle;
      const end = start + dashAngle;
      gfx.beginPath();
      gfx.arc(centerX, centerY, radius, start, end, false);
      gfx.strokePath();
    }
  }

  private createImpactOverlay(): void {
    this.impactOverlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0xfef2f2, 0)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2520);
  }

  private triggerEnemyImpactFeedback(enemy: Enemy, killed: boolean): void {
    const now = this.time.now;
    const minGap = killed ? 80 : 120;
    if (now - this.lastEnemyImpactAt < minGap) {
      return;
    }
    this.lastEnemyImpactAt = now;

    if (killed) {
      this.cameras.main.shake(CONFIG.ENEMY_KILL_SHAKE_MS, CONFIG.ENEMY_KILL_SHAKE_INTENSITY);
    } else {
      this.cameras.main.shake(CONFIG.ENEMY_HIT_SHAKE_MS, CONFIG.ENEMY_HIT_SHAKE_INTENSITY);
    }

    this.impactOverlay.fillColor = killed ? 0xffffff : 0xfffbeb;
    this.impactOverlay.setAlpha(killed ? 0.24 : 0.12);
    this.tweens.killTweensOf(this.impactOverlay);
    this.tweens.add({
      targets: this.impactOverlay,
      alpha: 0,
      duration: killed ? 160 : 110,
      ease: 'Quad.Out',
    });

    const spark = this.add.circle(enemy.x, enemy.y, killed ? 13 : 9, killed ? 0xfff1a8 : 0xffffff, 0.9).setDepth(72);
    this.tweens.add({
      targets: spark,
      alpha: 0,
      scaleX: killed ? 3.6 : 2.2,
      scaleY: killed ? 3.6 : 2.2,
      duration: killed ? 210 : 130,
      onComplete: () => spark.destroy(),
    });
  }

  private handleViewportResize(): void {
    if (this.impactOverlay) {
      this.impactOverlay.setSize(this.scale.width, this.scale.height);
    }
  }

  private handleWheelZoom(
    pointer: Phaser.Input.Pointer,
    _gameObjects: Phaser.GameObjects.GameObject[],
    _deltaX: number,
    deltaY: number,
  ): void {
    if (this.hud.handleInventoryWheel(pointer.x, pointer.y, deltaY)) {
      return;
    }
    const camera = this.cameras.main;
    const step = 0.1;
    const nextZoom = Phaser.Math.Clamp(camera.zoom - Math.sign(deltaY) * step, 0.65, 2);
    if (Math.abs(nextZoom - camera.zoom) < 0.0001) {
      return;
    }
    camera.setZoom(nextZoom);
    this.hud.setZoomCompensation(nextZoom);
  }

  private createWarpBanner(): void {
    this.warpBanner = this.add
      .text(this.scale.width / 2, 96, '', {
        fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
        fontSize: '30px',
        color: '#a5f3fc',
        stroke: '#0f172a',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(2450)
      .setAlpha(0);
  }

  private showWarpBanner(text: string, color = '#a5f3fc', autoHideMs?: number): void {
    this.warpBanner.setText(text);
    this.warpBanner.setColor(color);
    this.warpBanner.setAlpha(1);

    if (autoHideMs) {
      this.time.delayedCall(autoHideMs, () => {
        this.tweens.add({
          targets: this.warpBanner,
          alpha: 0,
          duration: 180,
        });
      });
    }
  }

  private createTag(name: string, barWidth: number, yOffset: number, withBar: boolean): WorldTag {
    const label = this.add
      .text(0, 0, name, {
        fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
        fontSize: '12px',
        color: '#e2e8f0',
        stroke: '#020617',
        strokeThickness: 3,
      })
      .setDepth(60)
      .setOrigin(0.5, 0.5);

    if (!withBar) {
      return { label, barWidth, yOffset };
    }

    const layerDefs = [
      { color: 0x38bdf8, yOffset: 8 },  // 蓝盾
      { color: 0xffffff, yOffset: 14 }, // 白甲
      { color: 0x22c55e, yOffset: 20 }, // 绿血
    ];
    const layers = layerDefs.map((def) => {
      const bg = this.add.rectangle(0, 0, barWidth, 4, 0x111827, 0.95).setDepth(60).setOrigin(0.5, 0.5);
      const fill = this.add.rectangle(0, 0, barWidth, 2, def.color, 1).setDepth(61).setOrigin(0, 0.5);
      return {
        bg,
        fill,
        color: def.color,
        yOffset: def.yOffset,
      };
    });

    return {
      label,
      layers,
      barWidth,
      yOffset,
    };
  }

  private isWorldPointNearCamera(x: number, y: number, padding = CONFIG.SPACE_TAG_CULL_PADDING): boolean {
    const worldView = this.cameras.main.worldView;
    return (
      x >= worldView.left - padding &&
      x <= worldView.right + padding &&
      y >= worldView.top - padding &&
      y <= worldView.bottom + padding
    );
  }

  private updateTag(tag: WorldTag, x: number, y: number, ratios: number | LayerRatios): void {
    const visible = this.isWorldPointNearCamera(x, y);
    tag.label.setVisible(visible);
    this.setTagLayersVisible(tag, visible);
    if (!visible) {
      return;
    }

    tag.label.setPosition(x, y - tag.yOffset);

    if (tag.layers && tag.layers.length > 0) {
      const layerRatios: LayerRatios =
        typeof ratios === 'number'
          ? { shield: ratios, armor: ratios, hp: ratios }
          : ratios;

      const values = [layerRatios.shield, layerRatios.armor, layerRatios.hp];
      tag.layers.forEach((layer, index) => {
        layer.bg.setPosition(x, y - tag.yOffset + layer.yOffset);
        layer.fill.setPosition(x - tag.barWidth / 2, y - tag.yOffset + layer.yOffset);
        layer.fill.width = Phaser.Math.Clamp(values[index] ?? 0, 0, 1) * tag.barWidth;
        layer.fill.fillColor = layer.color;
      });
    }
  }

  private setTagLayersVisible(tag: WorldTag, visible: boolean): void {
    tag.layers?.forEach((layer) => {
      layer.bg.setVisible(visible);
      layer.fill.setVisible(visible);
    });
  }

  private destroyTag(tag?: WorldTag): void {
    if (!tag) {
      return;
    }
    tag.label.destroy();
    tag.layers?.forEach((layer) => {
      layer.bg.destroy();
      layer.fill.destroy();
    });
  }

  private getGroupChildrenSafe(group?: Phaser.GameObjects.Group | Phaser.Physics.Arcade.Group): Phaser.GameObjects.GameObject[] {
    const entries = (group as unknown as { children?: { entries?: Phaser.GameObjects.GameObject[] } } | undefined)?.children?.entries;
    if (!Array.isArray(entries)) {
      return [];
    }
    return [...entries];
  }

  private destroyAllTags(): void {
    this.destroyTag(this.playerTag);
    this.destroyTag(this.stationTag);
    this.destroyTag(this.wormholeTag);
    this.friendlyNpcs.forEach((npc) => this.destroyTag(npc.getData('tag') as WorldTag | undefined));

    this.getGroupChildrenSafe(this.enemies).forEach((obj) => this.destroyTag((obj as Enemy).getData('tag') as WorldTag | undefined));
    this.getGroupChildrenSafe(this.pickups).forEach((obj) => {
      const item = obj as Phaser.Physics.Arcade.Image;
      this.destroyTag(item.getData('tag') as WorldTag | undefined);
      const guardRing = item.getData('guardRing') as Phaser.GameObjects.Arc | undefined;
      guardRing?.destroy();
    });
  }
}








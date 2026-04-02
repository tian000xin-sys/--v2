/**
 * 模块：src/scene/WormholeScene.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, SCENE_KEYS, WormholeTier, WORMHOLE_TIER_CONFIG } from '../data/config';
import { Enemy, EnemyTankType } from '../entities/Enemy';
import { createMutaplasmidItem, createWormholeCatalogEquipment } from '../data/equipmentCatalog';
import { Player } from '../entities/Player';
import {
  createDefaultGameState,
  createRandomWormholeNode,
  gameState,
  getDroneRuntimeBonuses,
  getEquippedDroneModules,
  getCurrentPlayerSpeed,
  hasDroneModuleEquipped,
  InventoryItem,
  regeneratePlayerEnergy,
  replaceGameState,
  updateConsumableEffects,
  updateActiveModules,
  WormholeSettlementSummary,
} from '../state/gameState';
import { AutoAttackSystem } from '../systems/AutoAttackSystem';
import { CollisionSystem } from '../systems/CollisionSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { InteractionSystem } from '../systems/InteractionSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { HUD } from '../ui/HUD';
import { ensurePlaceholderTextures, resolveTexture } from '../utils/placeholderTextures';
import { beginSceneSwitch, markSceneReady } from '../utils/sceneSwitch';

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

interface WormholeSceneData {
  returnX?: number;
  returnY?: number;
  wormholeId?: string;
  wormholeTier?: WormholeTier;
  mode?: 'normal' | 'fiber';
}

interface OrbitTask {
  centerX: number;
  centerY: number;
  radius: number;
  angle: number;
  clockwise: boolean;
}

export class WormholeScene extends Phaser.Scene {
  private player!: Player;
  private enemies!: Phaser.Physics.Arcade.Group;
  private gate!: Phaser.Physics.Arcade.Image;

  private hud!: HUD;
  private interactionSystem!: InteractionSystem;
  private saveSystem!: SaveSystem;
  private combatSystem!: CombatSystem;
  private autoAttackSystem!: AutoAttackSystem;

  private moveKeys!: { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key };
  private onEscKeyDown?: () => void;
  private onFKeyDown?: () => void;
  private onRKeyDown?: () => void;

  private returnX = CONFIG.SPACE_STATION_X;
  private returnY = CONFIG.SPACE_STATION_Y + 260;
  private wormholeId = '';
  private tier: WormholeTier = 1;
  private mode: 'normal' | 'fiber' = 'normal';
  private worldWidth = CONFIG.WORMHOLE_WORLD_WIDTH;
  private worldHeight = CONFIG.WORMHOLE_WORLD_HEIGHT;
  private cleared = false;
  private defeatedEnemies = 0;
  private nextFiberSpawnAt = 0;
  private readonly droneActionCooldowns = new Map<string, number>();

  private attackRangeGfx!: Phaser.GameObjects.Graphics;
  private attackRangeDashPhase = 0;

  private statusText!: Phaser.GameObjects.Text;
  private exitingToSpace = false;
  private exitWatchdogToken: number | null = null;
  private orbitTask: OrbitTask | null = null;

  constructor() {
    super(SCENE_KEYS.WORMHOLE);
  }

  create(data: WormholeSceneData = {}): void {
    ensurePlaceholderTextures(this);
    gameState.currentScene = SCENE_KEYS.WORMHOLE;
    gameState.isWarping = false;
    gameState.enemySpeedDebuffMultiplier = 1;
    gameState.enemyResistDebuff = 0;

    this.returnX = data.returnX ?? this.returnX;
    this.returnY = data.returnY ?? this.returnY;
    this.wormholeId = data.wormholeId ?? gameState.wormholeNode.id;
    this.mode = data.mode === 'fiber' ? 'fiber' : 'normal';
    this.exitingToSpace = false;
    gameState.playerTargetEnemyId = null;
    this.clearExitWatchdog();

    const tierCandidate = Number(data.wormholeTier ?? gameState.wormholeNode.tier);
    this.tier = this.normalizeTier(tierCandidate);
    this.worldWidth = this.mode === 'fiber' ? CONFIG.FIBER_WORMHOLE_WORLD_WIDTH : CONFIG.WORMHOLE_WORLD_WIDTH;
    this.worldHeight = this.mode === 'fiber' ? CONFIG.FIBER_WORMHOLE_WORLD_HEIGHT : CONFIG.WORMHOLE_WORLD_HEIGHT;
    this.nextFiberSpawnAt = this.time.now + CONFIG.FIBER_WORMHOLE_SPAWN_INTERVAL_MS;

    this.physics.world.setBounds(0, 0, this.worldWidth, this.worldHeight);
    this.cameras.main.setBounds(0, 0, this.worldWidth, this.worldHeight);

    this.createBackground();

    const centerX = this.worldWidth / 2;
    const centerY = this.worldHeight / 2;

    this.gate = this.physics.add.staticImage(centerX, centerY, resolveTexture(this, 'wormhole', 'ring_wormhole'));
    this.gate.setScale(this.mode === 'fiber' ? 3.2 : 2.6).setDepth(9);
    this.gate.setTint(this.mode === 'fiber' ? 0x22d3ee : WORMHOLE_TIER_CONFIG[this.tier].color);

    this.player = new Player(this, centerX, centerY + 420);
    this.player.setDepth(20);

    this.enemies = this.physics.add.group();
    if (this.mode === 'fiber') {
      this.spawnFiberInitialEnemies(centerX, centerY);
    } else {
      this.spawnTierEnemies();
    }

    this.physics.add.collider(this.player, this.gate);
    this.physics.add.collider(this.player, this.enemies);
    this.physics.add.collider(this.enemies, this.enemies);

    this.hud = new HUD(this);
    this.interactionSystem = new InteractionSystem(this, this.hud);

    this.combatSystem = new CombatSystem({
      scene: this,
      player: this.player,
      enemies: this.enemies,
      onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
      onPlayerDeath: () => this.onPlayerDeath(),
      onPlayerDamaged: () => this.hud.triggerDamageFlash(),
      notify: (text) => this.hud.showTip(text),
    });
    this.autoAttackSystem = new AutoAttackSystem(this.player, this.enemies, this.combatSystem);

    this.saveSystem = new SaveSystem(this, this.hud, () => ({
      ...gameState,
      currentScene: SCENE_KEYS.WORMHOLE,
    }));
    this.saveSystem.start();

    this.moveKeys = this.input.keyboard!.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key };

    this.onEscKeyDown = () => {
      if (this.hud.handleEscape()) {
        return;
      }
      this.openSettingsMenu();
    };
    this.onFKeyDown = () => {
      if (!gameState.droneDeployed && !hasDroneModuleEquipped()) {
        this.hud.showTip('未安装无人机装备（需装入无人机槽）');
        return;
      }
      const deployed = this.player.toggleDrone(this);
      this.hud.showTip(deployed ? '无人机已发射（F收回）' : '无人机已收回');
    };
    this.onRKeyDown = () => {
      gameState.playerAutoAttackEnabled = !gameState.playerAutoAttackEnabled;
      gameState.playerTargetEnemyId = null;
      gameState.autoAttackResumeAt = 0;
      this.player.idleTurrets();
      this.player.idleAllDroneTurrets();
      this.hud.showTip(`自动开火：${gameState.playerAutoAttackEnabled ? '开启' : '关闭'}（R切换）`);
    };
    this.input.keyboard?.on('keydown-ESC', this.onEscKeyDown);
    this.input.keyboard?.on('keydown-F', this.onFKeyDown);
    this.input.keyboard?.on('keydown-R', this.onRKeyDown);

    this.interactionSystem.onRightClick((pointer) => this.handleRightClick(pointer));

    this.createAttackRangeIndicator();
    this.createStatusText();

    this.cameras.main.startFollow(this.player, true, 0.14, 0.14);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      try {
        if (this.onEscKeyDown) {
          this.input.keyboard?.off('keydown-ESC', this.onEscKeyDown);
          this.onEscKeyDown = undefined;
        }
        if (this.onFKeyDown) {
          this.input.keyboard?.off('keydown-F', this.onFKeyDown);
          this.onFKeyDown = undefined;
        }
        if (this.onRKeyDown) {
          this.input.keyboard?.off('keydown-R', this.onRKeyDown);
          this.onRKeyDown = undefined;
        }

        const enemyEntries = (((this.enemies as unknown as { children?: { entries?: Enemy[] } })?.children?.entries) ?? []) as Enemy[];
        enemyEntries.forEach((enemy) => {
          this.destroyTag(enemy.getData('tag') as WorldTag | undefined);
        });

        this.attackRangeGfx?.destroy();
        this.statusText?.destroy();
        this.player?.forceClearDrones();
        this.combatSystem?.destroy();
        this.enemies?.clear(true, true);
        this.interactionSystem?.destroy();
        this.hud?.destroy();
        this.saveSystem?.stop();
      } catch (error) {
        console.error('虫洞场景销毁流程异常：', error);
      } finally {
        this.exitingToSpace = false;
        this.orbitTask = null;
        this.droneActionCooldowns.clear();
        this.clearExitWatchdog();
      }
    });

    if (this.mode === 'fiber') {
      this.hud.showTip('已进入纤维裂隙：敌人将持续刷新，可随时右键退出');
    } else {
      this.hud.showTip(`已进入${WORMHOLE_TIER_CONFIG[this.tier].name}，清空敌人后可领取结算奖励`);
    }
    markSceneReady(this);
  }

  update(time: number, delta: number): void {
    if (this.exitingToSpace) {
      return;
    }

    this.updateOrbitMovement(delta);
    this.updateMouseHoldMoveTarget();
    this.player.updateMovement(this.moveKeys);
    this.player.updateDrone(time);

    const livingEnemies = CollisionSystem.collectLivingEnemies(this.enemies);
    for (const enemy of livingEnemies) {
      enemy.updateAI(this.player, delta);
      if (this.mode === 'fiber') {
        const body = enemy.body as Phaser.Physics.Arcade.Body | undefined;
        if (body && body.moves) {
          body.velocity.scale(0.58);
        }
      }
    }

    this.autoAttackSystem.update(time);
    this.updateDroneUtilityAI(time);
    this.combatSystem.update();
    updateConsumableEffects(Date.now());
    regeneratePlayerEnergy(delta);
    updateActiveModules(delta);
    this.updateFiberEnemySpawning(time);

    this.updateEnemyTags();
    this.updateAttackRangeIndicator(delta);
    if (this.mode === 'normal') {
      this.checkClearState(livingEnemies.length);
    }

    this.statusText.setText(
      this.mode === 'fiber'
        ? `纤维裂隙：敌群 ${livingEnemies.length}（持续刷新，可随时退出）`
        : this.cleared
          ? '副本状态：已清空，返回核心离开并领取奖励'
          : `副本状态：剩余敌人 ${livingEnemies.length}`,
    );

    this.hud.update({
      sceneTitle: this.mode === 'fiber' ? '纤维裂隙' : `${WORMHOLE_TIER_CONFIG[this.tier].name}`,
      playerX: this.player.x,
      playerY: this.player.y,
      worldWidth: this.worldWidth,
      worldHeight: this.worldHeight,
      enemies: livingEnemies,
      singularityLockInfo: this.combatSystem.getSingularityLockInfo(),
      station: { x: this.gate.x, y: this.gate.y },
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

    if (
      this.hud.isPointInInventoryPanel(pointer.x, pointer.y) ||
      this.hud.isPointInContextMenu(pointer.x, pointer.y) ||
            this.hud.isPointInMiniMap(pointer.x, pointer.y) ||
            this.hud.isPointInActiveModuleBar(pointer.x, pointer.y)
    ) {
      if (!this.orbitTask) {
        this.player.clearPointerMoveTarget(true);
      }
      return;
    }

    this.player.setPointerMoveTarget(pointer.worldX, pointer.worldY);
  }

  private updateDroneUtilityAI(time: number): void {
    if (!gameState.droneDeployed || this.player.droneSprites.length <= 0) {
      return;
    }
    const modules = getEquippedDroneModules();
    const bonuses = getDroneRuntimeBonuses();
    for (let i = 0; i < this.player.droneSprites.length; i += 1) {
      const module = modules[i];
      const drone = this.player.droneSprites[i];
      if (!module || !drone?.active) {
        continue;
      }
      if (module.role !== 'repair') {
        continue;
      }
      const moveSpeed = CONFIG.DRONE_BASE_MOVE_SPEED * bonuses.moveSpeedMultiplier * (1 + module.level * 0.03);
      const angle = time * 0.0018 + i * 1.13;
      const targetX = this.player.x + Math.cos(angle) * 32;
      const targetY = this.player.y + Math.sin(angle) * 32;
      this.player.setDroneDesiredPosition(i, targetX, targetY, moveSpeed, bonuses.controlRange);
      this.player.aimDroneTurretAt(i, this.player.x, this.player.y);

      const key = `wormhole-repair-${module.slotId}`;
      const last = this.droneActionCooldowns.get(key) ?? 0;
      const interval = CONFIG.DRONE_REPAIR_ACTION_INTERVAL_MS / Math.max(1, bonuses.repairMultiplier);
      if (time - last < Math.max(80, interval)) {
        continue;
      }
      this.droneActionCooldowns.set(key, time);
      const power = (8 + module.level * 2.4) * bonuses.repairMultiplier;
      gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + power);
      gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + power * 0.85);
    }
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
    if (this.exitingToSpace || gameState.switchState === 'Switching' || gameState.isWarping) {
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
    this.hud.showTip('已开始环绕，按WASD可取消');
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

    if (this.exitingToSpace || gameState.switchState === 'Switching' || gameState.isWarping) {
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

    const nextX = Phaser.Math.Clamp(orbit.centerX + Math.cos(orbit.angle) * orbit.radius, CONFIG.PLAYER_RADIUS, this.worldWidth - CONFIG.PLAYER_RADIUS);
    const nextY = Phaser.Math.Clamp(orbit.centerY + Math.sin(orbit.angle) * orbit.radius, CONFIG.PLAYER_RADIUS, this.worldHeight - CONFIG.PLAYER_RADIUS);
    this.player.setPointerMoveTarget(nextX, nextY);
  }

  private normalizeTier(value: number): WormholeTier {
    if (Object.prototype.hasOwnProperty.call(WORMHOLE_TIER_CONFIG, value)) {
      return value as WormholeTier;
    }
    return 1;
  }

  private createBackground(): void {
    const cfg = this.mode === 'fiber' ? { color: 0x22d3ee } : WORMHOLE_TIER_CONFIG[this.tier];
    const g = this.add.graphics();
    g.fillStyle(this.mode === 'fiber' ? 0x020b16 : 0x06020d, 1);
    g.fillRect(0, 0, this.worldWidth, this.worldHeight);

    const starCount = this.mode === 'fiber' ? 1400 : 460;
    for (let i = 0; i < starCount; i += 1) {
      g.fillStyle(cfg.color, Phaser.Math.FloatBetween(0.12, 0.48));
      g.fillCircle(
        Phaser.Math.Between(0, this.worldWidth),
        Phaser.Math.Between(0, this.worldHeight),
        Phaser.Math.Between(1, 3),
      );
    }
  }

  private spawnTierEnemies(): void {
    const cfg = WORMHOLE_TIER_CONFIG[this.tier];
    const count = Phaser.Math.Between(cfg.enemyCountMin, cfg.enemyCountMax);
    const enemyKinds = ['frigate', 'destroyer', 'cruiser', 'battlecruiser', 'titan'] as const;

    const centerX = this.worldWidth / 2;
    const centerY = this.worldHeight / 2;

    for (let i = 0; i < count; i += 1) {
      const level = Phaser.Math.Between(cfg.enemyLevelMin, cfg.enemyLevelMax);
      const roll = Math.random();
      const kind =
        roll < 0.3 ? enemyKinds[0]
        : roll < 0.5 ? enemyKinds[1]
        : roll < 0.78 ? enemyKinds[2]
        : roll < 0.94 ? enemyKinds[3]
        : enemyKinds[4];
      const tankType: EnemyTankType = Math.random() < 0.5 ? 'shield' : 'armor';

      let spawnX = centerX + Phaser.Math.Between(-780, 780);
      let spawnY = centerY + Phaser.Math.Between(-780, 780);

      for (let attempt = 0; attempt < 18; attempt += 1) {
        const x = Phaser.Math.Between(80, this.worldWidth - 80);
        const y = Phaser.Math.Between(80, this.worldHeight - 80);
        const distToCenter = Phaser.Math.Distance.Between(x, y, centerX, centerY);
        const distToPlayer = Phaser.Math.Distance.Between(x, y, centerX, centerY + 420);
        if (distToCenter > 180 && distToPlayer > 220) {
          spawnX = x;
          spawnY = y;
          break;
        }
      }

      const enemy = new Enemy(this, spawnX, spawnY, level, kind, tankType);
      const kindName =
        kind === 'frigate' ? '护卫舰'
        : kind === 'destroyer' ? '驱逐舰'
        : kind === 'cruiser' ? '巡洋舰'
        : kind === 'battlecruiser' ? '战列巡洋舰'
        : '泰坦';
      const tankName = tankType === 'shield' ? '盾专精' : '甲专精';
      enemy.setData('tag', this.createTag(`${kindName}Lv${level}(${tankName})`, 112, 30, true));
      this.enemies.add(enemy);
    }
  }

  private spawnFiberInitialEnemies(centerX: number, centerY: number): void {
    const initialCount = Phaser.Math.Between(44, 64);
    for (let i = 0; i < initialCount; i += 1) {
      this.spawnFiberEnemyAround(centerX, centerY, Phaser.Math.Between(320, 1100));
    }
  }

  private updateFiberEnemySpawning(time: number): void {
    if (this.mode !== 'fiber') {
      return;
    }
    if (time < this.nextFiberSpawnAt) {
      return;
    }
    this.nextFiberSpawnAt = time + CONFIG.FIBER_WORMHOLE_SPAWN_INTERVAL_MS;

    const alive = this.enemies.countActive(true);
    const hardCap = CONFIG.FIBER_WORMHOLE_MAX_ENEMIES;
    if (alive >= hardCap) {
      return;
    }

    const batch = Phaser.Math.Between(CONFIG.FIBER_WORMHOLE_BATCH_MIN, CONFIG.FIBER_WORMHOLE_BATCH_MAX);
    const count = Math.min(batch, hardCap - alive);
    for (let i = 0; i < count; i += 1) {
      this.spawnFiberEnemyAround(this.player.x, this.player.y, Phaser.Math.Between(420, 980));
    }
  }

  private spawnFiberEnemyAround(baseX: number, baseY: number, radius: number): void {
    const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
    const x = Phaser.Math.Clamp(baseX + Math.cos(angle) * radius, 90, this.worldWidth - 90);
    const y = Phaser.Math.Clamp(baseY + Math.sin(angle) * radius, 90, this.worldHeight - 90);

    const levelRoll = Math.random();
    const level =
      levelRoll < 0.24 ? 2
      : levelRoll < 0.5 ? 3
      : levelRoll < 0.74 ? 4
      : levelRoll < 0.9 ? 5
      : 6;

    const kindRoll = Math.random();
    const kind =
      kindRoll < 0.28 ? 'frigate'
      : kindRoll < 0.54 ? 'destroyer'
      : kindRoll < 0.78 ? 'cruiser'
      : kindRoll < 0.93 ? 'battlecruiser'
      : 'titan';
    const tankType: EnemyTankType = Math.random() < 0.5 ? 'shield' : 'armor';
    const enemy = new Enemy(this, x, y, level, kind, tankType);
    enemy.setForceChasePlayer(true);
    enemy.setData('tag', this.createTag(`裂隙敌人Lv${level}`, 102, 30, true));
    this.enemies.add(enemy);
  }

  private handleRightClick(pointer: Phaser.Input.Pointer): void {
    if (this.exitingToSpace || gameState.switchState === 'Switching') {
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

    if (this.mode === 'fiber') {
      this.interactionSystem.openMenu(pointer, [
        {
          label: '环绕该点',
          onClick: () => this.startOrbit(pointer.worldX, pointer.worldY),
        },
        {
          label: '离开纤维裂隙',
          onClick: () => this.exitToSpace(),
        },
      ]);
      return;
    }

    const clickedGate = Phaser.Math.Distance.Between(pointer.worldX, pointer.worldY, this.gate.x, this.gate.y) <= CONFIG.WORMHOLE_RADIUS * 2.8;
    if (!clickedGate) {
      this.hud.hideContextMenu();
      return;
    }

    this.interactionSystem.openMenu(pointer, [
      {
        label: this.cleared ? '离开虫洞（领取结算）' : '离开虫洞（放弃结算）',
        onClick: () => this.exitToSpace(),
      },
    ]);
  }

  private checkClearState(livingCount: number): void {
    if (this.cleared || livingCount > 0) {
      return;
    }

    this.cleared = true;
    const cfg = WORMHOLE_TIER_CONFIG[this.tier];

    const clearPulse = this.add.circle(this.gate.x, this.gate.y, 30, cfg.color, 0.75).setDepth(80);
    this.tweens.add({
      targets: clearPulse,
      alpha: 0,
      scaleX: 4.8,
      scaleY: 4.8,
      duration: 600,
      onComplete: () => clearPulse.destroy(),
    });

    this.hud.showTip('虫洞已清空，返回虫洞核心离开并领取额外结算奖励');
  }

  private onEnemyKilled(enemy: Enemy): void {
    this.defeatedEnemies += 1;
    this.destroyTag(enemy.getData('tag') as WorldTag | undefined);
    const classFactor =
      enemy.hullClass === 'titan'
        ? 7
        : enemy.hullClass === 'battlecruiser'
          ? 5
          : enemy.hullClass === 'cruiser'
            ? 4
            : enemy.hullClass === 'destroyer'
              ? 3
              : 2;
    const bounty = Math.max(1, Math.round(CONFIG.ENEMY_KILL_MONEY_BASE + enemy.level * classFactor));
    gameState.money += bounty;
  }

  private onPlayerDeath(): void {
    gameState.playerStats.hp = gameState.playerStats.maxHp;
    gameState.playerStats.armor = gameState.playerStats.maxArmor;
    gameState.playerStats.shield = gameState.playerStats.maxShield;
    gameState.playerStats.energy = gameState.playerStats.maxEnergy;
    this.player.setPosition(this.worldWidth / 2, this.worldHeight / 2 + 420);
    this.player.setVelocity(0, 0);
    this.hud.showTip('你在虫洞中被击毁，已在入口附近复位');
  }

  private buildWormholeSettlement(): WormholeSettlementSummary {
    const cfg = WORMHOLE_TIER_CONFIG[this.tier];
    const baseMoney = Phaser.Math.Between(cfg.rewardMoneyMin, cfg.rewardMoneyMax);
    const killBonus = this.defeatedEnemies * Phaser.Math.Between(4, 7);
    const rawMoney = baseMoney + killBonus;
    const moneyReward = Math.round(rawMoney * cfg.clearMultiplier);
    const bonusReward = Math.round(rawMoney * (cfg.clearMultiplier - 1) + this.tier * 40);

    const equipCount = Phaser.Math.Between(cfg.rewardEquipCountMin, cfg.rewardEquipCountMax);
    const materialCount = Phaser.Math.Between(cfg.rewardMaterialCountMin, cfg.rewardMaterialCountMax);

    const itemRewards: InventoryItem[] = [];
    for (let i = 0; i < equipCount; i += 1) {
      const level = Phaser.Math.Between(cfg.rewardEquipLevelMin, cfg.rewardEquipLevelMax);
      itemRewards.push(this.createWormholeEquipment(level));
    }

    for (let i = 0; i < materialCount; i += 1) {
      itemRewards.push(this.createWormholeMaterial());
    }

    if (Math.random() < CONFIG.WORMHOLE_MUTAPLASMID_REWARD_CHANCE) {
      const roll = Math.random();
      const tier: 'low' | 'mid' | 'high' = roll < 0.5 ? 'low' : roll < 0.85 ? 'mid' : 'high';
      itemRewards.push(createMutaplasmidItem(tier));
    }

    return {
      sourceWormholeId: this.wormholeId,
      tier: this.tier,
      defeatedEnemies: this.defeatedEnemies,
      moneyReward,
      bonusReward,
      overflowMoney: 0,
      itemRewards,
      summaryText: '',
    };
  }

  private createWormholeEquipment(level: number): InventoryItem {
    return createWormholeCatalogEquipment(level);
  }

  private createWormholeMaterial(): InventoryItem {
    const level = Phaser.Math.Clamp(this.tier + Phaser.Math.Between(0, 2), 1, 6);
    const names = ['异相结晶', '幽能矿簇', '裂隙残渣', '奇点碎片'];
    const name = names[Phaser.Math.Between(0, names.length - 1)];

    return {
      id: `wh-mat-${Date.now()}-${Math.random()}`,
      name: `虫洞${name}`,
      kind: '材料',
      level,
      value: 40 + level * 24 + Phaser.Math.Between(0, 20),
    };
  }

  private applyWormholeSettlement(): WormholeSettlementSummary {
    const settlement = this.buildWormholeSettlement();

    let overflow = 0;
    let acceptedCount = 0;
    const acceptedItems: InventoryItem[] = [];

    for (const item of settlement.itemRewards) {
      if (gameState.inventory.length < CONFIG.MAX_INVENTORY) {
        gameState.inventory.unshift(item);
        acceptedItems.push(item);
        acceptedCount += 1;
      } else {
        overflow += Math.floor(item.value * 0.7);
      }
    }

    gameState.money += settlement.moneyReward + settlement.bonusReward + overflow;

    return {
      ...settlement,
      itemRewards: acceptedItems,
      overflowMoney: overflow,
      summaryText: `虫洞结算：金钱+${settlement.moneyReward + settlement.bonusReward + overflow}，奖励物品+${acceptedCount}${overflow > 0 ? `（背包满折现${overflow}）` : ''}`,
    };
  }

  private exitToSpace(): void {
    if (this.exitingToSpace || gameState.switchState === 'Switching') {
      return;
    }

    this.stopOrbit(false);
    this.exitingToSpace = true;
    this.hud.hideContextMenu();
    this.player.setVelocity(0, 0);

    if (this.mode === 'fiber') {
      const killReward = this.defeatedEnemies * CONFIG.FIBER_WORMHOLE_KILL_REWARD;
      gameState.money += killReward;
      gameState.pendingWormholeSettlement = {
        sourceWormholeId: this.wormholeId,
        tier: this.tier,
        defeatedEnemies: this.defeatedEnemies,
        moneyReward: killReward,
        bonusReward: 0,
        overflowMoney: 0,
        itemRewards: [],
        summaryText: `已离开纤维裂隙，击破敌人 ${this.defeatedEnemies}，获得 ${killReward} 金钱`,
      };
    } else if (this.cleared) {
      const summary = this.applyWormholeSettlement();
      gameState.pendingWormholeSettlement = summary;

      const oldNode = gameState.wormholeNode;
      if (oldNode.id === this.wormholeId) {
        gameState.wormholeNode = createRandomWormholeNode({ x: oldNode.x, y: oldNode.y });
      }
    } else {
      gameState.pendingWormholeSettlement = {
        sourceWormholeId: this.wormholeId,
        tier: this.tier,
        defeatedEnemies: this.defeatedEnemies,
        moneyReward: 0,
        bonusReward: 0,
        overflowMoney: 0,
        itemRewards: [],
        summaryText: '你提前离开了虫洞，本次未获得结算奖励',
      };
    }

    gameState.playerSpacePosition.x = this.returnX;
    gameState.playerSpacePosition.y = this.returnY;
    gameState.playerTargetEnemyId = null;
    gameState.isWarping = false;
    this.saveSystem.stop();
    this.hud.showTip('正在离开虫洞...');
    this.armExitWatchdog();

    const switched = beginSceneSwitch(this, SCENE_KEYS.SPACE, { fromWormhole: true }, () => {
      this.exitingToSpace = false;
    });

    if (!switched) {
      this.clearExitWatchdog();
      this.exitingToSpace = false;
      this.hud.showTip('场景切换繁忙，稍后再试');
    }
  }

  private armExitWatchdog(): void {
    this.clearExitWatchdog();
    this.exitWatchdogToken = window.setTimeout(() => {
      this.exitWatchdogToken = null;
      if (!this.scene.isActive(SCENE_KEYS.WORMHOLE)) {
        return;
      }
      try {
        gameState.switchState = 'Idle';
        this.scene.start(SCENE_KEYS.SPACE, { fromWormhole: true, forcedFallback: true });
      } catch (error) {
        console.error('虫洞退出兜底失败：', error);
      }
    }, CONFIG.SCENE_SWITCH_TIMEOUT_MS + 700);
  }

  private clearExitWatchdog(): void {
    if (this.exitWatchdogToken !== null) {
      window.clearTimeout(this.exitWatchdogToken);
      this.exitWatchdogToken = null;
    }
  }

  private openSettingsMenu(): void {
    const x = this.scale.width / 2 - 78;
    const y = this.scale.height / 2 - 70;
    this.hud.showContextMenu(x, y, [
      {
        label: '返回太空',
        onClick: () => this.exitToSpace(),
      },
      {
        label: '清除存档并重开',
        onClick: () => this.openClearSaveConfirm(),
      },
      {
        label: '关闭菜单',
        onClick: () => this.hud.hideContextMenu(),
      },
    ]);
  }

  private openClearSaveConfirm(): void {
    const x = this.scale.width / 2 - 92;
    const y = this.scale.height / 2 - 72;
    this.hud.showContextMenu(x, y, [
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

  private createStatusText(): void {
    this.statusText = this.add
      .text(16, 250, '', {
        fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
        fontSize: '14px',
        color: '#f8fafc',
        stroke: '#020617',
        strokeThickness: 3,
      })
      .setScrollFactor(0)
      .setDepth(2200);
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
      { color: 0x38bdf8, yOffset: 8 },
      { color: 0xffffff, yOffset: 14 },
      { color: 0x22c55e, yOffset: 20 },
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

  private updateTag(tag: WorldTag, x: number, y: number, ratios: number | LayerRatios): void {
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

  private updateEnemyTags(): void {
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
}

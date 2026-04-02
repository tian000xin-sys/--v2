/**
 * 模块：src/systems/SaveSystem.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, WormholeTier, WORMHOLE_TIER_CONFIG } from '../data/config';
import {
  createDefaultGameState,
  createRandomWormholeNode,
  GameState,
  normalizeInventoryItem,
  recalculatePlayerStatsFromEquipment,
  replaceGameState,
} from '../state/gameState';
import { HUD } from '../ui/HUD';

const SAVE_KEY = 'space_game_save_v1';

interface SavePayload {
  version: 2;
  savedAt: string;
  state: GameState;
}

export class SaveSystem {
  private autoTimer?: Phaser.Time.TimerEvent;
  private manualKey?: Phaser.Input.Keyboard.Key;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly hud: HUD,
    private readonly buildSnapshot: () => GameState,
  ) {}

  start(): void {
    this.autoTimer = this.scene.time.addEvent({
      delay: CONFIG.AUTO_SAVE_INTERVAL_MS,
      callback: () => this.save(false),
      callbackScope: this,
      loop: true,
    });

    this.manualKey = this.scene.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.L);
    this.scene.input.keyboard?.on('keydown-L', this.handleManualSave, this);

    this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.stop();
    });
  }

  stop(): void {
    this.autoTimer?.remove(false);
    this.autoTimer = undefined;

    this.manualKey?.destroy();
    this.manualKey = undefined;

    this.scene.input.keyboard?.off('keydown-L', this.handleManualSave, this);
  }

  save(manual: boolean): void {
    const payload: SavePayload = {
      version: 2,
      savedAt: new Date().toISOString(),
      state: JSON.parse(JSON.stringify(this.buildSnapshot())) as GameState,
    };

    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    this.hud.showTip(manual ? '手动存档成功（L）' : '自动存档完成');
  }

  private handleManualSave(): void {
    this.save(true);
  }

  static tryLoad(): boolean {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) {
      return false;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<SavePayload>;
      const next = SaveSystem.hydrateState(parsed.state);
      replaceGameState(next);
      recalculatePlayerStatsFromEquipment();
      return true;
    } catch (error) {
      console.warn('存档读取失败，将使用默认存档：', error);
      return false;
    }
  }

  static clear(): void {
    localStorage.removeItem(SAVE_KEY);
  }

  private static hydrateState(rawState: Partial<GameState> | undefined): GameState {
    const defaults = createDefaultGameState();
    const raw = rawState ?? {};

    const hydrated: GameState = {
      ...defaults,
      ...raw,
      // 版本迁移：基础属性以当前规则为准，避免旧存档遗留旧数值体系
      basePlayerStats: { ...defaults.basePlayerStats },
      playerStats: {
        ...defaults.playerStats,
        ...(raw.playerStats ?? {}),
      },
      inventory: Array.isArray(raw.inventory) ? raw.inventory : defaults.inventory,
      equipmentSlots: Array.isArray(raw.equipmentSlots) && raw.equipmentSlots.length > 0 ? raw.equipmentSlots : defaults.equipmentSlots,
      stationPositionInSpace: {
        ...defaults.stationPositionInSpace,
        ...(raw.stationPositionInSpace ?? {}),
      },
      playerSpacePosition: {
        ...defaults.playerSpacePosition,
        ...(raw.playerSpacePosition ?? {}),
      },
      playerStationPosition: {
        ...defaults.playerStationPosition,
        ...(raw.playerStationPosition ?? {}),
      },
      wormholeNode: {
        ...defaults.wormholeNode,
        ...(raw.wormholeNode ?? {}),
      },
      pendingWormholeSettlement: raw.pendingWormholeSettlement ?? null,
      pendingFiberWormhole: null,
    };

    hydrated.inventory = hydrated.inventory.map((item) => normalizeInventoryItem(item)).slice(0, CONFIG.MAX_INVENTORY);
    hydrated.equipmentSlots = hydrated.equipmentSlots.map((slot, idx) => ({
      ...(defaults.equipmentSlots[idx] ?? slot),
      ...slot,
      item: slot.item ? normalizeInventoryItem(slot.item) : null,
    }));
    const tierNum = Number(hydrated.wormholeNode?.tier);
    const tierValid = Number.isFinite(tierNum) && Object.prototype.hasOwnProperty.call(WORMHOLE_TIER_CONFIG, tierNum);
    hydrated.wormholeNode.tier = (tierValid ? tierNum : defaults.wormholeNode.tier) as WormholeTier;

    hydrated.wormholeNode.x = Phaser.Math.Clamp(
      Number(hydrated.wormholeNode.x) || defaults.wormholeNode.x,
      CONFIG.PLAYER_RADIUS,
      CONFIG.SPACE_WIDTH - CONFIG.PLAYER_RADIUS,
    );
    hydrated.wormholeNode.y = Phaser.Math.Clamp(
      Number(hydrated.wormholeNode.y) || defaults.wormholeNode.y,
      CONFIG.PLAYER_RADIUS,
      CONFIG.SPACE_HEIGHT - CONFIG.PLAYER_RADIUS,
    );
    hydrated.wormholeNode.id = hydrated.wormholeNode.id || defaults.wormholeNode.id;

    if (!hydrated.wormholeNode.active) {
      hydrated.wormholeNode = createRandomWormholeNode({
        x: defaults.wormholeNode.x,
        y: defaults.wormholeNode.y,
      });
    }

    hydrated.pendingWormholeSettlement = null;
    hydrated.pendingFiberWormhole = null;

    return hydrated;
  }
}

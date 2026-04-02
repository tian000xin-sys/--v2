/**
 * 模块：src/ui/HUD.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { COLORS, CONFIG, TEXT_STYLE } from '../data/config';
import {
  BlueprintTier,
  buildManufacturingRecipeFromBlueprint,
  createManufacturedEquipmentFromBlueprint,
  isManufacturingBlueprintItem,
  ManufacturingMaterialRequirement,
  ManufacturingRecipe,
} from '../data/manufacturing';
import { Enemy } from '../entities/Enemy';
import {
  ActiveModuleRuntimeState,
  EquipmentSlotState,
  FixedSlotType,
  gameState,
  getCurrentPlayerAttackRange,
  getEquippedActiveModules,
  getCurrentPlayerAttackSpeed,
  getCurrentPlayerLayerResists,
  getCurrentSlotUpgradeCost,
  getSlotCountByType,
  InventoryItem,
  mutateEquipmentItem,
  MutationTier,
  normalizeInventoryItem,
  sortInventoryByRarityAndType,
  swapInventoryItems,
  toggleActiveModule,
  toggleActiveModuleByIndex,
  tryAutoEquipInventoryItem,
  tryEquipFromInventory,
  tryUseInventoryItem,
  tryUpgradeSlotCount,
  tryMoveSlotToSlot,
  tryUnequipToInventory,
} from '../state/gameState';

export interface ContextMenuItem {
  label: string;
  onClick: () => void;
}

export interface MarketPanelEntry {
  id: string;
  type: 'header' | 'action';
  label: string;
}

interface ContextMenuState {
  x: number;
  y: number;
  width: number;
  itemHeight: number;
  paddingTop: number;
  items: ContextMenuItem[];
}

interface HUDUpdatePayload {
  sceneTitle: string;
  playerX: number;
  playerY: number;
  worldWidth: number;
  worldHeight: number;
  enemies: Enemy[];
  friendlies?: Array<{ x: number; y: number }>;
  station?: { x: number; y: number };
  wormhole?: { x: number; y: number; color?: number };
  singularityLockInfo?: string | null;
}

type DragState =
  | { source: 'inventory'; inventoryIndex: number; storageMode: 'inventory' | 'warehouse'; item: InventoryItem }
  | { source: 'slot'; slotId: string; item: InventoryItem };

interface InventoryCell {
  index: number;
  rect: Phaser.GameObjects.Rectangle;
  icon: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  slotBadge: Phaser.GameObjects.Text;
  levelMarker: Phaser.GameObjects.Text;
}

interface SlotCell {
  slotId: string;
  rect: Phaser.GameObjects.Rectangle;
  icon: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  levelMarker: Phaser.GameObjects.Text;
}

interface UpgradeRow {
  slotType: FixedSlotType;
  row: Phaser.GameObjects.Container;
  button: Phaser.GameObjects.Rectangle;
  buttonText: Phaser.GameObjects.Text;
  countText: Phaser.GameObjects.Text;
  baseY: number;
  height: number;
}

interface ActiveModuleCell {
  slotId: string;
  bg: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
}

interface MarketRow {
  id: string;
  type: 'header' | 'action';
  baseY: number;
  height: number;
  text: Phaser.GameObjects.Text;
  bg?: Phaser.GameObjects.Rectangle;
}

interface StorageItemRef {
  storageMode: 'inventory' | 'warehouse';
  id: string;
}

interface ManufacturingMaterialCell {
  requirement: ManufacturingMaterialRequirement;
  rect: Phaser.GameObjects.Rectangle;
  requirementText: Phaser.GameObjects.Text;
  itemText: Phaser.GameObjects.Text;
  index: number;
}

interface ManufacturingJobState {
  startedAt: number;
  finishAt: number;
  durationMs: number;
  recipeName: string;
  outputItem: InventoryItem;
}

type UIWindowId = 'inventory' | 'mutation' | 'manufacturing' | 'dialog' | 'guide';

interface WindowDragState {
  id: UIWindowId;
  startPointerX: number;
  startPointerY: number;
  startX: number;
  startY: number;
}

interface MinimizedWindowRow {
  id: UIWindowId;
  bg: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
}

export interface NpcDialogueOption {
  label: string;
  onClick: () => void;
}

export interface NpcDialoguePayload {
  npcName: string;
  portraitKey?: string;
  lines: string[];
  options?: NpcDialogueOption[];
  onClose?: () => void;
}

// NPC 对话立绘随机池：如未显式指定 portraitKey，则从这里随机取一张。
const NPC_DIALOG_PORTRAIT_POOL = [
  'npc_portrait_01',
  'npc_portrait_02',
  'npc_portrait_03',
  'npc_portrait_04',
  'npc_portrait_05',
  'npc_portrait_06',
  'npc_portrait_07',
  'npc_portrait_08',
] as const;

export class HUD {
  private readonly scene: Phaser.Scene;
  private readonly uiCamera: Phaser.Cameras.Scene2D.Camera;
  private readonly uiRoots = new Set<Phaser.GameObjects.GameObject>();

  private readonly minimapGfx: Phaser.GameObjects.Graphics;
  private readonly panelGfx: Phaser.GameObjects.Graphics;
  private readonly damageVignette: Phaser.GameObjects.Graphics;

  private readonly hpText: Phaser.GameObjects.Text;
  private readonly armorText: Phaser.GameObjects.Text;
  private readonly shieldText: Phaser.GameObjects.Text;
  private readonly energyText: Phaser.GameObjects.Text;
  private readonly moneyText: Phaser.GameObjects.Text;
  private readonly fpsText: Phaser.GameObjects.Text;
  private readonly sceneText: Phaser.GameObjects.Text;
  private readonly tipText: Phaser.GameObjects.Text;
  private readonly singularityLockText: Phaser.GameObjects.Text;
  private readonly bottomAttrText: Phaser.GameObjects.Text;
  private readonly quickTipText: Phaser.GameObjects.Text;
  private readonly portraitTitleText: Phaser.GameObjects.Text;
  private readonly portraitInfoText: Phaser.GameObjects.Text;
  private readonly portraitImage: Phaser.GameObjects.Image;
  private readonly equipmentTooltipBg: Phaser.GameObjects.Rectangle;
  private readonly equipmentTooltipText: Phaser.GameObjects.Text;
  private equipmentTooltipTimer?: Phaser.Time.TimerEvent;

  private contextMenuItems: Phaser.GameObjects.GameObject[] = [];
  private contextMenuBounds?: Phaser.Geom.Rectangle;
  private contextMenuState?: ContextMenuState;

  private readonly inventoryPanel: Phaser.GameObjects.Container;
  private inventoryBackgroundRect!: Phaser.GameObjects.Rectangle;
  private marketPanel!: Phaser.GameObjects.Container;
  private panelTitleText!: Phaser.GameObjects.Text;
  private panelMoneyText!: Phaser.GameObjects.Text;
  private panelSortButton!: Phaser.GameObjects.Rectangle;
  private panelSortButtonText!: Phaser.GameObjects.Text;
  private panelBackpackButton!: Phaser.GameObjects.Rectangle;
  private panelBackpackButtonText!: Phaser.GameObjects.Text;
  private panelWarehouseButton!: Phaser.GameObjects.Rectangle;
  private panelWarehouseButtonText!: Phaser.GameObjects.Text;
  private marketTitleText!: Phaser.GameObjects.Text;
  private inventoryHeaderText!: Phaser.GameObjects.Text;
  private upgradeTitleText!: Phaser.GameObjects.Text;
  private upgradeBackgroundRect!: Phaser.GameObjects.Rectangle;
  private readonly equipmentOnlyObjects: Phaser.GameObjects.GameObject[] = [];

  private readonly inventoryCells: InventoryCell[] = [];
  private readonly slotCells: SlotCell[] = [];
  private readonly upgradeRows: UpgradeRow[] = [];
  private readonly marketRows: MarketRow[] = [];

  private dragState: DragState | null = null;
  private dragGhost?: Phaser.GameObjects.Container;

  private inventoryVisible = false;
  private disposed = false;
  private storageMode: 'inventory' | 'warehouse' = 'inventory';

  private worldWidth = 1;
  private worldHeight = 1;

  private panelX = 0;
  private panelY = 0;
  private panelW = 1240;
  private panelH = 740;
  private uiZoom = 1;
  private upgradeViewport = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private upgradeScrollOffset = 0;
  private upgradeContentHeight = 0;
  private inventoryViewport = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private inventoryGridStartX = 0;
  private inventoryGridStartY = 0;
  private inventoryScrollOffset = 0;
  private inventoryScrollMax = 0;
  private inventoryCols = 6;
  private inventoryRowStep = CONFIG.INVENTORY_SLOT_SIZE + CONFIG.INVENTORY_SLOT_PADDING;
  private inventoryScrollTrack?: Phaser.GameObjects.Rectangle;
  private inventoryScrollHandle?: Phaser.GameObjects.Rectangle;
  private inventoryScrollDragActive = false;
  private inventoryScrollDragStartY = 0;
  private inventoryScrollDragStartOffset = 0;
  private marketViewport = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private marketScrollOffset = 0;
  private marketScrollMax = 0;
  private marketEntries: MarketPanelEntry[] = [];
  private marketSignature = '';
  private marketMode = false;
  private marketEntryHandler?: (id: string) => void;

  private activeModuleCells: ActiveModuleCell[] = [];
  private activeModuleSignature = '';
  private readonly activeModuleBarObjects: Phaser.GameObjects.GameObject[] = [];
  private readonly activeModuleHotkeyBindings: Array<{ eventName: string; handler: () => void }> = [];
  private activeModulePanelCollapsed = false;
  private activeModulePanelFrame?: Phaser.GameObjects.Rectangle;
  private activeModulePanelTitleText?: Phaser.GameObjects.Text;
  private activeModulePanelToggleBg?: Phaser.GameObjects.Rectangle;
  private activeModulePanelToggleText?: Phaser.GameObjects.Text;
  private activeModuleUiClickCooldownUntil = 0;

  private mutationPanel!: Phaser.GameObjects.Container;
  private mutationPanelBg!: Phaser.GameObjects.Rectangle;
  private mutationTitleText!: Phaser.GameObjects.Text;
  private mutationSlotRect!: Phaser.GameObjects.Rectangle;
  private mutationSlotText!: Phaser.GameObjects.Text;
  private mutationDetailText!: Phaser.GameObjects.Text;
  private mutationConfirmBtn!: Phaser.GameObjects.Rectangle;
  private mutationConfirmText!: Phaser.GameObjects.Text;
  private mutationVisible = false;
  private mutationMutaplasmidRef: { storageMode: 'inventory' | 'warehouse'; index: number; id: string; tier: MutationTier } | null = null;
  private mutationTargetRef: { storageMode: 'inventory' | 'warehouse'; index: number; id: string } | null = null;

  private manufacturingPanel!: Phaser.GameObjects.Container;
  private manufacturingPanelBg!: Phaser.GameObjects.Rectangle;
  private manufacturingTitleText!: Phaser.GameObjects.Text;
  private manufacturingBlueprintSlotRect!: Phaser.GameObjects.Rectangle;
  private manufacturingBlueprintSlotText!: Phaser.GameObjects.Text;
  private manufacturingOutputSlotRect!: Phaser.GameObjects.Rectangle;
  private manufacturingOutputSlotText!: Phaser.GameObjects.Text;
  private manufacturingStatusText!: Phaser.GameObjects.Text;
  private manufacturingStartBtn!: Phaser.GameObjects.Rectangle;
  private manufacturingStartBtnText!: Phaser.GameObjects.Text;
  private manufacturingAutoFillBtn!: Phaser.GameObjects.Rectangle;
  private manufacturingAutoFillBtnText!: Phaser.GameObjects.Text;
  private manufacturingClaimBtn!: Phaser.GameObjects.Rectangle;
  private manufacturingClaimBtnText!: Phaser.GameObjects.Text;
  private manufacturingMaterialCells: ManufacturingMaterialCell[] = [];
  private manufacturingVisible = false;
  private manufacturingBlueprintRef: StorageItemRef | null = null;
  private manufacturingMaterialRefs: Array<StorageItemRef | null> = [];
  private manufacturingRecipe: ManufacturingRecipe | null = null;
  private manufacturingOutputItem: InventoryItem | null = null;
  private manufacturingJob: ManufacturingJobState | null = null;

  private detailPanelRect!: Phaser.GameObjects.Rectangle;
  private detailPanelTitleText!: Phaser.GameObjects.Text;
  private detailPanelBodyText!: Phaser.GameObjects.Text;
  private selectedEquipRef: { storageMode: 'inventory' | 'warehouse'; index: number; id: string } | null = null;

  private npcDialogPanel!: Phaser.GameObjects.Container;
  private npcDialogBg!: Phaser.GameObjects.Rectangle;
  private npcDialogTitleText!: Phaser.GameObjects.Text;
  private npcDialogLineText!: Phaser.GameObjects.Text;
  private npcDialogPortraitBg!: Phaser.GameObjects.Rectangle;
  private npcDialogPortraitImage!: Phaser.GameObjects.Image;
  private npcDialogOptionRows: Array<{ bg: Phaser.GameObjects.Rectangle; text: Phaser.GameObjects.Text; cb: () => void }> = [];
  private npcDialogVisible = false;
  private npcDialogLines: string[] = [];
  private npcDialogLineIndex = 0;
  private npcDialogOnClose?: () => void;

  private operationGuidePanel!: Phaser.GameObjects.Container;
  private operationGuideBg!: Phaser.GameObjects.Rectangle;
  private operationGuideVisible = false;
  private windowDragState: WindowDragState | null = null;
  private minimizedWindows: UIWindowId[] = [];
  private minimizedWindowRows: MinimizedWindowRow[] = [];
  private readonly windowDockBg: Phaser.GameObjects.Rectangle;
  private readonly windowDockTitle: Phaser.GameObjects.Text;
  private readonly windowDockHint: Phaser.GameObjects.Text;
  private fpsRefreshCooldownMs = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;

    this.uiCamera = scene.cameras.add(0, 0, scene.scale.width, scene.scale.height, false, 'HUDCamera');
    this.uiCamera.ignore(scene.children.list);
    this.uiCamera.setZoom(1);
    this.uiCamera.setRoundPixels(true);

    this.minimapGfx = this.moveToUiCamera(scene.add.graphics().setScrollFactor(0).setDepth(2000));
    this.panelGfx = this.moveToUiCamera(scene.add.graphics().setScrollFactor(0).setDepth(2000));
    this.damageVignette = this.moveToUiCamera(scene.add.graphics().setScrollFactor(0).setDepth(2600).setAlpha(0));

    this.sceneText = this.moveToUiCamera(scene.add.text(210, 12, '场景：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.hpText = this.moveToUiCamera(scene.add.text(210, 36, '生命：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.armorText = this.moveToUiCamera(scene.add.text(210, 58, '装甲：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.shieldText = this.moveToUiCamera(scene.add.text(210, 80, '护盾：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.energyText = this.moveToUiCamera(scene.add.text(210, 102, '能量：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.moneyText = this.moveToUiCamera(scene.add.text(210, 124, '金钱：', TEXT_STYLE).setScrollFactor(0).setDepth(2001));
    this.fpsText = this.moveToUiCamera(
      scene
        .add.text(scene.scale.width - 16, 12, 'FPS: --', {
          ...TEXT_STYLE,
          fontSize: '14px',
          color: '#93c5fd',
        })
        .setOrigin(1, 0)
        .setScrollFactor(0)
        .setDepth(2001),
    );
    this.sceneText.setColor('#cbd5e1');
    this.hpText.setColor('#22c55e');
    this.armorText.setColor('#e5e7eb');
    this.shieldText.setColor('#60a5fa');
    this.energyText.setColor('#fde047');
    this.moneyText.setColor('#fbbf24');

    this.tipText = this.moveToUiCamera(
      scene
      .add.text(scene.scale.width * 0.5, 72, '', {
        ...TEXT_STYLE,
        fontSize: '18px',
        align: 'center',
        color: '#ffe26f',
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(2401),
    );
    this.singularityLockText = this.moveToUiCamera(
      scene
        .add.text(scene.scale.width * 0.5, 104, '', {
          ...TEXT_STYLE,
          fontSize: '16px',
          align: 'center',
          color: '#67e8f9',
          stroke: '#082f49',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 0)
        .setScrollFactor(0)
        .setDepth(2401)
        .setVisible(false),
    );

    this.bottomAttrText = this.moveToUiCamera(
      scene
      .add.text(this.scene.scale.width * 0.5, this.scene.scale.height - 30, '', {
        ...TEXT_STYLE,
        fontSize: '16px',
        align: 'center',
        color: '#cbd5e1',
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(2001),
    );

    this.quickTipText = this.moveToUiCamera(
      scene
      .add.text(16, 228, '快捷提示：Tab背包，ESC关闭面板，右键交互，左键按住移动，R切换自动开火，Shift+左键快捷出售', {
        ...TEXT_STYLE,
        fontSize: '13px',
      })
      .setScrollFactor(0)
      .setDepth(2001),
    );

    const portraitTexture = scene.textures.exists('player_ship')
      ? 'player_ship'
      : scene.textures.exists('ship_arrow_white')
        ? 'ship_arrow_white'
        : 'circle_player';
    this.portraitImage = this.moveToUiCamera(
      scene
        .add.image(72, 312, portraitTexture)
        .setDisplaySize(92, 92)
        .setScrollFactor(0)
        .setDepth(2001),
    );
    this.portraitTitleText = this.moveToUiCamera(
      scene
        .add.text(132, 266, '玩家立绘', {
          ...TEXT_STYLE,
          fontSize: '14px',
          color: '#93c5fd',
        })
        .setScrollFactor(0)
        .setDepth(2001),
    );
    this.portraitInfoText = this.moveToUiCamera(
      scene
        .add.text(132, 288, '角色：玩家飞船\n状态：在线', {
          ...TEXT_STYLE,
          fontSize: '12px',
          color: '#cbd5e1',
          lineSpacing: 4,
        })
        .setScrollFactor(0)
        .setDepth(2001),
    );

    this.equipmentTooltipBg = this.moveToUiCamera(
      scene
        .add.rectangle(0, 0, 300, 80, 0x020617, 0.97)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1)
        .setScrollFactor(0)
        .setDepth(2555)
        .setVisible(false),
    );
    this.equipmentTooltipText = this.moveToUiCamera(
      scene
        .add.text(0, 0, '', {
          ...TEXT_STYLE,
          fontSize: '12px',
          color: '#e2e8f0',
          lineSpacing: 2,
          wordWrap: { width: 360, useAdvancedWrap: true },
        })
        .setScrollFactor(0)
        .setDepth(2556)
        .setVisible(false),
    );

    this.inventoryPanel = this.moveToUiCamera(scene.add.container(0, 0).setScrollFactor(0).setDepth(2300).setVisible(false));
    this.windowDockBg = this.moveToUiCamera(
      scene
        .add.rectangle(0, 0, 158, 220, 0x0b1220, 0.92)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x334155, 1)
        .setScrollFactor(0)
        .setDepth(2410),
    );
    this.windowDockTitle = this.moveToUiCamera(
      scene.add.text(0, 0, '窗口栏', {
        ...TEXT_STYLE,
        fontSize: '14px',
        color: '#93c5fd',
      })
      .setScrollFactor(0)
      .setDepth(2411),
    );
    this.windowDockHint = this.moveToUiCamera(
      scene.add.text(0, 0, '暂无收起窗口', {
        ...TEXT_STYLE,
        fontSize: '12px',
        color: '#94a3b8',
      })
      .setScrollFactor(0)
      .setDepth(2411),
    );

    this.buildInventoryPanel();
    this.buildNpcDialogPanel();
    this.buildOperationGuidePanel();
    this.layoutWindowDock();
    this.refreshWindowDock();
    this.redrawStaticPanel();
    this.redrawDamageVignette();
    this.applyUiZoom();
    this.syncWorldObjectsForUiCamera();

    this.scene.scale.on('resize', this.handleResize, this);
    this.scene.input.on('pointerdown', this.handlePointerDown, this);
    this.scene.input.on('pointermove', this.handlePointerMove, this);
    this.scene.input.on('pointerup', this.handlePointerUp, this);
    this.scene.input.keyboard?.on('keydown-TAB', this.handleTabToggle, this);
    this.bindActiveModuleHotkeys();
    this.refreshActiveModuleBar();
  }

  update(data: HUDUpdatePayload): void {
    this.syncWorldObjectsForUiCamera();
    this.worldWidth = Math.max(1, data.worldWidth);
    this.worldHeight = Math.max(1, data.worldHeight);

    this.sceneText.setText(`场景：${data.sceneTitle}`);
    this.hpText.setText(`生命：${Math.ceil(gameState.playerStats.hp)} / ${gameState.playerStats.maxHp}`);
    this.armorText.setText(`装甲：${Math.ceil(gameState.playerStats.armor)} / ${gameState.playerStats.maxArmor}`);
    this.shieldText.setText(`护盾：${Math.ceil(gameState.playerStats.shield)} / ${gameState.playerStats.maxShield}`);
    this.energyText.setText(`能量：${Math.ceil(gameState.playerStats.energy)} / ${gameState.playerStats.maxEnergy}`);
    this.moneyText.setText(`金钱：${gameState.money}`);
    const singularityInfo = data.singularityLockInfo?.trim() ?? '';
    if (singularityInfo.length > 0) {
      this.singularityLockText.setText(singularityInfo);
      this.singularityLockText.setVisible(true);
    } else {
      this.singularityLockText.setVisible(false);
    }

    const activeModules = getEquippedActiveModules();
    const activeCount = activeModules.filter((m) => m.active).length;
    const currentAttackSpeed = getCurrentPlayerAttackSpeed();
    const currentAttackRange = getCurrentPlayerAttackRange();
    const currentResist = getCurrentPlayerLayerResists();
    this.bottomAttrText.setText(
      `属性  攻击:${gameState.playerStats.attack.toFixed(1)}  攻速:${currentAttackSpeed.toFixed(2)}  射程:${Math.round(currentAttackRange)}  护盾抗:${(currentResist.shield * 100).toFixed(1)}%  装甲抗:${(currentResist.armor * 100).toFixed(1)}%  结构抗:${(currentResist.hull * 100).toFixed(1)}%  移速:${gameState.playerStats.moveSpeed.toFixed(2)}  载货:${Math.round(gameState.playerStats.cargo)}  能量回复:${gameState.playerStats.energyRegen.toFixed(1)}/秒  主动模组:${activeCount}/${activeModules.length}  药剂:${gameState.activeConsumableEffects.length}  槽位折扣:${Math.round((1 - gameState.slotUpgradeCostMultiplier) * 100)}%  自动攻击:${gameState.playerAutoAttackEnabled ? '开' : '关'}  无人机:${gameState.droneDeployed ? '已发射' : '未发射'}`,
    );
    this.portraitInfoText.setText(
      `角色：玩家飞船\n自动开火：${gameState.playerAutoAttackEnabled ? '开启' : '关闭'}\n无人机：${gameState.droneDeployed ? '已发射' : '未发射'}`,
    );
    this.fpsText.setPosition(this.scene.scale.width - 16, 12);
    this.fpsRefreshCooldownMs -= this.scene.game.loop.delta;
    if (this.fpsRefreshCooldownMs <= 0) {
      const fps = this.scene.game.loop.actualFps || 0;
      this.fpsText.setText(`FPS: ${fps.toFixed(1)}`);
      this.fpsText.setColor(fps >= 55 ? '#86efac' : fps >= 40 ? '#fde68a' : '#fca5a5');
      this.fpsRefreshCooldownMs = 180;
    }
    this.layoutStatusBar();

    this.drawMiniMap(data);
    this.refreshActiveModuleBar();
    this.updateManufacturingJob();

    if (this.inventoryVisible) {
      this.ensureInventoryCellCapacity();
      this.refreshInventoryPanel();
    }
  }

  showTip(text: string): void {
    if (this.disposed || !this.tipText || !this.tipText.active) {
      return;
    }
    try {
      this.tipText.setText(text);
    } catch {
      return;
    }
    this.scene.time.delayedCall(1600, () => {
      if (this.disposed || !this.tipText || !this.tipText.active) {
        return;
      }
      if (this.tipText.text === text) {
        this.tipText.setText('');
      }
    });
  }

  triggerDamageFlash(): void {
    this.damageVignette.setAlpha(0.58);
    this.scene.tweens.killTweensOf(this.damageVignette);
    this.scene.tweens.add({
      targets: this.damageVignette,
      alpha: 0,
      duration: 360,
      ease: 'Cubic.Out',
    });
  }

  toggleInventoryPanel(): void {
    this.inventoryVisible = !this.inventoryVisible;
    this.inventoryPanel.setVisible(this.inventoryVisible);

    if (this.inventoryVisible) {
      this.removeMinimizedWindow('inventory');
      this.ensureInventoryCellCapacity();
      this.refreshInventoryPanel();
      this.showTip(this.marketMode ? '交易界面已打开' : '背包已打开（右键装备，左键拖拽）');
    } else {
      this.removeMinimizedWindow('inventory');
      this.clearEquipmentTooltip();
      this.inventoryScrollDragActive = false;
      this.clearDragState();
      this.closeMutationPanel();
      this.closeManufacturingPanel();
      this.marketMode = false;
      this.marketEntries = [];
      this.marketEntryHandler = undefined;
      this.marketPanel.setVisible(false);
      this.clearMarketRows();
      this.showTip('背包与仓库已关闭');
    }
  }

  openInventoryPanel(): void {
    this.marketMode = false;
    this.removeMinimizedWindow('inventory');
    const switched = this.setStorageMode('inventory');
    if (!this.inventoryVisible) {
      this.toggleInventoryPanel();
      return;
    }
    if (switched) {
      this.refreshInventoryPanel();
    }
  }

  openWarehousePanel(): void {
    this.marketMode = false;
    this.removeMinimizedWindow('inventory');
    this.closeManufacturingPanel();
    const switched = this.setStorageMode('warehouse');
    if (!this.inventoryVisible) {
      this.toggleInventoryPanel();
      return;
    }
    if (switched) {
      this.refreshInventoryPanel();
    }
  }

  closeInventoryPanel(): void {
    if (!this.inventoryVisible) {
      return;
    }
    this.toggleInventoryPanel();
  }

  isInventoryVisible(): boolean {
    return this.inventoryVisible;
  }

  openMarketPanel(entries: MarketPanelEntry[], onAction: (id: string) => void): void {
    this.clearEquipmentTooltip();
    this.removeMinimizedWindow('inventory');
    this.marketMode = true;
    this.closeManufacturingPanel();
    this.setStorageMode('inventory');
    this.marketEntries = [...entries];
    this.marketEntryHandler = onAction;
    if (!this.inventoryVisible) {
      this.toggleInventoryPanel();
    } else {
      this.ensureInventoryCellCapacity();
      this.refreshInventoryPanel();
    }
    this.showTip('市场交易界面已打开（Shift+左键可快速出售）');
  }

  openManufacturingPanel(): void {
    this.clearEquipmentTooltip();
    this.removeMinimizedWindow('inventory');
    this.removeMinimizedWindow('manufacturing');
    this.marketMode = false;
    this.setStorageMode('inventory');
    if (!this.inventoryVisible) {
      this.toggleInventoryPanel();
    }
    this.manufacturingVisible = true;
    this.manufacturingPanel.setVisible(true);
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
    this.showTip('制造系统已打开：拖入蓝图与材料后开始制造');
  }

  closeManufacturingPanel(): void {
    this.manufacturingVisible = false;
    this.removeMinimizedWindow('manufacturing');
    if (this.manufacturingPanel?.active) {
      this.manufacturingPanel.setVisible(false);
    }
  }

  isManufacturingPanelVisible(): boolean {
    return this.manufacturingVisible;
  }

  private getStationWarehouse(): InventoryItem[] {
    const stateWithWarehouse = gameState as typeof gameState & { stationWarehouse?: InventoryItem[] };
    if (!Array.isArray(stateWithWarehouse.stationWarehouse)) {
      stateWithWarehouse.stationWarehouse = [];
    }
    if (stateWithWarehouse.stationWarehouse.length > CONFIG.MAX_STATION_WAREHOUSE) {
      stateWithWarehouse.stationWarehouse = stateWithWarehouse.stationWarehouse.slice(0, CONFIG.MAX_STATION_WAREHOUSE);
    }
    return stateWithWarehouse.stationWarehouse;
  }
  private getActiveStorageList(): InventoryItem[] {
    return this.storageMode === 'warehouse' ? this.getStationWarehouse() : gameState.inventory;
  }
  private getActiveStorageCapacity(): number {
    return this.storageMode === 'warehouse' ? CONFIG.MAX_STATION_WAREHOUSE : CONFIG.MAX_INVENTORY;
  }
  private setStorageMode(mode: 'inventory' | 'warehouse'): boolean {
    if (this.storageMode === mode) {
      return false;
    }
    this.storageMode = mode;
    this.ensureInventoryCellCapacity();
    return true;
  }
  private ensureInventoryCellCapacity(): void {
    if (this.inventoryCells.length === this.getActiveStorageCapacity()) {
      return;
    }
    this.buildInventoryPanel();
  }
  private swapStationWarehouseItems(a: number, b: number): void {
    if (a === b) {
      return;
    }
    const warehouse = this.getStationWarehouse();
    if (a < 0 || b < 0 || a >= warehouse.length || b >= warehouse.length) {
      return;
    }
    const temp = warehouse[a];
    warehouse[a] = warehouse[b];
    warehouse[b] = temp;
  }
  private sortStationWarehouseByRarityAndType(): void {
    const warehouse = this.getStationWarehouse();
    warehouse.sort((a, b) => {
      if (a.level !== b.level) {
        return b.level - a.level;
      }
      const aKind = String(a.kind ?? '');
      const bKind = String(b.kind ?? '');
      if (aKind !== bKind) {
        return aKind.localeCompare(bKind, 'zh-Hans-CN');
      }
      return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-Hans-CN');
    });
  }

  private handleStorageItemRightClick(index: number): void {
    const storage = this.getActiveStorageList();
    const item = storage[index];
    if (!item) {
      return;
    }
    const normalized = normalizeInventoryItem(item);
    storage[index] = normalized;

    const mutaTier = this.resolveMutationTier(normalized.consumableId);
    if (mutaTier) {
      this.openMutationPanel(this.storageMode, index, normalized);
      return;
    }

    if (this.manufacturingVisible && this.tryQuickInsertIntoManufacturing(this.storageMode, normalized)) {
      return;
    }

    if (this.storageMode === 'warehouse') {
      if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
        this.showTip('背包已满，无法取回物品');
        return;
      }
      gameState.inventory.push(normalized);
      storage.splice(index, 1);
      this.showTip(`已取回：${normalized.name}`);
      return;
    }

    const isEquipment = Boolean(
      normalized.equipType ||
      normalized.moduleType ||
      normalized.weaponType ||
      normalized.moduleMode ||
      normalized.droneWeaponType,
    );
    if (isEquipment) {
      const error = tryAutoEquipInventoryItem(index);
      if (error) {
        this.showTip(error);
      } else {
        this.showTip(`已装备：${normalized.name}`);
      }
      return;
    }

    this.showTip(tryUseInventoryItem(index));
  }

  isMarketPanelVisible(): boolean {
    return this.inventoryVisible && this.marketMode;
  }

  isNpcDialogueVisible(): boolean {
    return this.npcDialogVisible;
  }

  showNpcDialogue(payload: NpcDialoguePayload): void {
    if (this.npcDialogVisible) {
      this.hideNpcDialogue();
    }
    this.removeMinimizedWindow('dialog');
    const lines = payload.lines.filter((line) => line.trim().length > 0);
    this.npcDialogLines = lines.length > 0 ? lines : ['……'];
    this.npcDialogLineIndex = 0;
    this.npcDialogTitleText.setText(payload.npcName);
    this.npcDialogLineText.setText(this.npcDialogLines[0] ?? '……');

    let textureKey = 'circle_npc';
    if (payload.portraitKey && this.scene.textures.exists(payload.portraitKey)) {
      textureKey = payload.portraitKey;
    } else {
      const availablePortraits = NPC_DIALOG_PORTRAIT_POOL.filter((key) => this.scene.textures.exists(key));
      if (availablePortraits.length > 0) {
        textureKey = Phaser.Utils.Array.GetRandom(availablePortraits);
      } else if (this.scene.textures.exists('npc_friendly')) {
        textureKey = 'npc_friendly';
      }
    }
    this.npcDialogPortraitImage.setTexture(textureKey);
    this.npcDialogPortraitImage.setDisplaySize(108, 108);
    this.npcDialogPortraitImage.setTint(0xffffff);

    this.rebuildNpcDialogueOptions(payload.options ?? []);
    this.npcDialogOnClose = payload.onClose;
    this.npcDialogVisible = true;
    this.npcDialogPanel.setVisible(true);
    this.hideContextMenu();
  }

  hideNpcDialogue(): void {
    if (!this.npcDialogVisible) {
      return;
    }
    this.npcDialogVisible = false;
    this.removeMinimizedWindow('dialog');
    this.npcDialogPanel.setVisible(false);
    const cb = this.npcDialogOnClose;
    this.npcDialogOnClose = undefined;
    cb?.();
  }

  showOperationGuide(): void {
    this.removeMinimizedWindow('guide');
    this.operationGuideVisible = true;
    this.operationGuidePanel.setVisible(true);
    this.hideContextMenu();
  }

  hideOperationGuide(): void {
    this.operationGuideVisible = false;
    this.removeMinimizedWindow('guide');
    this.operationGuidePanel.setVisible(false);
  }

  handleEscape(): boolean {
    let handled = false;
    if (this.npcDialogVisible) {
      this.hideNpcDialogue();
      handled = true;
    }
    if (this.operationGuideVisible) {
      this.hideOperationGuide();
      handled = true;
    }
    if (this.mutationVisible) {
      this.closeMutationPanel();
      handled = true;
    }
    if (this.manufacturingVisible) {
      this.closeManufacturingPanel();
      handled = true;
    }
    if (this.contextMenuState) {
      this.hideContextMenu();
      handled = true;
    }
    if (this.inventoryVisible) {
      this.closeInventoryPanel();
      handled = true;
    }
    if (handled) {
      this.inventoryScrollDragActive = false;
      this.clearDragState();
    }
    return handled;
  }

  tryHandleInventoryRightClick(screenX: number, screenY: number): boolean {
    if (!this.inventoryVisible) {
      return false;
    }

    const inventoryIndex = this.findInventoryUnderPointer(screenX, screenY);
    if (inventoryIndex === null) {
      return false;
    }

    const item = this.getActiveStorageList()[inventoryIndex];
    if (!item) {
      return false;
    }

    this.handleStorageItemRightClick(inventoryIndex);
    this.refreshInventoryPanel();
    return true;
  }

  handleInventoryWheel(screenX: number, screenY: number, deltaY: number): boolean {
    if (!this.inventoryVisible) {
      return false;
    }
    const localX = screenX - this.panelX;
    const localY = screenY - this.panelY;

    if (this.marketMode && this.marketViewport.contains(localX, localY)) {
      if (this.marketScrollMax <= 0) {
        return true;
      }
      const step = 28;
      this.marketScrollOffset = Phaser.Math.Clamp(this.marketScrollOffset + Math.sign(deltaY) * step, 0, this.marketScrollMax);
      this.layoutMarketRows();
      return true;
    }

    if (this.inventoryViewport.contains(localX, localY)) {
      if (this.inventoryScrollMax <= 0) {
        return true;
      }
      const step = Math.max(18, Math.floor(this.inventoryRowStep * 0.7));
      this.inventoryScrollOffset = Phaser.Math.Clamp(this.inventoryScrollOffset + Math.sign(deltaY) * step, 0, this.inventoryScrollMax);
      this.layoutInventoryCells();
      return true;
    }

    if (this.upgradeViewport.contains(localX, localY)) {
      if (this.upgradeContentHeight <= this.upgradeViewport.height + 4) {
        return true;
      }

      const step = 34;
      const maxOffset = Math.max(0, this.upgradeContentHeight - this.upgradeViewport.height);
      this.upgradeScrollOffset = Phaser.Math.Clamp(this.upgradeScrollOffset + Math.sign(deltaY) * step, 0, maxOffset);
      this.layoutUpgradeRows();
      return true;
    }
    return false;
  }

  isPointInInventoryPanel(screenX: number, screenY: number): boolean {
    if (!this.inventoryVisible || !this.inventoryPanel.visible || !this.inventoryBackgroundRect?.active) {
      return false;
    }
    return this.inventoryBackgroundRect.getBounds().contains(screenX, screenY);
  }

  setZoomCompensation(_zoom: number): void {
    if (Math.abs(this.uiZoom - 1) < 0.0001) {
      return;
    }
    this.uiZoom = 1;
    this.applyUiZoom();
    this.hideContextMenu();
  }

  isPointInMiniMap(screenX: number, screenY: number): boolean {
    const x = CONFIG.MINIMAP_X;
    const y = CONFIG.MINIMAP_Y;
    const size = CONFIG.MINIMAP_SIZE;
    return screenX >= x && screenX <= x + size && screenY >= y && screenY <= y + size;
  }

  isPointInActiveModuleBar(screenX: number, screenY: number): boolean {
    if (this.activeModulePanelFrame?.visible && this.activeModulePanelFrame.getBounds().contains(screenX, screenY)) {
      return true;
    }
    for (const cell of this.activeModuleCells) {
      if (cell.bg.visible && cell.bg.getBounds().contains(screenX, screenY)) {
        return true;
      }
    }
    return false;
  }

  isPointInUi(screenX: number, screenY: number): boolean {
    if (this.isPointInContextMenu(screenX, screenY)) {
      return true;
    }
    if (this.isPointInMiniMap(screenX, screenY)) {
      return true;
    }
    if (this.isPointInActiveModuleBar(screenX, screenY)) {
      return true;
    }
    if (this.isPointInInventoryPanel(screenX, screenY)) {
      return true;
    }
    if (this.mutationVisible && this.mutationPanel.visible && this.mutationPanelBg?.active && this.mutationPanelBg.getBounds().contains(screenX, screenY)) {
      return true;
    }
    if (this.manufacturingVisible && this.manufacturingPanel.visible && this.manufacturingPanelBg?.active && this.manufacturingPanelBg.getBounds().contains(screenX, screenY)) {
      return true;
    }
    if (this.npcDialogVisible && this.npcDialogPanel.visible && this.npcDialogBg?.active && this.npcDialogBg.getBounds().contains(screenX, screenY)) {
      return true;
    }
    if (this.operationGuideVisible && this.operationGuidePanel.visible && this.operationGuideBg?.active && this.operationGuideBg.getBounds().contains(screenX, screenY)) {
      return true;
    }
    if (this.windowDockBg.visible && this.windowDockBg.getBounds().contains(screenX, screenY)) {
      return true;
    }
    return false;
  }

  miniMapToWorld(screenX: number, screenY: number): { x: number; y: number } | null {
    if (!this.isPointInMiniMap(screenX, screenY)) {
      return null;
    }

    const nx = Phaser.Math.Clamp((screenX - CONFIG.MINIMAP_X) / CONFIG.MINIMAP_SIZE, 0, 1);
    const ny = Phaser.Math.Clamp((screenY - CONFIG.MINIMAP_Y) / CONFIG.MINIMAP_SIZE, 0, 1);

    return {
      x: nx * this.worldWidth,
      y: ny * this.worldHeight,
    };
  }

  isPointInContextMenu(screenX: number, screenY: number): boolean {
    if (!this.contextMenuBounds) {
      return false;
    }
    return this.contextMenuBounds.contains(screenX, screenY);
  }

  tryHandleContextMenuClick(screenX: number, screenY: number): boolean {
    if (!this.contextMenuState || !this.contextMenuBounds) {
      return false;
    }
    if (!this.contextMenuBounds.contains(screenX, screenY)) {
      return false;
    }

    const relativeY = screenY - this.contextMenuState.y - this.contextMenuState.paddingTop;
    const index = Math.floor(relativeY / this.contextMenuState.itemHeight);
    const item = this.contextMenuState.items[index];
    this.hideContextMenu();
    item?.onClick();
    return true;
  }

  showContextMenu(screenX: number, screenY: number, items: ContextMenuItem[]): void {
    this.hideContextMenu();

    const width = 248;
    const itemHeight = 34;
    const paddingTop = 4;
    const height = items.length * itemHeight + 8;

    const clampedX = Phaser.Math.Clamp(screenX, 0, this.scene.scale.width - width - 4);
    const clampedY = Phaser.Math.Clamp(screenY, 0, this.scene.scale.height - height - 4);

    const bg = this.moveToUiCamera(
      this.scene
      .add.rectangle(clampedX, clampedY, width, height, 0x111827, 0.95)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8)
      .setScrollFactor(0)
      .setDepth(2500),
    );
    this.contextMenuItems.push(bg);

    items.forEach((item, index) => {
      const y = 4 + index * itemHeight;
      const row = this.moveToUiCamera(
        this.scene.add
        .rectangle(clampedX + 4, clampedY + y, width - 8, itemHeight - 2, 0x1f2937, 1)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(2501),
      );
      const text = this.moveToUiCamera(
        this.scene.add
        .text(clampedX + 12, clampedY + y + 6, item.label, {
          ...TEXT_STYLE,
          fontSize: '13px',
        })
        .setColor('#e2e8f0')
        .setScrollFactor(0)
        .setDepth(2502),
      );

      this.contextMenuItems.push(row, text);
    });

    this.contextMenuBounds = new Phaser.Geom.Rectangle(clampedX, clampedY, width, height);
    this.contextMenuState = {
      x: clampedX,
      y: clampedY,
      width,
      itemHeight,
      paddingTop,
      items: [...items],
    };
  }

  hideContextMenu(): void {
    this.contextMenuItems.forEach((item) => item.destroy());
    this.contextMenuItems = [];
    this.contextMenuBounds = undefined;
    this.contextMenuState = undefined;
  }

  private getWindowDisplayName(id: UIWindowId): string {
    switch (id) {
      case 'inventory':
        return this.storageMode === 'warehouse' ? '仓库' : '背包';
      case 'mutation':
        return '突变界面';
      case 'manufacturing':
        return '制造界面';
      case 'dialog':
        return '对话界面';
      case 'guide':
        return '操作说明';
      default:
        return '窗口';
    }
  }

  private layoutWindowDock(): void {
    const dockW = this.windowDockBg.width;
    const x = this.scene.scale.width - dockW - 10;
    const y = 260;
    this.windowDockBg.setPosition(x, y);
    this.windowDockTitle.setPosition(x + 10, y + 8);
    this.windowDockHint.setPosition(x + 10, y + 34);
  }

  private refreshWindowDock(): void {
    for (const row of this.minimizedWindowRows) {
      row.bg.destroy();
      row.text.destroy();
    }
    this.minimizedWindowRows.length = 0;

    const x = this.windowDockBg.x + 10;
    let y = this.windowDockBg.y + 34;
    const rowW = this.windowDockBg.width - 20;
    const rowH = 26;
    const maxRows = 6;

    const minimized = this.minimizedWindows.slice(0, maxRows);
    this.windowDockHint.setVisible(minimized.length === 0);
    if (minimized.length === 0) {
      return;
    }

    for (const id of minimized) {
      const bg = this.moveToUiCamera(
        this.scene
          .add.rectangle(x, y, rowW, rowH, 0x1f2937, 0.98)
          .setOrigin(0, 0)
          .setStrokeStyle(1, 0x475569, 1)
          .setScrollFactor(0)
          .setDepth(2412)
          .setInteractive({ cursor: 'pointer' }),
      );
      const text = this.moveToUiCamera(
        this.scene
          .add.text(x + 8, y + 5, this.fitText(this.getWindowDisplayName(id), 10), {
            ...TEXT_STYLE,
            fontSize: '12px',
            color: '#e2e8f0',
          })
          .setScrollFactor(0)
          .setDepth(2413),
      );
      bg.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation?.();
        this.restoreWindow(id);
      });
      this.minimizedWindowRows.push({ id, bg, text });
      y += rowH + 6;
    }
  }

  private addMinimizedWindow(id: UIWindowId): void {
    if (this.minimizedWindows.includes(id)) {
      return;
    }
    this.minimizedWindows.push(id);
    this.refreshWindowDock();
  }

  private isWindowMinimized(id: UIWindowId): boolean {
    return this.minimizedWindows.includes(id);
  }

  private removeMinimizedWindow(id: UIWindowId): void {
    const index = this.minimizedWindows.indexOf(id);
    if (index < 0) {
      return;
    }
    this.minimizedWindows.splice(index, 1);
    this.refreshWindowDock();
  }

  private minimizeWindow(id: UIWindowId): void {
    switch (id) {
      case 'inventory':
        if (this.inventoryVisible) {
          this.inventoryVisible = false;
          this.inventoryPanel.setVisible(false);
          this.clearEquipmentTooltip();
          this.clearDragState();
        }
        break;
      case 'mutation':
        if (this.mutationVisible && this.mutationPanel?.active) {
          this.mutationPanel.setVisible(false);
        }
        break;
      case 'manufacturing':
        if (this.manufacturingVisible && this.manufacturingPanel?.active) {
          this.manufacturingPanel.setVisible(false);
        }
        break;
      case 'dialog':
        if (this.npcDialogVisible && this.npcDialogPanel?.active) {
          this.npcDialogPanel.setVisible(false);
        }
        break;
      case 'guide':
        if (this.operationGuideVisible && this.operationGuidePanel?.active) {
          this.operationGuidePanel.setVisible(false);
        }
        break;
    }
    this.addMinimizedWindow(id);
    this.hideContextMenu();
  }

  private restoreWindow(id: UIWindowId): void {
    this.removeMinimizedWindow(id);
    switch (id) {
      case 'inventory':
        if (!this.inventoryVisible) {
          this.inventoryVisible = true;
          this.inventoryPanel.setVisible(true);
          this.ensureInventoryCellCapacity();
          this.refreshInventoryPanel();
        }
        break;
      case 'mutation':
        if (this.mutationVisible && this.mutationPanel?.active) {
          this.mutationPanel.setVisible(true);
          this.refreshMutationPanel();
        }
        break;
      case 'manufacturing':
        if (this.manufacturingVisible && this.manufacturingPanel?.active) {
          this.refreshManufacturingPanel();
          this.manufacturingPanel.setVisible(true);
        }
        break;
      case 'dialog':
        if (this.npcDialogVisible && this.npcDialogPanel?.active) {
          this.npcDialogPanel.setVisible(true);
        }
        break;
      case 'guide':
        if (this.operationGuideVisible && this.operationGuidePanel?.active) {
          this.operationGuidePanel.setVisible(true);
        }
        break;
    }
  }

  private beginWindowDrag(id: UIWindowId, pointer: Phaser.Input.Pointer, startX: number, startY: number): void {
    if (pointer.rightButtonDown()) {
      return;
    }
    pointer.event?.stopPropagation?.();
    this.windowDragState = {
      id,
      startPointerX: pointer.x,
      startPointerY: pointer.y,
      startX,
      startY,
    };
  }

  private updateWindowDrag(pointer: Phaser.Input.Pointer): boolean {
    if (!this.windowDragState) {
      return false;
    }
    const drag = this.windowDragState;
    const dx = pointer.x - drag.startPointerX;
    const dy = pointer.y - drag.startPointerY;

    if (drag.id === 'inventory') {
      const maxX = Math.max(0, this.scene.scale.width - this.panelW);
      const maxY = Math.max(0, this.scene.scale.height - this.panelH);
      const x = Phaser.Math.Clamp(drag.startX + dx, 0, maxX);
      const y = Phaser.Math.Clamp(drag.startY + dy, 0, maxY);
      this.setInventoryPanelPosition(x, y);
      return true;
    }

    if (drag.id === 'mutation') {
      const targetX = drag.startX + dx;
      const targetY = drag.startY + dy;
      const baseX = this.inventoryPanel.x + this.mutationSlotRect.x;
      const baseY = this.inventoryPanel.y + this.mutationSlotRect.y;
      const minX = -baseX;
      const minY = -baseY;
      const maxX = this.scene.scale.width - this.mutationPanelBg.width - baseX;
      const maxY = this.scene.scale.height - this.mutationPanelBg.height - baseY;
      this.mutationPanel.setPosition(
        Phaser.Math.Clamp(targetX, minX, maxX),
        Phaser.Math.Clamp(targetY, minY, maxY),
      );
      return true;
    }

    if (drag.id === 'manufacturing') {
      const targetX = drag.startX + dx;
      const targetY = drag.startY + dy;
      const baseX = this.inventoryPanel.x + this.manufacturingPanelBg.x;
      const baseY = this.inventoryPanel.y + this.manufacturingPanelBg.y;
      const minX = -baseX;
      const minY = -baseY;
      const maxX = this.scene.scale.width - this.manufacturingPanelBg.width - baseX;
      const maxY = this.scene.scale.height - this.manufacturingPanelBg.height - baseY;
      this.manufacturingPanel.setPosition(
        Phaser.Math.Clamp(targetX, minX, maxX),
        Phaser.Math.Clamp(targetY, minY, maxY),
      );
      return true;
    }

    if (drag.id === 'dialog') {
      const targetX = drag.startX + dx;
      const targetY = drag.startY + dy;
      const minX = -this.npcDialogBg.x;
      const minY = -this.npcDialogBg.y;
      const maxX = this.scene.scale.width - this.npcDialogBg.width - this.npcDialogBg.x;
      const maxY = this.scene.scale.height - this.npcDialogBg.height - this.npcDialogBg.y;
      this.npcDialogPanel.setPosition(
        Phaser.Math.Clamp(targetX, minX, maxX),
        Phaser.Math.Clamp(targetY, minY, maxY),
      );
      return true;
    }

    if (drag.id === 'guide') {
      const targetX = drag.startX + dx;
      const targetY = drag.startY + dy;
      const minX = -this.operationGuideBg.x;
      const minY = -this.operationGuideBg.y;
      const maxX = this.scene.scale.width - this.operationGuideBg.width - this.operationGuideBg.x;
      const maxY = this.scene.scale.height - this.operationGuideBg.height - this.operationGuideBg.y;
      this.operationGuidePanel.setPosition(
        Phaser.Math.Clamp(targetX, minX, maxX),
        Phaser.Math.Clamp(targetY, minY, maxY),
      );
      return true;
    }

    return false;
  }

  private endWindowDrag(): void {
    this.windowDragState = null;
  }

  private moveToUiCamera<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    return this.registerUiObject(obj);
  }

  private registerUiObject<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiRoots.add(obj);
    this.scene.cameras.main.ignore(obj);
    obj.cameraFilter &= ~this.uiCamera.id;
    return obj;
  }

  private addToInventoryPanel(items: Phaser.GameObjects.GameObject | Phaser.GameObjects.GameObject[]): void {
    const list = Array.isArray(items) ? items : [items];
    for (const obj of list) {
      this.registerUiObject(obj);
    }
    this.inventoryPanel.add(items);
  }

  private syncWorldObjectsForUiCamera(): void {
    const uiMask = this.uiCamera.id;
    for (const child of this.scene.children.list) {
      const obj = child as Phaser.GameObjects.GameObject;
      if (this.uiRoots.has(obj)) {
        obj.cameraFilter &= ~uiMask;
      } else {
        obj.cameraFilter |= uiMask;
      }
    }
  }

  destroy(): void {
    this.disposed = true;
    this.hideContextMenu();
    this.endWindowDrag();
    this.clearDragState();
    this.clearEquipmentTooltip();

    this.scene.scale.off('resize', this.handleResize, this);
    this.scene.input.off('pointerdown', this.handlePointerDown, this);
    this.scene.input.off('pointermove', this.handlePointerMove, this);
    this.scene.input.off('pointerup', this.handlePointerUp, this);
    this.scene.input.keyboard?.off('keydown-TAB', this.handleTabToggle, this);
    for (const binding of this.activeModuleHotkeyBindings) {
      this.scene.input.keyboard?.off(binding.eventName, binding.handler);
    }
    this.activeModuleHotkeyBindings.length = 0;
    this.clearActiveModuleBar();
    this.clearMarketRows();

    this.minimapGfx.destroy();
    this.panelGfx.destroy();
    this.damageVignette.destroy();

    this.sceneText.destroy();
    this.hpText.destroy();
    this.armorText.destroy();
    this.shieldText.destroy();
    this.energyText.destroy();
    this.moneyText.destroy();
    this.fpsText.destroy();
    this.tipText.destroy();
    this.singularityLockText.destroy();
    this.bottomAttrText.destroy();
    this.quickTipText.destroy();
    this.portraitTitleText.destroy();
    this.portraitInfoText.destroy();
    this.portraitImage.destroy();
    this.equipmentTooltipBg.destroy();
    this.equipmentTooltipText.destroy();

    this.inventoryPanel.destroy(true);
    this.npcDialogPanel.destroy(true);
    this.operationGuidePanel.destroy(true);
    for (const row of this.minimizedWindowRows) {
      row.bg.destroy();
      row.text.destroy();
    }
    this.minimizedWindowRows.length = 0;
    this.windowDockBg.destroy();
    this.windowDockTitle.destroy();
    this.windowDockHint.destroy();
    this.uiCamera.destroy();
    this.uiRoots.clear();
  }

  private buildInventoryPanel(): void {
    this.inventoryPanel.removeAll(true);
    this.inventoryCells.length = 0;
    this.slotCells.length = 0;
    this.upgradeRows.length = 0;
    this.equipmentOnlyObjects.length = 0;

    const background = this.scene.add.rectangle(0, 0, this.panelW, this.panelH, 0x020617, 0.96).setOrigin(0, 0);
    background.setStrokeStyle(2, 0x334155, 1);
    this.inventoryBackgroundRect = background;
    const titleBarBg = this.scene.add.rectangle(0, 0, this.panelW, 44, 0x0b1220, 0.92).setOrigin(0, 0);
    titleBarBg.setStrokeStyle(1, 0x334155, 1);
    const titleDragHandle = this.scene
      .add.rectangle(8, 6, 360, 30, 0x000000, 0.001)
      .setOrigin(0, 0)
      .setInteractive({ cursor: 'move' });
    titleDragHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.beginWindowDrag('inventory', pointer, this.inventoryPanel.x, this.inventoryPanel.y);
    });
    const minimizeBtn = this.scene
      .add.rectangle(this.panelW - 62, 10, 24, 24, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    const minimizeText = this.scene.add.text(this.panelW - 54, 12, '-', {
      ...TEXT_STYLE,
      fontSize: '16px',
      color: '#e2e8f0',
    });
    minimizeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.minimizeWindow('inventory');
    });
    const closeBtn = this.scene
      .add.rectangle(this.panelW - 32, 10, 24, 24, 0x7f1d1d, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xfca5a5, 1)
      .setInteractive({ cursor: 'pointer' });
    const closeText = this.scene.add.text(this.panelW - 25, 13, 'X', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#fee2e2',
    });
    closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.closeInventoryPanel();
    });
    this.addToInventoryPanel([background, titleBarBg, titleDragHandle, minimizeBtn, minimizeText, closeBtn, closeText]);

    this.panelTitleText = this.scene.add.text(24, 18, '背包与仓库（Tab 开关）', {
      ...TEXT_STYLE,
      fontSize: '20px',
      color: '#f8fafc',
    });
    this.panelMoneyText = this.scene.add.text(24, 50, '', {
      ...TEXT_STYLE,
      fontSize: '16px',
      color: '#fde68a',
    });

    this.panelTitleText.setPosition(24, 18);
    this.panelMoneyText.setPosition(24, 50);
    this.addToInventoryPanel([this.panelTitleText, this.panelMoneyText]);

    this.panelSortButton = this.scene
      .add.rectangle(this.panelW - 238, 18, 136, 30, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    this.panelSortButtonText = this.scene.add.text(this.panelW - 228, 24, '一键整理背包', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#d1fae5',
    });
    this.panelSortButton.on('pointerdown', () => {
      if (this.storageMode === 'warehouse') {
        this.sortStationWarehouseByRarityAndType();
      } else {
        sortInventoryByRarityAndType();
      }
      this.refreshInventoryPanel();
      this.showTip(this.storageMode === 'warehouse' ? '仓库已整理' : '背包已按稀有度和类型整理');
    });
    this.addToInventoryPanel([this.panelSortButton, this.panelSortButtonText]);

    this.panelBackpackButton = this.scene
      .add.rectangle(this.panelW - 388, 18, 66, 30, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    this.panelBackpackButtonText = this.scene.add.text(this.panelW - 374, 24, '背包', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#e2e8f0',
    });
    this.panelBackpackButton.on('pointerdown', () => {
      if (this.marketMode) {
        return;
      }
      const switched = this.setStorageMode('inventory');
      if (switched || !this.inventoryVisible) {
        this.refreshInventoryPanel();
      }
    });

    this.panelWarehouseButton = this.scene
      .add.rectangle(this.panelW - 312, 18, 66, 30, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    this.panelWarehouseButtonText = this.scene.add.text(this.panelW - 298, 24, '仓库', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#e2e8f0',
    });
    this.panelWarehouseButton.on('pointerdown', () => {
      if (this.marketMode) {
        return;
      }
      const switched = this.setStorageMode('warehouse');
      if (switched || !this.inventoryVisible) {
        this.refreshInventoryPanel();
      }
    });
    this.addToInventoryPanel([
      this.panelBackpackButton,
      this.panelBackpackButtonText,
      this.panelWarehouseButton,
      this.panelWarehouseButtonText,
    ]);

    const leftPaneX = 24;
    const leftPaneW = 492;
    const rightPaneX = 532;
    const rightPaneW = this.panelW - rightPaneX - 24;

    const leftFrame = this.scene.add.rectangle(leftPaneX, 82, leftPaneW, this.panelH - 104, 0x0b1324, 0.52).setOrigin(0, 0);
    leftFrame.setStrokeStyle(1, 0x334155, 0.9);
    const rightFrame = this.scene.add.rectangle(rightPaneX, 82, rightPaneW, this.panelH - 104, 0x0b1324, 0.52).setOrigin(0, 0);
    rightFrame.setStrokeStyle(1, 0x334155, 0.9);
    this.addToInventoryPanel([leftFrame, rightFrame]);

    this.marketViewport = new Phaser.Geom.Rectangle(leftPaneX + 8, 106, leftPaneW - 16, this.panelH - 126);
    this.marketPanel = this.scene.add.container(0, 0).setVisible(false);
    this.addToInventoryPanel(this.marketPanel);
    const marketBg = this.scene.add.rectangle(this.marketViewport.x, this.marketViewport.y, this.marketViewport.width, this.marketViewport.height, 0x0f172a, 0.92).setOrigin(0, 0);
    marketBg.setStrokeStyle(1, 0x475569, 1);
    this.marketTitleText = this.scene.add.text(this.marketViewport.x + 8, this.marketViewport.y - 22, '商店目录区（左：分级菜单）', {
      ...TEXT_STYLE,
      fontSize: '14px',
      color: '#fda4af',
    });
    this.marketPanel.add([marketBg, this.marketTitleText]);
    this.registerUiObject(marketBg);
    this.registerUiObject(this.marketTitleText);

    this.inventoryHeaderText = this.scene.add.text(rightPaneX + 12, 78, '仓库/背包区（右键装备，左键拖拽）', {
      ...TEXT_STYLE,
      fontSize: '15px',
      color: '#93c5fd',
    });
    this.addToInventoryPanel(this.inventoryHeaderText);

    this.inventoryRowStep = CONFIG.INVENTORY_SLOT_SIZE + CONFIG.INVENTORY_SLOT_PADDING;
    this.inventoryGridStartX = rightPaneX + 12;
    this.inventoryGridStartY = 106;
    const detailPanelW = 236;
    const gridAreaW = Math.max(260, rightPaneW - detailPanelW - 28);
    this.inventoryCols = Phaser.Math.Clamp(Math.floor((gridAreaW + CONFIG.INVENTORY_SLOT_PADDING) / this.inventoryRowStep), 4, 6);
    const inventoryViewportW = this.inventoryCols * this.inventoryRowStep - CONFIG.INVENTORY_SLOT_PADDING;
    const inventoryViewportH = this.panelH - 128;
    this.inventoryViewport = new Phaser.Geom.Rectangle(this.inventoryGridStartX, this.inventoryGridStartY, inventoryViewportW, inventoryViewportH);

    const detailX = this.inventoryGridStartX + inventoryViewportW + 14;
    const detailY = 106;
    const detailH = this.panelH - 128;
    const detailW = Math.max(180, rightPaneX + rightPaneW - detailX - 10);
    this.detailPanelRect = this.scene
      .add.rectangle(detailX, detailY, detailW, detailH, 0x0f172a, 0.92)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x475569, 1);
    this.detailPanelTitleText = this.scene.add.text(detailX + 10, detailY + 8, '装备详情', {
      ...TEXT_STYLE,
      fontSize: '14px',
      color: '#93c5fd',
    });
    this.detailPanelBodyText = this.scene.add.text(detailX + 10, detailY + 32, '点击背包或仓库中的装备后，在此显示详细信息。', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#cbd5e1',
      lineSpacing: 4,
      wordWrap: { width: Math.max(120, detailW - 20), useAdvancedWrap: true },
    });
    this.addToInventoryPanel([this.detailPanelRect, this.detailPanelTitleText, this.detailPanelBodyText]);

    const sectionOrder: FixedSlotType[] = ['高槽', '中槽', '低槽', '无人机槽', '改装槽', '自由槽'];

    this.upgradeTitleText = this.scene.add.text(leftPaneX + 10, 78, '槽位升级（滚轮滑动）', {
      ...TEXT_STYLE,
      fontSize: '14px',
      color: '#fca5a5',
    });
    this.addToInventoryPanel(this.upgradeTitleText);

    const upgradeX = leftPaneX + 8;
    const upgradeY = 106;
    const upgradeW = 174;
    const upgradeH = this.panelH - 126;
    this.upgradeViewport = new Phaser.Geom.Rectangle(upgradeX, upgradeY, upgradeW, upgradeH);

    this.upgradeBackgroundRect = this.scene.add.rectangle(upgradeX, upgradeY, upgradeW, upgradeH, 0x0f172a, 0.88).setOrigin(0, 0);
    this.upgradeBackgroundRect.setStrokeStyle(1, 0x475569, 1);
    this.addToInventoryPanel(this.upgradeBackgroundRect);

    const rowHeight = 86;
    const rowX = upgradeX + 6;
    const rowW = upgradeW - 12;
    const rowStartY = upgradeY + 8;
    this.upgradeContentHeight = rowHeight * sectionOrder.length + 8;
    this.upgradeScrollOffset = Phaser.Math.Clamp(
      this.upgradeScrollOffset,
      0,
      Math.max(0, this.upgradeContentHeight - this.upgradeViewport.height),
    );

    sectionOrder.forEach((section, idx) => {
      const rowContainer = this.scene.add.container(rowX, rowStartY + idx * rowHeight);
      const rowBg = this.scene.add.rectangle(0, 0, rowW, rowHeight - 8, 0x111827, 0.92).setOrigin(0, 0);
      rowBg.setStrokeStyle(1, 0x374151, 0.95);

      const title = this.scene.add.text(8, 8, `${section}`, {
        ...TEXT_STYLE,
        fontSize: '13px',
        color: '#fda4af',
      });
      const countText = this.scene.add.text(8, 30, '', {
        ...TEXT_STYLE,
        fontSize: '12px',
        color: '#cbd5e1',
      });

      const button = this.scene
        .add.rectangle(8, rowHeight - 34, rowW - 16, 24, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setInteractive({ cursor: 'pointer' });
      const buttonText = this.scene.add.text(16, rowHeight - 30, '', {
        ...TEXT_STYLE,
        fontSize: '12px',
        color: '#d1fae5',
      });
      button.on('pointerdown', () => this.handleUpgradeSlot(section));

      rowContainer.add([rowBg, title, countText, button, buttonText]);
      this.addToInventoryPanel(rowContainer);
      this.upgradeRows.push({
        slotType: section,
        row: rowContainer,
        button,
        buttonText,
        countText,
        baseY: rowStartY + idx * rowHeight,
        height: rowHeight - 8,
      });
    });

    const slotHeader = this.scene.add.text(leftPaneX + upgradeW + 20, 78, '飞船槽位（左半区）', {
      ...TEXT_STYLE,
      fontSize: '15px',
      color: '#fca5a5',
    });
    this.addToInventoryPanel(slotHeader);
    this.equipmentOnlyObjects.push(slotHeader);

    const sectionX = leftPaneX + upgradeW + 20;
    const slotColumns = 4;
    const slotStepX = 68;
    const slotStepY = 40;
    let sectionY = 106;

    for (const section of sectionOrder) {
      const slots = gameState.equipmentSlots.filter((slot) => slot.slotType === section);
      const rowCount = Math.max(1, Math.ceil(Math.max(1, slots.length) / slotColumns));
      const blockHeight = rowCount * slotStepY + 18;

      const slotCount = getSlotCountByType(section);
      const title = this.scene.add.text(sectionX, sectionY - 18, `${section}（${slotCount}）`, {
        ...TEXT_STYLE,
        fontSize: '13px',
        color: '#fca5a5',
      });
      this.addToInventoryPanel(title);
      this.equipmentOnlyObjects.push(title);

      slots.forEach((slot, idx) => {
        const col = idx % slotColumns;
        const row = Math.floor(idx / slotColumns);
        const x = sectionX + col * slotStepX;
        const y = sectionY + row * slotStepY;

        const rect = this.scene
          .add.rectangle(x, y, 64, 34, 0x111827, 0.96)
          .setOrigin(0, 0)
          .setStrokeStyle(1, 0x6b7280, 1)
          .setInteractive({ cursor: 'grab' });

        const text = this.scene
          .add.text(x + 24, y + 4, slot.label, {
            ...TEXT_STYLE,
            fontSize: '10px',
            color: '#9ca3af',
            wordWrap: { width: 36, useAdvancedWrap: true },
          })
          .setOrigin(0, 0);
        const icon = this.scene
          .add.image(x + 12, y + 17, 'icon_item_misc')
          .setDisplaySize(16, 16)
          .setOrigin(0.5, 0.5);
        const levelMarker = this.scene
          .add.text(x + 56, y + 2, '', {
            ...TEXT_STYLE,
            fontSize: '10px',
            color: '#ffffff',
          })
          .setOrigin(0.5, 0)
          .setScale(2);

        rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          this.clearEquipmentTooltip();
          if (!this.inventoryVisible) {
            return;
          }
          this.selectEquipmentFromSlot(slot.id);
          if (pointer.rightButtonDown()) {
            const err = tryUnequipToInventory(slot.id);
            if (err) {
              this.showTip(err);
            }
            this.refreshInventoryPanel();
            return;
          }
          const targetSlot = gameState.equipmentSlots.find((item) => item.id === slot.id);
          if (!targetSlot?.item) {
            return;
          }
          this.beginDrag({ source: 'slot', slotId: slot.id, item: targetSlot.item }, pointer);
        });
        rect.on('pointerover', (pointer: Phaser.Input.Pointer) => {
          if (!this.inventoryVisible || this.marketMode) {
            return;
          }
          const targetSlot = gameState.equipmentSlots.find((item) => item.id === slot.id);
          this.scheduleEquipmentTooltip(targetSlot?.item ?? null, pointer.x, pointer.y);
        });
        rect.on('pointermove', (pointer: Phaser.Input.Pointer) => {
          if (this.equipmentTooltipBg.visible) {
            this.positionEquipmentTooltip(pointer.x, pointer.y);
          }
        });
        rect.on('pointerout', () => {
          this.clearEquipmentTooltip();
        });

        this.addToInventoryPanel([rect, icon, text, levelMarker]);
        this.slotCells.push({ slotId: slot.id, rect, icon, text, levelMarker });
      });

      if (section !== sectionOrder[sectionOrder.length - 1]) {
        const divider = this.scene.add.rectangle(sectionX, sectionY + blockHeight - 8, 278, 1, 0x334155, 0.9).setOrigin(0, 0.5);
        this.addToInventoryPanel(divider);
        this.equipmentOnlyObjects.push(divider);
      }

      sectionY += blockHeight;
    }

    const storageCapacity = this.getActiveStorageCapacity();
    for (let i = 0; i < storageCapacity; i += 1) {
      const col = i % this.inventoryCols;
      const row = Math.floor(i / this.inventoryCols);
      const x = this.inventoryGridStartX + col * this.inventoryRowStep;
      const y = this.inventoryGridStartY + row * this.inventoryRowStep;

      const rect = this.scene
        .add.rectangle(x, y, CONFIG.INVENTORY_SLOT_SIZE, CONFIG.INVENTORY_SLOT_SIZE, 0x1e293b, 1)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1)
        .setInteractive({ cursor: 'grab' });

      const text = this.scene
        .add.text(x + CONFIG.INVENTORY_SLOT_SIZE * 0.5, y + CONFIG.INVENTORY_SLOT_SIZE - 2, '空', {
          ...TEXT_STYLE,
          fontSize: '10px',
          color: '#64748b',
        })
        .setOrigin(0.5, 1);
      const icon = this.scene
        .add.image(x + CONFIG.INVENTORY_SLOT_SIZE * 0.5, y + CONFIG.INVENTORY_SLOT_SIZE * 0.42, 'icon_item_misc')
        .setDisplaySize(26, 26)
        .setOrigin(0.5, 0.5);
      const slotBadge = this.scene
        .add.text(x + 3, y + 2, '', {
          ...TEXT_STYLE,
          fontSize: '9px',
          color: '#f8fafc',
        })
        .setOrigin(0, 0);
      const levelMarker = this.scene
        .add.text(x + CONFIG.INVENTORY_SLOT_SIZE - 8, y + 2, '', {
          ...TEXT_STYLE,
          fontSize: '11px',
          color: '#ffffff',
        })
        .setOrigin(0.5, 0)
        .setScale(2);

      rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        this.clearEquipmentTooltip();
        if (!this.inventoryVisible) {
          return;
        }
        const item = this.getActiveStorageList()[i];
        this.selectEquipmentFromStorage(this.storageMode, i);
        const shiftPressed = Boolean((pointer.event as MouseEvent | undefined)?.shiftKey);
        const ctrlPressed = Boolean((pointer.event as MouseEvent | undefined)?.ctrlKey);
        if (!pointer.rightButtonDown() && this.marketMode && this.storageMode === 'inventory' && shiftPressed && item) {
          this.quickSellInventoryItem(i);
          return;
        }
        if (pointer.rightButtonDown()) {
          if (!item) {
            return;
          }
          if (!this.marketMode && this.storageMode === 'inventory' && ctrlPressed) {
            const warehouse = this.getStationWarehouse();
            if (warehouse.length >= CONFIG.MAX_STATION_WAREHOUSE) {
              this.showTip('仓库已满，无法存入');
            } else {
              warehouse.push(normalizeInventoryItem(item));
              gameState.inventory.splice(i, 1);
              this.showTip(`已存入仓库：${item.name}`);
            }
            this.refreshInventoryPanel();
            return;
          }
          this.handleStorageItemRightClick(i);
          this.refreshInventoryPanel();
          return;
        }
        if (!item) {
          return;
        }
        this.beginDrag({ source: 'inventory', inventoryIndex: i, storageMode: this.storageMode, item }, pointer);
      });
      rect.on('pointerover', (pointer: Phaser.Input.Pointer) => {
        if (!this.inventoryVisible) {
          return;
        }
        const item = this.getActiveStorageList()[i];
        this.scheduleEquipmentTooltip(item, pointer.x, pointer.y);
      });
      rect.on('pointermove', (pointer: Phaser.Input.Pointer) => {
        if (this.equipmentTooltipBg.visible) {
          this.positionEquipmentTooltip(pointer.x, pointer.y);
        }
      });
      rect.on('pointerout', () => {
        this.clearEquipmentTooltip();
      });

      this.addToInventoryPanel([rect, icon, text, slotBadge, levelMarker]);
      this.inventoryCells.push({ index: i, rect, icon, text, slotBadge, levelMarker });
    }

    const totalRows = Math.max(1, Math.ceil(storageCapacity / this.inventoryCols));
    const contentHeight = totalRows * this.inventoryRowStep - CONFIG.INVENTORY_SLOT_PADDING;
    this.inventoryScrollMax = Math.max(0, contentHeight - this.inventoryViewport.height);
    this.inventoryScrollOffset = Phaser.Math.Clamp(this.inventoryScrollOffset, 0, this.inventoryScrollMax);

    const scrollTrackX = this.inventoryViewport.x + this.inventoryViewport.width + 10;
    this.inventoryScrollTrack = this.scene
      .add.rectangle(scrollTrackX, this.inventoryViewport.y, 12, this.inventoryViewport.height, 0x0f172a, 0.9)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x475569, 1)
      .setInteractive({ cursor: 'pointer' });
    this.inventoryScrollTrack.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.inventoryScrollMax <= 0 || !this.inventoryScrollHandle) {
        return;
      }
      const handleH = this.inventoryScrollHandle.height;
      const localY = Phaser.Math.Clamp(pointer.y - this.panelY - this.inventoryViewport.y - handleH / 2, 0, this.inventoryViewport.height - handleH);
      const ratio = localY / Math.max(1, this.inventoryViewport.height - handleH);
      this.inventoryScrollOffset = ratio * this.inventoryScrollMax;
      this.layoutInventoryCells();
    });

    this.inventoryScrollHandle = this.scene
      .add.rectangle(scrollTrackX + 1, this.inventoryViewport.y + 1, 10, 64, 0x334155, 1)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'grab' });
    this.inventoryScrollHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.inventoryScrollDragActive = true;
      this.inventoryScrollDragStartY = pointer.y;
      this.inventoryScrollDragStartOffset = this.inventoryScrollOffset;
    });
    this.addToInventoryPanel([this.inventoryScrollTrack, this.inventoryScrollHandle]);

    this.layoutPanel();
    this.layoutUpgradeRows();
    this.layoutInventoryCells();
    this.buildMutationPanel();
    this.buildManufacturingPanel();
  }

  private redrawStaticPanel(): void {
    this.panelGfx.clear();
    this.panelGfx.fillStyle(0x0f172a, 0.75);
    this.panelGfx.fillRect(8, 250, 330, 126);
    this.panelGfx.lineStyle(1, 0x475569, 1);
    this.panelGfx.strokeRect(8, 250, 330, 126);

    const statusHeight = 52;
    const statusX = 10;
    const statusY = this.scene.scale.height - statusHeight - 8;
    const statusW = Math.max(320, this.scene.scale.width - statusX * 2);
    this.panelGfx.fillStyle(0x0b1220, 0.88);
    this.panelGfx.fillRect(statusX, statusY, statusW, statusHeight);
    this.panelGfx.lineStyle(1, 0x334155, 1);
    this.panelGfx.strokeRect(statusX, statusY, statusW, statusHeight);

    this.quickTipText.setText('快捷提示：Tab背包，ESC关闭面板，右键交互，左键按住移动，R切换自动开火，Shift+左键快捷出售，Ctrl+右键存入仓库');
    this.tipText.setPosition(this.scene.scale.width * 0.5, 72);
    this.singularityLockText.setPosition(this.scene.scale.width * 0.5, 104);
    this.bottomAttrText.setPosition(this.scene.scale.width * 0.5, this.scene.scale.height - 30);
    this.portraitImage.setPosition(72, 312);
    this.portraitImage.setDisplaySize(92, 92);
    this.portraitTitleText.setPosition(132, 266);
    this.portraitInfoText.setPosition(132, 288);
  }

  private buildNpcDialogPanel(): void {
    if (this.npcDialogPanel?.active) {
      for (const child of this.npcDialogPanel.list) {
        this.uiRoots.delete(child as Phaser.GameObjects.GameObject);
      }
      this.uiRoots.delete(this.npcDialogPanel);
      this.npcDialogPanel.destroy(true);
    }
    this.npcDialogPanel = this.moveToUiCamera(this.scene.add.container(0, 0).setDepth(2460).setVisible(false));

    const panelW = 760;
    const panelH = 320;
    const x = Math.floor((this.scene.scale.width - panelW) / 2);
    const y = Math.floor((this.scene.scale.height - panelH) / 2);

    this.npcDialogBg = this.moveToUiCamera(
      this.scene
        .add.rectangle(x, y, panelW, panelH, 0x020617, 0.97)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1),
    );
    const titleBar = this.moveToUiCamera(
      this.scene
        .add.rectangle(x, y, panelW, 34, 0x0f172a, 0.92)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x334155, 1),
    );
    const dragHandle = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + 8, y + 4, panelW - 84, 26, 0x000000, 0.001)
        .setOrigin(0, 0)
        .setInteractive({ cursor: 'move' }),
    );
    dragHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.beginWindowDrag('dialog', pointer, this.npcDialogPanel.x, this.npcDialogPanel.y);
    });
    const minimizeBtn = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + panelW - 58, y + 7, 22, 20, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    const minimizeText = this.moveToUiCamera(
      this.scene.add.text(x + panelW - 51, y + 8, '-', {
        ...TEXT_STYLE,
        fontSize: '14px',
        color: '#e2e8f0',
      }),
    );
    minimizeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.minimizeWindow('dialog');
    });
    const closeBtn = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + panelW - 32, y + 7, 22, 20, 0x7f1d1d, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0xfca5a5, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    const closeText = this.moveToUiCamera(
      this.scene.add.text(x + panelW - 26, y + 10, 'X', {
        ...TEXT_STYLE,
        fontSize: '11px',
        color: '#fee2e2',
      }),
    );
    closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.hideNpcDialogue();
    });
    this.npcDialogTitleText = this.moveToUiCamera(
      this.scene.add.text(x + 22, y + 14, '友好NPC', {
        ...TEXT_STYLE,
        fontSize: '22px',
        color: '#e2e8f0',
      }),
    );
    this.npcDialogPortraitBg = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + 18, y + 54, 126, 126, 0x0f172a, 0.96)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    this.npcDialogPortraitImage = this.moveToUiCamera(
      this.scene
        .add.image(x + 81, y + 117, 'circle_npc')
        .setDisplaySize(108, 108)
        .setDepth(2461)
        .setInteractive({ cursor: 'pointer' }),
    );
    this.npcDialogLineText = this.moveToUiCamera(
      this.scene.add.text(x + 164, y + 56, '点击左侧立绘可切换对话。', {
        ...TEXT_STYLE,
        fontSize: '17px',
        color: '#dbeafe',
        lineSpacing: 8,
        wordWrap: { width: panelW - 186, useAdvancedWrap: true },
      }),
    );
    const hint = this.moveToUiCamera(
      this.scene.add.text(x + 20, y + panelH - 28, '点击左侧立绘切换台词，ESC可关闭。', {
        ...TEXT_STYLE,
        fontSize: '12px',
        color: '#94a3b8',
      }),
    );

    const cycleLine = (): void => {
      if (!this.npcDialogVisible || this.npcDialogLines.length <= 0) {
        return;
      }
      this.npcDialogLineIndex = (this.npcDialogLineIndex + 1) % this.npcDialogLines.length;
      this.npcDialogLineText.setText(this.npcDialogLines[this.npcDialogLineIndex] ?? '……');
    };
    this.npcDialogPortraitBg.on('pointerdown', cycleLine);
    this.npcDialogPortraitImage.on('pointerdown', cycleLine);

    this.npcDialogPanel.add([
      this.npcDialogBg,
      titleBar,
      dragHandle,
      minimizeBtn,
      minimizeText,
      closeBtn,
      closeText,
      this.npcDialogTitleText,
      this.npcDialogPortraitBg,
      this.npcDialogPortraitImage,
      this.npcDialogLineText,
      hint,
    ]);
    this.npcDialogOptionRows = [];
  }

  private rebuildNpcDialogueOptions(options: NpcDialogueOption[]): void {
    for (const row of this.npcDialogOptionRows) {
      row.bg.destroy();
      row.text.destroy();
    }
    this.npcDialogOptionRows.length = 0;

    const panelX = this.npcDialogBg.x;
    const panelY = this.npcDialogBg.y;
    const panelW = this.npcDialogBg.width;
    const baseX = panelX + 164;
    const baseY = panelY + 196;
    const width = panelW - 186;
    const rowH = 30;

    options.slice(0, 5).forEach((item, idx) => {
      const y = baseY + idx * (rowH + 8);
      const bg = this.moveToUiCamera(
        this.scene
          .add.rectangle(baseX, y, width, rowH, 0x1f2937, 0.98)
          .setOrigin(0, 0)
          .setStrokeStyle(1, 0x64748b, 1)
          .setInteractive({ cursor: 'pointer' }),
      );
      const text = this.moveToUiCamera(
        this.scene.add.text(baseX + 8, y + 6, this.fitText(item.label, 34), {
          ...TEXT_STYLE,
          fontSize: '13px',
          color: '#e2e8f0',
        }),
      );
      bg.on('pointerdown', () => item.onClick());
      this.npcDialogPanel.add([bg, text]);
      this.npcDialogOptionRows.push({ bg, text, cb: item.onClick });
    });
  }

  private buildOperationGuidePanel(): void {
    if (this.operationGuidePanel?.active) {
      for (const child of this.operationGuidePanel.list) {
        this.uiRoots.delete(child as Phaser.GameObjects.GameObject);
      }
      this.uiRoots.delete(this.operationGuidePanel);
      this.operationGuidePanel.destroy(true);
    }
    this.operationGuidePanel = this.moveToUiCamera(this.scene.add.container(0, 0).setDepth(2460).setVisible(false));
    const panelW = 860;
    const panelH = 520;
    const x = Math.floor((this.scene.scale.width - panelW) / 2);
    const y = Math.floor((this.scene.scale.height - panelH) / 2);
    this.operationGuideBg = this.moveToUiCamera(
      this.scene
        .add.rectangle(x, y, panelW, panelH, 0x020617, 0.97)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1),
    );
    const titleBar = this.moveToUiCamera(
      this.scene
        .add.rectangle(x, y, panelW, 34, 0x0f172a, 0.92)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x334155, 1),
    );
    const dragHandle = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + 8, y + 4, panelW - 84, 26, 0x000000, 0.001)
        .setOrigin(0, 0)
        .setInteractive({ cursor: 'move' }),
    );
    dragHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.beginWindowDrag('guide', pointer, this.operationGuidePanel.x, this.operationGuidePanel.y);
    });
    const minimizeBtn = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + panelW - 58, y + 7, 22, 20, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    const minimizeText = this.moveToUiCamera(
      this.scene.add.text(x + panelW - 51, y + 8, '-', {
        ...TEXT_STYLE,
        fontSize: '14px',
        color: '#e2e8f0',
      }),
    );
    minimizeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.minimizeWindow('guide');
    });
    const closeBtnTop = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + panelW - 32, y + 7, 22, 20, 0x7f1d1d, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0xfca5a5, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    const closeTextTop = this.moveToUiCamera(
      this.scene.add.text(x + panelW - 26, y + 10, 'X', {
        ...TEXT_STYLE,
        fontSize: '11px',
        color: '#fee2e2',
      }),
    );
    closeBtnTop.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.hideOperationGuide();
    });
    const title = this.moveToUiCamera(
      this.scene.add.text(x + 18, y + 14, '游戏操作说明（ESC关闭）', {
        ...TEXT_STYLE,
        fontSize: '22px',
        color: '#e2e8f0',
      }),
    );
    const content = this.moveToUiCamera(
      this.scene.add.text(
        x + 20,
        y + 56,
        [
          '键盘操作',
          'W/A/S/D：移动飞船',
          'F：发射/收回无人机',
          'R：切换自动开火（开/关）',
          'Tab：打开/关闭背包与仓库',
          'Esc：关闭当前界面 / 打开设置菜单',
          'L：手动存档',
          '数字键1~8：切换下方主动模块',
          '',
          '鼠标操作',
          '按住左键：朝鼠标位置持续移动（松开即停）',
          '右键实体：打开交互菜单',
          '右键地图空地：可跃迁/环绕',
          '滚轮：缩放游戏视角（UI不缩放）',
          '背包里右键装备：自动装备/使用',
          'Shift+左键（交易界面）：快速出售背包物品',
          'Ctrl+右键（背包界面）：快速存入空间站仓库',
          '',
          '战斗与交互',
          '进入射程会自动攻击最近敌人',
          '无人机会按类型自动执行攻击/拾取/采矿/维修',
          '靠近空间站可右键进入，靠近服务NPC可交互',
        ].join('\n'),
        {
          ...TEXT_STYLE,
          fontSize: '15px',
          color: '#cbd5e1',
          lineSpacing: 5,
        },
      ),
    );
    const closeBtn = this.moveToUiCamera(
      this.scene
        .add.rectangle(x + panelW - 132, y + panelH - 42, 112, 28, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setInteractive({ cursor: 'pointer' }),
    );
    const closeText = this.moveToUiCamera(
      this.scene.add.text(x + panelW - 97, y + panelH - 36, '关闭说明', {
        ...TEXT_STYLE,
        fontSize: '13px',
        color: '#f8fafc',
      }),
    );
    closeBtn.on('pointerdown', () => this.hideOperationGuide());
    this.operationGuidePanel.add([
      this.operationGuideBg,
      titleBar,
      dragHandle,
      minimizeBtn,
      minimizeText,
      closeBtnTop,
      closeTextTop,
      title,
      content,
      closeBtn,
      closeText,
    ]);
  }

  private buildMutationPanel(): void {
    if (this.mutationPanel?.active) {
      this.mutationPanel.destroy(true);
    }
    this.mutationPanel = this.scene.add.container(0, 0).setVisible(false);
    this.addToInventoryPanel(this.mutationPanel);

    const panelW = 560;
    const panelH = 300;
    const x = this.panelW - panelW - 22;
    const y = this.panelH - panelH - 20;

    this.mutationPanelBg = this.scene
      .add.rectangle(x, y, panelW, panelH, 0x0b1220, 0.96)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x64748b, 1);
    const titleBar = this.scene.add.rectangle(x, y, panelW, 32, 0x0f172a, 0.92).setOrigin(0, 0);
    titleBar.setStrokeStyle(1, 0x334155, 1);
    const dragHandle = this.scene
      .add.rectangle(x + 8, y + 3, panelW - 82, 26, 0x000000, 0.001)
      .setOrigin(0, 0)
      .setInteractive({ cursor: 'move' });
    dragHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.beginWindowDrag('mutation', pointer, this.mutationPanel.x, this.mutationPanel.y);
    });
    const minimizeBtn = this.scene
      .add.rectangle(x + panelW - 56, y + 6, 22, 20, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    const minimizeText = this.scene.add.text(x + panelW - 49, y + 7, '-', {
      ...TEXT_STYLE,
      fontSize: '14px',
      color: '#e2e8f0',
    });
    minimizeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.minimizeWindow('mutation');
    });
    const closeBtn = this.scene
      .add.rectangle(x + panelW - 30, y + 6, 22, 20, 0x7f1d1d, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xfca5a5, 1)
      .setInteractive({ cursor: 'pointer' });
    const closeText = this.scene.add.text(x + panelW - 24, y + 9, 'X', {
      ...TEXT_STYLE,
      fontSize: '11px',
      color: '#fee2e2',
    });
    closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.closeMutationPanel();
    });
    this.mutationTitleText = this.scene.add.text(x + 12, y + 10, '突变界面', {
      ...TEXT_STYLE,
      fontSize: '16px',
      color: '#f8fafc',
    });
    this.mutationSlotRect = this.scene
      .add.rectangle(x + 16, y + 46, 136, 136, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(2, 0x94a3b8, 1);
    this.mutationSlotText = this.scene.add.text(x + 22, y + 56, '将装备拖到这里', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#cbd5e1',
      wordWrap: { width: 124, useAdvancedWrap: true },
    });
    this.mutationDetailText = this.scene.add.text(x + 170, y + 46, '', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#e2e8f0',
      wordWrap: { width: 370, useAdvancedWrap: true },
      lineSpacing: 2,
    });
    this.mutationConfirmBtn = this.scene
      .add.rectangle(x + 16, y + panelH - 42, 136, 28, 0x14532d, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x34d399, 1)
      .setInteractive({ cursor: 'pointer' });
    this.mutationConfirmText = this.scene.add.text(x + 28, y + panelH - 36, '确认突变', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#d1fae5',
    });
    this.mutationConfirmBtn.on('pointerdown', () => this.applyMutationFromPanel());

    this.mutationPanel.add([
      this.mutationPanelBg,
      titleBar,
      dragHandle,
      minimizeBtn,
      minimizeText,
      closeBtn,
      closeText,
      this.mutationTitleText,
      this.mutationSlotRect,
      this.mutationSlotText,
      this.mutationDetailText,
      this.mutationConfirmBtn,
      this.mutationConfirmText,
    ]);
    this.mutationPanel.setVisible(this.mutationVisible);
    this.refreshMutationPanel();
  }

  private resolveMutationTier(id?: InventoryItem['consumableId']): MutationTier | null {
    if (id === 'mutaplasmid_low') {
      return 'low';
    }
    if (id === 'mutaplasmid_mid') {
      return 'mid';
    }
    if (id === 'mutaplasmid_high') {
      return 'high';
    }
    return null;
  }

  private openMutationPanel(storageMode: 'inventory' | 'warehouse', index: number, item: InventoryItem): void {
    const tier = this.resolveMutationTier(item.consumableId);
    if (!tier) {
      return;
    }
    this.removeMinimizedWindow('mutation');
    this.mutationVisible = true;
    this.mutationMutaplasmidRef = { storageMode, index, id: item.id, tier };
    this.mutationTargetRef = null;
    this.mutationPanel.setVisible(true);
    this.refreshMutationPanel();
    this.showTip(`已加载${item.name}，请拖入装备后点击“确认突变”`);
  }

  private closeMutationPanel(): void {
    this.mutationVisible = false;
    this.removeMinimizedWindow('mutation');
    this.mutationMutaplasmidRef = null;
    this.mutationTargetRef = null;
    this.mutationPanel.setVisible(false);
  }

  private refreshMutationPanel(): void {
    if (!this.mutationPanel?.active) {
      return;
    }
    const muta = this.mutationMutaplasmidRef;
    const target = this.mutationTargetRef;
    if (!this.mutationVisible || !muta) {
      this.mutationTitleText.setText('突变界面');
      this.mutationSlotText.setText('将装备拖到这里');
      this.mutationDetailText.setText('右键低/中/高级突变质体后可在此对装备进行突变。\n突变幅度：每条属性在 -30% 到 +30% 随机。');
      return;
    }

    const tierName = muta.tier === 'low' ? '低级' : muta.tier === 'mid' ? '中级' : '高级';
    this.mutationTitleText.setText(`突变界面（${tierName}突变质体）`);

    const targetStorage = target ? (target.storageMode === 'inventory' ? gameState.inventory : this.getStationWarehouse()) : null;
    const targetItem = target && targetStorage ? targetStorage[target.index] : null;
    if (!target || !targetItem || targetItem.id !== target.id || targetItem.kind !== '装备') {
      this.mutationSlotText.setText('将装备拖到这里');
      this.mutationDetailText.setText(
        '突变幅度：每条属性在 -30% 到 +30% 随机。\n低级：更偏向负面；中级：平均；高级：更偏向正面。\n拖入任意装备后可点击“确认突变”。',
      );
      return;
    }

    this.mutationSlotText.setText(this.fitText(targetItem.name, 12));
    const detailLines = [
      this.buildEquipmentTooltipText(targetItem),
      '',
      '突变预览：每条属性将在 -30% ~ +30% 内随机波动',
      '突变后名称前缀：突变的',
      '突变后等级角标形状：小圆点（●）',
    ];
    this.mutationDetailText.setText(detailLines.join('\n'));
  }

  private isPointInMutationSlot(screenX: number, screenY: number): boolean {
    if (!this.mutationVisible || !this.mutationSlotRect.visible) {
      return false;
    }
    return this.mutationSlotRect.getBounds().contains(screenX, screenY);
  }

  private applyMutationFromPanel(): void {
    const muta = this.mutationMutaplasmidRef;
    const target = this.mutationTargetRef;
    if (!muta || !target) {
      this.showTip('请先选择突变质体并拖入装备');
      return;
    }

    const mutaStorage = muta.storageMode === 'inventory' ? gameState.inventory : this.getStationWarehouse();
    const targetStorage = target.storageMode === 'inventory' ? gameState.inventory : this.getStationWarehouse();
    const mutaItem = mutaStorage[muta.index];
    const targetItem = targetStorage[target.index];
    if (!mutaItem || mutaItem.id !== muta.id) {
      this.showTip('突变质体不存在或已变更，请重新选择');
      this.closeMutationPanel();
      this.refreshInventoryPanel();
      return;
    }
    if (!targetItem || targetItem.id !== target.id || targetItem.kind !== '装备') {
      this.showTip('目标装备不存在或不可突变');
      this.mutationTargetRef = null;
      this.refreshMutationPanel();
      this.refreshInventoryPanel();
      return;
    }

    const mutated = mutateEquipmentItem(targetItem, muta.tier);
    targetStorage[target.index] = normalizeInventoryItem(mutated);
    mutaStorage.splice(muta.index, 1);

    this.showTip(`突变完成：${mutated.name}`);
    this.closeMutationPanel();
    this.refreshInventoryPanel();
  }

  private buildManufacturingPanel(): void {
    if (this.manufacturingPanel?.active) {
      this.manufacturingPanel.destroy(true);
    }

    this.manufacturingPanel = this.scene.add.container(0, 0).setVisible(false);
    this.addToInventoryPanel(this.manufacturingPanel);

    const panelW = 440;
    const panelH = 596;
    const x = 18;
    const y = 106;
    const leftColX = x + 16;
    const leftColW = 138;
    const slotH = 124;
    const buttonY = y + panelH - 44;
    const buttonW = 128;
    const buttonGap = 10;

    this.manufacturingPanelBg = this.scene
      .add.rectangle(x, y, panelW, panelH, 0x0b1220, 0.96)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x64748b, 1);
    const titleBar = this.scene.add.rectangle(x, y, panelW, 32, 0x0f172a, 0.92).setOrigin(0, 0);
    titleBar.setStrokeStyle(1, 0x334155, 1);
    const dragHandle = this.scene
      .add.rectangle(x + 8, y + 3, panelW - 82, 26, 0x000000, 0.001)
      .setOrigin(0, 0)
      .setInteractive({ cursor: 'move' });
    dragHandle.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.beginWindowDrag('manufacturing', pointer, this.manufacturingPanel.x, this.manufacturingPanel.y);
    });
    const minimizeBtn = this.scene
      .add.rectangle(x + panelW - 56, y + 6, 22, 20, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    const minimizeText = this.scene.add.text(x + panelW - 49, y + 7, '-', {
      ...TEXT_STYLE,
      fontSize: '14px',
      color: '#e2e8f0',
    });
    minimizeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.minimizeWindow('manufacturing');
    });
    const closeBtn = this.scene
      .add.rectangle(x + panelW - 30, y + 6, 22, 20, 0x7f1d1d, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xfca5a5, 1)
      .setInteractive({ cursor: 'pointer' });
    const closeText = this.scene.add.text(x + panelW - 24, y + 9, 'X', {
      ...TEXT_STYLE,
      fontSize: '11px',
      color: '#fee2e2',
    });
    closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.closeManufacturingPanel();
    });
    this.manufacturingTitleText = this.scene.add.text(x + 12, y + 10, '制造系统', {
      ...TEXT_STYLE,
      fontSize: '18px',
      color: '#e2e8f0',
    });

    this.manufacturingBlueprintSlotRect = this.scene
      .add.rectangle(leftColX, y + 52, leftColW, slotH, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(2, 0x60a5fa, 1)
      .setInteractive({ cursor: 'pointer' });
    this.manufacturingBlueprintSlotText = this.scene.add.text(leftColX + 8, y + 62, '拖入蓝图', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#dbeafe',
      wordWrap: { width: leftColW - 12, useAdvancedWrap: true },
    });

    this.manufacturingOutputSlotRect = this.scene
      .add.rectangle(leftColX, y + 194, leftColW, slotH, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(2, 0xfbbf24, 1)
      .setInteractive({ cursor: 'pointer' });
    this.manufacturingOutputSlotText = this.scene.add.text(leftColX + 8, y + 204, '产出槽（完成后可领取）', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#fde68a',
      wordWrap: { width: leftColW - 12, useAdvancedWrap: true },
    });

    this.manufacturingStatusText = this.scene.add.text(x + 16, y + 520, '等待蓝图', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#cbd5e1',
      wordWrap: { width: panelW - 28, useAdvancedWrap: true },
      lineSpacing: 2,
    });

    this.manufacturingStartBtn = this.scene
      .add.rectangle(x + 16, buttonY, buttonW, 28, 0x14532d, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x34d399, 1)
      .setInteractive({ cursor: 'pointer' });
    this.manufacturingStartBtnText = this.scene.add.text(x + 44, buttonY + 6, '开始制造', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#d1fae5',
    });

    this.manufacturingAutoFillBtn = this.scene
      .add.rectangle(x + 16 + buttonW + buttonGap, buttonY, buttonW, 28, 0x1d4ed8, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x93c5fd, 1)
      .setInteractive({ cursor: 'pointer' });
    this.manufacturingAutoFillBtnText = this.scene.add.text(x + 16 + buttonW + buttonGap + 30, buttonY + 6, '一键补材料', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#dbeafe',
    });

    this.manufacturingClaimBtn = this.scene
      .add.rectangle(x + 16 + (buttonW + buttonGap) * 2, buttonY, buttonW, 28, 0x1f2937, 0.98)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x94a3b8, 1)
      .setInteractive({ cursor: 'pointer' });
    this.manufacturingClaimBtnText = this.scene.add.text(x + 16 + (buttonW + buttonGap) * 2 + 30, buttonY + 6, '领取产出', {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#e2e8f0',
    });

    this.manufacturingBlueprintSlotRect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!pointer.rightButtonDown()) {
        return;
      }
      if (this.manufacturingJob) {
        this.showTip('制造进行中，无法移除蓝图');
        return;
      }
      this.manufacturingBlueprintRef = null;
      this.manufacturingRecipe = null;
      this.manufacturingMaterialRefs = [];
      this.rebuildManufacturingMaterialCells([]);
      this.showTip('已清空蓝图槽');
      this.refreshManufacturingPanel();
      this.refreshInventoryPanel();
    });
    this.manufacturingOutputSlotRect.on('pointerdown', () => this.claimManufacturingOutput());
    this.manufacturingStartBtn.on('pointerdown', () => this.startManufacturing());
    this.manufacturingAutoFillBtn.on('pointerdown', () => this.autoFillManufacturingMaterials());
    this.manufacturingClaimBtn.on('pointerdown', () => this.claimManufacturingOutput());

    this.manufacturingPanel.add([
      this.manufacturingPanelBg,
      titleBar,
      dragHandle,
      minimizeBtn,
      minimizeText,
      closeBtn,
      closeText,
      this.manufacturingTitleText,
      this.manufacturingBlueprintSlotRect,
      this.manufacturingBlueprintSlotText,
      this.manufacturingOutputSlotRect,
      this.manufacturingOutputSlotText,
      this.manufacturingStatusText,
      this.manufacturingStartBtn,
      this.manufacturingStartBtnText,
      this.manufacturingAutoFillBtn,
      this.manufacturingAutoFillBtnText,
      this.manufacturingClaimBtn,
      this.manufacturingClaimBtnText,
    ]);

    this.rebuildManufacturingMaterialCells([]);
    this.refreshManufacturingPanel();
  }

  private rebuildManufacturingMaterialCells(requirements: ManufacturingMaterialRequirement[]): void {
    for (const cell of this.manufacturingMaterialCells) {
      cell.rect.destroy();
      cell.requirementText.destroy();
      cell.itemText.destroy();
    }
    this.manufacturingMaterialCells.length = 0;

    if (!this.manufacturingPanel?.active || requirements.length <= 0) {
      return;
    }

    const baseX = this.manufacturingBlueprintSlotRect.x + this.manufacturingBlueprintSlotRect.width + 12;
    const baseY = this.manufacturingBlueprintSlotRect.y;
    const width = this.manufacturingPanelBg.width - (baseX - this.manufacturingPanelBg.x) - 16;
    const rowH = 20;
    const gap = 4;

    requirements.forEach((requirement, idx) => {
      const y = baseY + idx * (rowH + gap);
      const rect = this.scene
        .add.rectangle(baseX, y, width, rowH, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1)
        .setInteractive({ cursor: 'pointer' });
      const requirementText = this.scene.add.text(baseX + 6, y + 4, requirement.label, {
        ...TEXT_STYLE,
        fontSize: '11px',
        color: '#fca5a5',
      });
      const itemText = this.scene.add.text(baseX + width - 8, y + 4, '未放入', {
        ...TEXT_STYLE,
        fontSize: '11px',
        color: '#94a3b8',
      }).setOrigin(1, 0);

      rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (!pointer.rightButtonDown()) {
          return;
        }
        if (this.manufacturingJob) {
          this.showTip('制造进行中，无法移除材料');
          return;
        }
        this.manufacturingMaterialRefs[idx] = null;
        this.showTip(`已清空材料槽 ${idx + 1}`);
        this.refreshManufacturingPanel();
      });

      this.manufacturingPanel.add([rect, requirementText, itemText]);
      this.manufacturingMaterialCells.push({
        requirement,
        rect,
        requirementText,
        itemText,
        index: idx,
      });
    });
  }

  private getStorageByMode(mode: 'inventory' | 'warehouse'): InventoryItem[] {
    return mode === 'inventory' ? gameState.inventory : this.getStationWarehouse();
  }

  private findItemByRef(ref: StorageItemRef | null | undefined): InventoryItem | null {
    if (!ref) {
      return null;
    }
    const storage = this.getStorageByMode(ref.storageMode);
    return storage.find((item) => item.id === ref.id) ?? null;
  }

  private consumeItemByRef(ref: StorageItemRef): InventoryItem | null {
    const storage = this.getStorageByMode(ref.storageMode);
    const idx = storage.findIndex((item) => item.id === ref.id);
    if (idx < 0) {
      return null;
    }
    return storage.splice(idx, 1)[0] ?? null;
  }

  private refreshManufacturingPanel(): void {
    if (!this.manufacturingPanel?.active) {
      return;
    }

    const panelVisible = this.manufacturingVisible && !this.marketMode && this.storageMode === 'inventory';
    this.manufacturingPanel.setVisible(panelVisible);
    if (!panelVisible) {
      return;
    }

    const blueprintItem = this.findItemByRef(this.manufacturingBlueprintRef);
    if (!this.manufacturingJob) {
      if (!blueprintItem || !isManufacturingBlueprintItem(blueprintItem)) {
        this.manufacturingBlueprintRef = null;
        this.manufacturingRecipe = null;
        this.manufacturingMaterialRefs = [];
      } else {
        const nextRecipe = buildManufacturingRecipeFromBlueprint(blueprintItem);
        if (!nextRecipe) {
          this.manufacturingBlueprintRef = null;
          this.manufacturingRecipe = null;
          this.manufacturingMaterialRefs = [];
        } else {
          const changed = !this.manufacturingRecipe ||
            this.manufacturingRecipe.blueprintKey !== nextRecipe.blueprintKey ||
            this.manufacturingRecipe.tier !== nextRecipe.tier;
          this.manufacturingRecipe = nextRecipe;
          if (changed) {
            this.manufacturingMaterialRefs = new Array(nextRecipe.requirements.length).fill(null);
            this.rebuildManufacturingMaterialCells(nextRecipe.requirements);
            this.manufacturingOutputItem = null;
          } else if (this.manufacturingMaterialCells.length !== nextRecipe.requirements.length) {
            this.rebuildManufacturingMaterialCells(nextRecipe.requirements);
          }
        }
      }
    }

    this.manufacturingBlueprintSlotText.setText(
      this.manufacturingJob
        ? `制造中：${this.fitText(this.manufacturingJob.recipeName, 12)}`
        : blueprintItem
          ? this.fitText(blueprintItem.name, 14)
          : '拖入蓝图',
    );

    if (this.manufacturingOutputItem) {
      this.manufacturingOutputSlotText.setText(`已完成：\n${this.fitText(this.manufacturingOutputItem.name, 12)}\n点击或按钮领取`);
    } else if (this.manufacturingJob) {
      this.manufacturingOutputSlotText.setText('制造进行中...\n完成后自动放入此槽');
    } else {
      this.manufacturingOutputSlotText.setText('产出槽（完成后可领取）');
    }

    let filledCount = 0;
    if (this.manufacturingRecipe) {
      if (this.manufacturingMaterialRefs.length !== this.manufacturingRecipe.requirements.length) {
        this.manufacturingMaterialRefs = new Array(this.manufacturingRecipe.requirements.length).fill(null);
      }

      this.manufacturingMaterialCells.forEach((cell, idx) => {
        const ref = this.manufacturingMaterialRefs[idx];
        const item = this.findItemByRef(ref);
        if (!item || item.kind !== '材料' || item.level < cell.requirement.minLevel) {
          this.manufacturingMaterialRefs[idx] = null;
          cell.itemText.setText('未放入');
          cell.itemText.setColor('#94a3b8');
          return;
        }
        filledCount += 1;
        cell.itemText.setText(this.fitText(item.name, 14));
        cell.itemText.setColor('#86efac');
      });
    } else {
      if (this.manufacturingMaterialCells.length > 0) {
        this.rebuildManufacturingMaterialCells([]);
      }
    }

    if (this.manufacturingJob) {
      const remain = Math.max(0, this.manufacturingJob.finishAt - this.scene.time.now);
      const ratio = Phaser.Math.Clamp(1 - remain / Math.max(1, this.manufacturingJob.durationMs), 0, 1);
      this.manufacturingStatusText.setText(
        `制造中：${this.manufacturingJob.recipeName}\n进度：${Math.round(ratio * 100)}%（剩余${(remain / 1000).toFixed(1)}秒）`,
      );
      this.manufacturingStartBtn.setFillStyle(0x334155, 0.98);
      this.manufacturingStartBtnText.setColor('#cbd5e1');
    } else if (this.manufacturingRecipe) {
      this.manufacturingStatusText.setText(
        `蓝图：${this.manufacturingRecipe.blueprintName}（${this.manufacturingRecipe.tier === 'low' ? '低级' : this.manufacturingRecipe.tier === 'high' ? '高级' : '中级'}）\n` +
        `材料槽：${filledCount}/${this.manufacturingRecipe.requirements.length}  制造时长：${(this.manufacturingRecipe.craftTimeMs / 1000).toFixed(1)}秒\n` +
        '提示：材料槽全部满足后可点击“开始制造”。',
      );
      this.manufacturingStartBtn.setFillStyle(0x14532d, 0.98);
      this.manufacturingStartBtnText.setColor('#d1fae5');
    } else {
      this.manufacturingStatusText.setText('请先拖入制造蓝图，材料槽会按蓝图自动刷新。');
      this.manufacturingStartBtn.setFillStyle(0x334155, 0.98);
      this.manufacturingStartBtnText.setColor('#cbd5e1');
    }

    const canAutoFill = Boolean(this.manufacturingRecipe) && !this.manufacturingJob;
    this.manufacturingAutoFillBtn.setFillStyle(canAutoFill ? 0x1d4ed8 : 0x334155, 0.98);
    this.manufacturingAutoFillBtnText.setColor(canAutoFill ? '#dbeafe' : '#cbd5e1');

    const canClaim = Boolean(this.manufacturingOutputItem);
    this.manufacturingClaimBtn.setFillStyle(canClaim ? 0x7c2d12 : 0x334155, 0.98);
    this.manufacturingClaimBtnText.setColor(canClaim ? '#fed7aa' : '#cbd5e1');
  }

  private updateManufacturingJob(): void {
    if (!this.manufacturingJob) {
      return;
    }
    if (this.scene.time.now < this.manufacturingJob.finishAt) {
      return;
    }
    if (!this.manufacturingOutputItem) {
      this.manufacturingOutputItem = this.manufacturingJob.outputItem;
      this.showTip(`制造完成：${this.manufacturingOutputItem.name}`);
    }
    this.manufacturingJob = null;
  }

  private tryQuickInsertIntoManufacturing(storageMode: 'inventory' | 'warehouse', item: InventoryItem): boolean {
    if (!this.manufacturingVisible || this.storageMode !== 'inventory') {
      return false;
    }

    if (isManufacturingBlueprintItem(item)) {
      this.trySetManufacturingBlueprint({ storageMode, id: item.id });
      return true;
    }

    if (item.kind === '材料') {
      const slotIdx = this.findFirstMatchingMaterialSlot(item);
      if (slotIdx < 0) {
        this.showTip('制造面板中没有可放入的材料槽');
        return true;
      }
      this.trySetManufacturingMaterial(slotIdx, { storageMode, id: item.id });
      return true;
    }
    return false;
  }

  private trySetManufacturingBlueprint(ref: StorageItemRef): boolean {
    if (this.manufacturingJob) {
      this.showTip('制造进行中，无法更换蓝图');
      return false;
    }
    const item = this.findItemByRef(ref);
    if (!item || !isManufacturingBlueprintItem(item)) {
      this.showTip('该物品不是制造蓝图');
      return false;
    }
    const recipe = buildManufacturingRecipeFromBlueprint(item);
    if (!recipe) {
      this.showTip('蓝图配方解析失败');
      return false;
    }

    this.manufacturingBlueprintRef = ref;
    this.manufacturingRecipe = recipe;
    this.manufacturingMaterialRefs = new Array(recipe.requirements.length).fill(null);
    this.manufacturingOutputItem = null;
    this.rebuildManufacturingMaterialCells(recipe.requirements);
    this.showTip(`已装载蓝图：${item.name}`);
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
    return true;
  }

  private trySetManufacturingMaterial(slotIdx: number, ref: StorageItemRef): boolean {
    if (this.manufacturingJob) {
      this.showTip('制造进行中，无法更换材料');
      return false;
    }
    if (!this.manufacturingRecipe) {
      this.showTip('请先放入蓝图');
      return false;
    }
    if (slotIdx < 0 || slotIdx >= this.manufacturingRecipe.requirements.length) {
      return false;
    }

    const item = this.findItemByRef(ref);
    const requirement = this.manufacturingRecipe.requirements[slotIdx];
    if (!item || item.kind !== '材料') {
      this.showTip('材料槽只能放入材料类物品');
      return false;
    }
    if (item.level < requirement.minLevel) {
      this.showTip(`该槽要求 ${requirement.minLevel}级及以上材料`);
      return false;
    }

    const duplicated = this.manufacturingMaterialRefs.some((entry, idx) => idx !== slotIdx && entry?.id === ref.id);
    if (duplicated) {
      this.showTip('同一个材料不能重复放入多个材料槽');
      return false;
    }

    this.manufacturingMaterialRefs[slotIdx] = ref;
    this.showTip(`已放入材料槽${slotIdx + 1}：${item.name}`);
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
    return true;
  }

  private findFirstMatchingMaterialSlot(item: InventoryItem): number {
    if (!this.manufacturingRecipe || item.kind !== '材料') {
      return -1;
    }
    for (let i = 0; i < this.manufacturingRecipe.requirements.length; i += 1) {
      const requirement = this.manufacturingRecipe.requirements[i];
      if (item.level < requirement.minLevel) {
        continue;
      }
      if (!this.manufacturingMaterialRefs[i]) {
        return i;
      }
    }
    return -1;
  }

  private autoFillManufacturingMaterials(): void {
    if (this.manufacturingJob) {
      this.showTip('制造进行中，无法自动补材料');
      return;
    }
    if (!this.manufacturingRecipe) {
      this.showTip('请先放入蓝图后再自动补材料');
      return;
    }

    const inventory = gameState.inventory;
    const usedIds = new Set<string>();
    let fillCount = 0;

    for (let i = 0; i < this.manufacturingRecipe.requirements.length; i += 1) {
      const requirement = this.manufacturingRecipe.requirements[i];
      const currentRef = this.manufacturingMaterialRefs[i];
      const currentItem = this.findItemByRef(currentRef);
      if (currentItem && currentItem.kind === '材料' && currentItem.level >= requirement.minLevel) {
        usedIds.add(currentItem.id);
        continue;
      }
      this.manufacturingMaterialRefs[i] = null;
    }

    for (let i = 0; i < this.manufacturingRecipe.requirements.length; i += 1) {
      if (this.manufacturingMaterialRefs[i]) {
        continue;
      }
      const requirement = this.manufacturingRecipe.requirements[i];
      const candidate = inventory.find(
        (item) => item.kind === '材料' && item.level >= requirement.minLevel && !usedIds.has(item.id),
      );
      if (!candidate) {
        continue;
      }
      this.manufacturingMaterialRefs[i] = { storageMode: 'inventory', id: candidate.id };
      usedIds.add(candidate.id);
      fillCount += 1;
    }

    if (fillCount > 0) {
      this.showTip(`已自动补入 ${fillCount} 个材料槽`);
    } else {
      this.showTip('背包内没有可补入的有效材料');
    }
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
  }

  private startManufacturing(): void {
    if (this.manufacturingJob) {
      this.showTip('制造已在进行中');
      return;
    }
    if (this.manufacturingOutputItem) {
      this.showTip('请先领取当前产出再开始下一次制造');
      return;
    }
    if (!this.manufacturingRecipe || !this.manufacturingBlueprintRef) {
      this.showTip('请先放入蓝图');
      return;
    }

    const blueprintItem = this.findItemByRef(this.manufacturingBlueprintRef);
    if (!blueprintItem || !isManufacturingBlueprintItem(blueprintItem)) {
      this.showTip('蓝图不存在或已被移除');
      this.manufacturingBlueprintRef = null;
      this.manufacturingRecipe = null;
      this.manufacturingMaterialRefs = [];
      this.rebuildManufacturingMaterialCells([]);
      this.refreshManufacturingPanel();
      return;
    }

    const missing = this.manufacturingRecipe.requirements.findIndex((requirement, idx) => {
      const ref = this.manufacturingMaterialRefs[idx];
      const item = this.findItemByRef(ref);
      return !item || item.kind !== '材料' || item.level < requirement.minLevel;
    });
    if (missing >= 0) {
      this.showTip(`材料槽${missing + 1}未满足`);
      return;
    }

    const crafted = createManufacturedEquipmentFromBlueprint(blueprintItem);
    if (!crafted) {
      this.showTip('制造失败：蓝图无效');
      return;
    }

    const blueprintConsumed = this.consumeItemByRef(this.manufacturingBlueprintRef);
    if (!blueprintConsumed) {
      this.showTip('蓝图消耗失败，请重试');
      return;
    }

    for (const ref of this.manufacturingMaterialRefs) {
      if (!ref) {
        continue;
      }
      const consumed = this.consumeItemByRef(ref);
      if (!consumed) {
        this.showTip('部分材料已失效，请重新放入');
        this.refreshInventoryPanel();
        return;
      }
    }

    const now = this.scene.time.now;
    this.manufacturingJob = {
      startedAt: now,
      finishAt: now + this.manufacturingRecipe.craftTimeMs,
      durationMs: this.manufacturingRecipe.craftTimeMs,
      recipeName: this.manufacturingRecipe.blueprintName,
      outputItem: crafted,
    };
    this.manufacturingBlueprintRef = null;
    this.manufacturingRecipe = null;
    this.manufacturingMaterialRefs = [];
    this.rebuildManufacturingMaterialCells([]);
    this.showTip(`制造开始：预计 ${(this.manufacturingJob.durationMs / 1000).toFixed(1)} 秒完成`);
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
  }

  private claimManufacturingOutput(): void {
    if (!this.manufacturingOutputItem) {
      this.showTip('当前没有可领取的制造产出');
      return;
    }
    if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
      this.showTip('背包已满，无法领取制造产出');
      return;
    }
    gameState.inventory.push(normalizeInventoryItem(this.manufacturingOutputItem));
    this.showTip(`已领取：${this.manufacturingOutputItem.name}`);
    this.manufacturingOutputItem = null;
    this.refreshManufacturingPanel();
    this.refreshInventoryPanel();
  }

  private isPointInManufacturingBlueprintSlot(screenX: number, screenY: number): boolean {
    return Boolean(this.manufacturingVisible && this.manufacturingBlueprintSlotRect?.visible && this.manufacturingBlueprintSlotRect.getBounds().contains(screenX, screenY));
  }

  private findManufacturingMaterialSlotUnderPointer(screenX: number, screenY: number): number | null {
    if (!this.manufacturingVisible) {
      return null;
    }
    for (const cell of this.manufacturingMaterialCells) {
      if (!cell.rect.visible) {
        continue;
      }
      if (cell.rect.getBounds().contains(screenX, screenY)) {
        return cell.index;
      }
    }
    return null;
  }

  private layoutStatusBar(): void {
    const statusHeight = 52;
    const statusY = this.scene.scale.height - statusHeight - 8;
    const textY = statusY + 14;
    const gap = 24;

    const statusTexts = [this.sceneText, this.hpText, this.armorText, this.shieldText, this.energyText, this.moneyText];
    for (const textObj of statusTexts) {
      textObj.setScale(1).setFontSize('18px');
    }

    const totalWidth = statusTexts.reduce((acc, item) => acc + item.width, 0) + gap * Math.max(0, statusTexts.length - 1);
    let cursorX = Math.max(12, Math.floor((this.scene.scale.width - totalWidth) / 2));
    for (const textObj of statusTexts) {
      textObj.setScale(1).setPosition(cursorX, textY);
      cursorX += textObj.width + gap;
    }

    this.bottomAttrText.setScale(1).setFontSize('16px').setOrigin(0.5, 0).setPosition(this.scene.scale.width * 0.5, statusY - 30);
  }

  private redrawDamageVignette(): void {
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    const edge = 36;

    this.damageVignette.clear();
    this.damageVignette.fillStyle(0xef4444, 0.7);
    this.damageVignette.fillRect(0, 0, w, edge);
    this.damageVignette.fillRect(0, h - edge, w, edge);
    this.damageVignette.fillRect(0, 0, edge, h);
    this.damageVignette.fillRect(w - edge, 0, edge, h);
  }

  private drawMiniMap(data: HUDUpdatePayload): void {
    const x = CONFIG.MINIMAP_X;
    const y = CONFIG.MINIMAP_Y;
    const size = CONFIG.MINIMAP_SIZE;

    this.minimapGfx.clear();
    this.minimapGfx.fillStyle(0x0b1220, 0.86);
    this.minimapGfx.fillRect(x, y, size, size);
    this.minimapGfx.lineStyle(2, 0x334155, 1);
    this.minimapGfx.strokeRect(x, y, size, size);

    const toMiniX = (worldX: number) => x + (worldX / data.worldWidth) * size;
    const toMiniY = (worldY: number) => y + (worldY / data.worldHeight) * size;

    if (data.station) {
      this.minimapGfx.fillStyle(0xa3a3a3, 1);
      this.minimapGfx.fillCircle(toMiniX(data.station.x), toMiniY(data.station.y), 3);
    }

    if (data.wormhole) {
      this.minimapGfx.lineStyle(2, data.wormhole.color ?? 0xaa33ff, 0.95);
      this.minimapGfx.strokeCircle(toMiniX(data.wormhole.x), toMiniY(data.wormhole.y), 4);
    }

    this.minimapGfx.fillStyle(0xffffff, 1);
    this.minimapGfx.fillCircle(toMiniX(data.playerX), toMiniY(data.playerY), 3);

    this.minimapGfx.fillStyle(0xff4545, 1);
    const maxEnemyDots = Math.max(1, CONFIG.MINIMAP_MAX_ENEMY_DOTS);
    const enemyStride = data.enemies.length > maxEnemyDots ? Math.ceil(data.enemies.length / maxEnemyDots) : 1;
    for (let i = 0; i < data.enemies.length; i += enemyStride) {
      const enemy = data.enemies[i];
      this.minimapGfx.fillCircle(toMiniX(enemy.x), toMiniY(enemy.y), 2);
    }

    if (data.friendlies && data.friendlies.length > 0) {
      this.minimapGfx.fillStyle(COLORS.FRIENDLY_NPC, 0.95);
      for (const npc of data.friendlies) {
        this.minimapGfx.fillCircle(toMiniX(npc.x), toMiniY(npc.y), 2);
      }
    }
  }

  private refreshInventoryPanel(): void {
    const inWarehouse = this.storageMode === 'warehouse' && !this.marketMode;
    const showManufacturing = this.manufacturingVisible && !this.marketMode && this.storageMode === 'inventory' && !this.isWindowMinimized('manufacturing');
    const showShipSection = !this.marketMode && this.storageMode === 'inventory' && !showManufacturing;
    const capacity = this.getActiveStorageCapacity();
    const storage = this.getActiveStorageList();

    this.panelTitleText.setText(this.marketMode ? '交易界面（Tab 关闭）' : inWarehouse ? '空间站仓库（Tab 切回背包）' : '玩家背包（Tab 开关）');
    this.panelMoneyText.setText(
      `当前金钱：${gameState.money}   槽位升级费用：${getCurrentSlotUpgradeCost()}   ${inWarehouse ? '仓库' : '背包'}容量：${storage.length}/${capacity}`,
    );
    this.marketPanel.setVisible(this.marketMode);
    this.upgradeTitleText.setVisible(showShipSection);
    this.upgradeBackgroundRect.setVisible(showShipSection);
    this.setEquipmentOnlyVisible(showShipSection);
    this.marketTitleText.setText(this.marketMode ? '商店目录区（左：大类/种类/详细）' : '商店目录区');
    this.inventoryHeaderText.setText(
      this.marketMode
        ? '玩家背包区（Shift+左键快速出售）'
        : inWarehouse
          ? '空间站仓库区（右键取回，左键拖拽）'
          : '玩家背包区（右键装备，左键拖拽）',
    );
    this.panelSortButtonText.setText(inWarehouse ? '一键整理仓库' : '一键整理背包');
    this.manufacturingPanel.setVisible(showManufacturing);

    if (this.marketMode) {
      this.refreshMarketRows();
    } else {
      this.clearMarketRows();
    }

    this.panelBackpackButton.setFillStyle(this.storageMode === 'inventory' ? 0x14532d : 0x1f2937, 0.98);
    this.panelBackpackButton.setStrokeStyle(1, this.storageMode === 'inventory' ? 0x34d399 : 0x94a3b8, 1);
    this.panelWarehouseButton.setFillStyle(this.storageMode === 'warehouse' ? 0x14532d : 0x1f2937, 0.98);
    this.panelWarehouseButton.setStrokeStyle(1, this.storageMode === 'warehouse' ? 0x34d399 : 0x94a3b8, 1);
    if (this.marketMode || showManufacturing) {
      this.panelBackpackButton.disableInteractive();
      this.panelWarehouseButton.disableInteractive();
    } else {
      this.panelBackpackButton.setInteractive({ cursor: 'pointer' });
      this.panelWarehouseButton.setInteractive({ cursor: 'pointer' });
    }

    for (const row of this.upgradeRows) {
      row.row.setVisible(showShipSection);
      if (!showShipSection && row.button.input?.enabled) {
        row.button.disableInteractive();
      }
    }
    for (const cell of this.slotCells) {
      cell.rect.setVisible(showShipSection);
      cell.icon.setVisible(showShipSection);
      cell.text.setVisible(showShipSection);
      // 交易/仓库模式下必须同时隐藏槽位等级角标，避免角标漂浮在商店区域上方。
      cell.levelMarker.setVisible(showShipSection && cell.levelMarker.text.length > 0);
      if (!showShipSection && cell.rect.input?.enabled) {
        cell.rect.disableInteractive();
      }
    }

    if (showShipSection) {
      for (const row of this.upgradeRows) {
        if (!row.button.input?.enabled) {
          row.button.setInteractive({ cursor: 'pointer' });
        }
      }
      for (const cell of this.slotCells) {
        if (!cell.rect.input?.enabled) {
          cell.rect.setInteractive({ cursor: 'grab' });
        }
      }
    }

    for (const row of this.upgradeRows) {
      row.countText.setText(`当前槽位：${getSlotCountByType(row.slotType)}`);
      row.buttonText.setText(`升级 +1（${getCurrentSlotUpgradeCost()}）`);
    }
    this.layoutUpgradeRows();

    for (const cell of this.inventoryCells) {
      const item = storage[cell.index];
      if (!item) {
        cell.rect.setFillStyle(0x1e293b, 1);
        cell.text.setText('空');
        cell.text.setColor('#64748b');
        cell.icon.setData('hasIcon', false);
        cell.icon.setVisible(false);
        cell.slotBadge.setText('');
        cell.slotBadge.setVisible(false);
        cell.levelMarker.setText('');
        cell.levelMarker.setVisible(false);
        continue;
      }

      cell.icon.setTexture(this.resolveItemIconKey(item));
      cell.icon.setData('hasIcon', true);
      cell.icon.setVisible(true);
      cell.text.setText(this.fitText(item.name, 9));
      if (item.kind === '装备') {
        const levelColor = this.getEquipmentLevelColor(item.level);
        cell.text.setColor('#f8fafc');
        cell.rect.setFillStyle(0x1f2937, 0.96);
        cell.slotBadge.setText(this.slotBadgeLabel(item.equipType));
        cell.slotBadge.setColor('#f8fafc');
        cell.slotBadge.setVisible(true);
        cell.levelMarker.setText(this.getLevelMarkerSymbol(item));
        cell.levelMarker.setColor(`#${levelColor.toString(16).padStart(6, '0')}`);
        cell.levelMarker.setVisible(true);
      } else {
        cell.text.setColor('#f8fafc');
        cell.rect.setFillStyle(0x334155, 0.95);
        cell.slotBadge.setText('');
        cell.slotBadge.setVisible(false);
        const levelColor = this.getEquipmentLevelColor(item.level);
        cell.levelMarker.setText('▲');
        cell.levelMarker.setColor(`#${levelColor.toString(16).padStart(6, '0')}`);
        cell.levelMarker.setVisible(true);
      }
    }

    for (const cell of this.slotCells) {
      const slot = gameState.equipmentSlots.find((item) => item.id === cell.slotId) as EquipmentSlotState | undefined;
      if (!slot) {
        continue;
      }
      if (!showShipSection) {
        cell.levelMarker.setText('');
        cell.levelMarker.setVisible(false);
        continue;
      }
      if (!slot.item) {
        cell.text.setText(slot.label);
        cell.text.setColor('#9ca3af');
        cell.icon.setVisible(false);
        cell.rect.setFillStyle(0x111827, 0.96);
        cell.rect.setStrokeStyle(1, 0x6b7280, 1);
        cell.levelMarker.setText('');
        cell.levelMarker.setVisible(false);
      } else {
        const slotLabel = `${slot.item.name}\n${slot.label}`;
        const levelColor = this.getEquipmentLevelColor(slot.item.level);
        cell.icon.setTexture(this.resolveItemIconKey(slot.item));
        cell.icon.setVisible(true);
        cell.text.setText(this.fitText(slotLabel, 9));
        cell.text.setColor('#f8fafc');
        cell.rect.setFillStyle(0x1f2937, 0.96);
        cell.rect.setStrokeStyle(1, 0x94a3b8, 1);
        cell.levelMarker.setText(this.getLevelMarkerSymbol(slot.item));
        cell.levelMarker.setColor(`#${levelColor.toString(16).padStart(6, '0')}`);
        cell.levelMarker.setVisible(true);
      }
    }

    this.layoutInventoryCells();
    this.refreshManufacturingPanel();
    this.refreshSelectedEquipmentDetailPanel();
  }

  private selectEquipmentFromStorage(storageMode: 'inventory' | 'warehouse', index: number): void {
    const storage = storageMode === 'inventory' ? gameState.inventory : this.getStationWarehouse();
    const item = storage[index];
    if (!item || item.kind !== '装备') {
      this.selectedEquipRef = null;
      this.refreshSelectedEquipmentDetailPanel();
      return;
    }
    this.selectedEquipRef = { storageMode, index, id: item.id };
    this.refreshSelectedEquipmentDetailPanel();
  }

  private selectEquipmentFromSlot(slotId: string): void {
    const slot = gameState.equipmentSlots.find((entry) => entry.id === slotId);
    if (!slot?.item || slot.item.kind !== '装备') {
      this.selectedEquipRef = null;
      this.refreshSelectedEquipmentDetailPanel();
      return;
    }
    // 槽位中的装备同样在右侧详情显示，便于快速对比。
    this.selectedEquipRef = { storageMode: 'inventory', index: -1, id: slot.item.id };
    this.refreshSelectedEquipmentDetailPanel();
  }

  private refreshSelectedEquipmentDetailPanel(): void {
    if (!this.detailPanelBodyText?.active) {
      return;
    }
    const detailVisible = !this.marketMode && !this.manufacturingVisible;
    this.detailPanelRect.setVisible(detailVisible);
    this.detailPanelTitleText.setVisible(detailVisible);
    this.detailPanelBodyText.setVisible(detailVisible);
    if (!detailVisible) {
      return;
    }

    let selected: InventoryItem | undefined;
    const ref = this.selectedEquipRef;
    if (ref) {
      if (ref.index >= 0) {
        const storage = ref.storageMode === 'inventory' ? gameState.inventory : this.getStationWarehouse();
        const item = storage[ref.index];
        if (item?.id === ref.id && item.kind === '装备') {
          selected = item;
        }
      } else {
        selected = gameState.equipmentSlots.find((slot) => slot.item?.id === ref.id)?.item;
      }
    }
    if (!selected || selected.kind !== '装备') {
      this.detailPanelTitleText.setText('装备详情');
      this.detailPanelBodyText.setText('点击背包或仓库中的装备后，在此显示详细信息。');
      return;
    }
    const normalized = normalizeInventoryItem(selected);
    this.detailPanelTitleText.setText(`装备详情：${normalized.name}`);
    this.detailPanelBodyText.setText(this.buildEquipmentTooltipText(normalized));
  }

  private setEquipmentOnlyVisible(visible: boolean): void {
    for (const obj of this.equipmentOnlyObjects) {
      const target = obj as unknown as { setVisible?: (v: boolean) => unknown };
      if (typeof target.setVisible === 'function') {
        target.setVisible(visible);
      }
    }
  }

  private beginDrag(state: DragState, pointer: Phaser.Input.Pointer): void {
    this.clearDragState();
    this.dragState = state;

    const bg = this.scene.add.rectangle(0, 0, 120, 34, 0x0f172a, 0.95).setOrigin(0, 0);
    bg.setStrokeStyle(1, 0x94a3b8, 1);
    const text = this.scene.add.text(8, 8, this.fitText(state.item.name, 12), {
      ...TEXT_STYLE,
      fontSize: '12px',
      color: '#f8fafc',
    });

    this.dragGhost = this.moveToUiCamera(this.scene.add.container(pointer.x + 14, pointer.y + 14, [bg, text]).setScrollFactor(0).setDepth(2550));
  }

  private clearDragState(): void {
    this.dragState = null;
    this.dragGhost?.destroy(true);
    this.dragGhost = undefined;
    this.clearEquipmentTooltip();
  }

  private handleTabToggle(event: KeyboardEvent): void {
    event.preventDefault();
    if (!this.inventoryVisible) {
      this.openInventoryPanel();
      return;
    }
    if (this.storageMode === 'warehouse' && !this.marketMode) {
      this.openInventoryPanel();
      return;
    }
    this.closeInventoryPanel();
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.windowDragState || this.dragState) {
      return;
    }
    if (this.activeModulePanelToggleBg?.visible && this.activeModulePanelToggleBg.getBounds().contains(pointer.x, pointer.y)) {
      this.toggleActiveModulePanelCollapseFromUi();
      pointer.event?.stopPropagation?.();
      return;
    }
    if (this.activeModulePanelCollapsed) {
      return;
    }
    for (const cell of this.activeModuleCells) {
      if (!cell.bg.visible) {
        continue;
      }
      if (cell.bg.getBounds().contains(pointer.x, pointer.y)) {
        this.toggleActiveModuleFromUi(cell.slotId);
        pointer.event?.stopPropagation?.();
        return;
      }
    }
  }

  private toggleActiveModulePanelCollapseFromUi(): void {
    const now = this.scene.time.now;
    if (now < this.activeModuleUiClickCooldownUntil) {
      return;
    }
    this.activeModuleUiClickCooldownUntil = now + 120;
    this.activeModulePanelCollapsed = !this.activeModulePanelCollapsed;
    this.refreshActiveModuleBar(true);
  }

  private toggleActiveModuleFromUi(slotId: string): void {
    const now = this.scene.time.now;
    if (now < this.activeModuleUiClickCooldownUntil) {
      return;
    }
    this.activeModuleUiClickCooldownUntil = now + 120;
    const tip = toggleActiveModule(slotId);
    if (tip) {
      this.showTip(tip);
    }
    this.refreshActiveModuleBar(true);
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.updateWindowDrag(pointer)) {
      return;
    }

    if (this.inventoryScrollDragActive && this.inventoryScrollMax > 0 && this.inventoryScrollHandle) {
      const deltaY = pointer.y - this.inventoryScrollDragStartY;
      const handleTravel = Math.max(1, this.inventoryViewport.height - this.inventoryScrollHandle.height);
      const offsetDelta = (deltaY / handleTravel) * this.inventoryScrollMax;
      this.inventoryScrollOffset = Phaser.Math.Clamp(this.inventoryScrollDragStartOffset + offsetDelta, 0, this.inventoryScrollMax);
      this.layoutInventoryCells();
      return;
    }

    if (!this.dragGhost) {
      return;
    }
    this.dragGhost.setPosition(pointer.x + 14, pointer.y + 14);
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.windowDragState) {
      this.endWindowDrag();
      return;
    }

    if (this.inventoryScrollDragActive) {
      this.inventoryScrollDragActive = false;
      return;
    }

    if (!this.dragState) {
      return;
    }

    if (
      this.dragState.source === 'inventory' &&
      this.mutationVisible &&
      this.isPointInMutationSlot(pointer.x, pointer.y)
    ) {
      const draggedItem = this.dragState.item;
      if (draggedItem.kind !== '装备') {
        this.showTip('只有装备可以放入突变槽');
      } else {
        this.mutationTargetRef = {
          storageMode: this.dragState.storageMode,
          index: this.dragState.inventoryIndex,
          id: draggedItem.id,
        };
        this.showTip(`已放入突变槽：${draggedItem.name}`);
      }
      this.refreshMutationPanel();
      this.refreshInventoryPanel();
      this.clearDragState();
      return;
    }

    if (
      this.dragState.source === 'inventory' &&
      this.manufacturingVisible &&
      this.storageMode === 'inventory' &&
      !this.marketMode
    ) {
      if (this.isPointInManufacturingBlueprintSlot(pointer.x, pointer.y)) {
        this.trySetManufacturingBlueprint({
          storageMode: this.dragState.storageMode,
          id: this.dragState.item.id,
        });
        this.refreshManufacturingPanel();
        this.refreshInventoryPanel();
        this.clearDragState();
        return;
      }

      const materialSlotIndex = this.findManufacturingMaterialSlotUnderPointer(pointer.x, pointer.y);
      if (materialSlotIndex !== null) {
        this.trySetManufacturingMaterial(materialSlotIndex, {
          storageMode: this.dragState.storageMode,
          id: this.dragState.item.id,
        });
        this.refreshManufacturingPanel();
        this.refreshInventoryPanel();
        this.clearDragState();
        return;
      }
    }

    const slotId = this.findSlotUnderPointer(pointer.x, pointer.y);
    const inventoryIndex = this.findInventoryUnderPointer(pointer.x, pointer.y);

    let error: string | null = null;

    if (this.dragState.source === 'inventory') {
      if (slotId && this.dragState.storageMode === 'inventory' && !this.marketMode) {
        error = tryEquipFromInventory(this.dragState.inventoryIndex, slotId);
      } else if (inventoryIndex !== null) {
        if (this.dragState.storageMode === 'warehouse') {
          this.swapStationWarehouseItems(this.dragState.inventoryIndex, inventoryIndex);
        } else {
          swapInventoryItems(this.dragState.inventoryIndex, inventoryIndex);
        }
      }
    } else {
      if (slotId) {
        error = tryMoveSlotToSlot(this.dragState.slotId, slotId);
      } else if (inventoryIndex !== null || this.isPointerInInventoryArea(pointer.x, pointer.y)) {
        error = tryUnequipToInventory(this.dragState.slotId);
      }
    }

    if (error) {
      this.showTip(error);
    }

    this.refreshInventoryPanel();
    this.clearDragState();
  }

  private handleUpgradeSlot(slotType: FixedSlotType): void {
    this.clearDragState();
    const error = tryUpgradeSlotCount(slotType);
    if (error) {
      this.showTip(error);
      return;
    }

    this.buildInventoryPanel();
    this.refreshInventoryPanel();
    this.showTip(`${slotType}槽位已升级，下次升级费用：${getCurrentSlotUpgradeCost()}`);
  }

  private layoutUpgradeRows(): void {
    if (this.upgradeRows.length === 0) {
      return;
    }
    if (this.marketMode || this.storageMode === 'warehouse') {
      for (const row of this.upgradeRows) {
        row.row.setVisible(false);
        if (row.button.input?.enabled) {
          row.button.disableInteractive();
        }
      }
      return;
    }
    const viewportTop = this.upgradeViewport.y;
    const viewportBottom = this.upgradeViewport.y + this.upgradeViewport.height;

    for (const row of this.upgradeRows) {
      const y = row.baseY - this.upgradeScrollOffset;
      row.row.setPosition(this.upgradeViewport.x + 6, y);
      const localTop = y;
      const localBottom = y + row.height;
      const visible = localBottom >= viewportTop && localTop <= viewportBottom;
      row.row.setVisible(visible);
      if (visible && !row.button.input?.enabled) {
        row.button.setInteractive({ cursor: 'pointer' });
      }
      if (!visible && row.button.input?.enabled) {
        row.button.disableInteractive();
      }
    }
  }

  private layoutInventoryCells(): void {
    const top = this.inventoryViewport.y;
    const bottom = this.inventoryViewport.y + this.inventoryViewport.height;

    for (const cell of this.inventoryCells) {
      const col = cell.index % this.inventoryCols;
      const row = Math.floor(cell.index / this.inventoryCols);
      const x = this.inventoryGridStartX + col * this.inventoryRowStep;
      const y = this.inventoryGridStartY + row * this.inventoryRowStep - this.inventoryScrollOffset;
      const visible = y + CONFIG.INVENTORY_SLOT_SIZE >= top && y <= bottom;

      cell.rect.setPosition(x, y);
      cell.icon.setPosition(x + CONFIG.INVENTORY_SLOT_SIZE * 0.5, y + CONFIG.INVENTORY_SLOT_SIZE * 0.42);
      cell.text.setPosition(x + CONFIG.INVENTORY_SLOT_SIZE * 0.5, y + CONFIG.INVENTORY_SLOT_SIZE - 2);
      cell.slotBadge.setPosition(x + 3, y + 2);
      cell.levelMarker.setPosition(x + CONFIG.INVENTORY_SLOT_SIZE - 11, y + 1);
      cell.rect.setVisible(visible);
      cell.icon.setVisible(visible && Boolean(cell.icon.getData('hasIcon')));
      cell.text.setVisible(visible);
      cell.slotBadge.setVisible(visible && cell.slotBadge.text.length > 0);
      cell.levelMarker.setVisible(visible && cell.levelMarker.text.length > 0);

      if (visible && !cell.rect.input?.enabled) {
        cell.rect.setInteractive({ cursor: 'grab' });
      }
      if (!visible && cell.rect.input?.enabled) {
        cell.rect.disableInteractive();
      }
    }

    if (!this.inventoryScrollTrack || !this.inventoryScrollHandle) {
      return;
    }

    if (this.inventoryScrollMax <= 0) {
      this.inventoryScrollHandle.setVisible(false).disableInteractive();
      this.inventoryScrollTrack.setAlpha(0.45);
      return;
    }

    this.inventoryScrollTrack.setAlpha(1);
    const contentHeight = Math.max(
      this.inventoryViewport.height,
      Math.ceil(this.getActiveStorageCapacity() / this.inventoryCols) * this.inventoryRowStep - CONFIG.INVENTORY_SLOT_PADDING,
    );
    const handleHeight = Phaser.Math.Clamp((this.inventoryViewport.height / contentHeight) * this.inventoryViewport.height, 36, this.inventoryViewport.height);
    const ratio = this.inventoryScrollOffset / Math.max(1, this.inventoryScrollMax);
    const handleY = this.inventoryViewport.y + ratio * (this.inventoryViewport.height - handleHeight);
    this.inventoryScrollHandle
      .setVisible(true)
      .setSize(10, handleHeight)
      .setPosition(this.inventoryScrollTrack.x + 1, handleY);
    if (!this.inventoryScrollHandle.input?.enabled) {
      this.inventoryScrollHandle.setInteractive({ cursor: 'grab' });
    }
  }

  private findInventoryUnderPointer(screenX: number, screenY: number): number | null {
    for (const cell of this.inventoryCells) {
      if (!cell.rect.visible) {
        continue;
      }
      if (cell.rect.getBounds().contains(screenX, screenY)) {
        return cell.index;
      }
    }
    return null;
  }

  private findSlotUnderPointer(screenX: number, screenY: number): string | null {
    if (this.marketMode || this.storageMode === 'warehouse') {
      return null;
    }
    for (const cell of this.slotCells) {
      if (cell.rect.getBounds().contains(screenX, screenY)) {
        return cell.slotId;
      }
    }
    return null;
  }

  private isPointerInInventoryArea(screenX: number, screenY: number): boolean {
    const left = this.panelX + this.inventoryViewport.x;
    const top = this.panelY + this.inventoryViewport.y;
    const right = left + this.inventoryViewport.width;
    const bottom = top + this.inventoryViewport.height;
    return screenX >= left && screenX <= right && screenY >= top && screenY <= bottom;
  }

  private scheduleEquipmentTooltip(item: InventoryItem | null | undefined, screenX: number, screenY: number): void {
    this.clearEquipmentTooltip();
    if (!this.inventoryVisible || !item || item.kind !== '装备') {
      return;
    }

    const snapshot = normalizeInventoryItem(item);
    this.equipmentTooltipTimer = this.scene.time.delayedCall(1000, () => {
      this.equipmentTooltipTimer = undefined;
      if (!this.inventoryVisible || !snapshot || snapshot.kind !== '装备') {
        return;
      }
      this.showEquipmentTooltip(snapshot, screenX, screenY);
    });
  }

  private clearEquipmentTooltip(): void {
    if (this.equipmentTooltipTimer) {
      this.equipmentTooltipTimer.remove(false);
      this.equipmentTooltipTimer = undefined;
    }
    this.equipmentTooltipBg.setVisible(false);
    this.equipmentTooltipText.setVisible(false);
  }

  private showEquipmentTooltip(item: InventoryItem, screenX: number, screenY: number): void {
    const text = this.buildEquipmentTooltipText(item);
    this.equipmentTooltipText.setText(text);

    const width = Math.min(420, Math.max(220, this.equipmentTooltipText.width + 14));
    this.equipmentTooltipText.setWordWrapWidth(width - 14, true);
    this.equipmentTooltipText.setText(text);

    const height = this.equipmentTooltipText.height + 14;
    this.equipmentTooltipBg.setSize(width, height);
    this.positionEquipmentTooltip(screenX, screenY);
    this.equipmentTooltipBg.setVisible(true);
    this.equipmentTooltipText.setVisible(true);
  }

  private positionEquipmentTooltip(screenX: number, screenY: number): void {
    const offset = 14;
    const maxX = this.scene.scale.width - this.equipmentTooltipBg.width - 6;
    const maxY = this.scene.scale.height - this.equipmentTooltipBg.height - 6;
    const x = Phaser.Math.Clamp(screenX + offset, 6, Math.max(6, maxX));
    const y = Phaser.Math.Clamp(screenY + offset, 6, Math.max(6, maxY));
    this.equipmentTooltipBg.setPosition(x, y);
    this.equipmentTooltipText.setPosition(x + 7, y + 7);
  }

  private buildEquipmentTooltipText(item: InventoryItem): string {
    const eq = normalizeInventoryItem(item);
    const lines: string[] = [];
    lines.push(eq.name);
    lines.push(`等级 Lv${eq.level}  槽位 ${eq.equipType ?? '未知'}  价值 ${Math.round(eq.value)}`);
    lines.push(`模块类型 ${eq.moduleType ?? '通用模块'}`);
    if (eq.weaponType) {
      lines.push(`武器类型 ${eq.weaponType}`);
    }
    if (eq.droneWeaponType) {
      lines.push(`无人机武器 ${eq.droneWeaponType}`);
    }
    if (eq.moduleMode === 'active') {
      lines.push(`主动效果 ${this.activeEffectLabel(eq.activeEffect ?? 'repair_hp')} 耗能 ${this.num(eq.activeEnergyCostPerSecond)}/秒 功率 ${this.num(eq.activePower)}`);
    } else {
      lines.push('被动效果 常驻生效');
    }

    const stats: string[] = [];
    this.pushStatLine(stats, '攻击', eq.attackBonus);
    this.pushStatLine(stats, '防御', eq.defenseBonus);
    this.pushStatLine(stats, '生命', eq.hpBonus);
    this.pushStatLine(stats, '装甲', eq.armorBonus);
    this.pushStatLine(stats, '护盾', eq.shieldBonus);
    this.pushStatLine(stats, '速度', eq.speedBonus);
    this.pushStatLine(stats, '移速倍率', eq.moveSpeedBonus, true);
    this.pushStatLine(stats, '攻速加成', eq.attackSpeedBonus, true);
    this.pushStatLine(stats, '射程', eq.attackRangeBonus);
    this.pushStatLine(stats, '货舱', eq.cargoBonus);
    this.pushStatLine(stats, '能量上限', eq.energyBonus);
    this.pushStatLine(stats, '能量回复', eq.energyRegenBonus);
    this.pushStatLine(stats, '护盾回冲(固定)', eq.shieldRegenBonus);
    this.pushPercentLine(stats, '护盾回冲(百分比)', eq.shieldRegenRatioBonus);
    this.pushPercentLine(stats, '护盾抗性', eq.shieldResistBonus);
    this.pushPercentLine(stats, '装甲抗性', eq.armorResistBonus);
    this.pushPercentLine(stats, '结构抗性', eq.hullResistBonus);
    this.pushStatLine(stats, '生命修复', eq.hpRepairBonus);
    this.pushStatLine(stats, '装甲修复', eq.armorRepairBonus);
    this.pushStatLine(stats, '护盾修复', eq.shieldRepairBonus);
    this.pushStatLine(stats, '远程护盾修复', eq.remoteShieldRepairBonus);
    this.pushStatLine(stats, '远程装甲修复', eq.remoteArmorRepairBonus);
    this.pushStatLine(stats, '远程能量修复', eq.remoteEnergyRepairBonus);
    this.pushStatLine(stats, '中和能力', eq.energyDrainBonus);

    if (stats.length === 0) {
      lines.push('属性加成 无');
    } else {
      lines.push('属性加成');
      lines.push(...stats);
    }

    if (eq.isMutated && eq.mutationDeltaText && eq.mutationDeltaText.length > 0) {
      lines.push('突变结果');
      lines.push(...eq.mutationDeltaText);
    }

    return lines.join('\n');
  }

  private pushStatLine(target: string[], label: string, value?: number, isRatio = false): void {
    if (!value || Math.abs(value) < 0.0001) {
      return;
    }
    if (isRatio) {
      const pct = value * 100;
      target.push(`${label} ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`);
      return;
    }
    target.push(`${label} ${value >= 0 ? '+' : ''}${this.num(value)}`);
  }

  private pushPercentLine(target: string[], label: string, value?: number): void {
    if (!value || Math.abs(value) < 0.0001) {
      return;
    }
    const pct = value * 100;
    target.push(`${label} ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`);
  }

  private num(value?: number): string {
    if (value === undefined || Number.isNaN(value)) {
      return '0';
    }
    if (Math.abs(value) >= 100) {
      return value.toFixed(0);
    }
    if (Math.abs(value) >= 10) {
      return value.toFixed(1);
    }
    return value.toFixed(2);
  }

  private clearMarketRows(): void {
    for (const row of this.marketRows) {
      row.bg?.destroy();
      row.text.destroy();
    }
    this.marketRows.length = 0;
    this.marketScrollOffset = 0;
    this.marketScrollMax = 0;
    this.marketSignature = '';
  }

  private refreshMarketRows(): void {
    if (!this.marketMode || this.marketEntries.length === 0) {
      this.clearMarketRows();
      return;
    }

    const signature = this.marketEntries.map((entry) => `${entry.type}:${entry.id}:${entry.label}`).join('|');
    if (signature === this.marketSignature && this.marketRows.length > 0) {
      this.layoutMarketRows();
      return;
    }
    this.clearMarketRows();
    this.marketSignature = signature;

    const x = this.marketViewport.x + 8;
    const width = this.marketViewport.width - 16;
    let y = this.marketViewport.y + 8;

    for (const entry of this.marketEntries) {
      if (entry.type === 'header') {
        const text = this.scene.add.text(x, y, entry.label, {
          ...TEXT_STYLE,
          fontSize: '12px',
          color: '#fda4af',
        });
        this.registerUiObject(text);
        this.marketPanel.add(text);
        this.marketRows.push({
          id: entry.id,
          type: 'header',
          baseY: y,
          height: 22,
          text,
        });
        y += 22;
        continue;
      }

      const bg = this.scene
        .add.rectangle(x, y, width, 24, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x64748b, 1)
        .setInteractive({ cursor: 'pointer' });
      const text = this.scene.add.text(x + 6, y + 4, entry.label, {
        ...TEXT_STYLE,
        fontSize: '11px',
        color: '#e2e8f0',
      });
      bg.on('pointerdown', () => {
        this.marketEntryHandler?.(entry.id);
      });

      this.registerUiObject(bg);
      this.registerUiObject(text);
      this.marketPanel.add([bg, text]);
      this.marketRows.push({
        id: entry.id,
        type: 'action',
        baseY: y,
        height: 28,
        text,
        bg,
      });
      y += 28;
    }

    const contentHeight = y - this.marketViewport.y + 8;
    this.marketScrollMax = Math.max(0, contentHeight - this.marketViewport.height);
    this.marketScrollOffset = Phaser.Math.Clamp(this.marketScrollOffset, 0, this.marketScrollMax);
    this.layoutMarketRows();
  }

  private layoutMarketRows(): void {
    if (!this.marketMode) {
      return;
    }

    const top = this.marketViewport.y;
    const bottom = this.marketViewport.y + this.marketViewport.height;

    for (const row of this.marketRows) {
      const y = row.baseY - this.marketScrollOffset;
      const visible = y + row.height >= top && y <= bottom;
      row.text.setPosition(row.text.x, y + (row.type === 'header' ? 0 : 4));
      row.text.setVisible(visible);
      if (row.bg) {
        row.bg.setPosition(row.bg.x, y);
        row.bg.setVisible(visible);
        if (visible && !row.bg.input?.enabled) {
          row.bg.setInteractive({ cursor: 'pointer' });
        } else if (!visible && row.bg.input?.enabled) {
          row.bg.disableInteractive();
        }
      }
    }
  }

  private quickSellInventoryItem(index: number): void {
    const item = gameState.inventory[index];
    if (!item) {
      return;
    }

    const rate =
      item.kind === '装备'
        ? CONFIG.MARKET_SELL_RATE_EQUIP
        : item.kind === '材料'
          ? CONFIG.MARKET_SELL_RATE_MATERIAL
          : CONFIG.MARKET_SELL_RATE_CARGO;
    const gain = Math.max(1, Math.floor(item.value * rate));
    gameState.money += gain;
    gameState.inventory.splice(index, 1);
    this.showTip(`快捷出售：${item.name}（+${gain}金）`);
    this.refreshInventoryPanel();
  }

  private fitText(text: string, maxChars: number): string {
    if (text.length <= maxChars) {
      return text;
    }
    return `${text.slice(0, Math.max(0, maxChars - 1))}…`;
  }

  private slotBadgeLabel(equipType?: InventoryItem['equipType']): string {
    switch (equipType) {
      case '高槽':
        return '高';
      case '中槽':
        return '中';
      case '低槽':
        return '低';
      case '无人机槽':
        return '无';
      case '改装槽':
        return '改';
      case '自由槽':
        return '自';
      case '通用':
        return '通';
      default:
        return '?';
    }
  }

  private getLevelMarkerSymbol(item: InventoryItem): string {
    if (item.isCrafted) {
      return '■';
    }
    if (item.isMutated) {
      return '●';
    }
    return '▲';
  }

  private getEquipmentLevelColor(level: number): number {
    const clamped = Phaser.Math.Clamp(Math.floor(level) || 1, 1, 6);
    return COLORS.EQUIPMENT_LEVEL[clamped] ?? 0x1d4ed8;
  }

  private resolveItemIconKey(item: InventoryItem): string {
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

  private bindActiveModuleHotkeys(): void {
    const eventNames = [
      'keydown-ONE',
      'keydown-TWO',
      'keydown-THREE',
      'keydown-FOUR',
      'keydown-FIVE',
      'keydown-SIX',
      'keydown-SEVEN',
      'keydown-EIGHT',
    ];
    eventNames.forEach((eventName, idx) => {
      const handler = () => {
        const tip = toggleActiveModuleByIndex(idx);
        if (tip) {
          this.showTip(tip);
        }
        this.refreshActiveModuleBar(true);
      };
      this.activeModuleHotkeyBindings.push({ eventName, handler });
      this.scene.input.keyboard?.on(eventName, handler);
    });
  }

  private activeEffectLabel(effect: ActiveModuleRuntimeState['effect']): string {
    switch (effect) {
      case 'repair_hp':
        return '生命修复';
      case 'repair_armor':
        return '装甲修复';
      case 'repair_shield':
        return '护盾修复';
      case 'remote_repair':
        return '远程维修';
      case 'speed_boost':
        return '推进加速';
      case 'enemy_weaken':
        return '敌方减伤';
      case 'bastion_mode':
        return '堡垒模式';
      default:
        return '主动效果';
    }
  }

  private clearActiveModuleBar(): void {
    for (const obj of this.activeModuleBarObjects) {
      obj.destroy();
    }
    this.activeModuleBarObjects.length = 0;
    this.activeModuleCells.length = 0;
    this.activeModuleSignature = '';
    this.activeModulePanelFrame = undefined;
    this.activeModulePanelTitleText = undefined;
    this.activeModulePanelToggleBg = undefined;
    this.activeModulePanelToggleText = undefined;
  }

  private rebuildActiveModuleBar(modules: ActiveModuleRuntimeState[]): void {
    this.clearActiveModuleBar();
    if (modules.length === 0) {
      return;
    }

    this.activeModulePanelFrame = this.moveToUiCamera(
      this.scene
        .add.rectangle(0, 0, 300, 72, 0x020617, 0.94)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x334155, 1)
        .setScrollFactor(0)
        .setDepth(2200),
    );
    this.activeModulePanelTitleText = this.moveToUiCamera(
      this.scene
        .add.text(0, 0, '主动装备（鼠标点击开/关）', {
          ...TEXT_STYLE,
          fontSize: '12px',
          color: '#93c5fd',
        })
        .setScrollFactor(0)
        .setDepth(2201),
    );
    this.activeModulePanelToggleBg = this.moveToUiCamera(
      this.scene
        .add.rectangle(0, 0, 22, 18, 0x1f2937, 0.98)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x94a3b8, 1)
        .setScrollFactor(0)
        .setDepth(2202)
        .setInteractive({ cursor: 'pointer' }),
    );
    this.activeModulePanelToggleText = this.moveToUiCamera(
      this.scene
        .add.text(0, 0, '-', {
          ...TEXT_STYLE,
          fontSize: '14px',
          color: '#e2e8f0',
        })
        .setScrollFactor(0)
        .setDepth(2203),
    );
    this.activeModulePanelToggleBg.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.toggleActiveModulePanelCollapseFromUi();
    });
    this.activeModuleBarObjects.push(
      this.activeModulePanelFrame,
      this.activeModulePanelTitleText,
      this.activeModulePanelToggleBg,
      this.activeModulePanelToggleText,
    );

    modules.forEach((module) => {
      const bg = this.moveToUiCamera(
        this.scene
          .add.rectangle(0, 0, 150, 44, 0x1f2937, 0.96)
          .setOrigin(0, 0)
          .setStrokeStyle(1, 0x64748b, 1)
          .setScrollFactor(0)
          .setDepth(2202)
          .setInteractive({ cursor: 'pointer' }),
      );
      const text = this.moveToUiCamera(
        this.scene.add
          .text(0, 0, '', {
            ...TEXT_STYLE,
            fontSize: '11px',
            color: '#e2e8f0',
            wordWrap: { width: 142, useAdvancedWrap: true },
          })
          .setScrollFactor(0)
          .setDepth(2203),
      );

      bg.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation?.();
        this.toggleActiveModuleFromUi(module.slotId);
      });

      this.activeModuleCells.push({
        slotId: module.slotId,
        bg,
        text,
      });
      this.activeModuleBarObjects.push(bg, text);
    });
  }

  private refreshActiveModuleBar(force = false): void {
    const modules = getEquippedActiveModules();
    if (modules.length === 0) {
      this.clearActiveModuleBar();
      return;
    }

    const signature = modules.map((module) => module.slotId).join('|');
    if (
      force ||
      signature !== this.activeModuleSignature ||
      this.activeModuleCells.length !== modules.length ||
      !this.activeModulePanelFrame
    ) {
      this.activeModuleSignature = signature;
      this.rebuildActiveModuleBar(modules);
    }

    const cellWidth = 150;
    const gap = 8;
    const cellHeight = 44;
    const headerHeight = 24;
    const bodyPadding = 12;
    const contentWidth = modules.length * cellWidth + Math.max(0, modules.length - 1) * gap;
    const panelWidthExpanded = Math.max(260, contentWidth + bodyPadding * 2);
    const panelWidthCollapsed = 300;
    const panelWidth = this.activeModulePanelCollapsed ? panelWidthCollapsed : panelWidthExpanded;
    const panelHeight = this.activeModulePanelCollapsed ? 28 : headerHeight + cellHeight + 10;
    const startX = Math.max(12, Math.floor((this.scene.scale.width - panelWidth) / 2));
    const y = this.scene.scale.height - 188;

    if (this.activeModulePanelFrame) {
      this.activeModulePanelFrame.setPosition(startX, y);
      this.activeModulePanelFrame.setSize(panelWidth, panelHeight);
    }
    if (this.activeModulePanelTitleText) {
      this.activeModulePanelTitleText.setPosition(startX + 10, y + 5);
      this.activeModulePanelTitleText.setText('主动装备（鼠标点击开/关）');
    }
    if (this.activeModulePanelToggleBg) {
      this.activeModulePanelToggleBg.setPosition(startX + panelWidth - 28, y + 5);
    }
    if (this.activeModulePanelToggleText) {
      this.activeModulePanelToggleText.setPosition(startX + panelWidth - 22, y + 5);
      this.activeModulePanelToggleText.setText(this.activeModulePanelCollapsed ? '+' : '-');
    }

    if (this.activeModulePanelCollapsed) {
      modules.forEach((_, idx) => {
        const cell = this.activeModuleCells[idx];
        if (!cell) {
          return;
        }
        cell.bg.setVisible(false);
        cell.text.setVisible(false);
      });
      return;
    }

    const contentStartX = startX + bodyPadding;
    const rowY = y + headerHeight;

    modules.forEach((module, idx) => {
      const cell = this.activeModuleCells[idx];
      if (!cell) {
        return;
      }

      const x = contentStartX + idx * (cellWidth + gap);
      const stateLabel = module.active ? '开' : '关';
      const topLine = this.fitText(`${idx + 1}.${module.name}`, 14);
      const secondLine = this.fitText(`${this.activeEffectLabel(module.effect)} ${stateLabel} 耗能${module.energyCostPerSecond.toFixed(1)}/秒`, 20);

      cell.bg.setVisible(true);
      cell.text.setVisible(true);
      cell.bg.setPosition(x, rowY);
      cell.bg.setFillStyle(module.active ? 0x14532d : 0x1f2937, 0.96);
      cell.bg.setStrokeStyle(1, module.active ? 0x34d399 : 0x64748b, 1);
      cell.text.setPosition(x + 5, rowY + 4);
      cell.text.setText(`${topLine}\n${secondLine}`);
    });
  }

  private setInventoryPanelPosition(x: number, y: number): void {
    this.panelX = x;
    this.panelY = y;
    this.inventoryPanel.setPosition(x, y);
  }

  private layoutPanel(): void {
    const defaultX = Math.max(20, Math.floor((this.scene.scale.width - this.panelW) / 2));
    const defaultY = Math.max(40, Math.floor((this.scene.scale.height - this.panelH) / 2));
    const currentX = this.panelX === 0 && this.panelY === 0 ? defaultX : this.panelX;
    const currentY = this.panelX === 0 && this.panelY === 0 ? defaultY : this.panelY;
    const maxX = Math.max(0, this.scene.scale.width - this.panelW);
    const maxY = Math.max(0, this.scene.scale.height - this.panelH);
    this.setInventoryPanelPosition(
      Phaser.Math.Clamp(currentX, 0, maxX),
      Phaser.Math.Clamp(currentY, 0, maxY),
    );
  }

  private handleResize(): void {
    this.uiCamera.setSize(this.scene.scale.width, this.scene.scale.height);
    if (this.npcDialogVisible) {
      this.hideNpcDialogue();
    }
    if (this.operationGuideVisible) {
      this.hideOperationGuide();
    }
    this.buildNpcDialogPanel();
    this.buildOperationGuidePanel();
    this.layoutPanel();
    this.layoutWindowDock();
    this.refreshWindowDock();
    this.applyUiZoom();
    this.redrawStaticPanel();
    this.redrawDamageVignette();
    this.hideContextMenu();
  }

  private applyUiZoom(): void {
    this.minimapGfx.setScale(1);
    this.panelGfx.setScale(1);
    this.damageVignette.setScale(1);

    this.tipText.setScale(1).setOrigin(0.5, 0).setPosition(this.scene.scale.width * 0.5, 72);
    this.quickTipText.setScale(1).setPosition(16, 228);
    this.layoutStatusBar();

    this.inventoryPanel.setScale(1);
    this.layoutPanel();
    this.layoutWindowDock();
    this.refreshWindowDock();
  }
}


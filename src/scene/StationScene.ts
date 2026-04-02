/**
 * 模块：src/scene/StationScene.ts
 * 作用：模块逻辑实现文件。
 * 说明：本注释用于后续维护与二次开发，修改前建议先阅读本文件的模块职责。
 */
import { CONFIG, SCENE_KEYS } from '../data/config';
import { NPC, NPCType } from '../entities/NPC';
import {
  createMutaplasmidItem,
  createMarketEquipmentItem,
  getMarketDetailDescriptors as getCatalogMarketDetailDescriptors,
  getWeaponTemplateKey,
  MarketDetailDescriptor,
  MarketSlotCategory,
} from '../data/equipmentCatalog';
import { createManufacturingBlueprintItem, getManufacturingBlueprintCatalogEntries } from '../data/manufacturing';
import { Player } from '../entities/Player';
import {
  ConsumableId,
  createDefaultGameState,
  gameState,
  hasDroneModuleEquipped,
  InventoryItem,
  normalizeInventoryItem,
  PLAYER_WEAPON_TYPES,
  PlayerWeaponType,
  regeneratePlayerEnergy,
  replaceGameState,
  updateConsumableEffects,
  updateActiveModules,
} from '../state/gameState';
import { CollisionSystem } from '../systems/CollisionSystem';
import { InteractionSystem } from '../systems/InteractionSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { HUD, ContextMenuItem, MarketPanelEntry, NpcDialogueOption } from '../ui/HUD';
import { ensurePlaceholderTextures } from '../utils/placeholderTextures';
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

interface MenuAnchor {
  x: number;
  y: number;
}

type MarketViewSection = MarketSlotCategory | 'material' | 'sell' | 'booster' | 'mutaplasmid' | 'blueprint';
interface MarketPanelState {
  layer: 'root' | 'types' | 'detail';
  section?: MarketViewSection;
  detailKey?: string;
}

type MiddleModuleVariant = '护盾扩展装备' | '护盾抗性装备' | '主动护盾回充器' | '电池扩容单元' | '干扰压制器' | '推进器' | '火控测距仪';
type LowModuleVariant = '装甲板' | '护盾被动回冲加速装备' | '装甲回充器' | '电池回充阵列' | '装甲抗性膜' | '结构强化件' | '仓库扩充舱';
type DroneVariant = '侦查无人机' | '突击无人机' | '狙击无人机' | '导弹无人机';
type RigVariant = '火控改装件' | '攻击增幅改装件' | '推进改装件' | '能量改装件' | '防护改装件';
type UniversalVariant = '通用火控芯片' | '通用能源核心' | '通用稳态框架' | '通用维修单元';

interface BoosterStoreItem {
  id: ConsumableId;
  name: string;
  price: number;
  description: string;
}

interface MutaplasmidStoreItem {
  tier: 'low' | 'mid' | 'high';
  name: string;
  price: number;
  description: string;
}

const BOOSTER_STORE_ITEMS: BoosterStoreItem[] = [
  {
    id: 'slot_discount_serum',
    name: '槽位优化注射剂',
    price: 100000,
    description: '永久：槽位升级费用减少90%',
  },
  {
    id: 'booster_crash',
    name: '狂飙注射剂（Crash）',
    price: 9200,
    description: '5分钟：攻击与攻速提升',
  },
  {
    id: 'booster_overclocker',
    name: '推进超载注射剂',
    price: 8600,
    description: '5分钟：移速与射程提升',
  },
  {
    id: 'booster_mindflood',
    name: '心智泛洪注射剂',
    price: 9800,
    description: '5分钟：能量上限与回复提升',
  },
  {
    id: 'booster_bluepill',
    name: '蓝色药丸增效剂',
    price: 10400,
    description: '5分钟：护盾上限/回充/抗性提升',
  },
];

const MUTAPLASMID_STORE_ITEMS: MutaplasmidStoreItem[] = [
  { tier: 'low', name: '低级突变质体', price: 100000, description: '属性波动偏负面' },
  { tier: 'mid', name: '中级突变质体', price: 500000, description: '属性波动均衡' },
  { tier: 'high', name: '高级突变质体', price: 1000000, description: '属性波动偏正面' },
];

export class StationScene extends Phaser.Scene {
  private player!: Player;
  private services: NPC[] = [];
  private exitGate!: NPC;

  private hud!: HUD;
  private collisionSystem!: CollisionSystem;
  private interactionSystem!: InteractionSystem;
  private saveSystem!: SaveSystem;

  private moveKeys!: { up: Phaser.Input.Keyboard.Key; down: Phaser.Input.Keyboard.Key; left: Phaser.Input.Keyboard.Key; right: Phaser.Input.Keyboard.Key };

  private playerTag!: WorldTag;
  private onFKeyDown?: () => void;
  private onEscKeyDown?: () => void;
  private marketAnchor: MenuAnchor = { x: 0, y: 0 };
  private marketPanelState: MarketPanelState = { layer: 'root' };

  constructor() {
    super(SCENE_KEYS.STATION);
  }

  create(): void {
    ensurePlaceholderTextures(this);
    gameState.currentScene = SCENE_KEYS.STATION;
    gameState.isWarping = false;
    gameState.enemySpeedDebuffMultiplier = 1;
    gameState.enemyResistDebuff = 0;

    this.physics.world.setBounds(0, 0, CONFIG.STATION_WIDTH, CONFIG.STATION_HEIGHT);
    this.applyStationCameraFraming();

    this.createStationBackground();

    gameState.playerStationPosition.x = CONFIG.STATION_CENTER_X;
    gameState.playerStationPosition.y = CONFIG.STATION_CENTER_Y;

    this.player = new Player(this, gameState.playerStationPosition.x, gameState.playerStationPosition.y);
    this.player.setDepth(40);

    this.hud = new HUD(this);
    this.hud.setZoomCompensation(this.cameras.main.zoom);
    this.interactionSystem = new InteractionSystem(this, this.hud);
    this.collisionSystem = new CollisionSystem(this);

    this.createServicePoints();
    this.collisionSystem.setupStationCollisions(this.player, [...this.services, this.exitGate]);

    this.saveSystem = new SaveSystem(this, this.hud, () => ({
      ...gameState,
      currentScene: SCENE_KEYS.STATION,
      playerStationPosition: { x: this.player.x, y: this.player.y },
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
      this.hud.showTip(deployed ? '无人机已发射（站内待命）' : '无人机已收回');
    };
    this.onEscKeyDown = () => {
      if (this.hud.handleEscape()) {
        return;
      }
      this.openSettingsMenu();
    };
    this.input.keyboard?.on('keydown-F', this.onFKeyDown);
    this.input.keyboard?.on('keydown-ESC', this.onEscKeyDown);
    this.input.on('wheel', this.handleWheelZoom, this);

    this.interactionSystem.onRightClick((pointer) => this.handleRightClick(pointer));

    this.playerTag = this.createTag('玩家飞船', 58, 30);

    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.applyStationCameraFraming();
    this.scale.on('resize', this.handleViewportResize, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.onFKeyDown) {
        this.input.keyboard?.off('keydown-F', this.onFKeyDown);
        this.onFKeyDown = undefined;
      }
      if (this.onEscKeyDown) {
        this.input.keyboard?.off('keydown-ESC', this.onEscKeyDown);
        this.onEscKeyDown = undefined;
      }
      this.interactionSystem.destroy();
      this.hud.destroy();
      this.saveSystem.stop();
      this.player?.forceClearDrones();
      this.destroyTag(this.playerTag);
      this.services.forEach((npc) => this.destroyTag(npc.getData('tag') as WorldTag | undefined));
      this.destroyTag(this.exitGate.getData('tag') as WorldTag | undefined);
      this.input.off('wheel', this.handleWheelZoom, this);
      this.scale.off('resize', this.handleViewportResize, this);
    });

    markSceneReady(this);
  }

  update(time: number, delta: number): void {
    if (gameState.droneDeployed && !hasDroneModuleEquipped()) {
      this.player.toggleDrone(this);
      this.hud.showTip('无人机装备已卸下，自动收回无人机');
    }

    this.updateMouseHoldMoveTarget();
    this.player.updateMovement(this.moveKeys);
    this.player.updateDrone(time);
    updateConsumableEffects(Date.now());
    regeneratePlayerEnergy(delta);
    updateActiveModules(delta);

    gameState.playerStationPosition.x = this.player.x;
    gameState.playerStationPosition.y = this.player.y;

    const hidePlayerHpBars = gameState.playerMovementLocked;
    this.updateTag(this.playerTag, this.player.x, this.player.y, {
      shield: gameState.playerStats.shield / Math.max(1, gameState.playerStats.maxShield),
      armor: gameState.playerStats.armor / Math.max(1, gameState.playerStats.maxArmor),
      hp: gameState.playerStats.hp / Math.max(1, gameState.playerStats.maxHp),
    });
    this.setTagLayersVisible(this.playerTag, !hidePlayerHpBars);
    this.services.forEach((npc) => this.updateTag(npc.getData('tag') as WorldTag, npc.x, npc.y, 1));
    this.updateTag(this.exitGate.getData('tag') as WorldTag, this.exitGate.x, this.exitGate.y, 1);
    this.hud.setZoomCompensation(this.cameras.main.zoom);

    this.hud.update({
      sceneTitle: '空间站内部',
      playerX: this.player.x,
      playerY: this.player.y,
      worldWidth: CONFIG.STATION_WIDTH,
      worldHeight: CONFIG.STATION_HEIGHT,
      enemies: [],
      station: { x: CONFIG.STATION_CENTER_X, y: CONFIG.STATION_CENTER_Y },
    });
  }

  private updateMouseHoldMoveTarget(): void {
    const pointer = this.input.activePointer;
    if (!pointer || !pointer.leftButtonDown()) {
      this.player.clearPointerMoveTarget(true);
      return;
    }

    if (this.hud.isPointInUi(pointer.x, pointer.y)) {
      this.player.clearPointerMoveTarget(true);
      return;
    }

    this.player.setPointerMoveTarget(pointer.worldX, pointer.worldY);
  }

  private createStationBackground(): void {
    const g = this.add.graphics();
    g.fillStyle(0x1b1f28, 1);
    g.fillRect(0, 0, CONFIG.STATION_WIDTH, CONFIG.STATION_HEIGHT);

    g.lineStyle(1, 0x2b3547, 1);
    for (let x = 0; x <= CONFIG.STATION_WIDTH; x += 40) {
      g.lineBetween(x, 0, x, CONFIG.STATION_HEIGHT);
    }
    for (let y = 0; y <= CONFIG.STATION_HEIGHT; y += 40) {
      g.lineBetween(0, y, CONFIG.STATION_WIDTH, y);
    }

    this.add.text(280, 30, '空间站服务大厅', {
      fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
      fontSize: '28px',
      color: '#e2e8f0',
    });
  }

  private createServicePoints(): void {
    const entries: { x: number; y: number; type: NPCType; label: string }[] = [
      { x: 220, y: 220, type: '维修点', label: '维修点' },
      { x: 580, y: 220, type: '仓库', label: '仓库' },
      { x: 220, y: 580, type: '市场', label: '市场' },
      { x: 580, y: 400, type: '制造车间', label: '制造车间' },
      { x: 580, y: 580, type: '友好NPC', label: '友好NPC' },
    ];

    this.services = entries.map((entry) => {
      const npc = new NPC(this, entry.x, entry.y, entry.type, entry.label);
      npc.setData('tag', this.createTag(entry.label, 56, 28));
      return npc;
    });

    this.exitGate = new NPC(this, CONFIG.STATION_CENTER_X, 120, '出站通道', '出站通道');
    this.exitGate.setData('tag', this.createTag('出站通道', 64, 28));
  }

  private handleRightClick(pointer: Phaser.Input.Pointer): void {
    if (gameState.switchState === 'Switching') {
      return;
    }
    if (this.hud.tryHandleInventoryRightClick(pointer.x, pointer.y)) {
      this.hud.hideContextMenu();
      return;
    }
    if (this.hud.isPointInUi(pointer.x, pointer.y)) {
      this.hud.hideContextMenu();
      return;
    }

    const clicked = this.findServiceAt(pointer.worldX, pointer.worldY);
    if (!clicked) {
      this.hud.hideContextMenu();
      return;
    }

    const near = InteractionSystem.isWithinRange(this.player, clicked, CONFIG.INTERACTION_RADIUS);
    if (!near) {
      this.hud.showTip('请先靠近交互目标后再右键');
      return;
    }

    if (clicked.npcType === '友好NPC') {
      this.openFriendlyNpcDialogue(clicked);
      return;
    }

    const menu = this.buildServiceMenu(clicked, { x: pointer.x, y: pointer.y });
    this.interactionSystem.openMenu(pointer, menu);
  }

  private openFriendlyNpcDialogue(npc: NPC): void {
    npc.setDialogPaused(true);
    const options: NpcDialogueOption[] = [
      {
        label: '打开仓库',
        onClick: () => this.hud.openWarehousePanel(),
      },
      {
        label: '打开交易界面',
        onClick: () => this.openMarketTradePanel(),
      },
      {
        label: '打开制造系统',
        onClick: () => this.hud.openManufacturingPanel(),
      },
      {
        label: '应急维修（80金）',
        onClick: () => {
          if (gameState.money < 80) {
            this.hud.showTip('金钱不足，无法应急维修');
            return;
          }
          gameState.money -= 80;
          gameState.playerStats.hp = Math.min(gameState.playerStats.maxHp, gameState.playerStats.hp + gameState.playerStats.maxHp * 0.4);
          gameState.playerStats.armor = Math.min(gameState.playerStats.maxArmor, gameState.playerStats.armor + gameState.playerStats.maxArmor * 0.4);
          gameState.playerStats.shield = Math.min(gameState.playerStats.maxShield, gameState.playerStats.shield + gameState.playerStats.maxShield * 0.4);
          gameState.playerStats.energy = Math.min(gameState.playerStats.maxEnergy, gameState.playerStats.energy + gameState.playerStats.maxEnergy * 0.35);
          this.hud.showTip('应急维修完成');
        },
      },
    ];

    this.hud.showNpcDialogue({
      npcName: npc.actionLabel,
      lines: [
        '欢迎回来，空间站一切正常。',
        '点左侧头像可以切换这段对话文本。',
        '需要补给、仓储或交易，都可以直接点下方按钮。',
      ],
      options,
      onClose: () => npc.setDialogPaused(false),
    });
  }

  private buildServiceMenu(service: NPC, anchor: MenuAnchor): ContextMenuItem[] {
    switch (service.npcType) {
      case '维修点':
        return [
          {
            label: '维修飞船（50金）',
            onClick: () => {
              if (gameState.money < 50) {
                this.hud.showTip('金钱不足，无法维修');
                return;
              }
              gameState.money -= 50;
              gameState.playerStats.hp = gameState.playerStats.maxHp;
              gameState.playerStats.armor = gameState.playerStats.maxArmor;
              gameState.playerStats.shield = gameState.playerStats.maxShield;
              gameState.playerStats.energy = gameState.playerStats.maxEnergy;
              this.hud.showTip('维修完成：生命、装甲、护盾、能量已恢复');
            },
          },
        ];
      case '仓库':
        return [
          {
            label: '打开仓库/背包（Tab）',
            onClick: () => this.hud.openWarehousePanel(),
          },
        ];
      case '市场':
        return [
          {
            label: '打开交易界面',
            onClick: () => this.openMarketTradePanel(),
          },
        ];
      case '制造车间':
        return [
          {
            label: '打开制造系统',
            onClick: () => this.hud.openManufacturingPanel(),
          },
        ];
      case '友好NPC':
        return [
          {
            label: '对话',
            onClick: () => {
              const lines = [
                '星域最近不太平，注意安全。',
                '等级越高装备越贵，但战斗效率会明显提升。',
                '市场回收价很低，尽量把钱花在关键槽位上。',
              ];
              this.hud.showTip(lines[Phaser.Math.Between(0, lines.length - 1)]);
            },
          },
        ];
      case '出站通道':
        return [
          {
            label: '返回太空',
            onClick: () => this.leaveStation(),
          },
        ];
      default:
        return [];
    }
  }

  private buildMarketRootMenu(anchor: MenuAnchor): ContextMenuItem[] {
    return [
      { label: '高槽武器商店（六类炮）', onClick: () => this.openWeaponTypeMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '高槽采矿器商店', onClick: () => this.openMiningLaserMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '高槽后勤模块商店', onClick: () => this.openRemoteSupportMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '中槽模块商店', onClick: () => this.openMiddleModuleMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '低槽模块商店', onClick: () => this.openLowModuleMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '无人机商店', onClick: () => this.openDroneModuleMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '改装件商店', onClick: () => this.openRigModuleMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '通用模块商店', onClick: () => this.openUniversalModuleMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '加成药剂商店', onClick: () => this.openBoosterMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '突变质体商店', onClick: () => this.openMutaplasmidMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '制造蓝图商店', onClick: () => this.openBlueprintMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '材料补给包', onClick: () => this.openMaterialPackMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '资源回收（低价）', onClick: () => this.openSellMenu(this.shiftAnchor(anchor, 180, 0)) },
      { label: '打开背包（Tab）', onClick: () => this.hud.openInventoryPanel() },
    ];
  }

  private openMarketTradePanel(): void {
    this.marketPanelState = { layer: 'root' };
    this.refreshMarketTradePanel();
  }

  private refreshMarketTradePanel(): void {
    this.hud.openMarketPanel(this.buildMarketPanelEntries(), (id) => this.handleMarketPanelAction(id));
  }

  private buildMarketPanelEntries(): MarketPanelEntry[] {
    const entries: MarketPanelEntry[] = [];

    if (this.marketPanelState.layer === 'root') {
      entries.push({ id: 'header-buy-root', type: 'header', label: '购买 > 大类' });
      entries.push({ id: 'nav:section:high', type: 'action', label: '高槽装备' });
      entries.push({ id: 'nav:section:middle', type: 'action', label: '中槽装备' });
      entries.push({ id: 'nav:section:low', type: 'action', label: '低槽装备' });
      entries.push({ id: 'nav:section:drone', type: 'action', label: '无人机装备' });
      entries.push({ id: 'nav:section:rig', type: 'action', label: '改装件' });
      entries.push({ id: 'nav:section:universal', type: 'action', label: '自由/通用装备' });
      entries.push({ id: 'nav:section:booster', type: 'action', label: '加成药剂' });
      entries.push({ id: 'nav:section:mutaplasmid', type: 'action', label: '突变质体' });
      entries.push({ id: 'nav:section:blueprint', type: 'action', label: '制造蓝图' });
      entries.push({ id: 'nav:section:material', type: 'action', label: '材料补给包' });
      entries.push({ id: 'header-sell-root', type: 'header', label: '出售' });
      entries.push({ id: 'nav:section:sell', type: 'action', label: '打开出售菜单' });
      return entries;
    }

    if (this.marketPanelState.layer === 'types') {
      const section = this.marketPanelState.section;
      if (!section) {
        return [{ id: 'nav:root', type: 'action', label: '返回大类' }];
      }

      if (section === 'material') {
        entries.push({ id: 'header-material', type: 'header', label: '购买 > 材料补给 > 详细装备' });
        for (let level = 1; level <= 6; level += 1) {
          const price = this.computeMarketBuyPrice(level, 160);
          entries.push({
            id: `buy:material:${level}`,
            type: 'action',
            label: `${this.levelName(level)}级材料补给包（${price}金）`,
          });
        }
        entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
        return entries;
      }

      if (section === 'booster') {
        entries.push({ id: 'header-booster', type: 'header', label: '购买 > 加成药 > 详细药剂' });
        for (const booster of BOOSTER_STORE_ITEMS) {
          entries.push({
            id: `buy:booster:${booster.id}`,
            type: 'action',
            label: `${booster.name}（${booster.price}金）- ${booster.description}`,
          });
        }
        entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
        return entries;
      }

      if (section === 'mutaplasmid') {
        entries.push({ id: 'header-mutaplasmid', type: 'header', label: '购买 > 突变质体 > 详细道具' });
        for (const item of MUTAPLASMID_STORE_ITEMS) {
          entries.push({
            id: `buy:mutaplasmid:${item.tier}`,
            type: 'action',
            label: `${item.name}（${item.price}金）- ${item.description}`,
          });
        }
        entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
        return entries;
      }

      if (section === 'blueprint') {
        entries.push({ id: 'header-blueprint', type: 'header', label: '购买 > 制造蓝图 > 详细蓝图' });
        const allBlueprints = getManufacturingBlueprintCatalogEntries();
        for (const item of allBlueprints) {
          entries.push({
            id: `buy:blueprint:${encodeURIComponent(item.key)}`,
            type: 'action',
            label: `中级制造蓝图-${item.name}（${CONFIG.BLUEPRINT_STORE_PRICE}金）[${item.categoryLabel}]`,
          });
        }
        entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
        return entries;
      }

      if (section === 'sell') {
        entries.push({ id: 'header-sell', type: 'header', label: '出售 > 详细操作' });
        entries.push({ id: 'sell:material', type: 'action', label: `出售全部材料（${Math.round(CONFIG.MARKET_SELL_RATE_MATERIAL * 100)}%）` });
        entries.push({ id: 'sell:equip', type: 'action', label: `出售全部装备（${Math.round(CONFIG.MARKET_SELL_RATE_EQUIP * 100)}%）` });
        entries.push({ id: 'sell:low-equip', type: 'action', label: `出售低级装备Lv1-2（${Math.round(CONFIG.MARKET_SELL_RATE_EQUIP * 100)}%）` });
        entries.push({ id: 'sell:cargo', type: 'action', label: `出售全部货物（${Math.round(CONFIG.MARKET_SELL_RATE_CARGO * 100)}%）` });
        entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
        return entries;
      }

      if (!this.isEquipmentSection(section)) {
        return [{ id: 'nav:root', type: 'action', label: '返回大类' }];
      }

      const title = this.getMarketSectionLabel(section);
      entries.push({ id: `header-types-${section}`, type: 'header', label: `购买 > ${title} > 装备种类` });
      const details = getCatalogMarketDetailDescriptors(section);
      for (const detail of details) {
        entries.push({
          id: `nav:detail:${section}:${encodeURIComponent(detail.key)}`,
          type: 'action',
          label: detail.name,
        });
      }
      entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
      return entries;
    }

    const detailSection = this.marketPanelState.section;
    const detailKey = this.marketPanelState.detailKey;
    if (!detailSection || !detailKey || !this.isEquipmentSection(detailSection)) {
      return [{ id: 'nav:root', type: 'action', label: '返回大类' }];
    }

    const descriptor = this.findMarketDescriptor(detailSection, detailKey);
    const title = this.getMarketSectionLabel(detailSection);
    entries.push({
      id: `header-detail-${detailSection}-${detailKey}`,
      type: 'header',
      label: `购买 > ${title} > ${descriptor?.name ?? detailKey} > 详细装备`,
    });
      if (descriptor) {
        for (let level = 1; level <= 6; level += 1) {
          const price = this.computeMarketBuyPrice(level, descriptor.basePrice);
          entries.push({
            id: `buy:item:${detailSection}:${encodeURIComponent(detailKey)}:${level}`,
            type: 'action',
            label: `${this.levelName(level)}级 ${descriptor.name}（${price}金）`,
          });
        }
      } else {
      entries.push({ id: `nav:section:${detailSection}`, type: 'action', label: '该装备不存在，返回上一级' });
    }
    entries.push({ id: `nav:section:${detailSection}`, type: 'action', label: '返回装备种类' });
    entries.push({ id: 'nav:root', type: 'action', label: '返回大类' });
    return entries;
  }

  private handleMarketPanelAction(id: string): void {
    if (id === 'nav:root') {
      this.marketPanelState = { layer: 'root' };
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('nav:section:')) {
      const section = id.slice('nav:section:'.length) as MarketViewSection;
      this.marketPanelState = { layer: 'types', section };
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('nav:detail:')) {
      const payload = id.slice('nav:detail:'.length);
      const separator = payload.indexOf(':');
      if (separator < 0) {
        return;
      }
      const sectionRaw = payload.slice(0, separator);
      const detailKey = decodeURIComponent(payload.slice(separator + 1));
      const section = sectionRaw as MarketViewSection;
      if (!this.isEquipmentSection(section)) {
        return;
      }
      this.marketPanelState = {
        layer: 'detail',
        section,
        detailKey,
      };
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('buy:item:')) {
      let section: MarketSlotCategory | null = null;
      let detailKey = '';
      let level = 1;

      // 新格式：buy:item:<section>:<key>:<level>
      const richMatch = id.match(/^buy:item:([^:]+):([^:]+):(\d+)$/);
      if (richMatch) {
        const sectionRaw = richMatch[1] as MarketViewSection;
        if (!this.isEquipmentSection(sectionRaw)) {
          this.hud.showTip('购买失败：装备分类无效');
          return;
        }
        section = sectionRaw;
        detailKey = decodeURIComponent(richMatch[2]);
        level = Phaser.Math.Clamp(Number(richMatch[3]) || 1, 1, 6);
      } else {
        // 兼容旧格式：buy:item:<level>
        const levelRaw = id.slice('buy:item:'.length);
        const sectionRaw = this.marketPanelState.section;
        const detailKeyRaw = this.marketPanelState.detailKey;
        if (this.marketPanelState.layer !== 'detail' || !sectionRaw || !detailKeyRaw || !this.isEquipmentSection(sectionRaw)) {
          return;
        }
        section = sectionRaw;
        detailKey = detailKeyRaw;
        level = Phaser.Math.Clamp(Number(levelRaw) || 1, 1, 6);
      }

      const descriptor = this.findMarketDescriptor(section, detailKey);
      if (!descriptor) {
        this.hud.showTip('该装备不存在，无法购买');
        return;
      }
      const price = this.computeMarketBuyPrice(level, descriptor.basePrice);
      const item = createMarketEquipmentItem(section, detailKey, level);
      if (!item) {
        this.hud.showTip('购买失败：商品映射异常，请返回商店重试');
        return;
      }
      this.purchaseMarketItem(item, price);
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('buy:material:')) {
      const level = Phaser.Math.Clamp(Number(id.slice('buy:material:'.length)) || 1, 1, 6);
      this.buyMaterialPack(level, this.computeMarketBuyPrice(level, 160));
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('buy:booster:')) {
      const boosterId = id.slice('buy:booster:'.length) as ConsumableId;
      const booster = BOOSTER_STORE_ITEMS.find((item) => item.id === boosterId);
      if (!booster) {
        this.hud.showTip('该药剂不存在');
        return;
      }
      this.purchaseMarketItem(this.createBoosterItem(booster), booster.price);
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('buy:mutaplasmid:')) {
      const tier = id.slice('buy:mutaplasmid:'.length) as 'low' | 'mid' | 'high';
      const selected = MUTAPLASMID_STORE_ITEMS.find((item) => item.tier === tier);
      if (!selected) {
        this.hud.showTip('该突变质体不存在');
        return;
      }
      this.purchaseMarketItem(createMutaplasmidItem(tier), selected.price);
      this.refreshMarketTradePanel();
      return;
    }

    if (id.startsWith('buy:blueprint:')) {
      const key = decodeURIComponent(id.slice('buy:blueprint:'.length));
      const entry = getManufacturingBlueprintCatalogEntries().find((item) => item.key === key);
      if (!entry) {
        this.hud.showTip('该蓝图不存在');
        return;
      }
      this.purchaseMarketItem(createManufacturingBlueprintItem(entry.key, 'mid', '商店'), CONFIG.BLUEPRINT_STORE_PRICE);
      this.refreshMarketTradePanel();
      return;
    }

    if (id === 'sell:material') {
      this.sellInventoryByFilter((item) => item.kind === '材料', '材料');
      this.refreshMarketTradePanel();
      return;
    }
    if (id === 'sell:equip') {
      this.sellInventoryByFilter((item) => item.kind === '装备', '装备');
      this.refreshMarketTradePanel();
      return;
    }
    if (id === 'sell:low-equip') {
      this.sellInventoryByFilter((item) => item.kind === '装备' && item.level <= 2, '低级装备');
      this.refreshMarketTradePanel();
      return;
    }
    if (id === 'sell:cargo') {
      this.sellInventoryByFilter((item) => item.kind === '货物', '货物');
      this.refreshMarketTradePanel();
    }
  }

  private isEquipmentSection(section: MarketViewSection): section is MarketSlotCategory {
    return section === 'high' || section === 'middle' || section === 'low' || section === 'drone' || section === 'rig' || section === 'universal';
  }

  private getMarketSectionLabel(section: MarketSlotCategory): string {
    const labels: Record<MarketSlotCategory, string> = {
      high: '高槽装备',
      middle: '中槽装备',
      low: '低槽装备',
      drone: '无人机装备',
      rig: '改装件',
      universal: '自由/通用装备',
    };
    return labels[section];
  }

  private findMarketDescriptor(section: MarketSlotCategory, key: string): MarketDetailDescriptor | undefined {
    return getCatalogMarketDetailDescriptors(section).find((item) => item.key === key);
  }

  private openWeaponTypeMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = PLAYER_WEAPON_TYPES.map((weaponType) => ({
      label: `${weaponType}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          `${weaponType}`,
          280,
          (level) => this.createWeaponItem(level, weaponType),
          () => this.openWeaponTypeMenu(anchor),
        ),
    }));

    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openMiningLaserMenu(anchor: MenuAnchor): void {
    this.openLevelPurchaseMenu(
      anchor,
      '采矿器',
      230,
      (level) => this.createMiningLaserItem(level),
      () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)),
    );
  }

  private openRemoteSupportMenu(anchor: MenuAnchor): void {
    this.openLevelPurchaseMenu(
      anchor,
      '后勤远修模块',
      290,
      (level) => this.createRemoteSupportItem(level),
      () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)),
    );
  }

  private openMiddleModuleMenu(anchor: MenuAnchor): void {
    const variants: MiddleModuleVariant[] = ['护盾扩展装备', '护盾抗性装备', '主动护盾回充器', '电池扩容单元', '干扰压制器', '推进器', '火控测距仪'];
    const items: ContextMenuItem[] = variants.map((variant) => ({
      label: `${variant}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          variant,
          250,
          (level) => this.createMiddleModuleItem(level, variant),
          () => this.openMiddleModuleMenu(anchor),
        ),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openLowModuleMenu(anchor: MenuAnchor): void {
    const variants: LowModuleVariant[] = ['装甲板', '护盾被动回冲加速装备', '装甲回充器', '电池回充阵列', '装甲抗性膜', '结构强化件', '仓库扩充舱'];
    const items: ContextMenuItem[] = variants.map((variant) => ({
      label: `${variant}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          variant,
          260,
          (level) => this.createLowModuleItem(level, variant),
          () => this.openLowModuleMenu(anchor),
        ),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openDroneModuleMenu(anchor: MenuAnchor): void {
    const variants: DroneVariant[] = ['侦查无人机', '突击无人机', '狙击无人机', '导弹无人机'];
    const items: ContextMenuItem[] = variants.map((variant) => ({
      label: `${variant}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          variant,
          280,
          (level) => this.createDroneModuleItem(level, variant),
          () => this.openDroneModuleMenu(anchor),
        ),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openRigModuleMenu(anchor: MenuAnchor): void {
    const variants: RigVariant[] = ['火控改装件', '攻击增幅改装件', '推进改装件', '能量改装件', '防护改装件'];
    const items: ContextMenuItem[] = variants.map((variant) => ({
      label: `${variant}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          variant,
          270,
          (level) => this.createRigModuleItem(level, variant),
          () => this.openRigModuleMenu(anchor),
        ),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openUniversalModuleMenu(anchor: MenuAnchor): void {
    const variants: UniversalVariant[] = ['通用火控芯片', '通用能源核心', '通用稳态框架', '通用维修单元'];
    const items: ContextMenuItem[] = variants.map((variant) => ({
      label: `${variant}（按等级购买）`,
      onClick: () =>
        this.openLevelPurchaseMenu(
          this.shiftAnchor(anchor, 180, 0),
          variant,
          220,
          (level) => this.createUniversalModuleItem(level, variant),
          () => this.openUniversalModuleMenu(anchor),
        ),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openBoosterMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = BOOSTER_STORE_ITEMS.map((booster) => ({
      label: `${booster.name}（${booster.price}金）`,
      onClick: () => this.purchaseMarketItem(this.createBoosterItem(booster), booster.price),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openMutaplasmidMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = MUTAPLASMID_STORE_ITEMS.map((entry) => ({
      label: `${entry.name}（${entry.price}金）`,
      onClick: () => this.purchaseMarketItem(createMutaplasmidItem(entry.tier), entry.price),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openBlueprintMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = getManufacturingBlueprintCatalogEntries().map((entry) => ({
      label: `中级制造蓝图-${entry.name}（${CONFIG.BLUEPRINT_STORE_PRICE}金）`,
      onClick: () => this.purchaseMarketItem(createManufacturingBlueprintItem(entry.key, 'mid', '商店'), CONFIG.BLUEPRINT_STORE_PRICE),
    }));
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openMaterialPackMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = [1, 2, 3, 4, 5, 6].map((level) => {
      const price = this.computeMarketBuyPrice(level, 160);
      return {
        label: `${this.levelName(level)}级材料补给包（${price}金）`,
        onClick: () => this.buyMaterialPack(level, price),
      };
    });
    items.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });
    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openSellMenu(anchor: MenuAnchor): void {
    const items: ContextMenuItem[] = [
      {
        label: `出售全部材料（回收${Math.round(CONFIG.MARKET_SELL_RATE_MATERIAL * 100)}%）`,
        onClick: () => this.sellInventoryByFilter((item) => item.kind === '材料', '材料'),
      },
      {
        label: `出售全部装备（回收${Math.round(CONFIG.MARKET_SELL_RATE_EQUIP * 100)}%）`,
        onClick: () => this.sellInventoryByFilter((item) => item.kind === '装备', '装备'),
      },
      {
        label: `出售低级装备Lv1-2（回收${Math.round(CONFIG.MARKET_SELL_RATE_EQUIP * 100)}%）`,
        onClick: () => this.sellInventoryByFilter((item) => item.kind === '装备' && item.level <= 2, '低级装备'),
      },
      {
        label: `出售货物（回收${Math.round(CONFIG.MARKET_SELL_RATE_CARGO * 100)}%）`,
        onClick: () => this.sellInventoryByFilter((item) => item.kind === '货物', '货物'),
      },
      {
        label: '返回市场',
        onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)),
      },
    ];

    this.hud.showContextMenu(anchor.x, anchor.y, items);
  }

  private openLevelPurchaseMenu(
    anchor: MenuAnchor,
    itemName: string,
    basePrice: number,
    createItem: (level: number) => InventoryItem,
    onBack: () => void,
  ): void {
    const levelItems: ContextMenuItem[] = [1, 2, 3, 4, 5, 6].map((level) => {
      const price = this.computeMarketBuyPrice(level, basePrice);
      return {
        label: `${this.levelName(level)}级${itemName}（${price}金）`,
        onClick: () => this.purchaseMarketItem(createItem(level), price),
      };
    });

    levelItems.push({ label: '返回上一级', onClick: onBack });
    levelItems.push({ label: '返回市场', onClick: () => this.hud.showContextMenu(this.marketAnchor.x, this.marketAnchor.y, this.buildMarketRootMenu(this.marketAnchor)) });

    this.hud.showContextMenu(anchor.x, anchor.y, levelItems);
  }

  private computeMarketBuyPrice(level: number, basePrice: number): number {
    const growth = Math.pow(CONFIG.MARKET_PRICE_GROWTH, Math.max(0, level - 1));
    return Math.max(1, Math.floor(basePrice * growth));
  }

  private purchaseMarketItem(item: InventoryItem, price: number): void {
    if (gameState.money < price) {
      this.hud.showTip(`金钱不足，购买需要${price}`);
      return;
    }
    if (gameState.inventory.length >= CONFIG.MAX_INVENTORY) {
      this.hud.showTip('背包已满，无法购买');
      return;
    }

    const nextItem: InventoryItem = {
      ...item,
      id: `${item.id}-${Date.now()}-${Math.random()}`,
      value: Math.max(item.value, Math.floor(price * CONFIG.MARKET_VALUE_FROM_BUY_RATE)),
    };

    gameState.money -= price;
    const normalized = normalizeInventoryItem(nextItem);
    gameState.inventory.unshift(normalized);
    this.hud.showTip(`购买成功：${normalized.name}（-${price}金）`);
  }

  private buyMaterialPack(level: number, price: number): void {
    if (gameState.money < price) {
      this.hud.showTip(`金钱不足，购买需要${price}`);
      return;
    }

    const count = 2 + Math.floor(level / 2);
    if (gameState.inventory.length + count > CONFIG.MAX_INVENTORY) {
      this.hud.showTip(`背包空间不足，至少需要${count}格`);
      return;
    }

    gameState.money -= price;
    for (let i = 0; i < count; i += 1) {
      gameState.inventory.unshift({
        id: `market-mat-${level}-${Date.now()}-${i}-${Math.random()}`,
        name: `${this.levelName(level)}级矿簇`,
        kind: '材料',
        level,
        value: 20 + level * 18 + Phaser.Math.Between(0, 12),
      });
    }

    this.hud.showTip(`购买成功：${this.levelName(level)}级材料补给包（${count}件）`);
  }

  private sellInventoryByFilter(predicate: (item: InventoryItem) => boolean, label: string): void {
    let soldCount = 0;
    let gain = 0;

    const remain: InventoryItem[] = [];
    for (const item of gameState.inventory) {
      if (!predicate(item)) {
        remain.push(item);
        continue;
      }

      const rate = item.kind === '装备' ? CONFIG.MARKET_SELL_RATE_EQUIP : item.kind === '材料' ? CONFIG.MARKET_SELL_RATE_MATERIAL : CONFIG.MARKET_SELL_RATE_CARGO;
      gain += Math.max(1, Math.floor(item.value * rate));
      soldCount += 1;
    }

    if (soldCount <= 0) {
      this.hud.showTip(`没有可出售的${label}`);
      return;
    }

    gameState.inventory = remain;
    gameState.money += gain;
    this.hud.showTip(`已出售${label}${soldCount}件，获得${gain}金`);
  }

  private createWeaponItem(level: number, weaponType: PlayerWeaponType): InventoryItem {
    return this.createCatalogItem('high', getWeaponTemplateKey(weaponType), level);
  }

  private createMiningLaserItem(level: number): InventoryItem {
    return this.createCatalogItem('high', 'mining_laser', level);
  }

  private createRemoteSupportItem(level: number): InventoryItem {
    return this.createCatalogItem('high', 'remote_support', level);
  }

  private createMiddleModuleItem(level: number, variant: MiddleModuleVariant): InventoryItem {
    const keyMap: Record<MiddleModuleVariant, string> = {
      护盾扩展装备: 'mid_shield_ext',
      护盾抗性装备: 'mid_shield_resist',
      主动护盾回充器: 'mid_shield_active',
      电池扩容单元: 'mid_capacitor',
      干扰压制器: 'mid_jammer',
      推进器: 'mid_propulsion',
      火控测距仪: 'mid_range',
    };
    return this.createCatalogItem('middle', keyMap[variant], level);
  }

  private createLowModuleItem(level: number, variant: LowModuleVariant): InventoryItem {
    const keyMap: Record<LowModuleVariant, string> = {
      装甲板: 'low_armor_plate',
      护盾被动回冲加速装备: 'low_shield_regen',
      装甲回充器: 'low_armor_repair',
      电池回充阵列: 'low_cap_recharge',
      装甲抗性膜: 'low_armor_resist',
      结构强化件: 'low_hull_reinforce',
      仓库扩充舱: 'low_cargo',
    };
    return this.createCatalogItem('low', keyMap[variant], level);
  }

  private createDroneModuleItem(level: number, variant: DroneVariant): InventoryItem {
    const keyMap: Record<DroneVariant, string> = {
      侦查无人机: 'drone_scout',
      突击无人机: 'drone_assault',
      狙击无人机: 'drone_sniper',
      导弹无人机: 'drone_missile',
    };
    return this.createCatalogItem('drone', keyMap[variant], level);
  }

  private createRigModuleItem(level: number, variant: RigVariant): InventoryItem {
    const keyMap: Record<RigVariant, string> = {
      火控改装件: 'rig_firecontrol',
      攻击增幅改装件: 'rig_attack',
      推进改装件: 'rig_propulsion',
      能量改装件: 'rig_energy',
      防护改装件: 'rig_defense',
    };
    return this.createCatalogItem('rig', keyMap[variant], level);
  }

  private createUniversalModuleItem(level: number, variant: UniversalVariant): InventoryItem {
    const keyMap: Record<UniversalVariant, string> = {
      通用火控芯片: 'uni_firecore',
      通用能源核心: 'uni_energycore',
      通用稳态框架: 'uni_stable_frame',
      通用维修单元: 'uni_repair_unit',
    };
    return this.createCatalogItem('universal', keyMap[variant], level);
  }

  private createCatalogItem(category: MarketSlotCategory, key: string, level: number): InventoryItem {
    const created = createMarketEquipmentItem(category, key, level);
    if (created) {
      return created;
    }
    return {
      id: `fallback-${Date.now()}-${Math.random()}`,
      name: '异常装备',
      kind: '装备',
      level: Phaser.Math.Clamp(level, 1, 6),
      equipType: '通用',
      moduleType: '通用模块',
      value: 1,
    };
  }

  private createBoosterItem(booster: BoosterStoreItem): InventoryItem {
    return {
      id: `booster-${booster.id}-${Date.now()}-${Math.random()}`,
      name: booster.name,
      kind: '货物',
      level: 1,
      consumableId: booster.id,
      usable: true,
      value: Math.max(1, Math.floor(booster.price * 0.45)),
    };
  }

  private levelName(level: number): string {
    const names = ['白', '绿', '蓝', '紫', '黄', '红'];
    return names[Phaser.Math.Clamp(Math.floor(level) - 1, 0, names.length - 1)];
  }

  private shiftAnchor(anchor: MenuAnchor, dx: number, dy: number): MenuAnchor {
    return {
      x: anchor.x + dx,
      y: anchor.y + dy,
    };
  }

  private openSettingsMenu(): void {
    const x = this.scale.width / 2 - 74;
    const y = this.scale.height / 2 - 70;
    this.hud.showContextMenu(x, y, [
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

  private leaveStation(): void {
    gameState.playerSpacePosition.x = gameState.stationPositionInSpace.x;
    gameState.playerSpacePosition.y = gameState.stationPositionInSpace.y + CONFIG.STATION_ENTITY_RADIUS + 130;

    beginSceneSwitch(this, SCENE_KEYS.SPACE, { fromStation: true }, () => {
      this.hud.showTip('出站超时，已回退可操作状态');
    });
  }

  private findServiceAt(worldX: number, worldY: number): NPC | null {
    const all = [...this.services, this.exitGate];
    let selected: NPC | null = null;
    let minDist = 24;

    for (const npc of all) {
      if (!npc.active) {
        continue;
      }
      const dist = Phaser.Math.Distance.Between(worldX, worldY, npc.x, npc.y);
      if (dist < minDist) {
        minDist = dist;
        selected = npc;
      }
    }

    return selected;
  }

  private createTag(name: string, width: number, yOffset: number): WorldTag {
    const label = this.add
      .text(0, 0, name, {
        fontFamily: 'Microsoft YaHei, SimHei, sans-serif',
        fontSize: '12px',
        color: '#e2e8f0',
        stroke: '#020617',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(60);

    const layerDefs = [
      { color: 0x38bdf8, yOffset: 8 },
      { color: 0xffffff, yOffset: 14 },
      { color: 0x22c55e, yOffset: 20 },
    ];
    const layers = layerDefs.map((def) => {
      const bg = this.add.rectangle(0, 0, width, 4, 0x111827, 0.95).setOrigin(0.5).setDepth(60);
      const fill = this.add.rectangle(0, 0, width, 2, def.color, 1).setOrigin(0, 0.5).setDepth(61);
      return {
        bg,
        fill,
        color: def.color,
        yOffset: def.yOffset,
      };
    });

    return { label, layers, barWidth: width, yOffset };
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
    const nextZoom = Phaser.Math.Clamp(camera.zoom - Math.sign(deltaY) * step, 0.75, 2.2);
    if (Math.abs(nextZoom - camera.zoom) < 0.0001) {
      return;
    }
    camera.setZoom(nextZoom);
    this.applyStationCameraFraming();
    this.hud.setZoomCompensation(nextZoom);
  }

  private handleViewportResize(): void {
    this.applyStationCameraFraming();
  }

  private applyStationCameraFraming(): void {
    const camera = this.cameras.main;
    const visibleWorldW = camera.width / Math.max(0.01, camera.zoom);
    const visibleWorldH = camera.height / Math.max(0.01, camera.zoom);
    const padX = Math.max(0, (visibleWorldW - CONFIG.STATION_WIDTH) * 0.5);
    const padY = Math.max(0, (visibleWorldH - CONFIG.STATION_HEIGHT) * 0.5);

    camera.setBounds(-padX, -padY, CONFIG.STATION_WIDTH + padX * 2, CONFIG.STATION_HEIGHT + padY * 2);
    camera.centerOn(CONFIG.STATION_CENTER_X, CONFIG.STATION_CENTER_Y);
  }
}

# 2D 太空游戏 MVP（Phaser3 + TypeScript + Vite）

本项目是一个单机 2D 太空网页游戏原型，包含太空、空间站、虫洞/纤维裂隙等场景，支持战斗、掉落、交易、制造、突变、无人机与存档系统。

## 环境要求

- Node.js 18+
- npm 9+
- Windows / macOS / Linux（当前仓库在 Windows 下维护）

## 快速启动

1. 安装依赖

```bash
npm install
```

2. 开发模式运行

```bash
npm run dev
```

3. 浏览器打开

- 默认地址：`http://localhost:5173`

你也可以在 Windows 上双击：

- `D:\es\es\启动游戏.bat`
- 或执行 `D:\es\es\start-game.ps1`

## 构建与预览

```bash
npm run build
npm run preview
```

## 主要操作说明

- `W / A / S / D`：移动
- `鼠标左键按住`：朝鼠标位置持续移动，松开停止
- `鼠标右键`：打开上下文菜单（交互、跃迁、环绕、进入场景等）
- `Tab`：打开/关闭背包与仓库面板
- `Esc`：关闭当前 UI，或打开设置/说明菜单
- `F`：发射/收回无人机
- `R`：切换自动开火
- `L`：手动存档
- `Shift + 左键`：在交易/背包相关界面快速出售
- `Ctrl + 右键`：将物品快速存入仓库（在可用界面中）

说明：不同场景（太空、空间站、虫洞）右键菜单项会不同。

## 资源替换（贴图/立绘）

### 飞船/NPC/敌人/建筑/掉落等贴图

- 主要目录：`D:\es\es\public\assets\sprites`
- 占位模板：`D:\es\es\public\assets\sprites\_template_pack`

### 装备与物资图标

- 目录：`D:\es\es\public\assets\item_icons`
- 占位模板：`D:\es\es\public\assets\sprites\_template_pack\item_icons`

### NPC 对话立绘

- 目录：`D:\es\es\public\assets\portraits`
- 占位模板：`D:\es\es\public\assets\sprites\_template_pack\portraits`

### 资源注册配置

- 资源清单：`D:\es\es\src\data\assetManifest.ts`
- 贴图编辑说明：`D:\es\es\src\data\spriteEditorConfig.ts`

说明：若某资源缺失，系统会回退到占位渲染，不会中断游戏流程。

## 性能调优（太空场景）

可在 `D:\es\es\src\data\config.ts` 调整以下参数：

- `SPACE_ENABLE_ENEMY_ENEMY_COLLIDER`：敌人之间碰撞（建议关闭）
- `SPACE_NEAR_SIMULATION_RADIUS`：敌人近距离高频 AI 半径
- `SPACE_FAR_ENEMY_TICK_MS`：远处敌人 AI 低频 tick 间隔
- `SPACE_TAG_CULL_PADDING`：屏幕外标签裁剪缓冲
- `MINIMAP_MAX_ENEMY_DOTS`：小地图敌点上限
- `SPACE_ENEMY_HARD_CAP`：太空敌人数硬上限

如果太空 FPS 偏低，优先减少敌人上限与小地图点数。

## 项目结构（核心）

```text
src/
  data/
  entities/
  scene/
  state/
  systems/
  ui/
  utils/
public/
  assets/
```

## 备注

- 本项目当前为本地单机架构。
- 若要扩展联机，需要额外引入服务端与同步协议层（不在本仓库当前范围内）。

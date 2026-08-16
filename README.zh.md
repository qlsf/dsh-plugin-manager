# @qlsf/dsh-plugin-manager

[English](README.md) | 中文

[![版本](https://img.shields.io/badge/版本-0.4.2-informational?logo=github)](https://github.com/qlsf/dsh-plugin-manager)
[![协议](https://img.shields.io/badge/协议-Apache--2.0-blue.svg)](LICENSE)
[![测试](https://img.shields.io/badge/测试-40%20通过-success.svg)](https://github.com/qlsf/dsh-plugin-manager)

> [DSH](https://github.com/zhu1090093659/dsh) Web GUI 的**插件管理面板**：
> 把混在一起的插件列表变成状态页签、中文简述、自定义分组、拖拽转移、
> 框选批量、热启用禁用的管理台，自带三种界面风格。

热插拔安装：通过 `~/.dsh/cordis.patch.yml` + profile `node_modules` 链接挂载。
**不改 dsh 源码，日常使用无需重启宿主。**

## 功能

- **状态页签** — 头部「已启用 / 已禁用 / 收藏 / 异常」快捷按钮（带实时计数），
  点谁看谁，再点返回全部。
- **第三方优先** — 打开面板默认只看第三方插件（真正需要调试的那些），组内
  第三方排前；「第三方 / 全部 / 内置」来源芯片与所有状态视图自由组合。
- **中文简述** — 每个插件显示 10 字以内的中文描述（130+ 条手工词典 + 关键词
  兜底生成，`src/client/descriptions.ts`）。
- **自定义分组** — 分组以芯片按钮显示在来源芯片旁，点芯片只看该分组；右键芯片
  可重命名 / 删除 / 上下移 / 组内批量启停。分组数据存 `localStorage`
  （`dsh.pluginManager.groups.v1`）。
- **拖拽转移** — 把插件（或框选的一整组）拖到分组芯片上即移入该分组；
  「全部 / 第三方 / 内置」是视图不是分组，不接受投放。
- **长按框选** — 空白处长按（或拖出 8px）拉出选择框实时圈选，再用批量条
  （启用 / 禁用 / 移动分组 / 收藏 / 反选 / 清除）。
- **右键菜单** — 插件行（开关、收藏、移动、复制模块名 / loader id、详情）与
  分组芯片（批量启停、重命名、删除、排序）。
- **热启用禁用** — 开关写入 `~/.dsh/cordis.patch.yml` 的插件管理托管段，
  dsh 配置热重载器数秒内生效，**无需重启**。内置插件禁用需确认；第三方插件
  即时切换并带「撤销」提示。
- **导出 / 导入** — JSON 快照包含启用状态、分组与收藏。
- **三种界面风格** — 构成主义、手绘手账、霓虹终端（风格按钮左键选择、右键轮换）。

## 截图

> TODO：补充三种风格的截图。

## 安装

前置：Node.js ≥ 22、pnpm、已装好 DSH。

```bash
# 1. 克隆并构建
git clone https://github.com/qlsf/dsh-plugin-manager.git
cd dsh-plugin-manager
pnpm install
pnpm build

# 2. 安装进 profile（自动建 node_modules 链接并把 insert 行写入
#    <DSH_HOME>/cordis.patch.yml，幂等可重复执行）
node scripts/install-to-profile.mjs                 # 默认 web profile
node scripts/install-to-profile.mjs --profile other # 其他 profile

# 3. 重启一次 `dsh web`（宿主半边），刷新 Web GUI。
#    侧边栏出现「插件管理」。
```

`$DSH_HOME` 可覆盖默认的 `~/.dsh` 目录，详见 `scripts/install-to-profile.mjs`。

## 使用

- 侧边栏点「插件管理」打开面板。
- 头部：状态按钮（已启用/已禁用/收藏/异常）+ 风格按钮 + `···` 溢出菜单
  （刷新/导出/导入/恢复默认/全选等）。
- 工具栏：来源芯片、分组芯片（`＋` 新建分组）、搜索。
- 拖插件到分组芯片移动；空白处长按框选。
- 右键插件行与分组芯片弹出完整操作菜单。

## 项目结构

```
packages/dsh-plugin-manager/
  src/index.ts            宿主半边：loader 清单、/api 路由、补丁托管、系统提示播报
  src/inventory.ts        内置/第三方分类、guard、leaf id
  src/patch-manager.ts    托管段读写（原子写入、YAML 转义、id 校验）
  src/routes.ts           /api/dsh-plugin-manager/list|set-enabled|meta（仅回环）
  src/client/             浏览器半边：面板、分组、框选、右键菜单、三风格、设置卡片
  tests/                  40 个测试：补丁段、分类、路由、分组、框选、jsdom 渲染
scripts/install-to-profile.mjs   一键安装脚本
shared/tsdown.client.ts  vendored 自 dsh-web-ui 家族的客户端打包预设
```

## 工作原理

- **宿主半边**注入 `webServer` + `systemPrompt`，直接读 Cordis Loader
  （`ctx.loader.entries()`）做清单分类，并经仅回环的 `/api` 路由对外服务；
  启用/禁用在 `~/.dsh/cordis.patch.yml` 的插件管理托管段写 id 定向的
  `disabled: true` 行（临时文件原子替换），由 dsh 配置热重载器数秒内重放。
- **浏览器半边**是同源 fetch 客户端；分组、收藏、风格等 UI 数据存 `localStorage`。
- 客户端 bundle 是 `__ModuleLoader__` 闭包工厂产物，由共享 tsdown 预设
  （`shared/tsdown.client.ts`）构建。

## 开发

```bash
pnpm install       # 安装依赖
pnpm build         # tsc 类型 + tsdown（宿主 lib + 客户端 bundle）
pnpm test          # vitest（40 个测试）
pnpm typecheck     # tsc --noEmit
```

改客户端代码后重新构建并强制刷新页面（`Ctrl+F5`）；宿主半边改动在下次
`dsh web` 重启后生效。

## 协议

[Apache-2.0](LICENSE)

## 致谢

- 构建预设 vendored 自 [dsh-web-ui 家族](https://github.com/zhu1090093659/dsh-web-ui)
  （`shared/`）。
- 托管段机制沿用 dsh-skin-center 的先例（原子重写 + 配置热重载）。
- 插件清单语义对齐 DSH 自带的 `plugin-inventory` 网关。

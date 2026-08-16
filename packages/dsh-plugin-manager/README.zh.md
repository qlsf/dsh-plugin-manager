# @qlsf/dsh-plugin-manager

[English](README.md) | 中文

DSH Web GUI 的插件管理面板：状态页签（已启用/已禁用/异常/收藏）、插件中文简述、
自定义分组与拖拽转移、长按框选批量操作、右键菜单、启用禁用热生效（无需重启），
内置三种界面风格（构成主义 / 手绘手账 / 霓虹终端）。

- **宿主半边**（`src/index.ts`）：读 Cordis Loader 清单并区分内置/第三方，提供
  `/api/dsh-plugin-manager/list|set-enabled|meta`（仅回环）；启用禁用写入
  `~/.dsh/cordis.patch.yml` 的托管段（原子写入，dsh 配置热重载器数秒生效）。
- **浏览器半边**（`src/client/`）：管理面板界面。分组、收藏、风格偏好存
  `localStorage`。

```bash
pnpm install && pnpm build
node scripts/install-to-profile.mjs   # 在仓库根目录执行
# 重启一次 dsh web，然后刷新 Web GUI
```

协议：[Apache-2.0](../../LICENSE)

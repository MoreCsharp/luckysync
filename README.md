# LuckSync · 灵境同步抽签

基于 **React + Canvas 2D + Cloudflare Workers + SQLite Durable Objects (WebSocket Hibernation API)** 打造的实时多人同步抽签应用。

## 核心特性

- **星轨炫彩轮盘**：高分屏 Canvas 2D 渲染、24 颗动态跑马灯阵、金属立体铆钉、物理弹簧拨片指针、高速边缘火花与全屏粒子礼花冲击波。
- **灵签摇筒模式**：3D 朱漆鎏金签筒、17 支独立物理抖动竹签、星轨灵阵光效、金光飞签升空揭晓，移动端还支持 **「手机摇一摇」** 重力感应同步摇签。
- **零依赖合成音效**：纯 Web Audio API 实时合成轮盘拨片滴答声、竹签摇晃撞击声、飞签古风铃音与胜利和弦（右上角支持一键静音）。
- **灵活概率引擎**：
  - 支持 **自动均分概率** 与 **手动权重/概率调节** 一键切换。
  - 支持批量文本导入（`选项名:权重`）、快捷预设模板、自定义配色、以及 **不放回抽取（抽中后移除）**。
- **多人实时同频抽签**：
  - 基于 Cloudflare Durable Objects（SQLite 后端 + WebSocket 休眠机制，兼容 **Cloudflare Workers 免费套餐**）。
  - 服务端使用加密安全随机数决定开奖结果并统一下发目标落点，结合时钟偏移校准，保证房间内所有人同步看到完全一致的旋转与结果。
  - 支持「仅房主操作 / 全员自由操作」权限切换、在线成员列表与邀请链接直达。
- **可扩展玩法架构**：底层签池、概率引擎与同步协议已与玩法表现层解耦，已内置 **炫彩轮盘** 与 **灵签摇筒**，后续新增翻牌、扭蛋、点名等玩法也可直接复用同步房间。

---

## 本地开发

```bash
npm install
```

方式一：一站式预览（构建前端 + 启动本地 Wrangler Worker & Durable Objects）：

```bash
npm run preview
```

方式二：前后端热更新联动（开两个终端）：

```bash
# 终端 1：启动 Worker 后端 (默认 8787 端口)
npm run dev:worker

# 终端 2：启动 Vite 前端 (默认 5173 端口，自动代理 /api 与 WebSocket 到 8787)
npm run dev
```

---

## GitHub + Cloudflare Workers 一键部署

1. 将本项目推送到你的 GitHub 仓库。
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) -> **Workers & Pages** -> **Create** -> **Continue with GitHub**，选择该仓库。
3. 构建配置（Cloudflare 会自动识别 `wrangler.jsonc`）：
   - **Build command**: `npm run build`
   - **Deploy command**: `npx wrangler deploy`
4. 点击 **Save and Deploy** 即可完成部署！

> 说明：`wrangler.jsonc` 已使用 `new_sqlite_classes` 配置 SQLite 后端的 Durable Objects，并配合 WebSocket Hibernation API 自动休眠，可在 Cloudflare Workers Free 计划上稳定运行。

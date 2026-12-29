> **状态：暂时归档（Temporary Archive）｜2026-12-29**
>
> 本仓库处于 GitHub 只读归档状态。这是**暂时归档**，不是永久归档，也不代表项目终止。
> 归档期间，代码、提交历史以及已有的 Release / Pages 保持可访问；公开仓可克隆、Star、Fork，私有仓仅限现有协作者。不能提交代码、发起 Issue / PR、评论或发布新版本。
> 恢复开发时，由仓库所有者解除归档（unarchive），更新本声明，并同步修改治理台账中的 `lifecycle`。
> 治理口径见 [ReSerendipity/.github 治理规范 §15.7](https://github.com/ReSerendipity/.github/blob/main/governance/REPOSITORY_GUIDELINES.md)。

# 《今日一签》迁移交接包

> 打包时间：2026-12-15
> 用途：换设备、换账号后继续开发与投稿。本包自包含，不依赖原设备的任何状态。
>
> **2026-12-28 整理**：本项目已纳入 Git 版本管理（私有仓库 `Daily-Fortune-Kit`）。上文第一节至第七节保留 2026-12-15 原「迁移交接包」正文作为历史记录；当前目录清单、自检命令与最新数据口径见文末「八、仓库清单与自检」。

---

## 一、这是什么

《今日一签》是一个竖屏国风**互动空间**作品：深色案几上一只竹签筒，用户按住摇一摇，一支竹签弹出，展开成竖排签文（签等 + 两句诗 + 一句白话 + 今日宜忌 + 签号），收进 12 格签册，集满 12 支后签筒变金色。

它同时对应三条投稿线：

| 活动 | 截止 | 复用方式 |
|---|---|---|
| TRAE 训练营第四期结营作业 | 2026-12-16 24:00 | 体验二维码即可，不必等审核 |
| 抖音互动空间社区创作 | 2026-12-22 | 要「发布结果」审核通过截图 |
| 抖音视频流量激励 | 长期 | 20 秒以上视频 + 两个话题 + 挂作品锚点 |

12 月底抖音还有一场互动空间创作大赛（奖池 15 万），同一份作品可以直接搬。

---

## 二、当前完成度

- 单文件 `work/index.html`，**2089 行 / 56 KB**
- **零外部依赖**：无 CDN、无外部字体、无图片文件、无音频文件。断网也能跑。
- 12 条原创签文（签等分布：上上 2、上 4、中 4、平 2）
- 签册 12 格 + `localStorage` 持久化（键名 `tr_yq_collected`、`tr_yq_muted`，禁用时自动降级为内存变量）
- 音效全部用 **Web Audio 合成**：竹签碰撞、摇动连击、出签 whoosh、纸张展开、收集闷响；右上角有声/静音切换
- 已过四轮打磨，验收数据见 `04Round4ContrastFix.md` 末尾

已实现的工程细节（换设备后别改坏）：状态机 `idle → pressing → shaking → ejecting → revealed → 收签`、签头独立层级按筒口弧线裁切、`cubic-bezier(.22,.9,.24,1)` 摇动曲线、落定 120ms 静止、松手 200ms 回正、展开时背景压暗 12%、低 DPR 降级为单层阴影、`env(safe-area-inset-bottom)` 安全区、`touch-action: manipulation` 禁双击缩放。

---

## 三、换设备后，这些东西**全部作废**

1. **原来的 TRAE 会话（Session ID）**。训练营要求提交 3 个「关键开发步骤对话 Session ID」，必须是新账号下发起的会话，旧的一个都不能用。
2. **原来生成的体验二维码**。有效期很短，而且绑定旧设备上的插件授权。
3. **插件授权状态**。新账号要重新走一次授权。
4. **本机 `localStorage` 里的测试数据**（集了几支签之类）。不影响作品本身，扫码试玩时是干净状态。
5. **旧账号已提审/已发布的同名作品**。换账号后是全新主体，不要指望把旧作品「转移」过去——需要在新的创作者中心重新提审一遍。

---

## 四、新设备怎么接上（五步）

1. **装 TRAE（CN 版）**，把 `work/index.html` 放进一个**正式文件夹**（例如 `Documents\Daily-Fortune-Kit`），用 TRAE 打开这个文件夹。
   - 不要放在 `Trae-CN\temp_xxx` 这类临时目录里，有被清理的风险。
2. **插件市场搜「抖音互动空间」**，点安装。
3. 对 Agent 说：`帮我完成 mcp 配置和授权`，在弹窗里点确认，用**新的抖音账号**扫码。
4. 说：`上传并获取体验二维码`，用抖音扫码试玩。
5. 审核通过后，到「抖音创作者中心 → 造世界 → 互动空间」发布，**截图保存「发布结果」**（要能看到作品名和审核通过状态）。

> 授权与提审必须在同一台设备、同一个账号会话里连续完成，中途换设备会断。

---

## 五、包里有什么

```
Daily-Fortune-Kit/
├── README.md          ← 你正在看的这份
├── work/
│   ├── index.html              ← 作品本体，单文件，直接可用
│   ├── previewEmptyState.png        ← 首屏原始态
│   └── demoShots/                  ← 4 张投稿用图，按「操作→反馈→结果」排好
│       ├── demo1DrawStick.png
│       ├── demo2SlipText.png
│       ├── demo3SlipBook.png
│       └── demo4CollectionComplete.png
├── prompts/
│   ├── 00UsageOrder.md
│   ├── 01Round1Skeleton.md
│   ├── 02Round2DataBookAudio.md
│   ├── 03Round3PolishAndAcceptance.md
│   ├── 04Round4ContrastFix.md
│   └── 05Round5DemoShots.md
├── data/
│   └── fortuneData.js             ← 12 条签文，单独抽出来方便扩写
└── submission/
    ├── bootcampSeason4SubmissionTemplate.md
    └── eventChecklistAndSchedule.md
```

---

## 六、还差什么才能交作业

| 材料 | 状态 | 说明 |
|---|---|---|
| 作品本体 | ✅ 已完成 | 直接可用 |
| 演示图 4 张 | ✅ 已完成 | 训练营只要求 3 张，多一张集齐态是加分 |
| 体验二维码 | ⬜ 待生成 | 需要新账号授权后上传 |
| TRAE 开发截图 3 张 | ⬜ 待截 | 要**完整界面**（连侧边栏、对话区一起截），每轮一张 |
| Session ID 3 个 | ⬜ 待产生 | 必须在新设备的新会话里重新做 |

> 关键提醒：如果时间紧，**训练营不要求作品已通过审核**，官方明确允许直接用体验二维码交作业。所以优先级是：插件 → 上传拿码 → 交作业 → 再等审核。

---

## 七、已知可优化项（有余力再做）

1. 签文只有 12 条，收集满了就没有新内容，可以扩到 24 条并加「每日一签」限一次。
2. 分享目前靠截图，没有做 canvas 导出竖版卡。
3. 首屏没有引导动画，第一次进来的人可能不知道要按住——目前靠「按住摇一摇」这行提示撑着。
4. 音效是合成音，质感一般，有音频素材的话可以替换。

---

## 八、仓库清单与自检（2026-12-28）

### 当前目录

```
Daily-Fortune-Kit/
├── README.md
├── .gitignore / .gitattributes
├── work/
│   ├── index.html                 ← 作品本体（单文件，零外部依赖）
│   ├── architecture.md            ← 状态机 / 结构 / 视觉参数说明
│   ├── acceptanceReport.md        ← 提审前静态验收报告（15 项：14 通过，1 项非阻断）
│   ├── audit.mjs                  ← 静态审计脚本（node work/audit.mjs）
│   ├── previewEmptyState.png      ← 首屏原始态
│   ├── experienceQrCode.gif       ← 2026-12-16 体验二维码（历史留档，已失效）
│   └── demoShots/                 ← 4 张投稿演示图
├── data/
│   ├── fortuneData.js             ← 签文数据（已扩至 24 条：上上 3 / 上 8 / 中 8 / 平 5）
│   └── checkData.mjs              ← 签文数据校验（node data/checkData.mjs）
├── prompts/                       ← 5 轮提示词与使用顺序（00UsageOrder.md 起）
└── submission/                    ← 结营作业模板、三条投稿线对照、3 张 TRAE 开发截图
```

### 自检命令

```powershell
node data/checkData.mjs   # 9 项全部通过（24 条签文；前 12 条与 work/index.html 逐字段一致）
node work/audit.mjs       # 15 项：14 通过、1 非阻断（落定停顿 100ms vs 120ms）；阻断上线问题：无
```
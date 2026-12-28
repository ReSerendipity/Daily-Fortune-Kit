# 《今日一签》架构说明

> 依据文件：`work/index.html`（单文件，共 2088 行；HTML、CSS、JS 全部内联，零外部依赖）。
> 文中 `L###` 均指 `index.html` 的行号。本文件仅描述现状，不含任何改动。

---

## 1. 作品概述

《今日一签》是单文件、零外部依赖的竖屏互动小作品（HTML+CSS+JS 全部内联于 index.html）。按住签筒摇动或长按，经摇签、飞签后展开签文（等级、两句诗、白话、宜忌），可收入 12 格「签册」回看；集齐 12 签后签筒镀金并提示。签册进度与静音偏好存于 localStorage，不可用时降级为会话内存；音效由 Web Audio API 实时合成。

---

## 2. 交互状态机

状态机由 JS 变量 `state`（L1338）与 `#stage[data-state]`（L1175、L1818）双向对应，唯一入口 `go(next)`（L1815–1836），共 **6 个状态**：`idle`、`pressing`、`shaking`、`ejecting`、`revealed`、`collecting`。所有延时统一走 `later(ms, fn)`（L1370–1377）入队 `timers`，`clearLater()`（L1379–1382）统一清理。

```mermaid
stateDiagram-v2
    direction TB

    state "idle · 静置（floaty 6s 循环）" as idle
    state "pressing · 按住中（holdTimer 350ms；拖拽跟手无过渡）" as pressing
    state "shaking · 摇动（固定 900ms）" as shaking
    state "ejecting · 飞签（700ms 飞行 + 100ms 停顿）" as ejecting
    state "revealed · 展签（展签后 3000ms 才可收入）" as revealed
    state "collecting · 收入（新签 680ms / 已收 380ms）" as collecting

    [*] --> idle
    idle --> pressing : pointerdown（主指针 / 左键）
    pressing --> idle : pointerup / pointercancel（未满 350ms 且 acc<16，回正 200ms）
    pressing --> shaking : 按住满 350ms
    pressing --> shaking : pointermove 累计 abs(Δtilt) >= 16
    idle --> shaking : 签筒聚焦时按 Space / Enter
    shaking --> ejecting : 900ms 到点（go 内定时器）
    ejecting --> revealed : 700ms 飞签结束 + 100ms 停顿
    revealed --> collecting : 点击收入按钮（state=revealed 且 collectReady=true）
    collecting --> idle : finishCollection（新签 680ms / 已收 380ms）
```

### 2.1 状态进入 / 退出条件与时长

| 状态 | 进入条件 | 进入时动作（代码） | 退出条件 → 目标 | 时长（代码） |
|---|---|---|---|---|
| `idle` | 初始值（L1175、L1338）；`finishCollection()` 末尾 `go("idle")`（L2030） | `.tube-float` 播放 `floaty`；提示文案呼吸 `breathe`；签筒可再次响应 | `pointerdown` → `pressing`（L1838–1856）；聚焦时 Space/Enter → `shaking`（L1885–1891）；点签册打开面板（仍停在 idle，L1737–1742） | 静置动画 `floaty 6s`（L991、L1042–1045）；提示 `breathe 3.8s`（L465、L1046–1049） |
| `pressing` | `idle` 下 `pointerdown`（主指针、`button===0`，L1838–1850） | 记录 `press{id,startX,lastTilt,acc}`；`setPointerCapture`；启动 `holdTimer`（L1851–1855）；`[data-state=pressing] .tube-drag{transition:none}` 跟手（L993–995） | ① `holdTimer` 350ms 到点且仍 `pressing` → `shaking`（L1852–1855）；② `pointermove` 中 `press.acc >= 16` → `shaking`（L1868–1870）；③ `pointerup/pointercancel` → 清 `holdTimer`、`go("idle")`、`relaxDrag()`（L1873–1883） | 长按阈值 **350ms**；`acc` 阈值 **16**；松手回正 `.tube-drag` 过渡 **0.2s cubic-bezier(.22,.9,.24,1)**（L222） |
| `shaking` | 由 `pressing` 两条路径进入，或 `idle` 键盘进入 | 清 `holdTimer`、释放指针捕获、`requestAnimationFrame(relaxDrag)` 回正（L1820–1824）；挂 `later(900)` → `ejecting`（L1825–1827）；`playShake()`（L1828） | 900ms 到点且仍 `shaking` → `ejecting`（L1826） | 固定 **900ms**；CSS `tubeShake` / `stickRattle` 均 **0.9s cubic-bezier(.22,.9,.24,1)**（L1006、L1009、L1012、L1050–1069） |
| `ejecting` | `shaking` 定时到点 | `ejectSign()`（L1893–1946）：`drawSeq++`、抽签、填签文卡、`playEject()`、隐藏被抽中的签条与签头、用 WAAPI 抛飞签 | `later(700)` 后嵌套 `later(100)` 且仍 `ejecting` → `revealed`（L1940–1945） | 飞签 **700ms**，停顿 **100ms**，合计 **800ms**（L1934–1938、L1940–1944） |
| `revealed` | `ejecting` 定时到点 | `revealFortune()`（L1948–1963）：按 `currentIsNew` 设按钮文案（「收入签册」/「再摇一签」）、给 `.fortune` 加 `is-open` 播放展签、`playPaper()`、挂 3000ms 定时器置 `collectReady=true` 并给按钮加 `is-on`、挂 760ms 定时器隐藏飞签 | 收入按钮可点后 `onCollect()`（L2034–2039）校验 `state==="revealed" && collectReady` → `collecting`；否则一直停留，无自动退出 | 展签 `unfurl` **0.64s cubic-bezier(.22,.72,.24,1)**（L558、L1076–1079）；逐行 `lineIn` **0.55s cubic-bezier(.2,.7,.2,1)**，延迟 `0.26s + i×80ms`（L673–676）；印章 `sealIn` **0.55s**、延迟 **0.74s**（L677–679、L1084–1087）；按钮出现 **3000ms** 后，`btnIn 0.6s ease`（L706、L1954–1958）；飞签 **760ms** 后隐藏（L1959–1962） |
| `collecting` | `revealed` 下点收入按钮且 `collectReady`（L2034–2039） | `collectFortune()`（L1965–2002）：新签播 `playCollect()` 并把签纸用 WAAPI 飞向底部“签”章；重复签播放淡出动画 | 新签：`later(680)` → `finishCollection(true)`；重复签：`later(380)` → `finishCollection(false)`（L1982–1986、L1996–2000）。`finishCollection()`（L2004–2032）清理定时器/类名/动画/被抽签条，新签才 `push` 并 `saveCollected()`，刷新计数与签册，集齐加金筒与横幅，盖章脉冲，最后 `go("idle")` + `relaxDrag()` | 新签动画 **680ms cubic-bezier(.45,0,.75,.4)**，收尾定时 **680ms**；重复签动画 **360ms ease-out**，收尾定时 **380ms**（L1988–2000） |

### 2.2 手势与拖拽细节

- `pressing` 期间 `pointermove`（L1858–1871）：`dx = clientX - startX`；`range = max(48, innerWidth × 0.16)`；`tilt = clamp(dx / range × 7, -7°, +7°)` 写入 `--tilt`；`shift = clamp(dx × 0.12, -10px, +10px)` 写入 `--dragx`；`press.acc += |tilt - lastTilt|`，`acc >= 16` 触发 `shaking`（不区分方向，累计变化量）。
- 指针捕获设在 `#tube`（L1849）；`pointerup` / `pointercancel` 监听在 `window`（L2052–2053），`pressing` 中松手即回 `idle` 并清 `--tilt`/`--dragx`（L1810–1813、L1877–1880）。
- `shaking` 进入时会释放捕获并回正签筒，所以摇动阶段不再跟手（L1823–1824）。
- 其他状态一律忽略 `pointerdown`/`keydown`（L1839、L1886）。
- 键盘路径：`idle` 下 `Space`/`Enter` 直接 `go("shaking")`（L1885–1891），后续时序与手势路径完全相同。
- `shaking` → `ejecting` 的无网络依赖总时长：手势/键盘直达 `shaking` 起 `900 + 800 = 1700ms` 到 `revealed`；从 `pointerdown` 长按路径起 `350 + 900 + 800 = 2050ms`；`revealed` 后按钮最早在 `+3000ms` 出现，点下后 `+680ms`（新签）或 `+380ms`（重复）回到 `idle`。

---

## 3. 关键参数表

### 3.1 状态机 / 手势 / 动画

| 参数 | 数值 | 所在行号或作用 |
|---|---|---|
| 状态集合 | `idle / pressing / shaking / ejecting / revealed / collecting`（6 个） | JS `state` L1338；`go()` L1815–1836；初始 `data-state="idle"` L1175 |
| 长按触发摇动 | 350ms | L1852–1855（`holdTimer`） |
| 摇动手势触发阈值 | 累计 `|Δtilt| >= 16` | L1868–1870（`press.acc`） |
| 拖拽倾角范围 | `±7deg`，`range = max(48px, innerWidth×0.16)` | L1862–1864 |
| 拖拽位移范围 | `±10px`，`dx×0.12` | L1865 |
| 松手回正（pressing→idle） | `0.2s cubic-bezier(.22,.9,.24,1)` | `.tube-drag` transition L220–223；`relaxDrag()` L1810–1813 |
| pressing 跟手 | `transition:none` | L993–995 |
| 摇动持续 | 900ms | L1825–1827；CSS 0.9s L1006/L1009/L1012 |
| 摇动缓动 | `cubic-bezier(.22,.9,.24,1)` | L1006、L1009、L1012 |
| 签筒摇动关键帧 | 0°→-8°→7°→-6°→4.6°→-3.4°→2.4°→-1.4°→0.7°→0°，位移 -3~+2px | `tubeShake` L1050–1061 |
| 签条晃动关键帧 | ±1.5px、±0.8° 递减至 0 | `stickRattle` L1062–1069 |
| 飞签时长 | 700ms + 100ms 停顿 = 800ms | L1934–1938、L1940–1944 |
| 飞签缓动 | `cubic-bezier(.2,.62,.24,1)` | L1936 |
| 飞签轨迹 | 二次贝塞尔，`steps=16` → 17 帧；`rotate 0→360deg` | L1920–1938 |
| 飞签起点 | 签筒口（`.tube-hole`）中心 + 18px 竖直偏移 | L1907、L1911–1912（`.tube-hole`：top 9px / left,right 15px / height 28px，L312–315） |
| 飞签终点 | 签纸矩形顶边 + 8px，水平居中 | L1908、L1913–1914 |
| 飞签尺寸 | 22px × 96px | JS L1910–1911；CSS `.fly-stick` L477–481 |
| 贝塞尔控制点 | `swing = clamp(innerWidth×0.18, 52, 96)`；`cx=(sx+ex)/2+swing`；`cy=ey - clamp((sy-ey)×0.55, 72, 130)` | L1915–1917 |
| 被抽中的签条索引 | `5 + (drawSeq % 3)`（首次起循环 6、7、5；越界取末位） | L1900–1901；`drawSeq++` L1894 |
| 签条数量与布局 | 12 根：`{x,a,h,o}`，x∈[-29,29]%、a∈-9°~8°、h 38–51px、o .72–1 | `stickLayout` L1355–1368；`buildSticks()` L1669–1693 |
| 签头定位 | `--xh = stickLayout[i].x/100 × tube.clientWidth` | L1695–1702，resize 时重算 L2064 |
| 展签时长/缓动 | `unfurl .64s cubic-bezier(.22,.72,.24,1)`，`clip-path inset(0 0 100% 0)→inset(0 0 0 0)` | L526–527、L556–559、L1076–1079 |
| 签文逐行入场 | `lineIn .55s cubic-bezier(.2,.7,.2,1)`，延迟 `0.26s + i×80ms` | L669–676、L1080–1083；`--i` 分配：等级 0、诗句 1/2（`setPoem` L1442）、白话 3、宜 4、忌 5（L1215、L1218–1220） |
| 印章入场 | `sealIn .55s cubic-bezier(.2,.7,.2,1)`，延迟 `0.74s`，`rotate(-7deg) scale(.9)→rotate(-2deg) scale(1)` | L677–679、L1084–1087 |
| 收入按钮可点延迟 | 展签后 3000ms | L1954–1958（`collectReady`）；`onCollect` 守卫 L2035 |
| 收入按钮入场 | `btnIn .6s ease` | L703–707、L1088–1091 |
| 飞签隐藏 | 展签后 760ms | L1959–1962 |
| 收入动效（新签） | 680ms `cubic-bezier(.45,0,.75,.4)`；弧线偏移 18%、`scale(.82) rotate(-1.5deg)` → 终点 `scale(.06) rotate(5deg)`、opacity .15 | L1969–1986 |
| 收入动效（重复签） | 360ms `ease-out`，`translateY(12px) scale(.985) opacity 0`，380ms 后收尾 | L1988–2000 |
| 收入完成 | `finishCollection()` 清定时器/类/动画/签条占用，新签入库并刷新 UI，回 `idle` | L2004–2032 |
| 签条占用过渡 | `.stick` opacity .22s、transform .28s；`.is-taken` 上移 16px 淡出；`.stick-head.is-taken` 仅淡出 | L346、L368–371、L419–421 |
| 签筒静置浮动 | `floaty 6s ease-in-out infinite`，±6px | L990–992、L1042–1045 |
| 提示呼吸 | `breathe 3.8s ease-in-out infinite`，opacity .80↔.95 | L465、L1046–1049 |
| 集齐横幅 | `bannerIn .9s ease .15s forwards`，文案「十二签已集齐」 | L170–173、L1097–1100、L1184 |
| 底部印章脉冲 | `stampPulse .5s ease-out`，scale 1→1.2→1 | L756–758、L1092–1096、L2025–2027 |
| 签册面板 | 上滑 `transform .42s cubic-bezier(.2,.8,.2,1)`；遮罩 opacity .3s；`visibility` 延迟 .42s | L764–801、L778–787 |
| 回看卡片 | opacity/transform .28s；`visibility` 延迟 .32s；`scale(.97)→1` | L874–919 |
| 背景聚焦遮罩 | opacity `.45s ease`，revealed/collecting 时 .12 | L979–987、L1018–1021 |
| 签筒淡出（revealed/collecting） | `.tube-rig` opacity .12，`.55s ease` | L195、L1014–1017 |
| 未使用定义 | `@keyframes tubeRecoil`（L1070–1075）在文件中无引用；`.is-locked` 类在 L1711 被添加但无对应 CSS 规则 | 逐行检索确认 |

### 3.2 签文抽取

| 参数 | 数值 | 所在行号或作用 |
|---|---|---|
| 签文总数 | 12 条（id 1–12，连续） | `FORTUNES` L1317–1330 |
| 签文等级分布 | 上上 2（id 1–2）、上 4（id 3–6）、中 4（id 7–10）、平 2（id 11–12） | L1318–1329 |
| 每签字段 | `id:number, level:string, poem:string[2], plain:string, good:string, bad:string` | L1318–1329 |
| 抽取池 | 未收集签 `collected.indexOf(id) < 0`；池空（12 签集齐后）退回全部 12 条 | `pickFortune()` L1456–1462 |
| 抽取算法 | `pool[Math.floor(Math.random() * pool.length)]`，池内均匀，非加密随机 | L1461 |
| 抽取时机 | 每次进入 `ejecting` 的 `ejectSign()` 内 | L1894–1897 |
| 抽签序号 | `drawSeq` 每次出签 +1，仅用于决定飞哪根签条，不影响签文 | L1336、L1894、L1900 |
| 新签判定 | `collected.indexOf(currentFortune.id) < 0` | L1896、L1949、L1966、L2016 |
| 初始展示数据 | `currentFortune = FORTUNES[0]`（仅预填隐藏签纸） | L1334、L2044 |
| 按钮文案 | 新签「收入签册」，已收「再摇一签」 | L1950 |

### 3.3 存储

| 参数 | 数值 | 所在行号或作用 |
|---|---|---|
| 已收签键名 | `tr_yq_collected` | L1314 |
| 静音键名 | `tr_yq_muted` | L1315 |
| 已收签格式 | JSON 整数数组，如 `[3,1,7]`，按收集顺序 | `saveCollected()` L1414–1416 |
| 静音格式 | 字符串 `"1"` 静音 / `"0"` 非静音 | `loadMuted()` L1418–1420、`saveMuted()` L1422–1424 |
| 读取降级 | `readStore()` try/catch，异常返回 `null` | L1385–1388 |
| 写入降级 | `writeStore()` try/catch 静默吞错 | L1390–1393 |
| 历史数据清洗 | 非 JSON / 非数组 → `[]`；仅保留 `number`、`isFinite`、整数、`1..12`、去重（保序） | `loadCollected()` L1395–1412 |
| 入库时机 | 仅新签在 `finishCollection(true)` 内 `collected.push(id)` 后 `saveCollected()` | L2016–2020 |
| 静音落盘时机 | `toggleMute()` 内每次切换 | L1549–1555 |

### 3.4 音效

| 参数 | 数值 | 所在行号或作用 |
|---|---|---|
| 音频链 | 源 →（滤波/增益）→ `masterGain` → `DynamicsCompressor` → `destination` | `ensureAudio()` L1481–1515 |
| 压缩器 | threshold -18dB、knee 12、ratio 4、attack 0.003s、release 0.25s | L1488–1492 |
| 主增益初值 | `muted ? 0 : 1` | L1494 |
| 静音渐变 | `setTargetAtTime(muted ? 0 : 1, t, 0.012)`，先 `cancelScheduledValues` | L1538–1547 |
| 噪声缓冲 | 单声道白噪声，长度 `floor(sampleRate × 0.8)` 秒 | L1497–1499 |
| 摇动音 `playShake` | `start = currentTime + 0.02`；最多 10 次 click；当 `clicks >= 6 && t - start > 0.84` 时提前结束；间隔 `0.08 + rand×0.06`s；每次峰值 0.12 | L1579–1591 |
| 木击音 `playClack` | 带通噪声：playbackRate `0.85+rand×0.3`；频率 `1200+rand×1200`Hz；Q `5+rand×3`；包络 0.0001→峰值(t+0.003)→0.0001(t+0.06)；起播偏移 `rand×0.25`s；停止 t+0.075 | L1557–1577 |
| 出签音 `playEject` | 低通噪声 Q 0.8；频率 300→1200Hz（指数，0.28s）；增益峰值 0.16（t+0.02），衰减至 t+0.28；停止 t+0.3 | L1593–1613 |
| 纸声 `playPaper` | 高通噪声 1800Hz、Q 0.6；增益峰值 0.075（t+0.012），衰减至 t+0.18；停止 t+0.2；起播偏移 `rand×0.2`s | L1615–1634 |
| 收入音 `playCollect` | 正弦振荡器 180Hz；增益峰值 0.24（t+0.006），衰减至 t+0.24；停止 t+0.26 | L1636–1651 |
| 触发点 | 摇动 L1828；出签 L1898；展签 L1953；新签收入 L1968（重复签不出声） | `go()` / `ejectSign()` / `revealFortune()` / `collectFortune()` |
| 解锁 | 任意 `pointerdown`（捕获）→ `unlockAudio()`；任意键盘事件 L1779；`visibilitychange` / `pageshow` → `resumeAudioOnReturn()` | L1517–1525、L1789–1799、L2062–2066 |
| 静音 UI | 文案「声/静」，`aria-pressed` true/false，`aria-label`「静音/取消静音」，类 `is-muted` | `applyMuteUI()` L1531–1536 |

### 3.5 适配

| 参数 | 数值 | 所在行号或作用 |
|---|---|---|
| 低 DPR 判定 | `window.devicePixelRatio < 2` → `html.low-dpr` | L8–12、L1146–1171 |
| 安全区 | `.stage` 上 `+20px` / 下 `+14px` / 左右 20px；静音钮 `top +16 / right 18`；集齐横幅 `top +78`；签册底 `+16`；回看关闭钮 `top +16 / right 18` | L61、L118–119、L145、L793、L960 |
| 视口高度 | `100vh` 回退后 `100dvh` | L56–57 |
| 签筒尺寸 | 宽 `min(124px, 33vw)`，高 `clamp(172px, 30dvh, 222px)` | L193–194 |
| 签纸槽尺寸 | 宽 `min(84vw, 332px)`，高 `clamp(300px, 54dvh, 432px)`，`left 50% / top 44% / translate(-50%,-55%)` | L513–522 |
| 回看卡尺寸 | 宽 `min(84vw, 332px)`，高 `min(72dvh, 460px)` | L902–903 |
| 签册网格 | 3 列、`gap 8px`；格子高 `clamp(52px, 8dvh, 72px)` | L823–829 |
| 高度断点 | `max-height:639px` 诗句 20px/字距 0、等级 19px；`max-height:560px` 签纸槽 `clamp(280px,54dvh,312px)`、脚注 10px；`max-height:520px` 诗句 17px、等级 16px、脚注 9.5px/1.8；`max-height:599px` 签筒 `scale(.85)` | L1102–1130、L1139–1143 |
| 宽度断点 | 仅 `max-width:340px`：脚注/回看脚注 9.5px、行高 1.85、字距 .02em；**代码中不存在 320px / 430px 专用断点**，该区间由 `vw`/`min()`/`clamp()` 流体约束覆盖 | L1131–1138 |

> 待核实：320px 极窄屏与 430px 宽屏下的真机布局（是否溢出、是否与底部签册入口重叠）无代码内断言也无实测录屏，需复测确认；低 DPR 降级对帧率/首帧的实际收益亦待核实。

---

## 4. 模块与职责表

代码全部位于一个 IIFE（L1277–2085，`"use strict"`）中，无构建、无框架、无外部资源。

| 模块 | 主要组成 | 职责 | 关键位置 |
|---|---|---|---|
| 视觉层（HTML + CSS） | `.stage` 主舞台、签筒五层结构（`tube-body`/`tube-gold`/`tube-hole`/`sticks`/`tube-lip`/`stick-heads`/`tube-edge`）、`.fly-layer`、签纸 `.fortune-slot`、`.collect` 按钮、底部 `.ledger`、签册 `.book-layer`、回看 `.review-layer`、`.focus-shade` | 结构与视觉呈现；按 `data-state` 切换光标、跟手过渡、摇动动画、淡出、金筒；所有动效为 CSS 关键帧或 WAAPI；主题色见 `:root`（L15–24） | HTML L1175–1274；CSS L14–1172；状态样式 L989–1039；关键帧 L1041–1100 |
| 状态机 | `state`、`go()`、`later()`、`clearLater()`、`onPointerDown/Move/Up`、`onTubeKey`、`ejectSign()`、`revealFortune()`、`collectFortune()`、`finishCollection()`、`onCollect()` | 约束 6 状态单向流转；管理手势识别（350ms / acc≥16）、指针捕获、WAAPI 飞签与收入动画、定时器清理、DOM 类名复位、各阶段与音效的衔接 | L1338–1346、L1370–1382、L1801–2039 |
| 数据 | `FORTUNES`（12 条）、`currentFortune`、`currentIsNew`、`pickFortune()`、`getFortuneById()`、`setPoem()`、`fillFortuneCard()`、`setDate()`、日期中文格式化 | 签文只读数据源、未收集优先随机抽取、签纸与回看卡填充、页头中文月日（`月份数组` + `cnDay` 处理 1–31） | L1317–1336、L1437–1469、L1653–1667 |
| 存储 | `STORAGE_COLLECTED`/`STORAGE_MUTED`、`readStore()`/`writeStore()`、`loadCollected()`/`saveCollected()`、`loadMuted()`/`saveMuted()`、`collected`、`muted`、`updateCounts()` | localStorage 读写、异常降级、脏数据清洗、数量同步（页脚、签册头、`aria-label`） | L1314–1315、L1332–1333、L1384–1435 |
| 音效 | `audioCtx`、`masterGain`、`audioCompressor`、`noiseBuffer`、`ensureAudio()`、`unlockAudio()`、`safeSound()`、`playClack()`、`playShake()`、`playEject()`、`playPaper()`、`playCollect()`、`toggleMute()`、`applyMuteUI()`/`applyMuteGain()`、`resumeAudioOnReturn()` | 懒创建 AudioContext 与总线、手势/键盘解锁与回前台恢复、5 类合成音、静音持久化与增益平滑切换；所有播放入口均带异常兜底 | L1347–1351、L1480–1651、L1789–1799 |
| 签册与回看（视图子模块） | `renderBook()`、`openBook()`/`closeBook()`、`onBookGridClick()`、`openReview()`/`closeReview()`、`onWindowKey()`、签册相关 DOM 引用 | 12 格渲染（未收「？」禁用 / 已收「第N签+等级」可点）；仅在 `idle` 且未打开时可开签册；回看层在签册之上（z 30 vs z 20）；Escape 先关回看再关签册；遮罩点击关闭 | L1704–1808、L1767–1787、L1235–1274 |
| 启动与兜底 | `init()`、`showFallback()`、`try{init()}catch{showFallback()}` | 绑定初始数据与全部事件监听（指针、键盘、按钮、`resize`、`visibilitychange`、`pageshow`、`contextmenu` 禁止）；初始化异常时全屏显示「签筒稍有阻滞，刷新页面再试一次」 | L2041–2084 |

---

## 5. 验收要点清单（复测用）

1. **状态与入口守卫**：`#stage[data-state]` 仅在 6 个值间切换；非 `idle` 时签筒不响应按下/键盘，签册按钮不打开面板；`finishCollection()` 后类名、签条占用、飞签、定时器全部复位。
2. **长按 350ms 摇动**：`pointerdown` 后 350ms 整触发 `shaking`；期间移动或提前松手（未达 `acc>=16`）应回 `idle` 且签筒在 0.2s 内回正、`--tilt/--dragx` 清零。
3. **拖动摇动**：`pressing` 中左右拖动，`tilt` 限幅 ±7°、`dragx` 限幅 ±10px、跟手无过渡；累计变化 ≥16 立即进入 `shaking`；`Space`/`Enter` 从 `idle` 直达 `shaking` 且后续一致。
4. **摇→出→展时序**：`shaking` 固定 900ms 后进入 `ejecting`；飞签 700ms 贝塞尔+360° 旋转、再 100ms 进入 `revealed`；被抽签条索引按 `5+(drawSeq%3)` 循环且 `.is-taken` 在展签 760ms 后仍隐藏、收入结束后恢复。
5. **抽取规则**：`pickFortune()` 始终在未收集池等概率抽取；12 签集齐后回退全池且不再增加计数；重复签按钮文案为「再摇一签」、不出 `playCollect` 音、不重复入库；新签为「收入签册」并入库。
6. **收入节奏与回环**：`revealed` 后 3000ms 内点击收入无效；之后按钮出现可点；新签 680ms / 重复签 380ms 后回到 `idle` 且可立即下一轮；签册/回看层仅 `idle` 可打开，`Escape` 先关回看再关签册。
7. **签册 12 格**：未收格显示「？」且 `disabled`；已收格显示「第N签」+等级、`aria-label` 为「第N签，等级，点开回看」；点击已收格回看字段（诗两行、等级、白话、宜、忌、第N签）与 `FORTUNES` 完全一致；页脚与签册头计数、集齐横幅与金筒状态正确且在刷新后保持。
8. **存储与降级**：写入键名严格为 `tr_yq_collected`（JSON 整数数组）与 `tr_yq_muted`（`"1"`/`"0"`）；手写脏数据（非 JSON、非数组、小数、越界、重复、字符串 id）加载时被过滤；禁用/抛错 localStorage 时抽签、收入、静音、签册均不崩，仅本次会话内存生效。
9. **音效与静音**：5 类音效触发点符合表 3.4（摇动、出签、展签、新签收入、木击为摇动组成部分）；静音后主增益平滑归零且各播放函数提前返回、刷新后保持；无 `AudioContext` 环境不抛错；首次手势/按键后音频可正常出声。
10. **适配与健壮性**：320–430px 竖屏无横向溢出、签纸/签册/回看不被裁切或遮挡；safe-area 生效；`DPR<2` 自动加 `low-dpr` 且阴影精简；高度断点 639/599/560/520 与宽度断点 340 生效；无任何外部网络请求（单文件，`icon` 为 `data:,`）；`init()` 抛错时出现兜底全屏文案。

---

## 6. 专项说明

### 6.1 12 条签文 `FORTUNES` 的数据结构与抽取规则

- **定义位置**：L1317–1330，`var FORTUNES = [ ... ]`，普通对象数组，共 12 条，`id` 1–12 连续且唯一。
- **字段结构**：

| 字段 | 类型 | 说明 | 渲染位置 |
|---|---|---|---|
| `id` | number | 1–12，作为收集记录与查表主键 | `getFortuneById()` L1464–1469；签册 `data-id` L1713 |
| `level` | string | 等级：上上 / 上 / 中 / 平 | `.grade` L1215（签纸）、L1263（回看）；签册 `.cell-level` L1720 |
| `poem` | string[2] | 两句诗，每句一列竖排；签纸逐列传入 `setPoem(..., true)` 获得交错入场 | `.poem` 竖排 `writing-mode:vertical-rl; text-orientation:upright` L577–587；`setPoem()` L1437–1446 |
| `plain` | string | 白话释义 | `#fortunePlain` L1218、`#reviewPlain` L1266 |
| `good` | string | 「宜」 | `#fortuneGood` L1219、`#reviewGood` L1267 |
| `bad` | string | 「忌」 | `#fortuneBad` L1220、`#reviewBad` L1268 |

- **完整数据一览**（文字逐字取自源码）：

| id | level | poem（上句 / 下句） | plain | 宜 | 忌 |
|---|---|---|---|---|---|
| 1 | 上上 | 云散月来花弄影 / 风回一径到君家 | 憋着的事松了，等的人有回音。 | 早睡 | 反复检查 |
| 2 | 上上 | 水阔鱼来风自顺 / 一竿垂到日头斜 | 顺着来，比抢着来快。 | 把事交出去 | 一个人硬扛 |
| 3 | 上 | 灯小能留一寸暖 / 夜长不碍晓光来 | 现在这点光够用，天总会亮。 | 开一盏灯 | 摸黑赶路 |
| 4 | 上 | 路远不辞鞋底薄 / 山高自有石阶生 | 别算还剩多远，先迈这一步。 | 出门走走 | 站在原地想 |
| 5 | 上 | 旧土埋根人不觉 / 一朝春雨绿成行 | 你以为白费的那些功夫，在土里。 | 翻旧笔记 | 急着看结果 |
| 6 | 上 | 粗茶淡饭三冬暖 / 人间至味是清欢 | 热闹是别人的，安稳是你的。 | 好好吃顿饭 | 边吃边刷 |
| 7 | 中 | 慢桨也过三重滩 / 急帆常折半江风 | 慢一点不丢人，翻船才丢人。 | 把速度调慢 | 赶最后一班 |
| 8 | 中 | 不争春色三分艳 / 只守炉边一盏茶 | 不用比谁开得早，你有你的季节。 | 泡杯茶 | 刷别人的进度 |
| 9 | 中 | 书到无心忽有得 / 灯于将尽最分明 | 卡住的时候先放下，答案自己会来。 | 合上本子 | 死磕到底 |
| 10 | 中 | 回头不是回头路 / 是你看清来处时 | 回头看一眼不算退步，是校对方向。 | 翻翻相册 | 后悔 |
| 11 | 平 | 风未起时莫张帆 / 雨未落时先收衣 | 今天不是发力的日子，是准备的日子。 | 整理桌面 | 临时起意 |
| 12 | 平 | 忙里偷闲非懒散 / 闲中着力是真功 | 允许自己歇一会儿，那不是浪费时间。 | 什么都不做 | 一边休息一边内疚 |

- **抽取规则（`pickFortune()`，L1456–1462）**：

```js
function pickFortune(){
  var pool = FORTUNES.filter(function(item){
    return collected.indexOf(item.id) < 0;
  });
  if(!pool.length){ pool = FORTUNES; }
  return pool[Math.floor(Math.random() * pool.length)];
}
```

1. 候选池 = `collected` 中不存在的签（即“未收集优先、不重复直到集齐”）。
2. 若候选池为空（12 条全部已收集），回退为全部 12 条，允许重复抽到已收签。
3. 使用 `Math.random()` 在池内等概率抽取一个下标；无权重、无等级概率差异、无日期种子、无防连抽逻辑（理论上可连续抽到同一签，只要它仍在池中）。
4. 抽取发生在 `ejectSign()`（L1893–1897）：`drawSeq++` → `currentFortune = pickFortune()` → `currentIsNew = collected.indexOf(currentFortune.id) < 0` → `fillFortuneCard(currentFortune)`。
5. 数据只在 `finishCollection(true)`（L2016–2020）时写入 `collected`，即“抽到”不等于“已收”，展签后未点收入不会入库。
6. `currentIsNew` 在 `revealFortune()`（L1949）与 `collectFortune()`（L1966）会重新按当前 `collected` 计算，保证文案与动画分支一致。

### 6.2 签册 12 格渲染与 localStorage 持久化

**渲染（`renderBook()`，L1705–1735）**

- 触发时机：`init()`（L2045）、每次 `openBook()` 打开前（L1739）、每次新签入库后（L2023）。
- 每次清空 `#bookGrid` 后按 `FORTUNES` 顺序（id 1→12）生成 12 个 `<button>`，网格 3 列（L823–827），共 4 行。
- 已收集格（`collected.indexOf(data.id) >= 0`）：类 `book-cell is-collected`，`data-id`，`aria-label="第N签，<level>，点开回看"`；内含 `.cell-no`（「第N签」）+ `.cell-level`（等级）。
- 未收集格：类 `book-cell is-locked`（**无对应 CSS，仅语义类**），`disabled=true`，`aria-label="第N签，未收集"`，仅显示 `.cell-q`「？」。
- 点击委托 `onBookGridClick()`（L1767–1772）：`closest(".book-cell")`，忽略 `disabled`，`parseInt(data-id,10)` 后 `getFortuneById()`，命中则 `openReview(data)`（L1750–1759），回看卡填充 `第N签`、等级、诗句（`setPoem(..., false)` 无入场动画）、白话、宜、忌。
- 面板开关：`openBook()` 要求 `state === "idle"` 且尚未打开（L1737–1742）；`closeBook()` 先 `closeReview()` 再收起（L1744–1748）；遮罩与「关」按钮关回看/签册；`window` 捕获阶段 `Escape` 优先关回看（L1778–1787）。
- 计数与集齐：`updateCounts()` 同步 `#count`、`#bookCount` 与 `#ledgerBtn` 的 `aria-label`「打开签册，已收 N / 12」（L1430–1435）；`finishCollection` 中新签入库后 `updateCounts` → `renderBook` → 若 `nowCount() >= 12` 则 `setComplete()`（加 `stage.is-complete` 与横幅 `is-on`），并触发底部印章脉冲（L2015–2028）；`init()` 末尾 `syncComplete()` 让刷新后已集齐的状态保持（L1476–1478、L2048）。

**localStorage 持久化与降级**

- 键名：`tr_yq_collected`（L1314）、`tr_yq_muted`（L1315），无命名空间前缀、无版本号、无过期时间。
- `tr_yq_collected`：`JSON.stringify(collected)`，即整数数组；仅在 `finishCollection()` 且 `added && collected.indexOf(id) < 0` 时 `push` 后写入（L2016–2020）。
- `tr_yq_muted`：字符串 `"1"` / `"0"`；`loadMuted()` 用 `=== "1"` 判定，缺省为未静音；`toggleMute()` 每次切换即写入（L1418–1424、L1549–1555）。
- 读取清洗（`loadCollected()`，L1395–1412）：`null`/空串 → `[]`；`JSON.parse` 失败 → `[]`；非数组 → `[]`；逐项只接受 `typeof === "number"`、`isFinite`、`id % 1 === 0`、`1 <= id <= 12`，并用 `seen` 去重（保留首次出现顺序）；其余丢弃。
- 降级逻辑（L1384–1393）：

```js
function readStore(key){
  try{ return window.localStorage.getItem(key); }
  catch(err){ return null; }
}
function writeStore(key, value){
  try{ window.localStorage.setItem(key, value); }
  catch(err){}
}
```

  - localStorage 被禁用、隐私模式抛异常、配额满等情况下：读返回 `null` → 视为“无收集 / 未静音”；写失败被静默吞掉 → 不报错不提示，运行期依赖内存变量 `collected` 与 `muted`，**本次会话内功能完整，刷新后清空**。
  - 无 cookie、无 IndexedDB、无 service worker、无内存之外的其他兜底；也不做跨标签页 `storage` 事件同步。

### 6.3 Web Audio 合成的 5 类音效与静音开关

**初始化与总线（`ensureAudio()`，L1481–1515）**

- 首次调用时懒创建 `AudioContext || webkitAudioContext`；两者都不存在或构造抛错则 `audioCtx = null` 并返回 `null`，所有播放函数直接静默返回（`safeSound()` 再包一层 try/catch，L1527–1529）。
- 固定一条总线：`masterGain → DynamicsCompressor → destination`；压缩器 threshold `-18`、knee `12`、ratio `4`、attack `0.003`、release `0.25`（L1487–1492）。
- `masterGain.gain` 初值 `muted ? 0 : 1`（L1493–1494）。
- 预生成 1 声道白噪声缓冲 `noiseBuffer`，长度 `Math.floor(sampleRate × 0.8)`（L1497–1499），四类噪声音效共用，起播随机偏移避免机械重复。
- 若上下文处于 `suspended`，`ensureAudio()` 会尝试 `resume()`（L1508–1513）；`unlockAudio()` 在首个任意 `pointerdown`（捕获）/ `keydown` 调用（L1517–1525、L2062–2063、L1779）；`resumeAudioOnReturn()` 监听 `visibilitychange`、`pageshow`（L1789–1799、L2065–2066）。

**5 类音效**

| # | 函数 | 触发 | 合成方式与关键参数 |
|---|---|---|---|
| 1 | `playClack(when, peak)`（L1557–1577） | `playShake()` 内部逐次调用 | 白噪声 → bandpass（频率 `1200+rand×1200`Hz，Q `5+rand×3`）→ gain；playbackRate `0.85+rand×0.3`；包络 0.0001 →(3ms) 峰值 →(60ms) 0.0001；停止于 t+0.075；起播偏移 `rand×0.25`s；默认峰值 0.12 |
| 2 | `playShake()`（L1579–1591） | `go("shaking")`（L1828） | 从 `currentTime+0.02` 起按 `0.08+rand×0.06`s 间隔连发 `playClack(t, 0.12)`；最多 10 次，且已发 ≥6 次后一旦 `t-start>0.84`s 即停止 |
| 3 | `playEject()`（L1593–1613） | `ejectSign()`（L1898） | 噪声 → lowpass（Q 0.8，频率 300→1200Hz 指数扫频 0.28s）→ gain；峰值 0.16（+0.02），归零于 +0.28，停止 +0.3 |
| 4 | `playPaper()`（L1615–1634） | `revealFortune()`（L1953） | 噪声 → highpass（1800Hz，Q 0.6）→ gain；峰值 0.075（+0.012），归零于 +0.18，停止 +0.2；起播偏移 `rand×0.2`s |
| 5 | `playCollect()`（L1636–1651） | `collectFortune()` 仅新签分支（L1968） | `sine` 振荡器 180Hz → gain；峰值 0.24（+0.006），归零于 +0.24，停止 +0.26 |

> 每个播放函数入口均有 `if(!audioCtx || muted || ...) return;` 守卫；`toggleMute()` 未静音化前不会创建上下文；重复签收入与其它状态切换不额外发声。

**静音开关**

- 按钮：`#muteBtn`（L1177），固定右上角，30×30px，`z-index:9`，位于安全区 `top +16 / right 18`（L115–139）。
- 状态：`muted` 初值来自 `loadMuted()`（`localStorage["tr_yq_muted"] === "1"`，L1333、L1418–1420）。
- 切换 `toggleMute()`（L1549–1555）：取反 → `saveMuted()` 写 `"1"`/`"0"` → 若取消静音则 `ensureAudio()` 尝试唤醒上下文 → `applyMuteGain()` → `applyMuteUI()`。
- 增益切换 `applyMuteGain()`（L1538–1547）：`cancelScheduledValues(t)` 后 `setTargetAtTime(muted ? 0 : 1, t, 0.012)`，异常时退化为直接赋 `gain.value`。
- UI 同步 `applyMuteUI()`（L1531–1536）：`textContent` 在「声」/「静」间切换；`aria-pressed` `"true"/"false"`；`aria-label`「取消静音」/「静音」；`is-muted` 类（当前样式与常态一致，无额外变色，L136–139）。
- 静音期间播放函数在入口直接返回（不仅依赖主增益为 0），因此不会产生“静音仍在合成”的无谓开销；`toggleMute()` 涉及 `ensureAudio()` 仅发生在取消静音方向。

### 6.4 320–430px 竖屏适配、safe-area、低 DPR 降级

**视口与全局约束**

- `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">`（L5）：禁止缩放、启用安全区变量。
- `html, body`：`height:100%; overflow:hidden; overscroll-behavior:none; touch-action:manipulation`（L27–33）；全局禁选、禁 `-webkit-touch-callout`（L26）；`#stage`、签名层、回看层、签册层均显式阻止 `contextmenu`（L2067–2069）。
- `.stage` 固定满屏，`height:100vh` 后覆盖 `100dvh`（L53–66），`isolation:isolate` 形成独立层叠上下文。
- 布局全部为单列纵向 flex：`.arena` 居中 `gap: clamp(18px, 4dvh, 32px)`（L176–186）；无横向滚动容器。

**流体尺寸与断点**

- 签筒：`width: min(124px, 33vw)`；`height: clamp(172px, 30dvh, 222px)`（L193–194）。在 320px 宽下约 105.6px 宽；430px 宽下取上限 124px。
- 签纸槽：`width: min(84vw, 332px)`；`height: clamp(300px, 54dvh, 432px)`（L518–519）。
- 回看卡：`width: min(84vw, 332px)`；`height: min(72dvh, 460px)`（L902–903）。
- 签册：3 列网格，格子高 `clamp(52px, 8dvh, 72px)`（L823–829）；面板底部 `padding: 18px 18px calc(env(safe-area-inset-bottom,0px) + 16px)`（L793）。
- 诗文字号：默认 22px / 行高 1.9 / 字距 .14em（L577–587），等级 21px（L591–601）。
- 媒体查询（L1102–1143）：
  - `max-height:639px`：`.poem` 20px、字距 0；`.grade` 19px。
  - `max-height:560px`：`.fortune-slot` 高 `clamp(280px, 54dvh, 312px)`；`.footnote` 10px。
  - `max-height:520px`：`.poem` 17px；`.grade` 16px；`.footnote` 9.5px / 行高 1.8。
  - `max-width:340px`：`.footnote, .review-foot` 9.5px / 行高 1.85 / 字距 .02em。
  - `max-height:599px`：`.tube-rig` `transform: scale(.85)`。
- 说明：源码**没有**针对 320px 或 430px 的固定宽断点，两端的表现依靠上述 `vw`/`dvh`/`min()`/`clamp()` 与 `340px` 以下的字号微调实现；320px 极窄屏、430px 宽屏以及不同 `dvh` 浏览器下的实际占位标记为 **待核实**，需真机/模拟器复测。

**safe-area**

全部使用 `env(safe-area-inset-*, 0px)` 带 0 回退，共 5 处：

| 位置 | 规则 | 行号 |
|---|---|---|
| `.stage` | `padding: calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 14px)` | L61 |
| `.mute` | `top: calc(env(safe-area-inset-top,0px) + 16px)`；`right: 18px` | L118–119 |
| `.complete-banner` | `top: calc(env(safe-area-inset-top,0px) + 78px)` | L145 |
| `.book-panel` | `padding: 18px 18px calc(env(safe-area-inset-bottom,0px) + 16px)` | L793 |
| `.review-close` | `top: calc(env(safe-area-inset-top,0px) + 16px)`；`right: 18px` | L960 |

横向刘海（landscape）未处理，本作品按竖屏设计。

**低 DPR 降级**

- 触发：`<head>` 内联脚本（L8–12）在样式解析前执行，`window.devicePixelRatio < 2` 时给 `<html>` 加 `low-dpr` 类；无 `matchMedia`/`resize` 动态更新，DPR 变化后不重算（会话内固定）。
- 降级内容（`.low-dpr`，L1146–1171），统一思路是“多层阴影压成单层、去掉大范围模糊与混合高光”：
  - `.tube-body`：由 `inset 0 -20px 28px` + 内高光两层 → 仅 `inset 0 -14px 18px rgba(28,24,12,.2)`。
  - `.tube-hole`：多层内阴影 → 仅 `inset 0 6px 10px rgba(0,0,0,.78)`。
  - `.tube-lip`：仅保留 `0 1px 2px rgba(0,0,0,.24)`。
  - `.tube-edge`：`box-shadow: none`。
  - `.stick` / `.stick-head`：去外发光，仅保留 `0 0 0 .5px rgba(70,55,28,.22)`。
  - `.fly-stick`：改为 `0 2px 6px rgba(0,0,0,.35)`。
  - `.fortune` / `.review-card`：去掉 `inset 0 0 34px` 大范围内阴影，仅留 `inset 0 0 0 1px rgba(105,80,42,.15)`。
  - `.seal`：`box-shadow: none`。
- 说明：`low-dpr` 仅影响阴影层，不改变任何尺寸、状态机时长、颜色变量与动画曲线；其帧率收益为定性推断，**待核实**（未做设备实测对比）。

---

## 7. 其他实现备注

- 运行期错误兜底：`init()` 整体包在 `try/catch` 中（L2080–2084），失败时 `showFallback()` 追加全屏 `z-index:9999` 提示层「签筒稍有阻滞，刷新页面再试一次」，同时 `console.error`。
- 页头日期：`setDate()`（L1653–1667）用本地时间按中文格式化月、日（如「十二月十四」），HTML 中 L1182 的初始文本会被其覆盖。
- 签筒五层结构内 `stick-heads` 用固定定位偏移重现签头（L372–383、L1695–1702），仅用于视觉，`aria-hidden`。
- 签纸 `.fortune` 隐藏采用 `visibility:hidden + clip-path` 而非 `display:none`，因此 `ejectSign()` 在隐藏态也能通过 `getBoundingClientRect()` 取得终点坐标（L1908）。
- 未使用 / 冗余定义：`@keyframes tubeRecoil`（L1070–1075）无任何引用；`is-locked` 类仅添加到未收集格（L1711），无 CSS 规则；两者不影响当前功能。
- 底部入口 `.collect` 默认 `visibility:hidden; pointer-events:none`（位于 `.fortune-slot` 内、`.fortune-slot` 自身 `pointer-events:none`），仅在 `.is-on` 时恢复可点（L682–707、L513–522）。
- 面板层级：主舞台 z 2–9、飞签层 z 3、签纸 z 4、集齐横幅 z 7、收入按钮 z 8、静音钮 z 9、签册层 z 20、回看层 z 30、兜底提示 z 9999。

#!/usr/bin/env node
// 《今日一签》index.html 静态审计脚本（只读，不修改任何文件）
// 用法：node work/audit.mjs
// 零第三方依赖；输出各项实测值、目标与结论，退出码 0 = 无阻断项，1 = 存在阻断项

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HTML_FILE = path.join(HERE, "index.html");
const html = readFileSync(HTML_FILE, "utf8");

// ---------- 基础工具 ----------
function lineOfIndex(idx) {
  let n = 1;
  const end = Math.min(idx, html.length);
  for (let i = 0; i < end; i++) if (html.charCodeAt(i) === 10) n++;
  return n;
}
function matchLines(re) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  const out = [];
  let m;
  while ((m = g.exec(html))) {
    out.push(lineOfIndex(m.index));
    if (m.index === g.lastIndex) g.lastIndex++;
  }
  return out;
}
function round2(n) {
  return Math.round(n * 100) / 100;
}

// ---------- CSS 规则解析（保留行号） ----------
const cssRules = [];
let cssStart = -1;
{
  const open = /<style[^>]*>/i.exec(html);
  const close = /<\/style>/i.exec(html);
  if (open && close) {
    cssStart = open.index + open[0].length;
    const raw = html.slice(cssStart, close.index);
    const css = raw.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
    const ruleRe = /([^{}]*)\{([^{}]*)\}/g;
    let m;
    while ((m = ruleRe.exec(css))) {
      const selectors = m[1].split(",").map((s) => s.trim()).filter(Boolean);
      if (!selectors.length) continue;
      const blockStart = m.index + m[0].indexOf("{") + 1;
      const decls = [];
      let cursor = 0;
      for (const part of m[2].split(";")) {
        const colon = part.indexOf(":");
        if (colon >= 0) {
          const rawProp = part.slice(0, colon).trim();
          const valueRaw = part.slice(colon + 1);
          const value = valueRaw.trim();
          if (rawProp && value) {
            const lead = valueRaw.length - valueRaw.trimStart().length;
            const absIdx = cssStart + blockStart + cursor + colon + 1 + lead;
            decls.push({
              prop: rawProp.startsWith("--") ? rawProp : rawProp.toLowerCase(),
              value,
              line: lineOfIndex(absIdx)
            });
          }
        }
        cursor += part.length + 1;
      }
      const leadSel = m[1].length - m[1].trimStart().length;
      cssRules.push({
        selectors,
        decls,
        line: lineOfIndex(cssStart + m.index + leadSel)
      });
    }
  }
}
function findDecls(selector, prop) {
  const out = [];
  for (const r of cssRules) {
    if (!r.selectors.includes(selector)) continue;
    for (const d of r.decls) if (d.prop === prop) out.push(d);
  }
  return out;
}
function lastDecl(selector, prop) {
  const arr = findDecls(selector, prop);
  return arr.length ? arr[arr.length - 1] : null;
}

// ---------- 颜色与 WCAG 2.1 对比度 ----------
function parseColor(str) {
  if (!str) return null;
  const s = str.trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    };
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1].split(",").map((x) => parseFloat(x));
    if (p.length >= 3 && p.slice(0, 3).every((x) => Number.isFinite(x))) {
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 && Number.isFinite(p[3]) ? p[3] : 1 };
    }
  }
  return null;
}
// 把 top 叠在不透明的 bottom 上，返回不透明结果
function overOpaque(top, bottom) {
  const a = top.a;
  const ch = (k) => top[k] * a + bottom[k] * (1 - a);
  return { r: ch("r"), g: ch("g"), b: ch("b"), a: 1 };
}
function channelLum(v) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function luminance(c) {
  return 0.2126 * channelLum(c.r) + 0.7152 * channelLum(c.g) + 0.0722 * channelLum(c.b);
}
function contrastRatio(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function fmtColor(c) {
  return "rgb(" + Math.round(c.r) + ", " + Math.round(c.g) + ", " + Math.round(c.b) + ")";
}
function fmtCssColor(c) {
  if (c.a >= 1 - 1e-9) return fmtColor(c);
  return "rgba(" + Math.round(c.r) + ", " + Math.round(c.g) + ", " + Math.round(c.b) + ", " + round2(c.a) + ")";
}

// ---------- 1. 外部依赖 ----------
const ext = {
  http: (html.match(/https?:\/\//gi) || []).length,
  imgSrc: (html.match(/<img\b[^>]*\bsrc\s*=/gi) || []).length,
  audio: (html.match(/<audio\b/gi) || []).length,
  video: (html.match(/<video\b/gi) || []).length,
  atImport: (html.match(/@import\b/gi) || []).length,
  fontFace: (html.match(/@font-face\b/gi) || []).length,
  fontLinks: (html.match(/<link\b[^>]*(?:font|typekit)[^>]*>/gi) || []).length,
  fontUrls: (html.match(/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit|fonts\.bunny\.net|fonts\.cdnjs\.com|fast\.fonts\.net|fonts\.aliyun\.com)/gi) || []).length
};
const extFontTotal = ext.fontFace + ext.fontLinks + ext.fontUrls;
const extTotal = ext.http + ext.imgSrc + ext.audio + ext.video + ext.atImport + extFontTotal;

// ---------- 2. 状态机与容错 ----------
function nearTarget(actual, target, tolerancePct) {
  return Math.abs(actual - target) <= target * tolerancePct;
}
// 摇动触发阈值：holdTimer = window.setTimeout(..., 350)
const holdM = /holdTimer\s*=\s*window\.setTimeout\(function\(\)\{[\s\S]*?\},\s*(\d+)\s*\)/.exec(html);
const holdVal = holdM ? Number(holdM[1]) : null;
const holdLine = holdM ? lineOfIndex(holdM.index + holdM[0].lastIndexOf(holdM[1])) : null;

// 松手回正：.tube-drag 的 transition 首个时长（.2s → 200ms）
const dragTrans = lastDecl(".tube-drag", "transition");
let relaxMs = null;
let relaxLine = dragTrans ? dragTrans.line : null;
if (dragTrans) {
  const tm = /(\d*\.?\d+)(ms|s)\b/.exec(dragTrans.value);
  if (tm) relaxMs = tm[2] === "s" ? Number(tm[1]) * 1000 : Number(tm[1]);
}
const relaxLineExtra = lastDecl(".tube-drag", "transition");

// 落定静止：先找 ~120ms 的显式计时/过渡，再退回“飞签结束 → revealed”的停顿
const laterTimers = [];
{
  const re = /later\(\s*(\d+)\s*,/g;
  let m;
  while ((m = re.exec(html))) {
    laterTimers.push({ ms: Number(m[1]), line: lineOfIndex(m.index + m[0].indexOf(m[1])) });
  }
}
const dedicatedSettle = laterTimers.find((t) => t.ms >= 108 && t.ms <= 132) || null;
const flyPauseM = /later\(\s*700\s*,[\s\S]{0,400}?later\(\s*(\d+)\s*,/.exec(html);
const flyPauseMs = flyPauseM ? Number(flyPauseM[1]) : null;
const flyPauseLine = flyPauseM ? lineOfIndex(flyPauseM.index + flyPauseM[0].lastIndexOf(flyPauseM[1])) : null;
const settleVal = dedicatedSettle ? dedicatedSettle.ms : flyPauseMs;
const settleLine = dedicatedSettle ? dedicatedSettle.line : flyPauseLine;

// 存储键
const keyCollectedM = /STORAGE_COLLECTED\s*=\s*["']tr_yq_collected["']/.exec(html);
const keyMutedM = /STORAGE_MUTED\s*=\s*["']tr_yq_muted["']/.exec(html);
// localStorage 调用及 try/catch 包裹
const lsUsages = [];
{
  const re = /(?:window\.)?localStorage\s*\.\s*(getItem|setItem|removeItem|clear|key)\s*\(/g;
  let m;
  while ((m = re.exec(html))) {
    const start = m.index;
    const before = html.slice(Math.max(0, start - 160), start);
    const after = html.slice(start + m[0].length, start + m[0].length + 200);
    const guarded = /try\s*\{[^}]*$/.test(before) && /^[^}]*\}\s*catch\s*\(/.test(after);
    lsUsages.push({ method: m[1], line: lineOfIndex(start), guarded });
  }
}
const lsGet = lsUsages.filter((u) => u.method === "getItem");
const lsSet = lsUsages.filter((u) => u.method === "setItem");
const lsUnguarded = lsUsages.filter((u) => !u.guarded);

// ---------- 3. 对比度 ----------
// 舞台/页面背景候选色：:root 的 --bg-* 变量 + .stage 的 background 中的颜色
const bgCandidates = [];
{
  const seen = new Set();
  const add = (color, raw, source) => {
    if (!color || color.a < 1) return;
    const key = [Math.round(color.r), Math.round(color.g), Math.round(color.b)].join(",");
    if (seen.has(key)) return;
    seen.add(key);
    bgCandidates.push({ color, raw, source, lum: luminance(color) });
  };
  for (const r of cssRules) {
    if (!r.selectors.includes(":root")) continue;
    for (const d of r.decls) {
      if (!d.prop.startsWith("--bg")) continue;
      add(parseColor(d.value), d.value, ":root " + d.prop + " L" + d.line);
    }
  }
  const stageBg = lastDecl(".stage", "background");
  if (stageBg) {
    const resolved = stageBg.value.replace(/var\((--[\w-]+)\)/g, (m0, name) => {
      const d = lastDecl(":root", name);
      return d ? d.value : m0;
    });
    const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
    let hm;
    while ((hm = hexRe.exec(resolved))) {
      add(parseColor(hm[0]), hm[0], ".stage background L" + stageBg.line);
    }
  }
}
bgCandidates.sort((a, b) => a.lum - b.lum);
const darkestBg = bgCandidates[0];
const brightestBg = bgCandidates[bgCandidates.length - 1];

function auditTarget(cfg) {
  const fgDecl = lastDecl(cfg.selector, "color");
  const bgDecl = cfg.bgProp ? lastDecl(cfg.selector, cfg.bgProp) : null;
  const opacityDecl = cfg.opacityProp ? lastDecl(cfg.selector, cfg.opacityProp) : null;
  if (!fgDecl) return null;
  const fg = parseColor(fgDecl.value);
  const ownBg = bgDecl ? parseColor(bgDecl.value) : null;
  const opacity = opacityDecl ? parseFloat(opacityDecl.value) : 1;
  const ratios = [];
  let sample = null;
  for (const base of bgCandidates) {
    const bg = ownBg ? overOpaque(ownBg, base.color) : base.color;
    const fgEff = { r: fg.r, g: fg.g, b: fg.b, a: fg.a * opacity };
    const fgComp = overOpaque(fgEff, bg);
    const ratio = contrastRatio(fgComp, bg);
    ratios.push({ base, bg, fg: fgComp, ratio });
    if (!sample || base === darkestBg) sample = { base, bg, fg: fgComp, ratio };
  }
  const minRatio = Math.min(...ratios.map((x) => x.ratio));
  const maxRatio = Math.max(...ratios.map((x) => x.ratio));
  return {
    selector: cfg.selector,
    label: cfg.label,
    fgDecl,
    bgDecl,
    opacityDecl,
    fgRaw: fg,
    ownBgRaw: ownBg,
    opacity,
    sample,
    minRatio,
    maxRatio,
    pass: minRatio >= 4.5
  };
}
const contrastTargets = [
  auditTarget({ selector: ".hint", label: ".hint 提示文字", bgProp: null, opacityProp: "opacity" }),
  auditTarget({ selector: ".ledger-btn", label: "底部「已收 x/12」" , bgProp: null, opacityProp: null }),
  auditTarget({ selector: ".mute", label: "右上角静音按钮", bgProp: "background", opacityProp: null })
].filter(Boolean);

// ---------- 4. 移动端适配 ----------
const viewportFitLines = matchLines(/viewport-fit\s*=\s*cover/i);
const safeAreaBottomLines = matchLines(/env\(\s*safe-area-inset-bottom\b/i);
const touchActionLines = matchLines(/touch-action\s*:\s*manipulation\b/i);
const userSelectLines = [];
{
  const re = /user-select\s*:\s*none\b/gi;
  let m;
  while ((m = re.exec(html))) {
    const before = html.slice(Math.max(0, m.index - 10), m.index);
    if (/-webkit-$/i.test(before)) continue;
    userSelectLines.push(lineOfIndex(m.index));
  }
}
const webkitUserSelectLines = matchLines(/-webkit-user-select\s*:\s*none\b/i);

// ---------- 汇总检查项 ----------
const items = [];
function addItem(it) {
  items.push(Object.assign({ id: items.length + 1 }, it));
}
const pctTol = 0.1;

addItem({
  group: "外部依赖",
  name: "外部依赖 6 类计数均为 0",
  actual: "http(s):// 链接 " + ext.http + "；<img src> " + ext.imgSrc + "；<audio> " + ext.audio + "；<video> " + ext.video + "；@import " + ext.atImport + "；外部字体 " + extFontTotal + "（@font-face " + ext.fontFace + " / 字体 <link> " + ext.fontLinks + " / 字体域名 URL " + ext.fontUrls + "）",
  target: "全部为 0",
  pass: extTotal === 0,
  blocking: true,
  suggestion: extTotal === 0 ? null : "移除或改为内联 data: 资源，并删除外部链接/字体引用。"
});

addItem({
  group: "状态机与容错",
  name: "摇动触发阈值（长按）",
  actual: holdVal === null ? "未找到 holdTimer = window.setTimeout(..., N)" : holdVal + "ms（L" + holdLine + "，holdTimer 回调 go(\"shaking\")）",
  target: "350ms 左右（±10%：315–385ms）",
  pass: holdVal !== null && nearTarget(holdVal, 350, pctTol),
  blocking: true,
  suggestion: holdVal === null || nearTarget(holdVal, 350, pctTol) ? null : "调整 L" + holdLine + " 处 setTimeout 的延时值至 350。"
});

addItem({
  group: "状态机与容错",
  name: "松手回正时长",
  actual: relaxMs === null ? "未找到 .tube-drag transition" : relaxMs + "ms（L" + relaxLine + "，" + (dragTrans ? dragTrans.value : "") + "）",
  target: "200ms 左右（±10%：180–220ms）",
  pass: relaxMs !== null && nearTarget(relaxMs, 200, pctTol),
  blocking: true,
  suggestion: relaxMs === null || nearTarget(relaxMs, 200, pctTol) ? null : "调整 L" + relaxLine + " 处 .tube-drag 的 transition 时长为 .2s。"
});

addItem({
  group: "状态机与容错",
  name: "落定静止时长",
  actual: settleVal === null
    ? "未找到落定停顿"
    : (dedicatedSettle ? "显式静止计时 " : "未找到 108–132ms 的显式计时/过渡；按「飞签落定 → revealed」停顿实测为 ") + settleVal + "ms（L" + settleLine + "）",
  target: "120ms 左右（±10%：108–132ms）",
  pass: settleVal !== null && nearTarget(settleVal, 120, pctTol),
  blocking: false,
  suggestion: settleVal === null || nearTarget(settleVal, 120, pctTol) ? null : "最小修改：index.html:L" + settleLine + " 将 later(" + settleVal + ", ...) 改为 later(120, ...)（ejecting 总时长由 800ms 变为 820ms，状态机其余衔接不变）；若 " + settleVal + "ms 即设计值，则把验收目标改为 " + settleVal + "ms 并同步文档。"
});

addItem({
  group: "状态机与容错",
  name: "签册存储键 tr_yq_collected",
  actual: keyCollectedM ? "存在（L" + lineOfIndex(keyCollectedM.index) + "：" + keyCollectedM[0].trim() + "）" : "未找到 STORAGE_COLLECTED = \"tr_yq_collected\"",
  target: "存在且值严格为 tr_yq_collected",
  pass: !!keyCollectedM,
  blocking: true,
  suggestion: keyCollectedM ? null : "在存储常量区恢复 STORAGE_COLLECTED = \"tr_yq_collected\"。"
});

addItem({
  group: "状态机与容错",
  name: "静音存储键 tr_yq_muted",
  actual: keyMutedM ? "存在（L" + lineOfIndex(keyMutedM.index) + "：" + keyMutedM[0].trim() + "）" : "未找到 STORAGE_MUTED = \"tr_yq_muted\"",
  target: "存在且值严格为 tr_yq_muted",
  pass: !!keyMutedM,
  blocking: true,
  suggestion: keyMutedM ? null : "在存储常量区恢复 STORAGE_MUTED = \"tr_yq_muted\"。"
});

addItem({
  group: "状态机与容错",
  name: "localStorage 读取 try/catch 兜底",
  actual: lsGet.length === 0
    ? "未找到 localStorage.getItem 调用"
    : lsGet.map((u) => "getItem L" + u.line + (u.guarded ? "（try/catch ✔）" : "（未包裹 try/catch ✘）")).join("；") + (lsUnguarded.length ? "；未兜底调用 " + lsUnguarded.length + " 处" : "；未兜底调用 0 处"),
  target: "读取调用全部位于 try{...}catch 内",
  pass: lsGet.length > 0 && lsGet.every((u) => u.guarded) && lsUnguarded.length === 0,
  blocking: true,
  suggestion: lsGet.length > 0 && lsGet.every((u) => u.guarded) && lsUnguarded.length === 0 ? null : "用 try{ return window.localStorage.getItem(key); }catch(err){ return null; } 包裹读取（参考 L1385–1388）。"
});

addItem({
  group: "状态机与容错",
  name: "localStorage 写入 try/catch 兜底",
  actual: lsSet.length === 0
    ? "未找到 localStorage.setItem 调用"
    : lsSet.map((u) => "setItem L" + u.line + (u.guarded ? "（try/catch ✔）" : "（未包裹 try/catch ✘）")).join("；") + (lsUnguarded.length ? "；未兜底调用 " + lsUnguarded.length + " 处" : "；未兜底调用 0 处"),
  target: "写入调用全部位于 try{...}catch 内",
  pass: lsSet.length > 0 && lsSet.every((u) => u.guarded) && lsUnguarded.length === 0,
  blocking: true,
  suggestion: lsSet.length > 0 && lsSet.every((u) => u.guarded) && lsUnguarded.length === 0 ? null : "用 try{ window.localStorage.setItem(key, value); }catch(err){} 包裹写入（参考 L1390–1393）。"
});

for (const t of contrastTargets) {
  const s = t.sample;
  const overNote = t.ownBgRaw
    ? "底色 = 自带 " + fmtCssColor(t.ownBgRaw) + "（L" + t.bgDecl.line + "）叠在 " + darkestBg.raw + "（" + darkestBg.source + "）上 → " + fmtColor(s.bg)
    : "无自底色，取舞台/页面背景候选最暗色 " + darkestBg.raw + "（" + darkestBg.source + "）";
  const fgAudit = t.fgRaw.a * t.opacity;
  addItem({
    group: "对比度（WCAG 2.1）",
    name: t.label,
    actual: round2(s.ratio).toFixed(2) + ":1（文字 " + fmtCssColor(t.fgRaw) + "（L" + t.fgDecl.line + "）"
      + (t.opacityDecl ? " × opacity " + t.opacity + "（L" + t.opacityDecl.line + "）" : "")
      + " → 有效 alpha " + round2(fgAudit) + "；" + overNote + "；合成前景 " + fmtColor(s.fg) + "；候选底色范围 " + round2(t.minRatio).toFixed(2) + "–" + round2(t.maxRatio).toFixed(2) + ":1）",
    target: "≥ 4.5:1（常规字号文本，取候选底色中最低值）",
    pass: t.pass,
    blocking: true,
    suggestion: t.pass ? null : "最小修改：提高 L" + t.fgDecl.line + " 的文字不透明度/alpha 或降低 L" + (t.opacityDecl ? t.opacityDecl.line : t.fgDecl.line) + " 的 opacity，使合成后对比度 ≥ 4.5:1；同时确认背景不被提亮。"
  });
}

addItem({
  group: "移动端适配",
  name: "viewport-fit=cover",
  actual: viewportFitLines.length ? "存在（L" + viewportFitLines.join("、L") + "）" : "未找到",
  target: "存在",
  pass: viewportFitLines.length > 0,
  blocking: true,
  suggestion: viewportFitLines.length ? null : "在 viewport meta 中补充 viewport-fit=cover（参考 L5）。"
});
addItem({
  group: "移动端适配",
  name: "env(safe-area-inset-bottom)",
  actual: safeAreaBottomLines.length ? safeAreaBottomLines.length + " 处（L" + safeAreaBottomLines.join("、L") + "）" : "未找到",
  target: "至少 1 处",
  pass: safeAreaBottomLines.length > 0,
  blocking: true,
  suggestion: safeAreaBottomLines.length ? null : "为底部 padding 补充 env(safe-area-inset-bottom, 0px)（参考 L61、L793）。"
});
addItem({
  group: "移动端适配",
  name: "touch-action: manipulation",
  actual: touchActionLines.length ? touchActionLines.length + " 处（L" + touchActionLines.join("、L") + "）" : "未找到",
  target: "至少 1 处",
  pass: touchActionLines.length > 0,
  blocking: true,
  suggestion: touchActionLines.length ? null : "为 html/body、按钮与可交互区域补充 touch-action: manipulation（参考 L32、L51）。"
});
addItem({
  group: "移动端适配",
  name: "user-select: none",
  actual: userSelectLines.length ? userSelectLines.length + " 处（L" + userSelectLines.join("、L") + "）" + (webkitUserSelectLines.length ? "，另有 -webkit- 前缀 " + webkitUserSelectLines.length + " 处（L" + webkitUserSelectLines.join("、L") + "）" : "") : "未找到",
  target: "至少 1 处",
  pass: userSelectLines.length > 0,
  blocking: true,
  suggestion: userSelectLines.length ? null : "为 html/body 与全局元素补充 user-select: none（参考 L26、L41）。"
});

// ---------- 输出 ----------
const today = new Date();
const dateStr = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
const passed = items.filter((i) => i.pass);
const failed = items.filter((i) => !i.pass);
const blockers = failed.filter((i) => i.blocking);

console.log("《今日一签》静态审计（只读）");
console.log("文件：" + HTML_FILE);
console.log("日期：" + dateStr);
console.log("");
console.log("── 1. 外部依赖计数 ──");
console.log("http(s):// 链接：" + ext.http);
console.log("<img src>：" + ext.imgSrc);
console.log("<audio>：" + ext.audio);
console.log("<video>：" + ext.video);
console.log("@import：" + ext.atImport);
console.log("外部字体引用：" + extFontTotal + "（@font-face " + ext.fontFace + " / 字体 <link> " + ext.fontLinks + " / 字体域名 URL " + ext.fontUrls + "）");
console.log("");
console.log("── 2. 状态机与容错 ──");
console.log("摇动触发阈值：" + (holdVal === null ? "未找到" : holdVal + "ms @L" + holdLine));
console.log("松手回正时长（.tube-drag transition）：" + (relaxMs === null ? "未找到" : relaxMs + "ms @L" + relaxLine + "（" + (dragTrans ? dragTrans.value : "") + "）"));
console.log("落定静止时长：" + (settleVal === null ? "未找到" : settleVal + "ms @L" + settleLine + (dedicatedSettle ? "（显式静止计时）" : "（未找到 108–132ms 的显式计时/过渡；按“飞签落定 → revealed”停顿取值）")));
console.log("存储键：" + (keyCollectedM ? "tr_yq_collected @L" + lineOfIndex(keyCollectedM.index) : "tr_yq_collected 未找到") + "；" + (keyMutedM ? "tr_yq_muted @L" + lineOfIndex(keyMutedM.index) : "tr_yq_muted 未找到"));
console.log("localStorage 调用：" + lsUsages.map((u) => u.method + " @L" + u.line + (u.guarded ? "（try/catch ✔）" : "（未包裹 ✘）")).join("；") + "；未兜底 " + lsUnguarded.length + " 处");
console.log("");
console.log("── 3. 对比度（WCAG 2.1 相对亮度公式，常规文本阈值 4.5:1）──");
console.log("背景候选色（由亮到暗）：" + bgCandidates.slice().reverse().map((b) => b.raw + " L=" + luminance(b.color).toFixed(6) + "（" + b.source + "）").join("；"));
console.log("基底假设：三处目标按约定取候选中最暗的 " + darkestBg.raw + "（L=" + luminance(darkestBg.color).toFixed(6) + "，" + darkestBg.source + "）作为合成基底；结果同时给出全部候选底色下的对比度范围并取最低值判定。");
console.log("假设说明：不叠加顶部暖光 .glow（L69–80，opacity .18）与状态切换时的瞬态 opacity；.hint 取静态 opacity（与 breathe 动画最低值 .80 一致）。");
for (const t of contrastTargets) {
  const s = t.sample;
  console.log("");
  console.log(t.label);
  console.log("  文字原值：" + fmtCssColor(t.fgRaw) + "（L" + t.fgDecl.line + "）" + (t.opacityDecl ? "，opacity " + t.opacity + "（L" + t.opacityDecl.line + "）→ 有效 alpha " + round2(t.fgRaw.a * t.opacity) : ""));
  console.log("  底色：" + (t.ownBgRaw ? "自带 " + fmtCssColor(t.ownBgRaw) + "（L" + t.bgDecl.line + "）叠在 " + darkestBg.raw + " 上 → " + fmtColor(s.bg) : "无自底色 → 基底 " + darkestBg.raw + " " + fmtColor(s.bg)) + "（L_bg=" + luminance(s.bg).toFixed(6) + "）");
  console.log("  合成前景：" + fmtColor(s.fg) + "（L_fg=" + luminance(s.fg).toFixed(6) + "）");
  console.log("  对比度：" + round2(s.ratio).toFixed(2) + ":1（候选底色范围 " + round2(t.minRatio).toFixed(2) + "–" + round2(t.maxRatio).toFixed(2) + ":1，最低值判定：" + (t.pass ? "达标" : "不达标") + "）");
}
console.log("");
console.log("── 4. 移动端适配 ──");
console.log("viewport-fit=cover：" + (viewportFitLines.length ? viewportFitLines.length + " 处 @L" + viewportFitLines.join("、L") : "未找到"));
console.log("env(safe-area-inset-bottom)：" + (safeAreaBottomLines.length ? safeAreaBottomLines.length + " 处 @L" + safeAreaBottomLines.join("、L") : "未找到"));
console.log("touch-action: manipulation：" + (touchActionLines.length ? touchActionLines.length + " 处 @L" + touchActionLines.join("、L") : "未找到"));
console.log("user-select: none：" + (userSelectLines.length ? userSelectLines.length + " 处 @L" + userSelectLines.join("、L") : "未找到") + (webkitUserSelectLines.length ? "；-webkit-user-select: none " + webkitUserSelectLines.length + " 处 @L" + webkitUserSelectLines.join("、L") : ""));
console.log("");
console.log("── 逐项结论 ──");
for (const it of items) {
  console.log((it.pass ? "[PASS]" : "[FAIL]") + " #" + String(it.id).padStart(2, "0") + " [" + it.group + "] " + it.name);
  console.log("       实测：" + it.actual);
  console.log("       目标：" + it.target);
  console.log("       结论：" + (it.pass ? "通过" : "不通过" + (it.blocking ? "（阻断）" : "（非阻断）")));
  if (it.suggestion) console.log("       建议：" + it.suggestion);
}
console.log("");
console.log("汇总：共 " + items.length + " 项，通过 " + passed.length + " 项，不通过 " + failed.length + " 项");
console.log("阻断上线问题：" + (blockers.length ? blockers.map((b) => "#" + b.id + " " + b.name).join("；") : "无"));
process.exit(blockers.length ? 1 : 0);

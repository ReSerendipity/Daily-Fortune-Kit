#!/usr/bin/env node
// 《今日一签》签文数据校验脚本
// 用法：node data/checkData.mjs（或任意目录下指定绝对路径运行，零第三方依赖）
// 通过退出码表示结果：0 = 全部通过，1 = 有失败项

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(here, "fortuneData.js");
const HTML_FILE = path.join(here, "..", "work", "index.html");

const EXPECTED_COUNT = 24;
const HTML_COUNT = 12;
const LEVELS = ["上上", "上", "中", "平"];
const FIELDS = ["id", "level", "poem", "plain", "good", "bad"];
const EXPECTED_TOTAL_DIST = { "上上": 3, "上": 8, "中": 8, "平": 5 };
const EXPECTED_NEW_DIST = { "上上": 1, "上": 4, "中": 4, "平": 3 };
// 敏感词：先查整词，再查单字兜底（含财运/姻缘/健康/考试/官司及其近义表达）
const BANNED_WORDS = ["财运", "姻缘", "健康", "考试", "官司", "发财", "赚钱", "桃花", "算命", "占卜", "转运", "诉讼"];
const BANNED_CHARS = ["财", "运", "姻", "缘", "健", "康", "考", "试", "官", "司", "病", "医", "药", "婚", "恋", "卦"];
const HAN7 = /^\p{Script=Han}{7}$/u;

// 从 fortuneData.js 中取出 FORTUNES（文件仅含注释与 const 声明）
function loadDataFortunes(src) {
  const ctx = vm.createContext({});
  return vm.runInContext(src + "\n;FORTUNES", ctx, { filename: DATA_FILE });
}

// 从 index.html 中截取 `var FORTUNES = [ ... ]` 的数组字面量
function extractArrayLiteral(src) {
  const m = /var\s+FORTUNES\s*=\s*\[/.exec(src);
  if (!m) throw new Error("index.html 中未找到 var FORTUNES = [");
  const open = src.indexOf("[", m.index);
  let depth = 0;
  let quote = null;
  let esc = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
    } else if (c === "[") {
      depth++;
    } else if (c === "]") {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  throw new Error("index.html 中 FORTUNES 数组未闭合");
}

const results = [];
function check(name, fn) {
  const errors = [];
  try {
    fn(errors);
  } catch (err) {
    errors.push(err && err.message ? err.message : String(err));
  }
  results.push({ name, ok: errors.length === 0, errors });
}

let dataSrc;
let fortunes;
let htmlFortunes;
try {
  dataSrc = readFileSync(DATA_FILE, "utf8");
  fortunes = loadDataFortunes(dataSrc);
  if (!Array.isArray(fortunes)) throw new Error("FORTUNES 不是数组");
  const htmlSrc = readFileSync(HTML_FILE, "utf8");
  htmlFortunes = vm.runInNewContext("(" + extractArrayLiteral(htmlSrc) + ")", {}, { filename: HTML_FILE });
  if (!Array.isArray(htmlFortunes)) throw new Error("index.html 中的 FORTUNES 不是数组");
} catch (err) {
  console.log("《今日一签》签文数据校验");
  console.log("数据：" + DATA_FILE);
  console.log("页面：" + HTML_FILE);
  console.log("");
  console.log("[FAIL] 加载：无法解析数据文件或页面源码");
  console.log("       " + (err && err.message ? err.message : String(err)));
  console.log("");
  console.log("结果：1 项失败，校验未通过");
  process.exit(1);
}

check("数量：共 " + EXPECTED_COUNT + " 条", (errors) => {
  if (fortunes.length !== EXPECTED_COUNT) {
    errors.push("实际 " + fortunes.length + " 条，期望 " + EXPECTED_COUNT + " 条");
  }
});

check("id：1–" + EXPECTED_COUNT + " 连续、无重复且顺序正确", (errors) => {
  const seen = new Map();
  fortunes.forEach((item, index) => {
    const id = item && item.id;
    if (!Number.isInteger(id)) {
      errors.push("索引 " + index + " 的 id 不是整数：" + String(id));
      return;
    }
    if (seen.has(id)) errors.push("id " + id + " 重复出现（索引 " + seen.get(id) + " 与 " + index + "）");
    seen.set(id, index);
    if (id !== index + 1) errors.push("索引 " + index + " 期望 id=" + (index + 1) + "，实际 id=" + id);
  });
  for (let id = 1; id <= EXPECTED_COUNT; id++) {
    if (!seen.has(id)) errors.push("缺少 id " + id);
  }
});

check("字段：每条均含 id/level/poem/plain/good/bad 且类型正确", (errors) => {
  fortunes.forEach((item, index) => {
    const label = "索引 " + index + (item && item.id != null ? "（id=" + item.id + "）" : "");
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(label + " 不是对象");
      return;
    }
    const keys = Object.keys(item);
    const missing = FIELDS.filter((k) => !Object.prototype.hasOwnProperty.call(item, k));
    const extra = keys.filter((k) => !FIELDS.includes(k));
    if (missing.length) errors.push(label + " 缺少字段：" + missing.join("、"));
    if (extra.length) errors.push(label + " 多出字段：" + extra.join("、"));
    if (!Number.isInteger(item.id)) errors.push(label + " id 不是整数");
    if (typeof item.level !== "string") errors.push(label + " level 不是字符串");
    if (!Array.isArray(item.poem)) errors.push(label + " poem 不是数组");
    for (const key of ["plain", "good", "bad"]) {
      if (typeof item[key] !== "string" || !item[key].trim()) errors.push(label + " " + key + " 不是非空字符串");
    }
  });
});

check("诗句：poem 正好两句，每句 7 个汉字", (errors) => {
  fortunes.forEach((item, index) => {
    const label = "id=" + (item && item.id != null ? item.id : "?" + index);
    if (!Array.isArray(item.poem) || item.poem.length !== 2) {
      errors.push(label + " poem 句数不是 2：" + (Array.isArray(item.poem) ? item.poem.length : "非数组"));
      return;
    }
    item.poem.forEach((line, i) => {
      if (typeof line !== "string") {
        errors.push(label + " 第 " + (i + 1) + " 句不是字符串");
        return;
      }
      if (!HAN7.test(line)) {
        errors.push(label + " 第 " + (i + 1) + " 句不是 7 个汉字：「" + line + "」（长度 " + [...line].length + "）");
      }
    });
  });
});

check("签等：仅含 " + LEVELS.join(" / "), (errors) => {
  fortunes.forEach((item, index) => {
    if (!LEVELS.includes(item && item.level)) {
      errors.push("id=" + (item && item.id != null ? item.id : "?" + index) + " 的 level 为「" + String(item && item.level) + "」");
    }
  });
});

check("敏感词：未出现财运/姻缘/健康/考试/官司等相关词", (errors) => {
  fortunes.forEach((item, index) => {
    const label = "id=" + (item && item.id != null ? item.id : "?" + index);
    const texts = {
      level: String(item.level || ""),
      poem: Array.isArray(item.poem) ? item.poem.join("") : "",
      plain: String(item.plain || ""),
      good: String(item.good || ""),
      bad: String(item.bad || "")
    };
    for (const [field, text] of Object.entries(texts)) {
      for (const word of BANNED_WORDS) {
        if (text.includes(word)) errors.push(label + " 字段 " + field + " 命中敏感词「" + word + "」");
      }
      for (const ch of BANNED_CHARS) {
        if (text.includes(ch)) errors.push(label + " 字段 " + field + " 命中敏感字「" + ch + "」");
      }
    }
  });
});

check("前 12 条：与 index.html 逐字段一致", (errors) => {
  if (htmlFortunes.length !== HTML_COUNT) {
    errors.push("index.html 中 FORTUNES 为 " + htmlFortunes.length + " 条，期望 " + HTML_COUNT + " 条");
  }
  const n = Math.min(HTML_COUNT, htmlFortunes.length, fortunes.length);
  let compared = 0;
  for (let i = 0; i < n; i++) {
    const a = fortunes[i];
    const b = htmlFortunes[i];
    const label = "第 " + (i + 1) + " 条（id=" + String(b && b.id) + "）";
    let diff = false;
    for (const key of FIELDS) {
      if (JSON.stringify(a && a[key]) !== JSON.stringify(b && b[key])) {
        diff = true;
        errors.push(label + " 字段 " + key + " 不一致：数据=" + JSON.stringify(a && a[key]) + "，页面=" + JSON.stringify(b && b[key]));
      }
    }
    if (!diff) compared++;
  }
  if (n < HTML_COUNT) errors.push("可比较条数不足 " + HTML_COUNT + " 条");
  if (!errors.length && compared !== HTML_COUNT) errors.push("一致条数 " + compared + "，期望 " + HTML_COUNT);
});

const totalDist = Object.fromEntries(LEVELS.map((lv) => [lv, 0]));
const newDist = Object.fromEntries(LEVELS.map((lv) => [lv, 0]));
for (const item of fortunes) {
  const lv = item && item.level;
  if (Object.prototype.hasOwnProperty.call(totalDist, lv)) {
    totalDist[lv]++;
    if (item.id >= 13 && item.id <= 24) newDist[lv]++;
  }
}

check("新增 13–24 签等分布：上上 1、上 4、中 4、平 3", (errors) => {
  for (const lv of LEVELS) {
    if (newDist[lv] !== EXPECTED_NEW_DIST[lv]) {
      errors.push("新增签等「" + lv + "」实际 " + newDist[lv] + " 条，期望 " + EXPECTED_NEW_DIST[lv] + " 条");
    }
  }
});

check("文件头注释：数量与分布已同步", (errors) => {
  const header = dataSrc.slice(0, Math.max(0, dataSrc.indexOf("const FORTUNES")));
  if (!header.includes("24 条")) errors.push("文件头注释未写明「24 条」");
  const distText = LEVELS.map((lv) => lv + " " + totalDist[lv]).join("、");
  if (!header.includes(distText)) errors.push("文件头注释未包含分布「" + distText + "」");
});

console.log("《今日一签》签文数据校验");
console.log("数据：" + DATA_FILE);
console.log("页面：" + HTML_FILE);
console.log("");
for (const r of results) {
  console.log((r.ok ? "[PASS] " : "[FAIL] ") + r.name);
  for (const msg of r.errors) console.log("       " + msg);
}

const failed = results.filter((r) => !r.ok).length;
console.log("");
console.log("签等分布（全部 " + fortunes.length + " 条）：" + LEVELS.map((lv) => lv + " " + totalDist[lv]).join("、"));
console.log("新增 13–24 分布：" + LEVELS.map((lv) => lv + " " + newDist[lv]).join("、"));
console.log("结果：" + (failed === 0 ? "全部 " + results.length + " 项通过" : failed + " 项失败，校验未通过"));
process.exit(failed === 0 ? 0 : 1);

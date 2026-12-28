【出图任务】给我拍 4 张投稿用演示图，全部 390×844、DPR=2、无浏览器边框、无滚动条，保存到 screenshots/ 目录。

1. demo1-shaking.png —— 按住摇动的瞬间：签筒倾斜约 5 度、签头晃动、提示文字仍在
2. demo2-fortune.png —— 抽签结果完整展开：竖排签等、两句诗、白话、宜忌、印章全部入镜，飞签已经落定不遮挡
3. demo3-book.png —— 签册面板打开。截图前先往 localStorage 的 tr_yq_collected 写入 id 1,2,3,5,7,9，再刷新页面后打开签册，让 6 格亮 6 格暗
4. demo4-complete.png —— 集齐态：写入全部 12 个 id，刷新后截首页，要能看到金色签筒和「十二签已集齐」

硬性要求：
- 状态必须是真的：走真实状态机，或者真实写入 localStorage 后重载页面，不许用临时 CSS 覆盖摆拍
- 每张图小于 1MB
- 拍完把 4 个文件的完整路径列出来，并把 demo2 和 demo3 直接显示在对话里

---

## 附：如果 Agent 不会自己截图，可以手动做

1. 在文件夹里起一个本地服务器：`python -m http.server 8000`，浏览器打开 `http://localhost:8000`
2. F12 打开开发者工具 → 左上角的设备模拟图标 → 选 iPhone 14 Pro（390×844）
3. 三张分别截：按住签筒摇动那一下、签文完全展开、点开签册
4. 想截「集齐态」，先在 Console 里执行下面这段再刷新：

```js
localStorage.setItem('tr_yq_collected', JSON.stringify([1,2,3,4,5,6,7,8,9,10,11,12]));
location.reload();
```

想截「收了 6 支」，把数组换成 `[1,2,3,5,7,9]`。

清空测试数据：

```js
localStorage.removeItem('tr_yq_collected');
localStorage.removeItem('tr_yq_muted');
location.reload();
```
# dsh-redline

[English](README.md) · [Português (Brasil)](README.pt-BR.md) · 简体中文 · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/dsh-redline)](https://www.npmjs.com/package/dsh-redline) [![downloads](https://img.shields.io/npm/dm/dsh-redline)](https://www.npmjs.com/package/dsh-redline) [![license](https://img.shields.io/github/license/klaus-2/dsh-redline)](LICENSE) [![release](https://img.shields.io/github/v/release/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/releases) [![discussions](https://img.shields.io/github/discussions/klaus-2/dsh-redline)](https://github.com/klaus-2/dsh-redline/discussions)

**指向页面上的任意元素，你的智能体直接改代码。**

`dsh-redline` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的可视化反馈与设计评审插件——类似 Figma 批注 / Vercel Toolbar，但反馈直接发送给你的编码智能体。选中元素、写批注、实时调整样式并确认——批注会作为结构化上下文附加到你的下一条消息，并附带精确裁剪的截图。

```
dsh plugin --profile web add dsh-redline
```

## 为什么做这个

用文字描述 UI 问题会丢失指针。"中间那一段的按钮看起来不对"只能让智能体去猜。Redline 把反馈绑定到元素本身：选择器、角色、文本、你的评论、裁剪截图，以及你尝试过的每一项样式调整——一次性放进智能体可以直接处理的结构化块里。

## 使用方式

<a href="docs/assets/promo.mp4">
  <img src="docs/assets/demo.gif" alt="dsh-redline — 高清动态演示预览" width="900" />
</a>

<sub>[观看完整 1080p 60fps 全高清宣传视频 (MP4)](docs/assets/promo.mp4) · [在线交互式演示 (`docs/demo/promo.html`)](docs/demo/promo.html)</sub>

1. 在 harness 浏览器打开的任意页面按 **C**（评论）或 **V**（调整）。
2. 点击元素，弹出的面板会锚定在元素上。
3. 写评论，或打开检查器实时调整文本、颜色、排版、尺寸、间距、边框和效果——每次修改都会在页面上即时预览。
4. 确认后，composer 上方的卡片收集你的 pin；发送时，标注作为快照随消息一起送达智能体，并在聊天中渲染为 Redline 行。
5. 按 **D** 打开自由批注画布：画笔、直线、箭头、矩形、椭圆、编号步骤标记和文字——把整页发送到聊天，每个绘图都会合成进截图。

## 智能体收到什么

每个 pin 在单个快照中对应一个块：

- `Target` — 标签、角色、无障碍标签
- `Target selector` — 指回该元素的 CSS 路径
- `Target text` / `Component` — 内容与框架提示
- `Screenshot (cropped around the target)` — 标记区域及其周边上下文的 JPEG
- `Comment` — 你要求的内容
- `Requested visual changes` — 每一项实时调整，格式为 `prop: before -> after`
- `Requested text change` — 当你编辑过元素的文本时

## 功能

- 在 harness 浏览器渲染的任意页面上拾取元素并悬停高亮
- 每个 pin 的评论可就地编辑，支持解决/重新打开/删除
- 带回滚的实时样式检查器：拖拽数值、取色器、预设、联动盒模型与圆角、阴影与变换，逐行重置
- 检查器中的设计令牌建议：当页面自身 `var(--token)` 的解析值与正在编辑的值相同时，会作为建议给出
- CSS 补丁导出：已确认的调整在浮层中呈现为可复制的 `selector { prop: value; }` 规则，在智能体上下文中呈现为 `Requested CSS:` 块
- pin 弹窗中的复制选择器按钮：将 pin 的 CSS 选择器原样复制到剪贴板
- 失效图钉重锚定：当目标元素离开 DOM 时，图钉会被标记且弹窗会警告；拖动标记即可重新绑定
- 祖先元素轨迹：pin 弹窗将目标的祖先元素（直到 `<body>`）列为可点击的标签——点击其中一个即可将 pin（标记和面板）重新锚定到该容器
- pin 弹窗显示目标的实时尺寸（宽×高 px），元素不存在时回退到固定时的快照
- 当选择器匹配多个元素时，pin 气泡会提示并给出数量。
- 复制 pin 可在其他元素上复用其评论和调整。
- 聚焦模式会暗化页面并保持所选元素可交互；按 Esc 退出。
- 浮层主题：深色（默认）、浅色与高对比度变体，在插件设置中选择并持久化
- 检查器撤销/重做：面板打开期间，Ctrl+Z / Ctrl+Shift+Z（或面板按钮）可逐步回退与前进未提交的调整和文本
- 绘图橡皮擦与键盘撤销：画布新增橡皮擦工具，点击或拖动即可删除光标下的绘图；画布打开且焦点不在输入框时，Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y 可撤销与重做绘图
- 点击聊天卡片中的 pin，页面会滚动到对应元素并短暂高亮
- 在评论输入框粘贴图片：图片会被缩放（上限 1600px，JPEG），显示为可移除的缩略块，并随 pin 一起交付给智能体阅读
- 每个调整过的 pin 的前后截图：先实时捕获"后"裁剪，再恢复页面并从同一画面捕获"前"裁剪
- 组评论：工具栏的成组模式收集 N 个元素并发布一条复制到每个成员 pin 的评论（页面级作用域 —— 组不能跨页面）
- 评论模板一键将常用语句插入编辑框。
- 响应式预览预设：把页面约束到 375/768/1280 px 或恢复全宽；在预设下创建的 pin 会记录该宽度（注意：`100vw` 单位和 `position: fixed` 导航栏不受约束）
- 布局网格浮层：工具栏按钮可在页面上切换非交互的列带（32 px 边距、24 px 栏距）；再次点击打开列数步进器（1–24），点击外部或 Esc 关闭步进器且网格保持开启，窗口缩放时列带自动重排
- Alt 距离测量：按住 Alt 并打开调整面板或 pin 时，页面会显示从参考元素到光标下元素的虚线 px 间距参考线，并对两者描边；松开 Alt 即全部清除
- 检查器状态（仅预览）：调整面板中的 ：hover / ：focus / ：active 芯片通过模拟在页面目标上强制这些状态——一个标记类加一条重写规则的样式表，绝不真正调用 focus()——以便在确认前预览 hover、focus 和 active 样式；仅重写最后一段选择器带有该伪类的规则（`.menu:hover .item` 这类祖先规则和 ：focus-within 会被跳过），且标记类可能略微提高优先级
- pin 气泡内和整页的无障碍审计，按检查类型归类。
- 快速修复可提高文本对比度并添加图片替代文本，确认前会先预览。
- 页面内的可关闭提示条会确认复制和解决/删除操作；聊天卡片则为报告导出和批量操作显示内联提示。
- 待发送报告导出：从待发送卡片把待发送标注下载为 Markdown 或 JSON（受 secret 保护，仅限待发送范围）
- 预览将要发送给代理的上下文、图像和评论。
- 每个 pin 独立裁剪截图（不是整个视口）
- 在卡片中选中多个 pin，一次性解决或删除。
- 标注附加到当前查看会话的下一条消息，渲染为一条认领该消息的 Redline 聊天行（通用上下文折叠被替换而非重复），且该行在会话刷新后仍然存在
- 从卡片中移除 pin 也会将其从页面覆盖层中移除；已解决的 pin 会被保留并标记为已解决。
- 浮层界面支持 English / Português (Brasil) / 简体中文 / Русский，按浏览器语言自动选择

## 安装

```bash
dsh plugin --profile web add dsh-redline
dsh web
```

对于私有或未发布的构建，可以从 git URL 或本地路径安装：

```bash
dsh plugin --profile web add git+https://github.com/klaus-2/dsh-redline.git
dsh plugin --profile web add ./dsh-redline
```

## 使用

| 按键 | 动作 |
| --- | --- |
| `C` | 评论模式 — 选中一个元素，写下应该改变什么 |
| `V` | 调整模式 — 选中一个元素，打开实时样式检查器 |
| `D` | 自由画布 — 在页面上作画，连同截图一起发送 |
| `H` | 显示或隐藏图钉 —— 标记、弹出面板和评论输入框消失，工具栏保留 |
| `Esc` | 取消当前的模式、弹出面板或预览 |
| `Enter` | 保存弹出面板中的批注 |
| `Ctrl/Cmd+Enter` | 保存已打开 pin 弹出面板中的评论 |

三个模式按键都可以在插件设置里改，快捷键也可以带修饰键：`Ctrl+Shift+A` 同样算一个快捷键。修饰键必须完全一致——`Ctrl+A` 不会触发配置为 `Ctrl+Shift+A` 的快捷键，按住修饰键时普通按键也不会触发。两个模式不能共用同一个快捷键，设置会拒绝第二个。

因为修饰键必须完全一致，`Shift+C` 不再进入评论模式：`Shift` 和其他修饰键一样，所以按住 Shift 时触发的是 `Shift+C`。

快捷键按键盘报告的按键匹配；在非拉丁键盘布局下，物理按键同样有效：俄语布局中，`С` 键（物理 `C` 键）进入评论模式。

pin 会在 composer 上方的卡片里收集。**发送**会把它们随你的下一条消息一起分发；✕ 则丢弃它们，页面浮层会自行更新。

## 安全说明

环回服务器只绑定 127.0.0.1，只应答自己的主机名（因此解析到 127.0.0.1 的名字无法触达它），并校验 Host 头，因此远程来源无法触达它。每条私有路由都要求一个实例密钥，由主机保存在 profile 里（`~/.dsh/profiles/<profile>/dsh-redline/instance.secret`，权限 0600），且密钥永远不会到达页面：浮层不持有密钥、不持有头部，URL 里也没有密钥。

页面改为通过一条受限的消息桥接与主机通信。它可以提交批注、保存绘图、读取浮层绘制的窄状态（语言、投递、待发送 id、设置）并上报诊断——其余所有路由都返回 `401`。主机一侧带着密钥调用桥接；页面一侧则从携带本来源的浏览器请求调用它，而 `Origin` 头无法被脚本伪造。这个来源同时也承载插件代理的页面，因此桥接是批注通道，绝不是数据通道。

页面不再在内联配置里收到评审文本，也不再往 Web Storage 里存绘图；主机那个由密钥保护的绘图存储是已保存绘图的唯一存放处。未发送的绘图只存在于内存中，刷新后即消失；pin 只在当前标签页内有效；浮层加载之前，一条内联守卫会从 Web Storage 中清除遗留的评审键。

在 harness 浏览器里运行的页面本来就可以提交批注——这是插件按设计在工作，因此要把通过 Redline 送达的评论当成任何其他用户输入来对待：评论是 Redline 浮层在页面上捕获的文本，待发送的批注在附加到你的下一条消息之前会显示在 composer 上方的卡片里。智能体的滚动信息条（工具参数、智能体文本）留在主机一侧；页面只能看到上面那条窄投影。代理不转发任何 cookie。

## 配置

插件会启动一个环回服务器（`127.0.0.1:47477`，失败则依次尝试后续 20 个端口），用于提供浮层、截图附件和批注接收。

四个模式按键（评论、调整、画布、隐藏图钉）是唯一的快捷键设置：打开插件设置修改评论、调整或画布按键——隐藏图钉按键在每次保存时都会保留，可以直接在 `~/.dsh/redline/settings.json` 中编辑。快捷键可以带修饰键（`Ctrl+Shift+A`），修饰键必须完全一致，且两个模式不能共用一个快捷键。

浮层主题也是一项设置：深色（默认）、浅色，或深色调色板的高对比度变体。主题会立即应用到页面，并在刷新与重启后保留。

## 工作原理

聊天侧的客户端把浮层注入 harness 浏览器渲染的每一页。浮层通过消息桥接发送批注，环回服务器按你正在查看的会话保存一份待发送快照。当你发送消息时，主机把这份快照作为生产者拥有的上下文消息（`source` 携带结构化的 pin 数据）附加到智能体的回合，聊天界面通过 conversation-node API 将其渲染为一条 Redline 行——包含可折叠的分节——取代通用的上下文折叠。

## 开发

```bash
npm run build
npm test
npm run strip-comments
```

没有依赖需要安装——插件是纯 Node.js。

`overlay.template.js` + `tencil-overlay.css` 是源文件；`lib/overlay.js` 由构建生成，请勿直接修改。`npm run strip-comments` 会报告注释清理器会对已发布的源文件做哪些改动；加上 `-- --write` 即可应用。许可证与版权声明在 JS 和 CSS 源文件中保留；write 模式也会移除 `CONTRIBUTING.md` 里描述的契约与安全注释——所以它是一次刻意的编辑，不是格式化工具。`tools/smoke.mjs` 在隔离端口和临时 home 下演练代理、HTML/CSS 重写、批注接收、裁剪截图持久化、上下文格式和浮层完整性；`tools/regression.mjs` 再加上 host、client 与 package 套件，也是唯一打印 check 计数的那个。

## 范围

一个 harness 实例、由它内置浏览器渲染的页面、基于视口的裁剪。远程浏览器与整页截图暂时不在范围内。

## 致谢

### 包含来自以下项目的代码

- **[tencil](https://tencil.dev/)** — `tencil-overlay.css` 中的浮层设计系统衍生自
  tencil 的浮层源码（Copyright 2026 Pixel Perfect Agency，Apache-2.0 许可，
  修改内容：强调色板、注释移除、检查器扩展）。
  完整声明：[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

- **[html2canvas](https://html2canvas.hertzen.com/)** — `vendor/html2canvas.min.js`
  打包了 1.4.1 版本（Copyright 2022 Niklas von Hertzen，MIT），用于在没有任何
  安装期依赖的情况下渲染截图裁剪。
  完整声明：[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

### 灵感来源

- **[dsh-web-review](https://github.com/CanglongCl/dsh-web-review)** —
  投递闭环（批注附加到智能体的下一条消息）。
- **[dsh-annotate](https://github.com/BrambleXu/dsh-annotate)** —
  结构化 browser-facts 的形态与更新检查模式。

## 许可

[MIT](LICENSE)

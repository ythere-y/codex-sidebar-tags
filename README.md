# Codex Sidebar Tags

给 Codex 桌面端原侧栏的任务添加手动标签。当前提供 macOS 任务行识别原型，标签仅在本次验证期间保留。

## 试用同名任务演示

下载此分支，在项目目录运行 `open probe/demo.html`，或双击该文件。页面会给两个同名模拟任务分别显示“量化”和“资料”。点击改名、交换分组和停用，可以观察标签的归属及清理。演示可离线运行，使用与桌面验证相同的 [探针](probe/sidebar.js)。

## 在真实侧栏核对身份

目标宿主为 ChatGPT.app 26.1029.61003。此路径需要能打开宿主渲染窗口 DevTools 的开发环境。公开插件文档说明了全局入口与对话侧面板，任务行的 DOM 属性属于版本相关的实现细节。[官方入口说明](https://developers.openai.com/plugins/build/extensions)

1. 准备两个虚构的本地测试任务 A、B，分别记下创建任务时宿主返回的 UUID（例如 `create_thread` 的返回值）。将它们改成相同标题，一条放普通组，一条放项目组。展开两组。
2. 在目标窗口的 DevTools → Sources → Snippets 新建片段，运行本仓库的 `probe/sidebar.js`。在 Console 执行 `codexSidebarTagProbe.report()`。若 `rows` 为 0，先确认展开了任务、选中应用主窗口的渲染上下文。若开发工具不可用，记录为未测。
3. 在 Elements 选中 A 的任务行或其标题，在 Console 运行 `codexSidebarTagProbe.mark($0, '替换为独立记录的 A UUID', '量化')`。对 B 重复，传 B 的 UUID 和“资料”。也试一次选 A 却传 B 的 UUID，应抛出错误。验证过程中至少选择一条当前未打开的任务。
4. 改名、重排、折叠后展开项目、滚动和切换工作区。返回后分别检查标题旁的标签。报告中的 `marked` 统计当前已装饰的 DOM 行数，虚拟滚动可使其变化。
5. 执行 `codexSidebarTagProbe.stop()`，观察徽标消失。重新加载窗口也会清除本次测试。探针只在内存里处理标签，不开调试端口、不读对话正文。

## 验证记录 · 2026-11-05

| 检查对象 | 本次结果 |
| --- | --- |
| 本机安装包 | ChatGPT 26.1029.61003、Codex CLI 0.162.1。只读检查 app.asar，侧栏组件为活动与非活动行使用同一组身份属性。 |
| 标识来源 | 行带有 `data-app-action-sidebar-thread-row`。探针检查同前缀的 `kind=local`、非空 `host-id` 和 `id=local:<UUID>`。按 host 和 UUID 区分任务，在唯一的 `[data-thread-title]` 旁绘制徽标。 |
| 忽略范围 | 远程行、缺失标识、其他 ID 格式均跳过。标题节点缺失或存在歧义时不绘制徽标。 |
| 模拟 DOM | jsdom 覆盖同名、改名、跨组移动、重挂载、同 UUID 不同 host、复用 300 次、重复运行与停用。 |
| 真实普通组和项目组 | 待现场验收。本次自动化环境限制访问 ChatGPT 宿主窗口。安装包和模拟结果只用于确定待验证的映射。 |

开发测试使用 Node.js 22，运行 `npm install`、`npm test`。完成真实窗口验证后，再接入多标签编辑器、插件自己的 SQLite 和筛选。详见 [交接手册](HANDOFF.md)。

# Codex Sidebar Tags

macOS 桌面增强工具。在 Codex 原侧栏的本地任务标题左边显示固定宽度的标签位，空时只显示「+」，点击即可勾选已有标签、创建新标签或取消关联。标签保存在本机 SQLite；同名任务按 host ID 与任务 UUID 区分。

## 在 Mac 上试用

1. 下载本分支，保留文件夹结构。保存手头工作，在 ChatGPT 桌面端按 ⌘Q 完全退出。
2. 在项目目录运行 `zsh Sidebar-Tags.command`。启动器优先使用应用自带的 Node，无需运行 npm install。它启动同一份 ChatGPT.app，请保持终端窗口打开。
3. 展开有本地任务的项目，点击任务标题左侧的「+」。在卡片中勾选已有标签，也可以输入新标签，再点「保存」。标签按名称自动配色，重启后颜色一致。多标签时显示首个标签和其余数量。再次打开可取消勾选。「全部标签 · 已加载任务」下拉框可筛选当前挂载的可识别任务。宿主未提供标识的行保持可见。
4. 退出时先用 ⌘Q 关闭应用。下次用同一个启动器打开可恢复标签。直接从「应用程序」启动可回到官方界面。

启动器为这次应用进程打开随机回环调试端口，直到应用退出。它从自己启动的进程接收地址，只对应用内部主渲染页面加载增强脚本。保持本机调试权限的范围是这一方案的取舍。应用签名和安装包无需修改。Ctrl+C 会终止本次启动的应用，建议先保存工作。数据文件为 `~/Library/Application Support/codex-sidebar-tags/tags.sqlite`。

## 兼容性与验证进度

- 目标为 macOS 的 `/Applications/ChatGPT.app`，bundle ID 为 `com.openai.codex`。2026-11-05 已在版本 26.1029.61003 上运行 `zsh Sidebar-Tags.command --check`，确认宿主和 SQLite 运行环境。
- 已检查该版本的渲染代码，原行提供 `data-app-action-sidebar-thread-{row,kind,id,host-id}`，标题使用 `[data-thread-title]`。版本升级可能改变这些属性。
- 用 Node 22.13+、`npm install`、`npm test` 运行回归测试。SQLite 使用真实数据库；桌面通信和侧栏 DOM 使用测试替身。覆盖编辑、取消关联、按标签筛选、重新加载、行身份变化、克隆与复用。
- **真实窗口仍待验收。** 当前开发环境限制操作 ChatGPT 主窗口。若启动器未能建立调试连接，会打印错误；若只有“等待可识别的本地任务”，表示尚未确认在窗口中挂载按钮。观察到“已在当前窗口的任务标题左侧加入标签入口”后，请实际验证普通组和项目组的可见位置、键盘编辑、切换窗口和重启。
- `probe/` 是早期身份映射实验。桌面入口只需要 `Sidebar-Tags.command` 和 `desktop/`。

## 分发

此版本可作为独立 macOS 工具分发。Codex 和 ChatGPT 共享公开插件目录；官方 UI 扩展文档描述了全局入口、对话侧面板等能力，我们尚未找到用于装饰每一条原生任务行的公共扩展点。此版本尚未提交目录审核。

- [官方 UI 扩展](https://developers.openai.com/plugins/build/extensions)
- [公开插件目录提交流程](https://developers.openai.com/plugins/deploy/submission)
- [项目交接手册](HANDOFF.md)

# Codex Sidebar Tags

给 Codex 对话加标签、标进度，再从侧栏筛出「等验证」或「等MR」的对话。标签和进度保存在本机。

这是独立维护的实验性 macOS 增强工具，与 OpenAI 无隶属关系，也未获官方认可。它通过本机调试连接适配 Codex 内部界面；宿主升级可能导致部分功能失效。

## 在 Mac 上试用

1. **安装**　[下载 Mac 版（Apple 芯片）](https://github.com/ythere-y/codex-sidebar-tags/releases/latest/download/Sidebar-Tags-macOS-arm64.dmg)。双击 `.dmg`，把窗口左侧的 `Sidebar Tags` 拖到右侧的「应用程序」。需要 macOS 14 或以上，以及安装在 `/Applications/ChatGPT.app` 的 Codex 桌面端。
2. **打开**　从「应用程序」打开 `Sidebar Tags`，可直接浏览和管理标签。需要启用 Codex 侧栏增强时，点窗口底部的启动按钮；如果 Codex 正在运行，先保存工作，再确认正常退出并重启。
3. **标记和筛选**　点对话标题左侧的「+」，添加标签或选择「对话进度」，点「保存」。在侧栏顶部点「标签」或「进度」即可筛选。点项目名左侧的外观按钮，可以给整个项目换色。

对话进度可选「未标注」「进行中」「worktree」「阻塞」「等验证」「等MR」「完成」。旧进度会自动转换，已有标签和配色保留。

**管理标签**　点 Tags 窗口右上角的「管理标签」，可搜索全部标签（包括未使用的标签）、查看使用数量、重命名，或勾选后批量删除。重命名保留标签配色和关联对话；重名会提示处理，不会自动合并。删除前会显示影响范围，确认后只移除标签及其关联，保留对话、进度和会话配色。

**重新识别**　新建 Codex 对话完成创建后即可编辑标签，支持本机及远程主机上的对话。会话标识冲突或加载超时后，点「重新识别」会重新读取当前侧栏证据。仍存在矛盾时会保留提示，不会猜测标签应属于哪条对话。

**单独退出**　点「退出 Tags」、按 ⌘Q 或关闭 Tags 窗口，会移除增强并退出 Tags，Codex 和未发送的草稿继续保留。只想暂时隐藏窗口时可按 ⌘H。

**批量整理**　在 Codex 对话里输入下面这句话。

```text
$organize-sidebar-chats 给本项目今天更新的对话加标签，并标出最新进度。
```

下载包尚未经过 Apple 公证。若首次打开时提示无法验证开发者，请参阅 [Apple 的打开说明](https://support.apple.com/zh-cn/102445)。

## 兼容性与验证范围

- 下载包面向 Apple 芯片 Mac，最低系统要求为 macOS 14；暂未验证 Intel Mac、Windows 或 Linux 上的桌面使用。
- 2026-12-07 在 macOS 27.2.1、Node.js 22.23.2 上完成自动化测试、原生启动器检查和应用构建。Codex 桌面端 `26.1201.41126` 通过启动预检；预检检查应用路径、标识、脚本语法和数据库结构，不等于真实窗口的完整功能验收。
- 侧栏筛选只作用于已加载且能可靠识别的对话。遇到升级后入口缺失、标签不显示等情况，请退出增强启动的 Codex，再从官方入口重新打开，并在 Issue 中注明应用版本和复现步骤。

## 本地数据与卸载

- **运行边界**　侧栏适配层不修改宿主应用签名与安装包，也不自行向外部服务上传标签或对话数据；Codex 自身和用户主动调用的模型工具仍按其各自设置联网。本机对话标题取自 `${CODEX_HOME:-~/.codex}/session_index.jsonl`，批量整理 Skill 仅在用户发起后使用授权工具读取所选对话。
- **调试连接**　启动器打开仅绑定 `127.0.0.1` 的随机调试端口，用于执行侧栏适配脚本。该端口没有额外身份验证，同机可访问该端口的进程可能获得已登录页面的调试权限；不要转发或暴露此端口。完全退出这次启动的 Codex 后端口才会关闭，仅退出侧栏启动器可能仍保留连接入口。
- **停用与恢复**　退出 Tags 即可移除标签增强并保留 Codex。若调试连接已断开、个别窗口无法清理，请保存工作后完全退出 Codex，再从官方入口重新打开。完全退出 Codex 后本机调试端口才会关闭。
- **存储路径**　标签、配色与进度保存在 `~/Library/Application Support/codex-sidebar-tags/tags.sqlite`（权限限制为当前用户读写）；对话整理 Skill 软链接位于 `${CODEX_HOME:-~/.codex}/skills/organize-sidebar-chats`。
- **完整清理**　退出两个应用后，删除 `Sidebar Tags.app`、上述 `codex-sidebar-tags` 数据目录和 Skill 软链接。删除数据目录会一并删除已保存的标签、配色与进度，需保留时请先备份。

## 从源码构建与测试

需要 Node.js 22.13 或以上版本；构建原生应用与安装包需 macOS 14+ 及 Xcode Command Line Tools。

```zsh
# 安装开发依赖并运行自动化测试
npm ci
npm test

# 构建 dist/Sidebar Tags.app
zsh macos/build.zsh

# 打包 dist/Sidebar-Tags-macOS-<arch>.dmg（需安装 uv）
zsh macos/package-dmg.zsh
```

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

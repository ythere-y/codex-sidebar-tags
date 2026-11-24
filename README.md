# Codex Sidebar Tags

给 Codex 对话加标签、标进度，再从侧栏筛出「待反馈」或「待验收」的对话。标签和进度保存在本机。

## 在 Mac 上试用

1. **安装**　[下载 Mac 版（Apple 芯片）](https://github.com/ythere-y/codex-sidebar-tags/releases/latest/download/Sidebar-Tags-macOS-arm64.dmg)。双击 `.dmg`，把窗口左侧的 `Sidebar Tags` 拖到右侧的「应用程序」。需要 macOS 14 或以上，以及安装在 `/Applications/ChatGPT.app` 的 Codex 桌面端。
2. **打开**　从「应用程序」打开 `Sidebar Tags`。如果 Codex 正在运行，先保存工作，再点「退出并重启 Codex」。以后也从 `Sidebar Tags` 启动。
3. **标记和筛选**　点对话标题左侧的「+」，添加标签或选择「对话进度」，点「保存」。在侧栏顶部点「标签」或「进度」即可筛选。点项目名左侧的外观按钮，可以给整个项目换色。

**批量整理**　在 Codex 对话里输入下面这句话。

```text
$organize-sidebar-chats 给本项目今天更新的对话加标签，并标出最新进度。
```

下载包尚未经过 Apple 公证。若首次打开时提示无法验证开发者，请参阅 [Apple 的打开说明](https://support.apple.com/zh-cn/102445)。

## 本地数据与卸载

- **运行边界**　启动器仅在当前会话绑定本机回环地址（`127.0.0.1` 随机端口）加载侧栏适配层，不修改宿主应用签名与安装包，不发起任何外部网络请求。直接从「应用程序」打开 `ChatGPT.app` 即可回到未增强的官方界面。
- **存储路径**　标签、配色与进度保存在 `~/Library/Application Support/codex-sidebar-tags/tags.sqlite`（权限限制为当前用户读写）；对话整理 Skill 软链接位于 `${CODEX_HOME:-~/.codex}/skills/organize-sidebar-chats`。
- **完整清理**　退出应用后，删除 `Sidebar Tags.app` 以及上述两个路径即可彻底卸载。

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

# SandTogether — Sandustry 多人合作模组

[English](README.md) · [安装与联机指南](dist-package/README.zh-CN.md)

**作者 Kamil Padula** · 贡献者 **Depator**、**Knight-HD**、**Qustux**、**dotNine**、**DwoaC**、**Cr0ss0vr**、**TCentraL**、**UwUDev** · [Steam 创意工坊](https://steamcommunity.com/sharedfiles/filedetails/?id=3784750764) · 简体中文汉化 **NanYu_sad.**

> **Depator** 提交了适配 Sandustry **0.6.0 和 0.6.1** 的改动（PR #22、#23、#24、#28、#29），由 **Knight-HD** 整合并在 0.6.1 版游戏中实测。

和好友一起玩 [Sandustry](https://store.steampowered.com/app/2764460/Sandustry/)！通过 Steam 邀请好友，无需架设服务器或配置端口转发，也可以在局域网内联机。最多 4 人共享同一个世界，挖掘、流体、建造、工具操作、资源和剧情进度都会实时同步。联机时照常解锁 Steam 成就。

> ⚠️ 模组会修改游戏文件 `bundle.js`。游戏更新后，补丁可能失效，需要等开发者重新适配 `src/patches.json` 中的定位字符串。

## 安装与联机

在 Steam 创意工坊订阅模组，或在本仓库点 **Code → Download ZIP** 下载并解压。打开创意工坊中的模组文件夹或压缩包里的 `dist-package` 文件夹，按系统运行一次安装程序。Windows 用 `install.bat`，macOS 用 `install.command`，Linux 用 `install-linux.sh`（实验性支持）。通过创意工坊安装后，每次启动游戏都会检查并安装模组更新。详见[简体中文指南](dist-package/README.zh-CN.md) / [English](dist-package/README.md) / [Polski](dist-package/INSTRUKCJA.md)。

每次**游戏本体更新**后，Steam 都会还原 `app.asar`。请重新运行安装程序。

## 版本兼容性

所有玩家的**游戏版本和模组版本都要一致**。

| 模组版本 | 游戏版本 |
|----------|----------|
| **v0.9.292-beta**（创意工坊当前版本） | **0.6.1**（Steam 默认分支）。保留了 0.6.0 和 0.5.7 的补丁定位字符串。0.5.2 至 0.5.6 仍可安装，部分新功能不可用。 |
| v0.9.287-beta | 0.5.7 |
| [v0.9.161-beta](https://github.com/IronBamBam1990/sandtogether/archive/refs/tags/v0.9.161-beta.zip) | 0.5.2 |

## 技术架构

游戏基于 Electron。物理模拟中有 83 处调用了 `Math.random`，调度器还会用工作窃取算法分配任务，因此各端的模拟结果可能不同，无法采用锁步同步。SandTogether 由**房主端统一计算并确定世界状态**。

- **房主端**负责全部模拟，持续向客户端发送有变化的 40×40 区块。每格占 12 字节，包含 `mapData`（RGBA）、`wallData`、`shadowMap`、`authorization`、`sim.cellIds`（碰撞检测）和元素类型。从协议 v5 起采用**逐行增量编码**，通过比较每行的 FNV 哈希值，只发送发生变化的行（每行 40 格），再用 deflate 压缩。优先发送玩家附近的区块，其余区块按先进先出的顺序发送，保证远处的区块也能得到更新。完全被迷雾遮住的区块等到可见后再发送。
- **客户端**通过管理器指令 `SetPaused` 暂停模拟，渲染仍照常运行，每帧读取房主端数据的本地镜像。模组会定期重发暂停指令，避免游戏自行恢复模拟，例如退出 Esc 菜单时。
- **操作同步**依靠 `bundle.js` 中的小段字符串替换补丁（见 `src/patches.json` 中针对不同游戏版本的定位字符串）和游戏事件钩子。客户端捕获挖掘、建造、拆除、移动、吸取、抓取、喷火、冷冻、喷涂、射击等操作并转发给房主。房主端执行这些操作，再通过世界数据流把实际结果同步给客户端。
- **网络传输**支持 Steam P2P（房间、邀请、`+connect_lobby`、从剪贴板读取房间号加入）和无外部依赖的 WebSocket（局域网），两者都能自动重连。切换场景时渲染进程会重新加载，因此网络连接由 Electron 主进程维护（`src/st-main.js`）。
- **共享进度**由房主端管理，每秒同步一次，包括研究和升级的共享资源、科技树、剧情进度、小动物收集进度和工厂生产计数。客户端购买物品后，会把实际花费（资源差值）发给房主端扣除。
- **自动更新**由 `st-main.js` 在游戏启动时检查。若 Steam 创意工坊目录中的模组版本高于本地版本，程序会安装新文件、重新应用补丁，再重启游戏一次。作者本地的开发版若比创意工坊版本新，就不会被覆盖。

### 仓库目录

| 路径 | 用途 |
|------|------|
| `src/sandtogether.js` | 渲染进程中的模组主体，负责界面、世界同步、操作转发与重放、玩家模型，以及英语、波兰语和简体中文本地化。 |
| `src/st-main.js` | Electron 主进程代码，负责 Steam P2P 和 WebSocket 传输、好友邀请与中继。 |
| `src/patches.json` | 为游戏的 `bundle.js` 定义定位字符串及其替换内容，包含各游戏版本的变体。每条补丁都有固定的 `id`。 |
| `src/st-patch-engine.js` | 供各平台安装程序和自动更新程序共用的补丁引擎。依次尝试精确匹配，采用首个只匹配一处的变体，支持 FH 别名改写、通配符回退、语法检查和钩子清单。 |
| `src/st-preload-append.js` | 预加载脚本中的通信桥接接口 `sandtogetherNet`。 |
| `src/patch.js` | 各安装程序调用的 Node.js 补丁脚本，可用 `node src/patch.js <resources/app>` 运行。 |
| `src/check-anchors.js` | 检查 `patches.json` 能否匹配指定的游戏版本。用法为 `node src/check-anchors.js [--wildcard] [--emit] <bundle.js, app folder or folder of builds>`，最后一个参数可传入 `bundle.js`、`app` 文件夹或包含多个游戏版本的目录。 |
| `tools/sync-dist.js` | 从 `src` 重新生成 `dist-package/src` 和 `workshop/content`。持续集成时加 `--check` 即可检查文件是否同步。 |
| `tools/test/` | 执行 `node --test "tools/test/*.test.js"` 运行单元测试。设置 `ST_GAME_VERSIONS=<dir>` 后还会检查真实的游戏文件。 |
| `dist-package/` | 面向玩家的发行包，含安装程序和文档，无需另装 Node.js。运行 `tools/sync-dist.js` 可更新其中自动生成的文件。 |
| `src/publish-workshop.js` | Steam 创意工坊发布脚本。使用游戏自带的 steamworks.js，需设置 `SANDUSTRY_DIR`。 |
| `BUNDLE_MAP.md`、`WORKERS_MAP.md`、`COOP_PLAN.md`、`RECON.md`、`CHANGELOG.md` | 逆向分析笔记、架构设计和完整更新日志。 |

### 本地开发与测试

1. 先把模组安装到游戏中。Windows 运行 `dist-package/install.bat`，macOS 运行 `dist-package/install.command`，Linux 运行 `dist-package/install-linux.sh`。后两者通过 `ELECTRON_RUN_AS_NODE` 使用游戏自带的 Electron，无需另装 Node.js。
2. 修改 `src/sandtogether.js` 后，将其复制到 `<game>/resources/app/dist/js/sandtogether.js` 并重启游戏。只有改动 `patches.json` 时才需要重新给 `bundle.js` 打补丁。提交前先运行 `node tools/sync-dist.js`，再跑一遍测试。
3. 本机双开测试时，用 `--st-userdata=<dir>` 启动第二个游戏实例（任何 `--st-*` 参数都会解除单实例限制）。在第一个实例中选择“创建局域网房间”，第二个实例中选择“通过地址加入”，输入连接地址 `127.0.0.1:27777/<code>`，将 `<code>` 换成房主的连接码。也可分别使用 `--st-autotest=host` 和 `--st-autotest=join` 自动连接，无需连接码。
4. 在 `%APPDATA%\Sandustry\logs\main.log` 中查找带有 `[SandTogether]` 标记的日志。macOS 的日志位于 `~/Library/Logs/Sandustry/main.log`。模组按标签限制重复日志的输出频率，测试时可在开发者工具的控制台执行 `SandTogether._logAll = true` 解除限制。
5. 游戏更新后，运行 `node src/check-anchors.js --emit <new build>` 查看哪些定位字符串仍能匹配。检查脚本输出的自动适配结果，再将合适的变体写入 `patches.json`，最新版本的变体放在最前面。

### 参与贡献

欢迎提交 PR！请确保世界状态始终以房主端为准。客户端只能根据房主端确认的结果更新本地镜像，不能自行修改共享世界。`patches.json` 中的定位字符串在 `bundle.js` 里必须只匹配一处。请在 PR 中注明兼容的游戏版本。报告问题时，请附上房主和加入游戏的玩家各自的 `main.log`。

## 许可证

[MIT](LICENSE) © Kamil Padula 及各位贡献者

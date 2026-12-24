<p align="center">
  <img src="src/assets/coolapk-logo-rounded.png" width="96" alt="酷安 Logo">
</p>

<h1 align="center">酷安</h1>

<p align="center">基于 Tauri 2、Vue 3 和 Rust 的非官方酷安桌面客户端。</p>

<p align="center">
  <a href="https://github.com/coolapk-desktop/coolapk-desktop/actions/workflows/build.yml"><img src="https://github.com/coolapk-desktop/coolapk-desktop/actions/workflows/build.yml/badge.svg" alt="构建状态"></a>
  <a href="https://github.com/coolapk-desktop/coolapk-desktop/releases"><img src="https://img.shields.io/github/v/release/coolapk-desktop/coolapk-desktop?color=41b883" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT 许可证"></a>
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri" alt="Tauri 2">
</p>

> [!IMPORTANT]
> 本项目是社区维护的非官方客户端，与酷安官方及深圳酷安网络科技有限公司无隶属、授权或合作关系。酷安名称、Logo 和相关商标归其权利人所有。

## 📥 下载与安装

桌面端和移动端的安装包可从 [👉 GitHub Releases](https://github.com/coolapk-desktop/coolapk-desktop/releases) 获取。也可以直接[体验 Web 演示版](https://coolapkdemo.123741.xyz/)。

| 平台 | 文件格式 | 安装包或使用方式 |
| :--- | :--- | :--- |
| **Windows 安装版** | `.exe` | `coolapk-desktop_x.x.x_x64-setup.exe` (x64) / `arm64-setup.exe` (ARM64) |
| **Windows 单文件版** | `.exe` | `coolapk-desktop_x.x.x_x64-portable.exe` (x64) / `arm64-portable.exe` (ARM64) |
| **macOS** | `.dmg` / `.app` | `coolapk-desktop_x.x.x_aarch64.dmg` (Apple 芯片) / `x64.dmg` (Intel 芯片) |
| **Linux** | `.AppImage` / `.deb` / `.rpm` | `coolapk-desktop_x.x.x_amd64.AppImage` / `.deb` / `.rpm` |
| **Android** | `.apk` / `.aab` | `coolapk-vx.y.z-android-arm64.apk` / `coolapk-vx.y.z-android-arm64.aab` |
| **iPhone / iPad** | `.ipa` | `coolapk-vx.y.z-ios-arm64-unsigned.ipa`（未签名，需自行签名安装） |
| **Web（浏览器）** | 浏览器访问 / Docker 镜像 | [在线演示](https://coolapkdemo.123741.xyz/) · [桌面内置 Web 与独立部署](#web-版) |

> 💡 **提示**：构建产物均由 GitHub Actions 自动化流程在云端打包。Windows 单文件版无需解压或安装，系统需已有 WebView2 Runtime。iOS IPA 为未签名设备包，不能直接安装到普通 iPhone/iPad，需要使用 AltStore、SideStore、Sideloadly 或自己的 Apple 证书完成签名。

### Web 版

Web 版复用桌面和移动端的 Vue 界面与 Rust 酷安客户端。可以在浏览器浏览动态和评论、搜索，以及登录后使用收藏等账号功能。

| 使用方式 | 如何打开 | 数据存储 |
| :--- | :--- | :--- |
| **在线演示** | 打开 [Web 演示版](https://coolapkdemo.123741.xyz/)，可浏览和搜索公开内容 | 使用临时访客会话，登录和导入 Cookie 已禁用 |
| **桌面内置 Web** | 在 Windows、macOS 或 Linux 桌面客户端的「设置 → 启动与行为」启用 Web 访问。默认仅本机，亦可选择局域网 | 与桌面共用账号列表、当前账号和草稿。界面偏好各自保存 |
| **独立 Docker** | 使用仓库的 [Compose 配置](compose.yaml) 部署，默认在服务器本机访问 `http://127.0.0.1:17521`。远程访问可配置 HTTPS 反向代理或隧道 | 在浏览器导入 Cookie 登录。会话、账号和设备配置保存在 `./data/web` |

镜像发布目标为 `ghcr.io/coolapk-desktop/coolapk-desktop`。本地构建、Compose 部署、更新和固定版本的命令见[浏览器版构建与部署](#浏览器版构建与部署)。

### 数据目录

Windows 安装版与单文件便携版在同一 Windows 用户下共用数据目录，切换使用时会沿用账号、设置和草稿等数据。便携版无需安装，但数据仍保存在用户目录中，不保存在 EXE 所在目录。

| 数据类型 | 目录 |
| :--- | :--- |
| 账号、设置、草稿等应用数据 | `%APPDATA%\com.coolapk.desktop` |
| WebView2 数据、缓存和日志 | `%LOCALAPPDATA%\com.coolapk.desktop` |

按 `Win + R`，粘贴上述路径即可打开。备份时请先完全退出程序，再复制这两个文件夹。

macOS 与 Linux 的默认目录如下，同一系统用户下的不同分发包共用应用数据：

| 平台 | 账号、设置、草稿等应用数据 | 默认应用缓存 |
| :--- | :--- | :--- |
| macOS | `~/Library/Application Support/com.coolapk.desktop` | `~/Library/Caches/com.coolapk.desktop` |
| Linux | `~/.local/share/com.coolapk.desktop` | `~/.cache/com.coolapk.desktop` |

`~` 表示当前用户的主目录。macOS 可在访达中按 `Command + Shift + G` 输入路径；Linux 若设置了 `XDG_DATA_HOME` 或 `XDG_CACHE_HOME`，对应目录分别改为 `$XDG_DATA_HOME/com.coolapk.desktop` 和 `$XDG_CACHE_HOME/com.coolapk.desktop`。Linux 的 AppImage 同样将数据保存在用户目录中，不保存在 AppImage 所在目录。

移动端数据保存在系统管理的应用私有目录中：

| 平台 | 应用数据目录 | 默认应用缓存 |
| :--- | :--- | :--- |
| Android | `/data/user/<用户编号>/com.coolapk.desktop`（主用户通常为 `/data/user/0/com.coolapk.desktop`） | 应用数据目录下的 `cache` |
| iOS / iPadOS | 应用沙盒内的 `Library/Application Support/com.coolapk.desktop` | 应用沙盒内的 `Library/Caches/com.coolapk.desktop` |

移动端私有目录通常无法通过普通文件管理器直接访问；iOS / iPadOS 的沙盒完整路径由系统分配，不固定。上述缓存目录为默认位置，自定义图片缓存目录后以设置为准；WebView 的网站数据由各平台的 WebView 单独管理。

## 界面预览

![界面预览 1](docs/screenshots/首页.png)

## Star 走势

<a href="https://star-history.com/#coolapk-desktop/coolapk-desktop&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=coolapk-desktop/coolapk-desktop&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=coolapk-desktop/coolapk-desktop&type=Date" />
   <img alt="Star 走势趋势图" src="https://api.star-history.com/svg?repos=coolapk-desktop/coolapk-desktop&type=Date" />
 </picture>
</a>

## 贡献者

[![贡献者](https://contrib.rocks/image?repo=coolapk-desktop/coolapk-desktop)](https://github.com/coolapk-desktop/coolapk-desktop/graphs/contributors)

## 下载量统计图

[![下载量统计图](https://release-monitor.com/chart/coolapk-desktop/coolapk-desktop.svg?stable=5)](https://release-monitor.com/#/coolapk-desktop/coolapk-desktop)

## 功能

- **首页信息流**：推荐、热榜、快讯、酷图、二手、数码、评测等频道一应俱全
- **动态浏览**：图文详情、评论楼中楼、热门爆评、点赞、收藏、转发查看，体验顺畅
- **浏览历史**：时间轴轨迹记录，支持动态、用户、话题与应用分类即时筛选及右侧常逛侧边栏
- **关注与粉丝**：双列响应式布局，支持查看已关注酷友及粉丝列表、实时动态与全量自动翻页
- **搜索直达**：全站综合搜索涵盖应用、游戏、用户、话题与动态帖子
- **收藏管理**：集成云端收藏与收藏单合集，支持全屏满幅平铺浏览
- **广场中心**：涵盖话题广场、评测区、应用中心与游戏中心
- **私信聊天**：支持文字与图片消息，支持多账号快速切换
- **账号能力**：官方授权或 Cookie 登录（详见 [手动抓取与导入 Cookie 指南](docs/cookie-guide.md)），多账户本地保存与一键切账号
- **个性化与布局**：全屏无边距满幅平铺、深浅色主题、侧边栏折叠与默认启动页设置
- **跨平台**：Windows、macOS、Linux 原生桌面应用，以及 Android、iOS 移动端应用

部分功能依赖酷安服务端接口，可能因官方调整、账号权限或风控策略而临时失效。

## 隐私与网络访问

- 项目不内置个人 Cookie、账号 Token、统计 SDK 或遥测服务。
- 登录凭据由用户手动导入。桌面版存入本地应用数据目录，独立 Web 存在服务会话中，配置持久化后写入服务端会话目录。
- 客户端标识在每次启动时临时生成，不使用开发者或用户的固定设备指纹。
- 应用会直接访问 `api.coolapk.com`、酷安图片/静态资源域名；不会向第三方字体或图标 CDN 发起请求。
- 游客首次使用或点击“自动生成并使用”时，会向数盟 `auni.telecome.cn` 请求 DUID，仅发送合成设备标识，不发送酷安 Cookie 或真实硬件标识。游客 DUID 在本机缓存复用；登录后默认停用，用户可在设备信息设置中主动生成并启用本次登录使用的 DUID。
- 请勿在 Issue、日志或截图中提交真实 Cookie、私信和其他个人数据。
- 诊断日志默认保存在本机。反馈时可在“设置 → 诊断日志”检查并导出需要提供的内容，再自行决定是否将文件附加到 GitHub Issue；提交前请确认日志中不含账号凭据或个人信息。旧版客户端生成的诊断日志附件仍可在该页面读取。
- 本地 Agent 接口首次默认关闭；手动开启后会记住开关、MCP 和授权设置，并在下次启动时恢复。服务只在本机监听（Unix Socket 或 `127.0.0.1`），访问必须携带应用内生成的 token；可单独开启 MCP 服务，让 Claude Code、Codex 等客户端调用 46 个工具（设置页可一键复制「给 AI 的说明」，AI 拿到地址与 token 后能自行完成注册）：动态/评论/用户/话题/搜索/通知/收藏/关注流/私信/收藏单/商品（只读）等读取能力，以及受写操作闸门（disabled / dry-run / confirm / auto）约束的发帖（含图片）、编辑、评论与楼中楼、评论点赞、转发、收藏动态/应用与收藏单管理、删除动态/评论、话题关注、主页置顶、点赞、关注、私信。商品类只做只读查询，不提供下单等交易操作。接口调用只在本机留下审计记录，详见 [本地 Agent 接口](docs/agent-bridge.md)。

详见 [SECURITY.md](SECURITY.md)。

### Windows 动图或实况照片无法播放

如果帖子能正常打开，但动图或实况照片加载失败，请检查防火墙或安全软件是否拦截了 Microsoft Edge WebView2 运行时（`msedgewebview2.exe`）访问酷安媒体服务器的出站连接。如果发现拦截，允许该进程访问媒体服务器后重试。参见 [问题 #24](https://github.com/coolapk-desktop/coolapk-desktop/issues/24) 和 [微软 WebView2 网络与安全说明](https://learn.microsoft.com/en-us/deployedge/webview2-security-tools)。

## 开发环境

- Node.js 22 或更高版本
- Rust stable
- 各平台的 [Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)

```bash
git clone https://github.com/coolapk-desktop/coolapk-desktop.git
cd coolapk-desktop
npm ci
npm run tauri dev
```

### 浏览器版构建与部署

Web、桌面和移动端使用同一套 Vue 页面。Web 服务复用 Rust 酷安客户端，并在同一站点提供前端文件和 API。

```powershell
npm run build:web
npm run serve:web
```

在浏览器打开 `http://127.0.0.1:17521`。正式运行可通过 `cargo build --release --manifest-path src-tauri/Cargo.toml --no-default-features --features web --bin coolapk-web` 构建服务，将二进制与 `dist-web` 一起部署。

- `COOLAPK_WEB_BIND` 默认是 `127.0.0.1:17521`。远程访问时，在前面配置 HTTPS 反向代理，将页面和 `/api` 转发到同一服务。
- `COOLAPK_WEB_DIST` 默认读取当前目录下的 `dist-web`。它也可以指向独立部署的前端产物目录。

浏览器使用 Cookie 导入登录。Web 服务不会因闲置而注销登录。配置 `COOLAPK_WEB_DATA_DIR` 后，只要浏览器仍保留本站会话 Cookie 且酷安登录凭据有效，重启服务后也能恢复登录。未配置时，会话仅保存在服务进程内，重启后需要重新登录。应用安装包交给浏览器下载。Web 二进制与 Tauri 共用 Cargo 包，可在无桌面环境的服务器上构建和运行。

本机也可以通过 Docker 构建和运行。在仓库根目录执行：

```powershell
docker build -t coolapk-web .
docker run --rm --name coolapk-web -p 127.0.0.1:17521:8080 -v "${PWD}/data/web:/var/lib/coolapk-web" coolapk-web
```

桌面客户端可在「设置 → 启动与行为」启用 Web 访问，再点击「在浏览器打开」。应用会记住开关和访问范围，下次启动时自动恢复。浏览器使用桌面客户端的当前账号和草稿，界面偏好保存在各自客户端。

需要从另一台设备访问时，将访问范围设为「本机 + 局域网」，启用 Web 访问后点击「复制链接」。应用会自动选择局域网地址，桌面本机仍可点击「在浏览器打开」。局域网 HTTP 连接未加密，同一网络中能访问该地址的人可使用当前桌面账号，请仅在可信网络使用。若无法连接，检查两台设备是否在同一局域网，以及防火墙是否允许桌面应用接收入站连接。

服务器部署运行 `docker compose up -d`，启动后访问 `http://127.0.0.1:17521`。数据保存在 `./data/web`。需要公网访问时，将 HTTPS 反向代理或 Cloudflare Tunnel 指向本机映射端口。

Compose 默认使用正式版镜像 `:latest`。多架构镜像发布后，Docker 会按宿主机架构拉取 `linux/amd64` 或 `linux/arm64` 镜像。升级运行 `docker compose pull && docker compose up -d`。需要固定版本时，在 `.env` 中设置 `COOLAPK_WEB_IMAGE`。

### Web 演示模式

公开实例可在浏览器直接打开。[体验 Web 演示版](https://coolapkdemo.123741.xyz/)

独立部署时设置 `COOLAPK_WEB_DEMO=1` 可开启演示模式。访客可以浏览公开内容和搜索，登录、导入 Cookie 和切换账号会被禁用。演示使用独立的临时会话，原有的登录会话保留在会话目录中。

- Docker Compose：在 `.env` 中添加 `COOLAPK_WEB_DEMO=1`，再执行 `docker compose up -d`。
- Docker：在 `docker run` 中添加 `-e COOLAPK_WEB_DEMO=1`。
- 本地运行：在 PowerShell 中执行 `$env:COOLAPK_WEB_DEMO = '1'`，再执行 `npm run serve:web`。

### 原生客户端构建

生产构建可按当前平台选择产物格式：

```bash
# Windows：构建 NSIS 安装包；原始 release 可执行文件即单文件版
npm run tauri build -- --bundles nsis
./scripts/prepare-windows-portable.ps1 -Architecture x64

# Linux
npm run tauri build -- --bundles appimage,deb,rpm

# macOS
npm run tauri build -- --bundles app,dmg
```

### Android APK

Android 构建需要 JDK 17+、Android SDK、Platform Tools、Build Tools 和 NDK (Side by side)。Windows 下构建脚本会自动读取 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`，也能识别默认 Android SDK 和本项目使用的 Android OpenJDK 安装位置。

```bash
# 首次生成 Android 工程（生成目录不会提交到 Git）
npm run android:init

# 默认构建 ARM64 debug APK，适用于大多数真机
npm run android:build

# 自定义目标，例如生成全部架构的 debug APK
npm run android:build -- --debug --apk
```

APK 输出到 `src-tauri/gen/android/app/build/outputs/apk/`。连接设备后可用 `adb install -r <apk路径>` 安装。正式分发前还需配置 Android 签名；Google Play 应优先构建并上传 AAB。

Tag 发布时，GitHub Actions 会构建签名的 ARM64 release APK 和 AAB，并上传到同一个 GitHub Release。仓库需要配置以下 Actions Secrets：

- `ANDROID_KEYSTORE_BASE64`：上传密钥 `.jks` 文件的 Base64 内容
- `ANDROID_KEYSTORE_PASSWORD`：密钥库密码
- `ANDROID_KEY_ALIAS`：密钥别名
- `ANDROID_KEY_PASSWORD`：密钥密码

安装包位于 `src-tauri/target/release/bundle/`。GitHub Actions 会提供：

- Windows x64：NSIS 安装包 `-setup.exe`、单文件便携版 `x64-portable.exe`
- Windows ARM64：NSIS 安装包 `-setup.exe`、单文件便携版 `arm64-portable.exe`
- Linux x64：AppImage 免安装版 `.AppImage`、Debian 安装包 `.deb`、RPM 安装包 `.rpm`
- macOS Apple 芯片：磁盘映像 `.dmg`、应用包 `.app`
- macOS Intel：磁盘映像 `.dmg`、应用包 `.app`
- Android ARM64：Release APK `.apk`、Google Play 发布包 `.aab`
- iOS ARM64：未签名 IPA `.ipa`（供第三方工具或用户自行签名）

### iOS IPA

iOS 构建必须在 macOS 上完成，并需要完整的 Xcode、CocoaPods 和 Rust iOS 目标。首次构建前，在 macOS 上执行：

```bash
# 安装 CocoaPods（已安装可跳过）
brew install cocoapods

# 安装 Rust iOS 目标
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios

# 首次生成 iOS 工程
npm run tauri -- ios init

# 使用 Xcode 打开并调试
npm run tauri -- ios dev --open

# 构建设备版未签名 IPA
npm run tauri -- ios build --target aarch64 --no-sign --ci
```

GitHub Actions 会在推送 `v*` 版本标签时自动生成 ARM64 未签名 IPA，并上传到对应的 GitHub Release。该 IPA 不包含 Apple 开发者签名，安装到真机前需要使用 AltStore、SideStore、Sideloadly 或自己的证书重新签名；它不是可直接提交 App Store 的发行包。

## 自动发布

推送以 `v` 开头的版本标签后，GitHub Actions 会自动构建全部平台，并创建公开的 GitHub Release，上传上述安装包。普通的 `main` 分支推送和 Pull Request 只执行构建检查，不会发布版本。

发布前只需更新 `src/constants/version.ts` 并创建对应标签，GitHub Actions 会从标签自动同步版本号到全部构建文件：

```bash
npm run version:set -- 1.2.3
npm run build
git tag v1.2.3
git push origin main v1.2.3
```

Windows 客户端会自动识别当前运行方式：安装版下载同架构的 `-setup.exe` 静默升级，单文件版下载同架构的 `-portable.exe`，退出后原位替换并重启。两种更新包都必须与 Release 标签版本一致，避免装错版本。

### Windows 代码签名策略（Code Signing Policy）

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **签名范围**：仅对由本仓库公开 GitHub Actions 工作流自动构建的正式版 Windows 产物（`x64` / `ARM64` 主程序、单文件便携版及 NSIS 安装包）进行 Authenticode 代码签名。测试版预发行包与个人本地构建产物不包含该签名。
- **团队角色**：
  - **Committers & Reviewers**：[coolapk-desktop](https://github.com/coolapk-desktop) 组织维护者
  - **Approvers**：[coolapk-desktop](https://github.com/coolapk-desktop) 组织维护者
- **隐私与安全说明**：本程序不包含任何遥测或统计 SDK，所有凭据仅保存在本地设备，详见上方[隐私与网络访问](#隐私与网络访问)与 [SECURITY.md](SECURITY.md)。
- **CI 配置说明**：仓库启用正式版 Windows 代码签名需配置 Secret `SIGNPATH_API_TOKEN` 及 Variables `SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`、`SIGNPATH_RELEASE_SIGNING=true`；未配置时自动降级为未签名构建。

## 常用检查

```bash
npm run build
npm audit
cd src-tauri
cargo test
cargo check
```

## 项目结构

```text
src/                         Vue 3 / TypeScript 前端
  api/coolapk.ts             Tauri 命令调用封装
  utils/coolapkEmoji.ts      酷安表情映射
src-tauri/                   Rust / Tauri 桌面端
  src/coolapk/auth.rs        Token V3 兼容签名
  src/coolapk/client.rs      API、图片和会话请求
  src/coolapk/commands.rs    Tauri commands
  src/coolapk/api_tests.rs   接口可用性探测测试
docs/screenshots/            界面预览截图
.github/workflows/build.yml  跨平台构建流程
```

## 登录说明

公开浏览功能（查看动态、评论、图文等）无需登录即可使用。若需发帖、评论、点赞、私信等互动操作，可在客户端右上角唤起登录弹窗：

1. **官方授权登录（推荐）**：
   - 客户端内置调起酷安官方授权登录页面（`account.coolapk.com`），支持微信扫码与手机短信验证码登录，登录成功后自动同步会话与多账号库。
2. **手动 Cookie 导入（备用）**：
   - 若系统未安装完整 WebView2 或官方窗口授权异常，可展开弹窗底部的「备用登录选项」，通过浏览器抓取 Cookie 凭据进行导入。
   - 详细提取与配置步骤请参阅：👉 **[📖 手动抓取与导入 Cookie 指南](docs/cookie-guide.md)**（包含保留日志、定位主站请求与凭据有效性校验步骤）。

> ⚠️ **凭据安全提示**：Cookie 包含账号的完整操作权限。客户端仅将其安全持久化在本地应用数据目录中，绝不写入代码仓库或上传任何第三方服务器。请妥善保管，切勿在公开 Issue、日志或聊天截图中泄露真实 Cookie。

## 贡献

欢迎提交 Issue 和 Pull Request。提交前请运行前端构建、Rust 测试，并确保测试数据不包含真实账号、Cookie、设备标识或私信内容。


## 许可证

代码采用 [MIT 许可证](LICENSE)。第三方品牌、Logo、表情及服务端内容不包含在 MIT 授权范围内，详见 [第三方声明](NOTICE.md)。

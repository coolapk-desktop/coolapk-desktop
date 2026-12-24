# 安全策略

## 支持的版本

为了确保能够获得最新的安全修复，本项目仅对最新发布的稳定版本提供安全更新。

| 版本 | 安全支持 |
| --- | --- |
| 最新稳定版本 | ✅ |
| 旧版本 | ❌ |

请先从 [Releases](https://github.com/coolapk-desktop/coolapk-desktop/releases) 更新到最新版本，再确认问题是否仍然存在。

## 报告安全漏洞

如果你发现可能影响用户安全、隐私或账户安全的漏洞，请不要通过公开 Issue、Discussion 或 Pull Request 披露漏洞细节。

推荐通过 GitHub 的 **Private Vulnerability Reporting** 私下提交安全报告：

https://github.com/coolapk-desktop/coolapk-desktop/security/advisories/new

报告时请尽可能提供：

- 受影响的版本和操作系统
- 漏洞类型及影响范围
- 复现步骤
- 必要的日志或截图
- 可行的攻击场景
- 如已知，建议的修复方式

请在提交日志、截图或复现数据前删除 Cookie、Token、授权码、私信内容、设备标识以及其他个人信息。

## 安全问题范围

以下问题通常属于本项目的安全问题：

- Cookie、Token 或其他登录凭据意外泄露
- 本地账户数据或隐私数据被未授权访问
- 任意代码执行
- 命令注入
- 路径遍历或任意文件读写
- Tauri Command 或权限配置导致的权限绕过
- WebView 内容能够访问不应开放的原生能力
- XSS、恶意链接或恶意内容进一步造成原生权限利用
- Deep Link 处理导致的命令执行、身份冒用或权限绕过
- 更新机制允许安装被篡改或未经授权的软件包
- 日志、崩溃信息或诊断信息泄露敏感数据
- 其他能够明显影响用户账户、设备或数据安全的问题

## 不属于本项目的问题

以下情况通常不属于本项目自身的安全漏洞：

- 酷安服务端本身的安全漏洞
- 酷安 API 的服务端权限、风控或业务逻辑问题
- 账号封禁、限流或接口失效
- 第三方服务自身的安全问题
- 已公开且尚未证明能够在本项目中实际利用的依赖漏洞
- 单纯的软件崩溃、界面异常或功能 Bug，且不存在安全影响

如果问题实际存在于酷安服务端，请向对应服务的维护方报告，而不是在本仓库公开披露。

## 本地自动化接口

「设置 → Agent 接口」中的 REST 接口与 MCP 服务首次默认关闭；用户开启后会记住状态并在应用重启时恢复，关闭接口开关可停止服务并取消自动恢复。服务只监听本机回环地址，必须携带应用内生成的 token，写操作默认禁用。通过该接口以当前账号身份执行操作可能触发酷安风控，账号风险由使用者自行承担；不要将 token 提供给不受信任的程序，也不要把接口暴露到公网。

## 漏洞处理

收到安全报告后，维护者会尽可能：

1. 确认并评估漏洞影响。
2. 与报告者确认必要的复现信息。
3. 开发并测试修复。
4. 在适当版本中发布修复。
5. 在修复发布后视情况公开漏洞信息。

在修复正式发布之前，请避免公开漏洞细节、利用代码或可直接用于攻击的复现方法。

## 安全研究

欢迎善意的安全研究和负责任披露。

请避免：

- 访问或修改不属于自己的账户或数据
- 对酷安或其他第三方服务进行大量自动化请求、压力测试或拒绝服务测试
- 利用漏洞影响其他真实用户
- 在漏洞修复前公开可直接利用的攻击代码

本项目目前不设漏洞赏金计划。

## 代码签名策略（Code Signing Policy）

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **适用范围**：正式版 Windows 构建产物（`x64` / `ARM64` 主程序、单文件便携版 `-portable.exe` 与 NSIS 安装包 `-setup.exe`）由本仓库公开的 GitHub Actions 在受托管运行环境中自动构建，并经审批后通过 SignPath Foundation 证书签名发布。测试版与第三方自行构建的二进制文件不受本策略覆盖。
- **成员角色**：
  - **Committers & Reviewers**：[coolapk-desktop](https://github.com/coolapk-desktop) 组织维护者
  - **Approvers**：[coolapk-desktop](https://github.com/coolapk-desktop) 组织维护者
- **隐私声明**：本项目不内置统计 SDK 或遥测服务，不向第三方服务器上传用户凭据或个人数据，详见 [README.md](README.md#隐私与网络访问)。

## 第三方服务说明

coolapk-desktop 是社区维护的非官方酷安客户端，与酷安官方及深圳酷安网络科技有限公司无隶属、授权或合作关系。

网易易盾验证码 SDK 使用 `new Function` 编译模板，因此客户端 CSP 的 `script-src` 包含 `unsafe-eval`。此许可对当前页面中已获准加载的脚本生效，无法按域名仅授权易盾；脚本来源白名单和内联脚本限制仍保留。可运行 `node scripts/test-captcha-csp.mjs` 在 Chromium 中验证模板编译及其余脚本限制。

SDK 还会动态插入内联样式表。release 中 Tauri 会向 `style-src` 添加资源 nonce/hash，使该指令的 `unsafe-inline` 失效；因此单独设置 `style-src-elem 'self' 'unsafe-inline'`，允许应用及验证码的动态样式元素，保留脚本限制。可运行 `node scripts/test-captcha-sdk-csp.mjs` 加载官方公开体验配置，对比 release nonce 下的样式阻止和正常弹窗；此测试不完成验证码，也不读取账户信息。

本安全策略仅适用于 `coolapk-desktop` 项目自身的代码、构建产物以及由本项目实现的客户端逻辑。

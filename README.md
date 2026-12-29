# 川大选课程序

为四川大学「自由选课」设计的非官方 Edge 扩展。可以提前安排教学班、开放时间和上课条件，等系统开放后再自动进入查询。

**[下载最新版](https://github.com/Zmicv/SCU-Course-Planner/releases/latest)**　·　[使用指南](docs/usage.md)　·　[反馈问题](https://github.com/Zmicv/SCU-Course-Planner/issues)

![预约界面示意，左侧设置选课条件，右侧核对倒计时和计划](docs/overview.svg)

## 选一种安装方式

在 [Releases](https://github.com/Zmicv/SCU-Course-Planner/releases) 的 Assets 里下载一个版本即可。两种方式都需要在 Edge 中手动加载一次扩展。

| 适用情况 | 选择文件 | 安装方法 |
| --- | --- | --- |
| 希望先试用，或者不用 EXE | 手动安装 ZIP | 全部解压到固定目录，打开「先读我.html」。包内有离线模拟选课页 |
| Windows 用户，需要桌面图标 | 安装向导 EXE | 点击「准备文件并打开 Edge」，按提示加载扩展，回到向导点击「已加载，打开程序」 |

向导未做代码签名。若不便使用 EXE，请选 ZIP。安装不需要 Node.js。也可以通过 **Code → Download ZIP** 下载源码，解压后按[微软的扩展安装说明](https://learn.microsoft.com/zh-cn/microsoft-edge/extensions/getting-started/extension-sideloading)在 `edge://extensions/` 加载 `extension` 文件夹。

## 第一次使用

1. **先做演练。** 在同一个 Edge 用户配置登录教务系统，打开「川大选课程序」。指定一个教学班编号，或选择一个类别，点「只读演练」。程序会打开选课页面查询一次，不会勾选或提交。
2. **排好候选。** 支持 1 至 12 个完整的教学班编号，例如 `900000001_02`。同一门课按填写顺序选班，不同课程轮流查询。按类别捡漏时，选第一个符合条件的班，不限课名。
3. **核对条件。** 可以组合校区、星期、节次和已有课表。冲突按星期和节次检查，单双周错开也按冲突处理。时间按电脑本地时钟计算。
4. **确认是否启动。** 「保存草稿」仅保存在本机。点「核对并预约」，再确认后才会到点执行。一次预约最多提交一门。可在计划窗口取消或停止，停止无法撤回已发出的提交。

> 请保持 Edge 运行、电脑唤醒且教务登录有效。程序不会自动登录或处理验证码。网络、校方页面变动和余量变化都会影响结果，请到教务系统核对是否选上。

想离线试用，可在解压后的源码中打开 `demo/index.html`，或打开 `extension/planner.html` 预览计划页。普通文件模式不能预约。

## 数据和使用范围

- 扩展仅在川大选课页面及其同源子页操作选课控件。使用本地存储和定时器权限。没有开发者后台，不保存教务密码、Cookie 或整张课表。
- 草稿、筛选偏好和上次任务状态保存在当前 Edge 配置中。请使用自己的浏览器配置。反馈问题时请遮住姓名、学号、课表和登录信息。
- 请仅在学校允许的范围内使用。遇到验证、排队、限流或无法核对的弹窗，请停止任务并检查页面。不要同时运行多份扩展。
- 更新前请先停止任务并关闭选课页。卸载时先在 Edge 中移除扩展，再按需删除对应的文件夹和快捷方式。

## 开发与打包

扩展使用 Manifest V3 和原生 JavaScript。源码中的公钥用于固定分享版的扩展 ID，不是签名凭证。开发目录和分享版可能使用不同的扩展 ID。

在 Node.js 24 环境中执行离线测试。它们使用虚构数据，不访问教务系统。

```powershell
npm ci --ignore-scripts
npm test
```

在安装了 Edge、.NET Framework 4.8 和 PowerShell 7.4 或更高版本的 Windows 上构建并核对安装包。

```powershell
pwsh -File .\distribution\Build.ps1
pwsh -File .\distribution\VerifyRelease.ps1
```

输出位于 `release/`。校验文件 `SHA256SUMS.txt` 用于检查下载内容是否完整。发布新版本前请更新 `extension/manifest.json` 中的版本号。仅当版本标签与清单一致时，发布工作流才会构建、检查并上传附件。

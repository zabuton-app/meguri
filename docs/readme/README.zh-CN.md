<div align="center">

<img src="../../logo/app-512.png" width="160" alt="Meguri 图标">

# Meguri

本地优先的视频、照片和音频媒体库：扫描、浏览、搜索、播放。
无需云端，无需账号。

[English](../../README.md) |
[日本語](./README.ja.md) |
简体中文 |
[한국어](./README.ko.md) |
[Français](./README.fr.md) |
[Español](./README.es.md)

[![Release](https://img.shields.io/github/v/release/zabuton-app/meguri?include_prereleases)](https://github.com/zabuton-app/meguri/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-8a9a7b)

</div>

> 本页是精简版。完整内容请见[英文版 README](../../README.md)，使用方法请见[使用指南](https://zabuton-app.github.io/meguri/guide/zh-CN/)。

你的硬盘里已经有成千上万的视频、照片和歌曲，其中大多数你可能再也不会打开。它们并没有丢失，只是淡出了视线。Meguri 是一款让它们重新回到你眼前的桌面应用：指定一个文件夹，在其中漫游，留下你的发现，以后再回来看看——可以在这台电脑上，也可以在手机或另一台电脑上。

**Meguri** 这个名字来自日语的“巡り”，意思是“四处走走，再绕回来”，寄托着漫步于回忆之中、与它们重逢的心情。

https://github.com/user-attachments/assets/4f8890ff-a869-4a1d-864a-23fb45df1e51

[两分钟的介绍视频](https://zabuton-app.github.io/meguri/#overview)（英文字幕，无声音）。[素材来源与许可](../overview-video.md#credits)

## 为什么选择 Meguri

- **无需导入。** 指定任意文件夹，它就直接成为媒体库：不复制、不移动，也不要求特定的目录结构。你的文件只会被读取，不会被修改。
- **不只为搜索，更为重逢。** 知道想看什么时，可以搜索；不知道时，有“发现”、播放列表和时间线，而且它们会偏向你已经遗忘的内容。
- **只属于你。** 媒体库始终留在你的硬盘上：没有账号，没有云端，没有订阅，也不会上报使用数据。所有功能永久免费。

## 如何漫游

![Meguri 演示——在“发现”中漫游，留下喜欢的内容，再回来重温](../assets/demo.gif)

### 1. 指定文件夹

添加的文件夹会连同子文件夹一起扫描，之后每次启动只处理有变化的部分。移动和重命名会按文件内容追踪，标签和评分始终跟随文件。视频、图片和音频都会生成缩略图，[自动标签](https://zabuton-app.github.io/meguri/guide/zh-CN/auto-tag)还能把文件名和文件夹名变成标签。

### 2. 漫游

[发现](https://zabuton-app.github.io/meguri/guide/zh-CN/discovery)会从媒体库中挑出一些内容，逐个全屏展示。越久没打开的内容越容易出现，卡片上还会说明它被选中的原因。

![“发现”演示——全屏展示的内容、场景预览滑轨和重新洗牌](../assets/discover.gif)

收藏集、文件夹、搜索结果等任何列表，都可以作为[播放列表](https://zabuton-app.github.io/meguri/guide/zh-CN/playlist)自动播放。你还可以用[时间线](https://zabuton-app.github.io/meguri/guide/zh-CN/timeline)、[胶片视图](https://zabuton-app.github.io/meguri/guide/zh-CN/filmstrip)、[图谱](https://zabuton-app.github.io/meguri/guide/zh-CN/graph)和[文件夹](https://zabuton-app.github.io/meguri/guide/zh-CN/folders)等方式浏览。

### 3. 留存

看到喜欢的内容就留个记号，下次漫游时更容易找到它。

- [标签、评分与收藏](https://zabuton-app.github.io/meguri/guide/zh-CN/tags)，以及支持 Markdown 的[备注](https://zabuton-app.github.io/meguri/guide/zh-CN/notes)
- 可以保存视频瞬间的[场景书签与播放历史](https://zabuton-app.github.io/meguri/guide/zh-CN/bookmarks)
- [收藏集](https://zabuton-app.github.io/meguri/guide/zh-CN/collections)、“稍后观看”，以及由搜索保存而成的智能收藏集
- 对所选文件进行[批量编辑](https://zabuton-app.github.io/meguri/guide/zh-CN/bulk-edit)，以及可组合多种条件的[搜索](https://zabuton-app.github.io/meguri/guide/zh-CN/search)

### 4. 随处访问

开启[远程访问](https://zabuton-app.github.io/meguri/guide/zh-CN/remote)并用手机扫描二维码，就能在手机浏览器中打开你共享的工作区。在同一个 Wi-Fi 下可以使用，外出时也可以通过 [Tailscale](https://tailscale.com/download) 连接。你还可以在这台电脑的 Meguri 中打开[另一台电脑的媒体库](https://zabuton-app.github.io/meguri/guide/zh-CN/other-pcs)。在设置中开启后，手机还可以成为[这台电脑播放的遥控器](https://zabuton-app.github.io/meguri/guide/zh-CN/remote#remote-playback)。

<p align="center">
  <img src="../assets/phone.gif" alt="手机远程访问——打开视频，拖动进度时预览画面，滑动切换到下一个文件" width="260">
</p>

此外还有图片对比、运行命令等功能。界面支持简体中文、英语、日语、西班牙语、法语和韩语。

## 换上喜欢的外观

不只是颜色，Meguri 的整个外观都可以更换。你可以选择内置主题（gruvbox、solarized、nord、catppuccin 等），也可以换上 CSS 主题：夜空、1990 年代的桌面，或是海底世界。每个主题都有深色和浅色两种变体，配对的手机也会跟随桌面端的主题。

|                                                            Candy                                                            |                                                         Aurora                                                         |                                                          Cyberpunk                                                           |
| :-------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------: |
|    [![使用 Candy 主题（深色）的 Meguri](../assets/themes/candy-dark.png)](https://zabuton-app.github.io/meguri-themes/)     | [![使用 Aurora 主题（深色）的 Meguri](../assets/themes/aurora-dark.png)](https://zabuton-app.github.io/meguri-themes/) | [![使用 Cyberpunk 主题（深色）的 Meguri](../assets/themes/cyberpunk-dark.png)](https://zabuton-app.github.io/meguri-themes/) |
|                                                        **Retro OS**                                                         |                                                        **Fuji**                                                        |                                                         **Aquarium**                                                         |
| [![使用 Retro OS 主题（浅色）的 Meguri](../assets/themes/retro-os-light.png)](https://zabuton-app.github.io/meguri-themes/) |  [![使用 Fuji 主题（浅色）的 Meguri](../assets/themes/fuji-light.png)](https://zabuton-app.github.io/meguri-themes/)   | [![使用 Aquarium 主题（浅色）的 Meguri](../assets/themes/aquarium-light.png)](https://zabuton-app.github.io/meguri-themes/)  |

更多主题可以在[主题库](https://zabuton-app.github.io/meguri-themes/)免费下载。你也可以自己制作，请参阅 [Theming Meguri with CSS](../theming.md)（英文）。

## 下载

| 平台             | 获取方式                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows          | [Microsoft Store](https://apps.microsoft.com/detail/9NRSM11RRH8Z)，或 [GitHub Releases](https://github.com/zabuton-app/meguri/releases) 中的安装程序和便携版 |
| macOS            | [GitHub Releases](https://github.com/zabuton-app/meguri/releases) 中的 dmg / zip（Apple 芯片，macOS 13 或更高版本）                                          |
| Debian、Ubuntu   | [APT 软件源](https://zabuton-app.github.io/meguri/guide/zh-CN/getting-started#apt)，或 deb                                                                   |
| Fedora、openSUSE | [RPM 软件源](https://zabuton-app.github.io/meguri/guide/zh-CN/getting-started#rpm)，或 rpm                                                                   |
| Arch Linux       | AUR 中的 [meguri-bin](https://aur.archlinux.org/packages/meguri-bin)                                                                                         |
| 其他 Linux       | [GitHub Releases](https://github.com/zabuton-app/meguri/releases) 中的 AppImage（glibc 2.28 或更高版本）                                                     |

Meguri 从 v0.18.0 起已通过 Apple 公证。更早的版本请参阅 [macOS 首次启动](https://zabuton-app.github.io/meguri/guide/zh-CN/getting-started#macos-first-launch)。

## 隐私

- **没有遥测，没有统计分析。** 文件名、标签、搜索内容、播放历史等媒体库信息，绝不会发送给 Meguri 项目或任何第三方。
- **自动进行的外部请求只有更新检查。** Meguri 会向 GitHub 查询最新版本，只发送应用名称和版本号，但 GitHub 能看到你的 IP 地址。在 **设置 → 应用 → 更新** 中关闭 **自动检查** 即可停用。
- **远程访问和连接其他电脑默认关闭，由你决定是否开启。** 开启后也只与你配对过的设备通信，不经过我们的任何服务器。

已配对的设备能看到哪些内容等详细说明，请见[英文版的 Privacy 部分](../../README.md#privacy)。

## 永久免费

Meguri 是免费的开源软件，并将一直如此。没有付费版本，也没有广告。

欢迎以任何方式参与：反馈问题、提出想法、改进翻译都可以。想法和意见请发到 [Discussions](https://github.com/zabuton-app/meguri/discussions)，问题请提交到 [Issues](https://github.com/zabuton-app/meguri/issues)。如果想参与开发，请阅读 [CONTRIBUTING.md](../../CONTRIBUTING.md)（英文）。

## 许可证

[MIT](../../LICENSE)。Meguri 按“原样”提供，不作任何担保，详见[英文版的 Disclaimer 部分](../../README.md#disclaimer)。

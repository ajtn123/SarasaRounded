<p align="center"><img src="assets/icon.svg" width="120" alt="Sarasa Rounded"></p>

# Sarasa Rounded

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

更纱圆体（Sarasa Rounded）基于[更纱黑体](https://github.com/be5invis/Sarasa-Gothic)，适合中、日、韩文与西文混排。笔画端头和交叉处的圆角随字重调整。

## 选择字体

| 系列 | 推荐用途 | 特点 |
| --- | --- | --- |
| Mono 等距更纱圆体 | 代码编辑器、终端 | 西文采用 Iosevka，两个半角字符与一个全角字符对齐。 |
| Gothic 更纱圆体 | 正文、标题 | 西文采用比例间距的 Inter，东亚标点以全宽为主。 |
| UI 更纱圆体 UI | 菜单、表格、仪表盘 | 西文采用 Inter，标点按字形调整宽度，数字等宽，便于列对齐。 |

区域代码决定默认汉字字形。例如，简体中文编程环境可以选 `SarasaRoundedMonoSC-Regular.otf`。

- **SC** 简体中文、**TC** 台湾繁体中文、**HC** 香港繁体中文、**J** 日文、**K** 韩文的东亚字形来自思源黑体。
- **CL** 偏好古典字形的用户可以选这一版。东亚字形采用无地区后缀的尚古黑体。

每个系列和区域都有 ExtraLight、Light、Regular、SemiBold、Bold 五个字重，每个字重都有正体和斜体，共 **180 款**。

## 安装

**A 版**不带 Hint，**C 版**按字形分组添加 Hint，用于调整小字号下的像素对齐。两版的字体内部名称相同，每款只安装一份。使用字体集时，也请避免重复安装其中包含的独立字体。

| 文件 | 每个文件包含的字体 |
| --- | --- |
| 独立 OTF | 单款字体 |
| `family` OTC | 同一系列、同一区域的 10 款字体 |
| `style` OTC | 同一字重、同为正体或斜体，覆盖所有系列和区域的 18 款字体 |
| `SarasaRounded.otc` | 全部 180 款字体 |

在 Windows 测试中，A 版完整字体集可通过 DirectWrite 和 GDI 文件加载，GDI 内存加载失败。应用无法识别完整字体集时，可以改用独立 OTF 或较小的 OTC。

## 构建单款字体

准备 Node.js 26 和 pnpm。Linux 还需安装 `bsdtar`，Ubuntu 可通过 `libarchive-tools` 获取。在仓库根目录运行以下命令，构建 A 版 Mono SC Regular。

```sh
pnpm install --frozen-lockfile
pnpm build otf-a-Regular
```

构建脚本会自动下载并校验所需源字体，生成 `out/OTF-A/SarasaRoundedMonoSC-Regular.otf`。

用 `pnpm release:plan` 查看各格式的文件数量。构建 C 版前，请按照[构建指南](BUILD.md) 配置 Python 和 AFDKO。运行 `pnpm release:fonts` 可生成 A、C 两版全部字体及字体集。

## 致谢与许可

感谢 [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic)、[Iosevka](https://github.com/be5invis/Iosevka)、[Inter](https://github.com/rsms/inter)、[思源黑体](https://github.com/adobe-fonts/source-han-sans)、[尚古黑体](https://github.com/GuiWonder/Shanggu) 的贡献者。

本项目采用 [SIL Open Font License 1.1](LICENSE)。

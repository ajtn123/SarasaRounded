<p align="center"><img src="assets/icon.svg" width="120" alt="Sarasa Rounded"></p>

# Sarasa Rounded

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

> [!CAUTION]
> The full build is resource-intensive. Prebuilt A fonts are available in [Releases](https://github.com/ajtn123/SarasaRounded/releases).

Sarasa Rounded is a rounded typeface for Chinese, Japanese, Korean and Latin text, based on [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic). The curves at stroke ends and junctions are tuned for each weight.

## Choose a family

| Family | Good for | What changes |
| --- | --- | --- |
| Mono | Code editors and terminals | Iosevka Latin letters. Two halfwidth cells line up with one fullwidth character. |
| Gothic | Body text and headings | Proportional Inter letters with mostly fullwidth East Asian punctuation. |
| UI | Menus, tables and dashboards | Inter letters, proportional punctuation and equal-width digits to keep columns aligned. |

Choose a **region** for the default character forms. For example, `SarasaRoundedMonoJ-Regular.otf` pairs Japanese forms with monospaced Latin text.

- **SC** Simplified Chinese, **TC** Traditional Chinese (Taiwan), **HC** Traditional Chinese (Hong Kong), **J** Japanese and **K** Korean use Source Han Sans for the East Asian glyphs.
- **CL** uses the unsuffixed Shanggu Sans for traditional, classical forms.

Each family and region comes in ExtraLight, Light, Regular, SemiBold and Bold, with an italic for each weight. Together they make **180 faces**.

## Install

Pick **A** for unhinted outlines or **C** for hints tuned by glyph group. The two editions use the same internal names. Install each face only once, including when mixing OTF and OTC files.

| File | Contents |
| --- | --- |
| Single OTF | One face |
| `family` OTC | All 10 styles for one family and region |
| `style` OTC | One weight and slant across all 18 family and region combinations |
| `SarasaRounded.otc` | All 180 faces |

On Windows, the full A collection worked with DirectWrite and GDI file loading. GDI in-memory loading failed in testing. If an app cannot load the full collection, try an individual OTF or a smaller OTC.

## Build one font

With Node.js 26 and pnpm installed, run these commands from the repository root. Linux builds also need `bsdtar` (provided by `libarchive-tools` on Ubuntu).

```sh
pnpm install --frozen-lockfile
pnpm build otf-a-Regular
```

The build downloads and verifies the required sources, then writes `out/OTF-A/SarasaRoundedMonoSC-Regular.otf`. Run `pnpm release:plan` to preview the full output list by format.

For edition C, set up Python and AFDKO as described in the [build guide in Chinese](BUILD.md). Run `pnpm release:fonts` to build both editions and their collections.

## Credits and license

Thanks to the contributors to [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic), [Iosevka](https://github.com/be5invis/Iosevka), [Inter](https://github.com/rsms/inter), [Source Han Sans](https://github.com/adobe-fonts/source-han-sans), [Shanggu Sans](https://github.com/GuiWonder/Shanggu).

Released under the [SIL Open Font License 1.1](LICENSE).

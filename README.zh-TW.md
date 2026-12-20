<p align="center"><img src="assets/icon.svg" width="120" alt="Sarasa Rounded"></p>

# Sarasa Rounded

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

更紗圓體（Sarasa Rounded）以[更紗黑體](https://github.com/be5invis/Sarasa-Gothic) 為基礎，適合中文、日文、韓文與西文混排。筆畫末端與交會處的圓角會隨字重調整。

## 選擇字型

| 系列 | 適用情境 | 特色 |
| --- | --- | --- |
| Mono 等距更紗圓體 | 程式碼編輯器、終端機 | 西文採用 Iosevka，兩個半形字元與一個全形字元等寬。 |
| Gothic 更紗圓體 | 內文、標題 | 西文採用比例字寬的 Inter，東亞標點以全形為主。 |
| UI 更紗圓體 UI | 選單、表格、儀表板 | 西文採用 Inter，標點依字形調整寬度，數字等寬，方便對齊欄位。 |

地區代碼決定預設的漢字字形。例如，在臺灣常用的繁體中文環境撰寫程式，可以選用 `SarasaRoundedMonoTC-Regular.otf`。

- **TC** 臺灣正體中文、**HC** 香港繁體中文、**SC** 簡體中文、**J** 日文、**K** 韓文的東亞字形來自思源黑體。
- **CL** 適合偏好古典字形的使用者，東亞字形採用不帶地區後綴的尚古黑體。

每個系列與地區都有 ExtraLight、Light、Regular、SemiBold、Bold 五種字重，每種字重都有正體與斜體，共 **180 款**。

## 安裝

**A 版**未加 Hint，**C 版**依字形分組加上 Hint，協助小字級的筆畫對齊像素。兩版的字型內部名稱相同，每款只需安裝一份。使用字型集時，也請避免重複安裝其中的個別字型。

| 檔案 | 每個檔案收錄的字型 |
| --- | --- |
| 獨立 OTF | 單款字型 |
| `family` OTC | 同一系列與地區的 10 款字型 |
| `style` OTC | 相同字重、同為正體或斜體，涵蓋所有系列與地區的 18 款字型 |
| `SarasaRounded.otc` | 全部 180 款字型 |

在 Windows 測試中，A 版完整字型集可透過 DirectWrite 和 GDI 從檔案載入，但 GDI 從記憶體載入時會失敗。若應用程式無法辨識完整字型集，請改用獨立 OTF 或較小的 OTC。

## 建置單款字型

準備 Node.js 26 和 pnpm。Linux 另需安裝 `bsdtar`，Ubuntu 可透過 `libarchive-tools` 取得。在專案根目錄執行下列指令，建置 A 版 Mono TC Regular。

```sh
pnpm install --frozen-lockfile
pnpm build otf-a-TC-Regular
```

建置時會自動下載並驗證所需的來源字型，輸出至 `out/OTF-A/SarasaRoundedMonoTC-Regular.otf`。

執行 `pnpm release:plan` 可查看各格式的檔案數量。建置 C 版前，請依照[建置指南（簡體中文）](BUILD.md) 設定 Python 與 AFDKO。執行 `pnpm release:fonts` 即可建置 A、C 兩版的所有字型與字型集。

## 致謝與授權

感謝 [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic)、[Iosevka](https://github.com/be5invis/Iosevka)、[Inter](https://github.com/rsms/inter)、[思源黑體](https://github.com/adobe-fonts/source-han-sans)、[尚古黑體](https://github.com/GuiWonder/Shanggu) 的貢獻者。

本專案採用 [SIL Open Font License 1.1](LICENSE) 授權。

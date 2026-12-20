<p align="center"><img src="assets/icon.svg" width="120" alt="Sarasa Rounded"></p>

# Sarasa Rounded

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

Sarasa Rounded は、[更紗ゴシック](https://github.com/be5invis/Sarasa-Gothic) をもとにした、日本語・中国語・韓国語と欧文を組み合わせて使える丸ゴシック体です。文字の太さに合わせて、画の端や交差部の丸みを調整しています。

## 書体の選び方

| ファミリー | 主な用途 | 特徴 |
| --- | --- | --- |
| Mono | コードエディター、端末 | 欧文は Iosevka がベース。半角 2 文字と全角 1 文字の幅が揃います。 |
| Gothic | 本文、見出し | Inter のプロポーショナルな欧文に、全角を基本とする約物を組み合わせています。 |
| UI | メニュー、表、ダッシュボード | 欧文は Inter がベース。約物の幅は字形に応じて変わり、数字は等幅です。 |

地域コードで漢字の標準字形を選べます。日本語には **J** をお使いください。たとえば、日本語のコードエディターには `SarasaRoundedMonoJ-Regular.otf` が適しています。

- **J** 日本語、**K** 韓国語、**SC** 簡体字中国語、**TC** 繁体字中国語（台湾）、**HC** 繁体字中国語（香港）の東アジア文字には源ノ角ゴシックを使用しています。
- **CL** は古風な漢字の字形を好む方向けです。東アジア文字には尚古ゴシック（Shanggu Sans）の無印版を使用しています。

ウェイトは ExtraLight、Light、Regular、SemiBold、Bold の 5 段階です。それぞれに正体と斜体があり、3 ファミリーと 6 地域の組み合わせで計 180 書体になります。

## インストール

**A 版**はヒンティングなし、**C 版**は文字のグループごとにヒンティングを施したものです。どちらも同じ書体名を使うため、同じ書体は 1 つだけインストールしてください。OTF と OTC の収録内容が重複する場合も同様です。

| 形式 | 1 ファイルの収録内容 |
| --- | --- |
| OTF | 1 書体 |
| OTC `family` | 同一ファミリー・同一地域の 10 書体 |
| OTC `style` | 同一ウェイト・同一傾きの 18 書体 |
| `SarasaRounded.otc` | 全 180 書体 |

Windows で全書体入りの A 版 OTC を試したところ、DirectWrite と GDI のファイル読み込みでは動作しましたが、GDI のメモリ読み込みには失敗しました。アプリで認識されない場合は、個別の OTF または小さな OTC をお試しください。

## ビルド

Node.js 26 と pnpm を用意します。Linux では `bsdtar`（Ubuntu では `libarchive-tools` に収録）も必要です。リポジトリのルートで次のコマンドを実行すると、日本語向け Mono Regular の A 版が生成されます。

```sh
pnpm install --frozen-lockfile
pnpm build otf-a-J-Regular
```

必要なフォントは自動でダウンロードされます。出力先は `out/OTF-A/SarasaRoundedMonoJ-Regular.otf` です。

`pnpm release:plan` で形式ごとの出力ファイル数を確認できます。C 版を含めてビルドする場合は、[ビルドガイド（中国語）](BUILD.md) に従って Python と AFDKO をセットアップしてください。`pnpm release:fonts` で A 版と C 版の全書体をビルドできます。

## 謝辞とライセンス

[Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic)、[Iosevka](https://github.com/be5invis/Iosevka)、[Inter](https://github.com/rsms/inter)、[源ノ角ゴシック](https://github.com/adobe-fonts/source-han-sans)、[尚古](https://github.com/GuiWonder/Shanggu) の開発者の皆さまに感謝します。

ライセンスは [SIL Open Font License 1.1](LICENSE) です。

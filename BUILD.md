# OTF 构建

在仓库根目录执行 `pnpm install --frozen-lockfile`。下表只构建 Mono SC Regular。

| 命令 | 处理 | 输出 |
|---|---|---|
| `pnpm build otf-fast-Regular` | 圆角、合并与坐标压缩，跳过 Hint 和 CFF 子程序压缩 | `build/mono/` |
| `pnpm build otf-Regular` 或 `pnpm build otf-c-Regular` | C 版，分组 Hint 后压缩 | `out/OTF/` |
| `pnpm build otf-a-Regular` | A 版，无 Hint，压缩 | `out/OTF-A/` |
| `pnpm build otf-both-Regular` | 依次生成 C 和 A，共用快速构建产物 | 上述两个发布目录 |

A 和 C 使用相同的字体内部名称和文件名，安装时选一个版本。快速构建的 Gothic 和 UI 输出到 `build/inter/OTF/`。

## 选择范围

在 `otf`、`otf-c`、`otf-a`、`otf-both` 或 `otf-fast` 后追加范围。大小写与配置一致。

- `-TC-BoldItalic` 只构建 Mono TC 粗斜体。Mono SC 的单款后缀省略 SC。
- `-UI-CL-Light` 只构建 UI CL 细体。
- `-Gothic-SC` 构建 Gothic SC 的五个字重及对应斜体。
- `-regions` 覆盖 Mono 的全部区域。`-inter-regions` 覆盖 Gothic 和 UI 的全部区域。
- `-all-regions` 覆盖三个系列的全部 180 款。`otf-both-all-regions` 会输出 360 个文件。

## C 版环境

A 版和快速构建只用 Node.js。C 版还需要 Python 环境中的 AFDKO。Windows 上已验证 Python 3.13、AFDKO 5.0.1 和 fontTools 4.69.1。使用已安装的 Python 3.13 和 uv 可在 PowerShell 中准备环境。

```powershell
uv venv --python 3.13 build/hint/py
uv pip install --python build/hint/py/Scripts/python.exe afdko==5.0.1 fonttools==4.69.1
```

已有此环境时直接构建。也可将 `AFDKO_BIN` 指向包含 Python、otfautohint 和 tx 的虚拟环境可执行文件目录。找不到本地 Python 时从 PATH 查找。默认 Hint 并发数为 8，可用 `$env:HINT_JOBS = "1"` 改为单进程。

六组 Hint 参数见 `make/hint-profiles.mjs`。斜体复用同字重正体参数，各区域共用按字重测量的东亚参数。制表符号、方块与指定 Powerline 字形跳过 Hint。Hint 改变轮廓时回退该字形并移除其 Hint，压缩后再次校验轮廓、字宽、分组和 Hint。

## 增量缓存

Verda 管理圆角与合并。发布阶段在 `build/release/hint`、`build/release/A` 和 `build/release/C` 各保留每款字体最近一次成功结果与 SHA-256 校验记录。输入内容、相关脚本、锁文件及 Hint 工具版本参与相应阶段的缓存判断。命中时日志显示 `[cache hit]`。发布目录文件缺失或损坏时从缓存恢复。只清理 `out` 不会丢失缓存。清理整个 `build` 也会移除默认的 Python 环境。

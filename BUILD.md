# Sarasa Rounded 构建与发布

在仓库根目录运行以下命令。开发环境使用 Node.js 26 和 pnpm，C 版还需按下方说明准备 AFDKO。

```powershell
pnpm install --frozen-lockfile
pnpm sources:fetch
pnpm release:plan
pnpm lint
pnpm test
```

## 发布矩阵

`pnpm release:fonts` 在本地生成配置选中的字体，默认输出 418 个文件。只需要一种版本时可运行 `pnpm build release-a` 或 `pnpm build release-c`。这些命令不上传、不安装，也不清理历史输出。

| 每版布局 | 文件数 | 每文件字体数 | A 无 Hint | C 分组 Hint |
|---|---:|---:|---|---|
| 独立 OTF | 180 | 1 | `out/OTF-A/` | `out/OTF/` |
| 同字重和姿态，跨系列及区域 | 10 | 18 | `out/OTC-A/style/` | `out/OTC/style/` |
| 同系列和区域，含全部字重与姿态 | 18 | 10 | `out/OTC-A/family/` | `out/OTC/family/` |
| 全部成员 | 1 | 180 | `out/OTC-A/SarasaRounded.otc` | `out/OTC/SarasaRounded.otc` |

同一字体的 A、C 和各包装形式共用内部名称。安装时选一份，避免重名。总集合是兼容性风险最高的选项。先前 180 款 A 版试验在 Windows 上通过 GDI 文件加载和 DirectWrite，GDI 内存加载失败。依赖内存加载的应用建议使用独立字体或小集合。

## 配置与流程

`nameLanguages` 控制所有区域写入的字体名称语言。保留 `en_US` 供 PostScript 名称使用。所有区域共用 `codePages`，其中 `gbk`、`big5`、`jis` 分别声明 CP936、CP950、CP932，`korean` 同时声明 CP949 和 CP1361。构建时还会追加 CP1252 和 CP437。这些标记不改变 Unicode 字符覆盖或地区字形。

- `config.json` 的 `familyOrder`、`subfamilyOrder`、`styleOrder` 决定成员和顺序。内部键 `Ui` 在文件名中写作 UI。版本来自 `package.json`。
- `fontSources` 固定来源、版本、文件和校验信息。用 `pnpm sources:check` 检查上游，`pnpm sources:update` 更新。CL 仅用无后缀尚古，其他区域共用思源黑体 Super OTC。
- `rounding.weights` 按正体字重配置东亚外角、内角、参考笔画宽度及两种西文半径。Regular 使用外角 52、内角 21、Iosevka 36、Inter 42，单位为千分之一 em。斜体通过 `styles.*.uprightStyleMap` 继承。预览取样由 `rounding.proofRadii` 管理。
- `buildOptions` 控制东亚倾斜角度和竖排原点。`latinGroups` 管理 Iosevka 变体及 Inter 区域替代特性。单个字形例外集中在 `make/glyph-overrides.mjs`。
- `release.variants` 选择 A、C，`release.formats` 可选 otf、style、family、all。独立 OTF 与 OTC 的 CFF 子程序池共用 `release.poolLimit`，默认每池最多 33,899 项，避免越过本机 OTS 测试中的兼容性边界。
- `verdafile.mjs` 注册依赖。第一遍合并西文和标点，第二遍依次追加韩文、汉字并检查字形容量。Hint 分类依赖这个顺序。
- `tools/release-plan.mjs` 生成有序清单。`tools/release.mjs` 管理缓存和输出。`tools/collection/` 负责 CFF 解析、子程序分配和展开校验。旧的 `tools/otc-*.mjs` 用于实验，正式流程不读取试验目录。
- family 集合复用压缩后的独立 OTF。style 集合保留每个成员的 GID，优先采用一个全局池和两个局部池。候选数不适合三池时改用局部池。all 集合按需要增加局部池。共享布局使用重叠的 CFF 范围，生成后逐字形核对原始程序、私有字典及非 CFF 表。
- 集合缓存位于 `build/release/collections`，C 版未子程序化的规范编码位于 `build/release/canonical`。每次仅在验证通过后替换缓存。发布前核对版本、来源许可、目标应用和实际产物，避免将历史文件一并分发。

## 发布并发

`pnpm release:fonts`、`pnpm build release-a` 和 `pnpm build release-c` 先准备轮廓，再按字体分配进程。每个进程依次处理同一款字体选中的版本。所有字体完成后，主进程按发布清单顺序逐个启动 OTC 打包和校验。单款 OTF 命令使用同一个快速 CFF 压缩器。

- `release.workers` 默认最多 8 个字体进程。可以用 `RELEASE_WORKERS` 调低。队列启动时按可用内存和字体数量调整实际并发数，日志中的 `Release concurrency` 会列出实际参数。
- `hint.jobs` 默认共 8 个 Hint 任务，按字体进程均分并向下取整，每进程至少 1 个。显式设置 `HINT_JOBS` 时，它表示每个进程的 Hint 任务数。
- `release.memorySlots` 默认允许 4 个进程同时解码或校验轮廓。等待 AFDKO 完成时会释放名额。可用内存先预留 2 GiB，每个名额按 `release.parallelHeapMiB` 加 1 GiB 估算，至少保留 1 个名额。只有 1 个名额时串行处理，其他情况下字体进程数最多为名额的两倍。
- 当进程数超过内存名额时，处理轮廓的 Node 子进程按 `release.parallelHeapMiB` 限制老生代，默认 5120 MiB。其余情况及独立的 OTC 打包进程使用 `release.workerHeapMiB`，默认 12288 MiB。堆上限不包含原生缓冲区及 Python 占用。

例如，在 PowerShell 中可用以下命令按最多 3 个进程、每进程 5 个 Hint 任务发布。环境变量仅影响当前会话，调整并发无需修改字体配置。

```powershell
$env:RELEASE_WORKERS = "3"
$env:HINT_JOBS = "5"
pnpm release:fonts
```

## 单款与局部构建

下表只构建 Mono SC Regular。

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

已有此环境时直接构建。也可将 `AFDKO_BIN` 指向包含 Python、otfautohint 和 tx 的虚拟环境可执行文件目录。找不到本地 Python 时从 PATH 查找。默认并发数由 `hint.jobs` 设为 8，可用 `$env:HINT_JOBS = "1"` 改为单进程。

六组 Hint 参数在 `config.json` 的 `hint.weights`、`hint.zones` 和 `hint.protectedRanges` 中配置。斜体复用同字重正体参数，各区域共用按字重测量的东亚参数。制表符号、方块与指定 Powerline 字形跳过 Hint。Hint 改变轮廓时回退该字形并移除其 Hint，压缩后再次校验轮廓、字宽、分组和 Hint。

## 独立 OTF 压缩基准

准备好 C 版环境后，运行 `pnpm build bench-pair` 测试 Mono 和 Gothic 的 SC Regular。也可用 `bench-mono` 只测 Mono SC，或用 `bench-regular` 测试全部 18 款 Regular 正体。先准备轮廓，再同时处理最多两款字体，每款依次生成 A 和 C。每个进程的 Hint 并发数默认是 4，可用 `HINT_JOBS` 覆盖。

用 `pnpm build bench-quad` 测试 Mono 和 Gothic 的 SC、TC 四款 Regular。默认按 2 个进程、每进程 4 个 Hint 任务运行。设置 `BENCH_WORKERS=4` 可改为 4 个进程、每进程 2 个 Hint 任务。显式设置的 `HINT_JOBS` 优先。

基准和正式发布共用队列与快速压缩器，将重复的绘图指令提取为全局子程序。C 版先统一 CFF 编码。两个版本都逐字形验证。基准任务使用指定的并发数，结果和缓存写入 `build/benchmark/`，不生成 OTC，也不写入 `out/`。日志里的 `Benchmark completed` 只统计准备好轮廓之后的耗时。复测时注意区分缓存命中和冷构建。

工作流选择 `compare-4` 时，每台机器先跑 4 进程，再复用相同的轮廓跑 2 进程。两轮隔离发布缓存，并校验 8 个 OTF 的 SHA-256。比较时使用各轮的 `Benchmark completed` 耗时。

选择 `compare-8-arm` 只运行一台 ARM64 8 核机器，整个任务限时 50 分钟。使用 `bench-eight` 构建 SC、TC、HC、J 的 Mono 和 Gothic Regular。先用 8 进程各跑 1 个 Hint 任务，再用 4 进程各跑 2 个，比较 16 个 OTF 的 SHA-256。8 进程模式下，最多 4 个进程同时解码或校验字体，每个对应的 Node 子进程老生代上限为 5 GiB。该上限不包括原生内存和 AFDKO。

在已接入 BuildPulse 的仓库中手动触发 `BuildPulse font benchmark` 工作流，选择 `pair-sc`、`mono-sc`、`compare-4` 或 `all-18`。每次同时请求 x64 和 ARM64 两台 8 核机器，分别计入用量。摘要列出工具准备、含字体下载的冷构建、冷构建中轮廓准备完成后的 A+C 处理耗时。Linux ARM64 需要从源码编译 AFDKO，耗时计入工具准备。工作流不上传字体。单独选择 `matrix-check` 可验证矩阵调度，只执行 `uname -m`。

## 增量缓存

Verda 管理圆角与合并。发布阶段在 `build/release/hint`、`build/release/A` 和 `build/release/C` 各保留每款字体最近一次成功结果与 SHA-256 校验记录。输入内容、相关脚本、锁文件及 Hint 工具版本参与相应阶段的缓存判断。命中时日志显示 `[cache hit]`。发布目录文件缺失或损坏时从缓存恢复。只清理 `out` 不会丢失缓存。清理整个 `build` 也会移除默认的 Python 环境。

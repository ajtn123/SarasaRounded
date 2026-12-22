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

## 远程构建

在 GitHub Actions 的 **Build fonts** 工作流中手动运行（`workflow_dispatch`），选择 `A`（无 Hint）或 `C`（分组 Hint）。工作流使用 `bp-ubuntu-latest-arm64-8x`，只对 C 安装 AFDKO，运行 lint 和测试，通过后构建所选版本的全部 209 个字体文件。轮廓准备完成后先上传 `SarasaRounded-release-inputs.7z`（未 Hint、未子程序化的 OTF、汉字/韩文子集和带 SHA-256 的输入清单），再构建并上传 OTF、family OTC、style OTC、总集合及诊断文件，均使用 7z（`-mx=7`）并直接上传预压缩文件，不再套 ZIP 或二次压缩，保留 7 天。留空 `outline_run_id` 为冷构建；填写已有中间产物的运行 ID 时复用其轮廓，验证来源配置、构建代码和文件哈希，不匹配则停止。常规构建不自动发布 Release。

**Update font sources** 工作流每周一检查上游字体版本，也支持手动执行。它运行 `pnpm sources:update`，校验后仅在 `config.json` 有变更且 lint、测试通过时创建或更新 `automation/update-font-sources` 分支的 PR，不自动合并或构建。需启用仓库 Settings → Actions → General 中的 Allow GitHub Actions to create and approve pull requests。

## 配置与流程

每个系列自动写入 `families.<系列>.naming` 中定义的全部语言。保留 `en_US` 供 PostScript 名称使用。所有区域共用 `codePages`，其中 `gbk`、`big5`、`jis` 分别声明 CP936、CP950、CP932，`korean` 同时声明 CP949 和 CP1361。构建时还会追加 CP1252 和 CP437。这些标记不改变 Unicode 字符覆盖或地区字形。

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

- 队列启动时，先从可用内存中扣除 `release.reserveMiB`（默认 2048 MiB）。每款字体预留 5120 MiB 的 Node 老生代堆、1024 MiB 的原生开销和每个 Hint 任务 512 MiB，分别由 `parallelHeapMiB`、`nativeMiB`、`hintJobMiB` 配置。默认可用内存低于 8.5 GiB 时停止排队。原生开销和 Hint 内存为估算值，实际占用可能更高。
- 同时处理的字体数受 `release.workers`、`release.memorySlots`（默认 4）、内存预算和字体总数约束。`RELEASE_WORKERS` 指定请求的进程数。每款字体占用一个名额直到完成。队列内的压缩和校验也使用 5120 MiB 堆上限。独立打包 OTC 时使用 `release.workerHeapMiB`（默认 12288 MiB）。
- `hint.jobs` 默认共 8 个任务，按实际进程数均分并向下取整。`HINT_JOBS` 只能进一步限制每进程任务数。以日志中的 `Release concurrency` 为准。
- 准备、AFDKO 和 Hint 校验分进程运行。各阶段的日志位于 `build/release/logs/`，包含 PID、退出状态和正常退出时的 Node 峰值 RSS。出现错误后队列停止分发新任务，等待已运行的任务结束，不自动重试。

在独立 PowerShell 会话中诊断 Gothic CL SemiBold Italic C 版，使用以下命令。该目标复用正常发布缓存，GitHub Actions 的 Isolated Gothic CL hint 工作流使用全新环境。

```powershell
$env:RELEASE_WORKERS = "1"
$env:HINT_JOBS = "1"
pnpm build diagnose-hint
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

用 `pnpm build bench-quad` 测试 Mono 和 Gothic 的 SC、TC 四款 Regular。默认按 2 个进程、每进程 4 个 Hint 任务运行。设置 `BENCH_WORKERS=4` 可改为 4 个进程、每进程 2 个 Hint 任务。各项基准测试也受队列的内存和 Hint 总预算限制。

基准和正式发布共用队列与快速压缩器，将重复的绘图指令提取为全局子程序。C 版先统一 CFF 编码。两个版本都逐字形验证。基准任务使用指定的并发数，结果和缓存写入 `build/benchmark/`，不生成 OTC，也不写入 `out/`。日志里的 `Benchmark completed` 只统计准备好轮廓之后的耗时。复测时注意区分缓存命中和冷构建。

工作流选择 `compare-4` 时，每台机器先跑 4 进程，再复用相同的轮廓跑 2 进程。两轮隔离发布缓存，并校验 8 个 OTF 的 SHA-256。比较时使用各轮的 `Benchmark completed` 耗时。

选择 `compare-8-arm` 只运行一台 ARM64 8 核机器，整个任务限时 50 分钟。使用 `bench-eight` 构建 SC、TC、HC、J 的 Mono 和 Gothic Regular。比较两轮 16 个 OTF 的 SHA-256。第一轮请求 8 个进程，默认最多实际运行 4 个。第二轮请求第一轮实际进程数的一半。

在已接入 BuildPulse 的仓库中手动触发 `BuildPulse font benchmark` 工作流，选择 `pair-sc`、`mono-sc`、`compare-4` 或 `all-18`。每次同时请求 x64 和 ARM64 两台 8 核机器，分别计入用量。摘要列出工具准备、含字体下载的冷构建、冷构建中轮廓准备完成后的 A+C 处理耗时。Linux ARM64 需要从源码编译 AFDKO，耗时计入工具准备。工作流不上传字体。单独选择 `matrix-check` 可验证矩阵调度，只执行 `uname -m`。

## 增量缓存

Verda 管理圆角与合并。发布阶段在 `build/release/hint`、`build/release/A` 和 `build/release/C` 各保留每款字体最近一次成功结果与 SHA-256 校验记录。输入内容、相关脚本、锁文件及 Hint 工具版本参与相应阶段的缓存判断。命中时日志显示 `[cache hit]`。发布目录文件缺失或损坏时从缓存恢复。只清理 `out` 不会丢失缓存。清理整个 `build` 也会移除默认的 Python 环境。

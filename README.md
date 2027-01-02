# 纸舟 PaperBoat 1.4.1

**在自己的设备上处理 PDF、Office 文档和图片。** 纸舟提供 17 个中文工具，下载后可以断网使用，无需注册。文件在本机转换。选择保存到网盘或分享给其他应用时，文件会交给所选服务。

[下载 v1.4.1](https://github.com/Duskva/PaperBoat/releases/tag/v1.4.1) · [试用样例](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Samples.zip) · [反馈问题](https://github.com/Duskva/PaperBoat/issues)

## 1.4.1 开源版

纸舟的自有代码按 [MIT 许可证](LICENSE) 开放。可在这里查看 [网页端](src/)、[Android](android/)、[macOS](macos/)、[增强引擎适配层](android/office-kit/) 和[测试](test/)。也可以下载[完整源码包](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Source.zip)。

**用过「提取 PDF 页面」的用户请留意。** 旧版遇到指向其他页面的内部链接时，生成的副本可能带有未选页的内容，即使阅读器只显示选中的页。升级不会更改已经生成的副本。分享旧文件前，请用新版从原稿重新导出并核对。

- 指定页提取、逐页拆分、直接打包 ZIP 和两种 Office 引擎的选页导出共用页面筛选逻辑。保留部分选中页之间的直接跳转，移除跨出选区的链接、其他批注和外链。遇到无法安全处理的特殊跨页引用或未应用的密文标记会停止。含敏感内容的文件请另用专门的脱敏工具处理。
- PDF.js 升至 6.5.438，并更新 PptxGenJS 间接依赖的 image-size。补全离线识别等预构建组件的版权声明。
- 首次开源从本版本开始。历史标签 v1.4.0 的自动源码压缩包仍只含当时的说明和截图。

## 选择适合你的版本

| 设备 | 下载 | 怎么打开 |
| --- | --- | --- |
| Windows、Mac 等电脑 | [免安装版 HTML](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Offline.html) | 下载到本机，用新版 Chrome 或 Safari 打开 |
| 安卓手机、平板 | [安卓标准版 APK](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Android.apk) | 适用 Android 8.0 及以上，需要较新的系统 WebView |
| 安卓手机、平板 | [安卓增强版 APK](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Android-Enhanced.apk) | 约 105 MB，额外提供实验性的 Office 排版引擎，建议内存 6 GB 以上 |
| Mac | [Mac 通用版 ZIP](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Mac.zip) | 解压后打开纸舟，支持 macOS 13 及以上的 Apple 芯片与 Intel 机型 |

Mac 应用采用本地签名，未经 Apple 公证。若系统提示无法验证，请保留安全设置，打开包内的免安装版。各下载文件可用 [SHA-256 校验清单](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/SHA256SUMS.txt) 核对。

## 如何使用安卓增强版

标准版和增强版都支持书签分章和表格转 Excel。遇到 Word、Excel、PPT 转 PDF 时图表或分页不理想，可以试试增强版。**两版会相互覆盖**，切换前请保存当前任务的结果。

打开 Office 文档后，在「转换引擎」中选择「增强 · 实验」。每次新建任务默认使用轻量模式。增强排版需要较新的系统 WebView 支持 WebAssembly JSPI 与共享内存。设备能力或内存不足时仅提供轻量模式。增强引擎已用桌面 Chrome 离线验证，尚未在支持该能力的安卓真机上验证。

增强版内置 [LibreOffice WebAssembly 组件](https://github.com/eze-paz/libreoffice-wasm/tree/v0.2.0)。组件许可、声明及对应源码链接随 APK 提供，见 `assets/engine/SOURCES.txt`、`LICENSE` 和同目录下的 `licenses`。

## 把一本 PDF 拆成章节

打开 **按书签分章**，选择书签层级，点击章名查看起始页。核对后可以一次打包成 ZIP，也能关闭「直接打包为 ZIP」逐章保存。

用样例 14 试试。一级书签会分出前言和两章，分别是第 1、2–3、4–5 页。切换到二级会得到五份文件。

![按一级书签拆分手册，预览前言和两章的页码](images/chapters.png)

需要原稿内有可跳转的 PDF 书签。同页书签使用第一个标题。分章副本不保留书签、批注、外链、附件和跨章跳转，请保留原件。

## 把 PDF 表格提取到 Excel

打开 **PDF 表格转 Excel**，先对照原稿查看预览。自动识别支持带线和无边框的表格。一页有多张表时可用「框选」选取其中一张。点「调列」后，点击空白处添加分隔线，拖动可以移动，点线可以删除。

![采购明细原稿和识别出的五行五列表格，保留编号、空白和百分比](images/table.png)

试用样例 15 时，把导出页码填成 `2,1`。打开 XLSX，二月明细应排在一月前面。编号保留前导零，金额和百分比可以参与计算。关闭数字识别可全部按文本保存。

- 每页提取一张表，分别写入同一工作簿。手调选区和列线会按比例应用到所选页面，版式不同时请分开处理。
- 需要可以选中文字的 PDF。纯图片扫描件可以先用「PDF 提取文字」离线识别，再手动整理。请核对合并单元格和复杂表头。
- 每次最多 200 页、20 万个单元格。处理大文件时请让应用保持在前台。

## 其他常用功能

- **整理 PDF**　压缩、合并、提取、调序、旋转、删除或复制页面。
- **转换文档**　Word、Excel、PPT 转 PDF，PDF 导出为 Word、PPT 或图片。复杂排版和公式结果请与原稿核对。
- **处理图片**　压缩和转换格式，纠正纸张倾斜，提取中英文，制作可搜索 PDF。

## 反馈与第三方组件

遇到问题，欢迎在 [Issues](https://github.com/Duskva/PaperBoat/issues) 写明设备、系统和浏览器版本、所用工具和复现步骤。请使用模拟数据，避免上传私人文档或含敏感信息的截图。

第三方代码、字体、模型和原始资源各自保留相应许可，详见 [NOTICES.txt](NOTICES.txt)、[补充声明](vendor/bundled-licenses.txt) 和[第三方材料包](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-ThirdParty.zip)。安装后也能在「帮助 → 开源许可」查看。设计参考和取舍见[开源项目借鉴](开源项目借鉴.md)。

## 工程

- `pdf-chapters.mjs` 解析书签与页段，复用 PDF 整理流程。`pdf-tables.mjs` 和 `table-detect.mjs` 抽取表格，`table-overlay.mjs` 管理选区与列线，`table-xlsx.mjs` 在独立线程中写出工作簿。

- `src/app.mjs` 控制选择文件、选项、队列、进度、预览、离开提醒和保存状态。`history.mjs` 管理可选的记录，`reorder.mjs` 支持触摸排序。
- `page-plan.mjs` 和 `page-editor.mjs` 管理页面编辑状态、历史及按需渲染。后台线程通过 `pdf-organize.mjs` 生成 PDF。`pdf-text.mjs` 逐页抽取文字，`search-layer.mjs` 写入图片 PDF 的文字层。
- `src/convert.mjs` 和 `archive.mjs` 负责批处理与 ZIP。`office-session.mjs` 管理批次和字体，`office.worker.mjs` 单独解析 Office 及重建 Word。
- `src/pdf.mjs` 处理 PDF 渲染、权限、页码、合并、提取及导出。`outputs.mjs` 生成 OOXML，`images.mjs` 处理图片和 OCR。`scan.mjs` 在低分辨率预览中定位纸边，再分段执行透视变换、修正亮度。未识别到完整纸张时保留全幅。
- `src/resources.mjs` 读取嵌入的资源，`transfer.mjs` 分块写入安卓或 Mac 保存接口。所有文件内容只在本地转换。
- `android` 内含清单、图标和 Java 源代码。`macos` 内含 Objective-C 源代码、图标生成脚本和打包检查。
- `vendor` 内含字体及授权、独立 HEIF 库的对应源文件、封装与编译脚本。其余包和发布版本由 `package-lock.json` 锁定。应用内右上角帮助可查看开源许可。

## 构建

建议使用 Node.js 22.13 以上的 22.x 或 24.x、npm 10 及 Python 3.11 以上。首次安装依赖、下载公开测试素材和工具链需要网络。转换和界面运行可断网。

```sh
npm ci --ignore-scripts
npm run build
```

生成 `build/web/PaperBoat.html` 和 `build/assets`。HTML 可以直接双击或用新版浏览器打开。默认构建会重新生成全部资源，`--quick` 仅用于同版本依赖下的日常改动。`--probe` 另建测试入口，正式文件不导出测试函数。

### Android

使用 JDK 17、Android SDK Platform 36、Build Tools 36 和 PowerShell 7。不依赖 Gradle 服务。完成网页构建后，在项目根目录执行以下命令，路径以实际 SDK 安装位置为准。

```powershell
./android/build.ps1 -JavaRoot $env:JAVA_HOME -SdkTools "$env:ANDROID_HOME/build-tools/36.0.0" -JarPath "$env:ANDROID_HOME/platforms/android-36/android.jar"
```

首次构建自动在本地 `.private/` 生成签名和口令。请安全备份，切勿上传或打包。自行构建的 APK 使用不同签名，无法覆盖安装官方签名版。系统要求 Android 8.0 及以上且启用较新的系统 WebView。应用不申请联网、通讯录、相机或全盘读写权限。拍照由系统相机完成，纸舟通过内容 URI 接收结果，所用相机可能自行另存照片。纸舟离开任务时会清理相机和逐页 ZIP 的临时文件。分享时按需生成缓存副本，一小时后分享 URI 失效，后续启动或导出时清理已过期文件。保存到网盘或交给其他应用受相应服务的规则约束。

增强版另需 [LibreOffice WebAssembly v0.2.0](android/office-kit/SOURCES.txt) 的四个原始压缩文件。把 `soffice.data.gz`、`soffice.data.js.metadata.gz`、`soffice.js.gz`、`soffice.wasm.gz` 放入 `tools/lo/libreoffice-wasm-main/bin/`，在上面的构建命令末尾加 `-Enhanced`。脚本会核对各文件的 SHA-256。标准版无需这一步。

### macOS

建议在 Mac 上使用 Xcode 命令行工具。执行以下命令会编译 arm64 和 x86_64 两个架构，在本机签名并执行系统签名检查。

```sh
npm run build:mac-assets
bash macos/build-mac.sh
```

Windows 上可用 `macos/compile.py` 交叉编译。它用 Zig 0.14.1 中的 Clang、随附系统声明与 LLVM 的 Darwin 链接器生成通用文件。可设 `BOAT_ZIG`、`BOAT_LLD` 指向各自的可执行文件。依次运行以下命令。

```sh
npm run build:mac-assets
python macos/compile.py
rcodesign sign build/darwin/PaperBoat.app
python macos/check.py
```

交叉构建用 rcodesign 0.29 的 ad-hoc 签名。检查脚本独立核对架构、装载命令、系统依赖、图标、资源清单及程序页 SHA-256 摘要。没有开发者证书或 CMS 签名，未获 Apple 公证。交叉构建无法代替 macOS 真机运行。收到的 Mac 若无法验证原生版，请保留系统安全设置，使用单文件免安装版。

### 字体与 HEIC 解码

已包含可直接构建的 `vendor/paper-fonts.zip`。要从可变字体重做，安装 fonttools 后运行 `python tools/prepare_fonts.py`。字形基于 SIL OFL 许可的 Noto Sans SC，转换为常规和粗体的静态子集。详见 `vendor/NotoSansSC-OFL.txt`。

HEIC 解码模块是未修改的独立 libheif-js 1.23.7 WebAssembly 包，由专用 Worker 加载，主程序通过消息传递数据。对应 libheif 源码、libheif-emscripten 编译流程和 libheif-js（58e8260）构建脚本分别存放在 `vendor/*-source.zip`。可依照其中的上游流程重编，替换 `node_modules/libheif-js/libheif-wasm/libheif-bundle.js`，再运行完整构建和各平台打包。允许为使用、修改、重新链接及调试这些开源库而进行相应操作。相关许可见 `NOTICES.txt` 和 `vendor`。

## 回归测试

安装 Python 依赖 reportlab、pypdf、openpyxl、Pillow 和 pillow-heif。将 `PAPERBOAT_XLSX_PYTHON` 设为 Python 可执行文件路径可启用单元测试的独立工作簿验证。确保 Poppler 的 pdftoppm 可执行。测试使用的五份公开 Office 兼容样例来自 Apache POI，在 `test/legacy.py` 中校验 SHA-256。公开样例包不包含这五份文件。其他样例均由脚本本地生成。

```sh
python test/inputs.py
python test/legacy.py
python test/samples14.py
npm test
npm run test:webkit
python test/check_outputs.py blink wk
npm run test:v14
node test/search-layer.mjs --pypdf
node test/search-layer.mjs --pypdf --webkit
node -e "process.env.PAPERBOAT_SCAN_QA='1'; import('./test/scan.test.mjs')"
node test/scan-browser.mjs
node test/photo-qa.mjs
node test/office-session.mjs
node test/phone-upgrade.mjs
node test/pdf-compress-sample.mjs
node test/office-layout.mjs
node test/pdf-compress.mjs
node test/stability-browser.mjs
node test/version12.mjs
node test/version12.mjs --webkit
node test/stress12.mjs
python test/check12.py --stress
```

测试用 Playwright Core，在 `tools/browsers` 安装与版本配套的 WebKit，Chrome 默认使用 Windows 标准安装目录。可以设置 `PLAYWRIGHT_BROWSERS_PATH` 和 `CHROME` 指向本机路径。WebKit 在无图形设备的受限环境中可能无法创建有效画布，应用会进行像素回读检查。转换测试覆盖 43 种输入与设置组合。输出校验用独立的 PDF、XML、ZIP 及图片解析器复查内容。`node test/mac-transfer.mjs` 在 WebKit 打开 Mac 包的实际内置页面，用模拟接收端测试数据分块和取消。它不运行原生代码。

扫描、图片、Office 批处理和移动界面的独立浏览器测试均支持追加 `--webkit`。`test/scan-sample.mjs` 使用画布绘制倾斜纸张、阴影和模拟印章。运行扫描单元测试时设置 `PAPERBOAT_SCAN_QA=1` 会输出 `build/scan-qa/shadow-input.png`，供 `test/phone-upgrade.mjs` 使用。真机测试步骤见 `release-tools/真机测试.txt`。

可选的 Android 设备脚本只面向本工程的无头测试模拟器。需备好 Android 15 API 35 的 default x86_64 系统镜像、emulator 和 platform-tools，对应路径在 `test/emulator-env.ps1` 中。启动 `test/start-emulator.ps1` 后，执行 `node test/device.mjs online fixtures install fresh`。模拟器串号为 emulator-5590，使用独立 ADB 端口 5047。`test/device.mjs` 在运行前验证虚拟机属性，避免对物理手机操作。完成文件选择、实际保存及取回后运行 `python test/check_outputs.py phone`。测试素材和日志都留在 `build` 内。

## 生成发布包

仅核对公开源码时，可以在项目根目录执行以下命令。打包脚本只收录 [source-files.txt](release-tools/source-files.txt) 逐项列出的文件。新增代码、许可或说明后请同步更新清单。

```sh
python release-tools/prepare.py --source-only
python release-tools/stage_github.py --source-only
python release-tools/stage_github.py --source-only --verify
```

制作完整发布包时，先完成两个浏览器的转换测试、两个 Android 版本的构建以及 Mac 通用包的构建和验证。打包脚本从 `build/darwin/PaperBoat.app` 取 Mac 产物。使用 Mac 本机构建时，将生成的 `build/macos/纸舟.app` 复制到该位置再运行 `python macos/check.py`。先制作普通包、提取已验证的样例，供增强版的图表和混合文档测试使用。

```sh
python release-tools/prepare.py
node test/share-package.mjs
node test/extra-probe.mjs --packed --chart
node test/extra-probe.mjs --packed --mixed
python release-tools/prepare.py --with-source --enhanced
node test/share-package.mjs
node test/share-package.mjs --webkit
node test/version12.mjs --release
node test/version12.mjs --release --webkit
python test/check12.py --release
node test/version13.mjs --release
node test/version13.mjs --release --webkit
node test/version14.mjs --release
node test/version14.mjs --release --webkit
python test/check14.py --release
python release-tools/stage_github.py
python release-tools/stage_github.py --verify
```

`release-v1.4.1/` 存放本地打包结果。公开前核对 `build/github-v141/repo/` 中的源码、`downloads/` 中的附件与校验清单、同级的 `RELEASE.md`。脚本只在本地准备文件。审核通过后，将源码同步到独立的 Git 工作区，保留已有历史，按新版本打标签。请勿把开发目录、签名文件、模拟器数据或本地测试素材一起上传。

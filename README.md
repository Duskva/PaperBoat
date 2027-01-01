# 纸舟 PaperBoat

**在自己的设备上处理 PDF、Office 文档和图片。** 纸舟提供 17 个中文工具，下载后可以断网使用，无需注册。文件在本机转换。选择保存到网盘或分享给其他应用时，文件会交给所选服务。

[下载 1.4.0](https://github.com/Duskva/PaperBoat/releases/tag/v1.4.0) · [试用样例](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/PaperBoat-1.4.0-Samples.zip) · [反馈问题](https://github.com/Duskva/PaperBoat/issues)

## 选择适合你的版本

| 设备 | 下载 | 怎么打开 |
| --- | --- | --- |
| Windows、Mac 等电脑 | [免安装版 HTML](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/PaperBoat-1.4.0-Offline.html) | 下载到本机，用新版 Chrome 或 Safari 打开 |
| 安卓手机、平板 | [安卓标准版 APK](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/PaperBoat-1.4.0-Android.apk) | 适用 Android 8.0 及以上，需要较新的系统 WebView |
| Mac | [Mac 通用版 ZIP](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/PaperBoat-1.4.0-Mac.zip) | 解压后打开纸舟，支持 macOS 13 及以上的 Apple 芯片与 Intel 机型 |

Mac 应用采用本地签名，未经 Apple 公证。若系统提示无法验证，请保留安全设置，打开包内的免安装版。各下载文件可用 [SHA-256 校验清单](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/SHA256SUMS.txt) 核对。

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

本仓库用于发布成品、说明和反馈。GitHub 自动生成的 Source code 压缩包只含这里的说明和截图。第三方组件沿用各自许可，应用内的「帮助」和[第三方材料包](https://github.com/Duskva/PaperBoat/releases/download/v1.4.0/PaperBoat-1.4.0-ThirdParty.zip)提供许可信息及相关解码库源码。

分章交互参考 [PDFsam 的书签层级拆分](https://pdfsam.org/pdf-split/)。表格工具参考 [Tabula](https://github.com/tabulapdf/tabula) 和 [tabula-java](https://github.com/tabulapdf/tabula-java) 的区域选择和分列方式。两项功能在纸舟内离线实现，无需另装 Java。

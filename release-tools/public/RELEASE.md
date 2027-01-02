# 纸舟 v1.4.1 开源版

纸舟用于在本机处理 PDF、Office 文档和图片。**建议使用旧版本提取过 PDF 页面的用户升级。**

### 本次更新

- **修复 PDF 提取和拆分。** 原稿中有跨页链接时，旧版生成的单页 PDF 可能带有未选页面的内容。新版会过滤指向未选页的链接，并检查额外页面引用。逐页保存和直接打包 ZIP 均已更新。
- **开放源代码。** 自有代码使用 [MIT 许可证](https://github.com/Duskva/PaperBoat/blob/v1.4.1/LICENSE)。[源码包](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Source.zip)包含安卓、Mac、免安装版、增强版适配代码、构建脚本和测试。增强版需要另行获取 [LibreOffice 引擎资源](https://github.com/Duskva/PaperBoat/blob/v1.4.1/android/office-kit/SOURCES.txt)。
- **更新依赖和许可。** 更新 PDF 处理依赖，补齐离线文字识别组件的许可声明。第三方代码、字体和模型沿用各自许可，详见[第三方材料包](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-ThirdParty.zip)。

升级不会修改已经生成的文件。若旧版提取的文档含敏感内容，请先检查原稿，重新提取并核对后再分享。提取、删页和拆分功能均不适合用来清除敏感数据。

### 下载

- [电脑免安装版](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Offline.html)　保存到本机，用新版 Chrome 或 Safari 打开。
- [安卓标准版](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Android.apk)　Android 8.0 及以上，需要较新的系统 WebView。
- [安卓增强版](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Android-Enhanced.apk)　额外提供实验性的 Word、Excel、PPT 转 PDF 排版引擎。
- [Mac 通用版](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Mac.zip)　macOS 13 及以上。采用本地签名，未经 Apple 公证。若系统无法验证，请使用包内的免安装版。
- [15 份样例和操作步骤](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/PaperBoat-1.4.1-Samples.zip)　用样例 09 检查提取和拆分，样例 14 体验分章，样例 15 体验表格提取。

**安卓增强版使用提示**　两版会相互覆盖，切换前请保存任务结果。导入 Office 文档后，在「转换引擎」中选择「增强 · 实验」。建议内存 6 GB 以上。系统 WebView 不支持或内存不足时只能使用轻量模式。

[下载文件 SHA-256 校验清单](https://github.com/Duskva/PaperBoat/releases/download/v1.4.1/SHA256SUMS.txt) · [使用与构建说明](https://github.com/Duskva/PaperBoat/tree/v1.4.1#readme) · [问题反馈](https://github.com/Duskva/PaperBoat/issues)

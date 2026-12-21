# 水脉 · 故事脉络

一个纯前端的可视化网页工具，帮小说作者理清人物、事件、地点和时间的关系。数据只保存在浏览器本地（localStorage），可随时通过「导入 / 导出」备份成 JSON。

在线使用：<https://waterweft-s.github.io/watervein/>

QQ 交流群：**517682920**（使用问题、建议、Bug 反馈都欢迎进群）

## 安卓版（APK）

安卓安装包：<https://waterweft-s.github.io/watervein/download/水脉-v1.0.0.apk>

- 与网页版功能完全一致（四个视图、时间线/人物线、日/夜间模式、示例 JSON 导入导出等），**完全离线运行**，不需要联网。
- 网页资源（Vite 构建产物）内嵌在 APK 内，用 WebView 加载；数据仍然只存在本机（App 内 localStorage），与浏览器里的数据互不影响；可通过面板里的「导出 / 导入」迁移数据。
- 桌面图标、启动页、状态栏会跟随日/夜间主题。
- 主页长按空白新建、长按元素只移动不弹面板、轻点弹属性面板，删除走属性面板标题栏按钮，与线上移动端逻辑相同。

自行构建：

```bash
npm install
npm run apk            # 生成 android/dist/水脉-vX.Y.Z.apk
npm run apk:publish    # 额外复制到 public/download/ 随 Pages 发布
```

构建脚本 `android/build.sh` 不依赖 Gradle / Android Studio：首次运行会自动下载 Android build-tools 35.0.0 与 platform 35 到 `../.android-build/sdk`（可用环境变量 `WATERVEIN_ANDROID_SDK` 指定），然后依次执行 Vite 构建 → aapt2 → javac → d8 → zipalign → apksigner。签名密钥在 `android/signing/watervein.keystore`（口令 `watervein`，自签名），**后续升级必须使用同一密钥**，否则需先卸载旧版。

修改版本号：编辑 `android/app/src/main/AndroidManifest.xml` 的 `versionCode`（整数递增）与 `versionName`。

## 四个视图

| 视图 | 用途 |
|---|---|
| 时间线 | 底部时间轴，时间点间距按数值比例排布，可拖动时间点、缩放横轴；顶部收集尚未设定时间的事件，拖到轴上即设定时间 |
| 事件线 | 自由画布，右键新建事件 / 人物 / 地点；把人物拖进事件，事件会膨胀包住它 |
| 地图线 | 可上传底图，地点框包裹其下辖事件，地点可拖动、调大小 |
| 人物线 | 每个角色一条泳道，主角居中；同一事件的角色在对应时间点汇聚并标出事件 |

## 本地开发

```bash
npm install
npm run dev      # 开发预览（默认 http://localhost:5173/watervein/）
npm run build    # 类型检查 + 生产构建到 dist/
npm run preview  # 预览构建产物
```

## 部署

推送到 `main` 分支后，`.github/workflows/deploy.yml` 会自动构建并发布到 GitHub Pages。

## 技术栈

Vite + Vue 3 + TypeScript + Pinia，图形部分使用 DOM + SVG。完整需求见 [SPEC.md](./SPEC.md)。

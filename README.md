# 水脉 · 故事脉络

一个纯前端的可视化网页工具，帮小说作者理清人物、事件、地点和时间的关系。数据只保存在浏览器本地（localStorage），可随时通过「导入 / 导出」备份成 JSON。

在线使用：<https://waterweft-s.github.io/watervein/>

QQ 交流群：**517682920**（使用问题、建议、Bug 反馈都欢迎进群）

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

# A03 · Canvas2D 独立渲染模块

基线：`feat/v2-a00` @ `3c4ef6493c46b566fa104d4bcd92ef9edbdf03ff`，产品口径 [PRODUCT_PLAN_V2.md](PRODUCT_PLAN_V2.md)。仅替换 render 层与 A07-V 资产，不改变 A01 规则、Session、UI、存档或真实战果。A03 独立分支当时主入口仍为 **M0 接口预览**。M1 集成后主入口已接入真实对战，以下原分支验证结果保留为历史证据。

## 交接

1. `createArenaRenderer(canvas, actorConfigs, catalog?, options?)` 保持 A00 两参兼容。A02 catalog 可作为第三参传入；A06/A05 不需复制渲染逻辑。A00 已有的 `update(RenderFrame)` / `close()` 接口保持。重新创建 match renderer 即刷新装配配置。
2. A07-V 47份原始 SVG 已纳入 `src/assets/toy-kart-v01/svg`；清单 SHA256 与锚点附带。运行时预加载32份场地/车辆/坐姿素材，缓存解码；头像、HUD、工坊 SVG 供 A06/A04 通过 `assetUrl(key)` 使用。独立 PNG 回退与图集在此前私下素材包。
3. `resolveVehicleVisual` 经目录 visualKey 映射 A02，颜色 orange→amber，动物身份与车色/数值相互独立。匹配 A02：
   - chassis-balanced/light/sturdy → balanced/agile/sturdy
   - tires-balanced/swift/grippy → road/slick/grip
   - bumper-balanced/cushion/spring → rounded/wide/compact
   - power-balanced/sprint/endurance → standard/speed/endurance
   - driver-hammy/rusty → hammy/rusty；头像 `portraitAssetKey`。
   - 无目录 M0 时使用明确的两种展示配装；不代表 A02 数值。
4. 车身全资产帧 256×256，(128,128) 中心，艺术鼻端 -Y，世界 heading +X，统一加 π/2。轮心偏移按清单。默认艺术帧直径104世界单位，实际视觉主体约80×95（与 A01 44单位抽象圆形接触半径接近，装饰略有外沿），不参与物理。选项 `cartArtDiameter` 可调，正式 M1 再与实际规则反馈核对；不得改规则去迎合图片。
5. 静态场地缓存到离屏 canvas，移动时重画角色独立层；素材缺失显示明确回退并设 `canvas.dataset.artState` 为 fallback，完整为 ready，`artMissing` 为缺失数量。关闭清理 ResizeObserver、系统减少动效监听及本地视觉事件历史；不修改任何输入。
6. Boost/Shield 只读 `boostUntil/shieldUntil > tick`；contact/light/heavy、shieldBlocked、durabilityChanged(delta<0) 由现存规则事件驱动，特效寿命按 tick（暂停时冻结）、重复快照去重、回放向后清空；重碰/轻碰粒子射线不同。reduce-motion 减少动态尾迹/粒子。命令入队/接收不会伪造技能结果。未实现实际 hit-stop（M3 手感验收项）；不含音频。
7. M0 DOM 原有标签与交互保留（A06/S 后续可把“程序占位”文案更新为“素材预览”）。战斗 HUD 和结算是 A06，工坊 UI 是 A04，规则运动是 A01。

## 真实验证（2026-12-24）

- TypeScript 检查、9/9 Node tests（含 4 个 A03 用例）、Vite production build 均通过。972 种角色/部件/配色/表情组合映射完整，逐一检查源 SVG 的 SHA256 与正确的帧尺寸/锚点。
- Chromium 143.0.7499.0 实际加载生产 build，模拟手机视口 320×568、390×844、430×932：全32张渲染依赖成功（artState ready、0 缺失），0 页面异常或加载失败，横纵无页面溢出，开赛→双键→暂停/继续→返回→重开回归通过。
- M0 仅 commandAccepted 的预览，按键前后 Canvas 数据相同，证明没有伪造成功或移动碰撞。真实 A01 规则待集成。
- 独立浏览器素材 fixture（明确标注 synthetic immutable frames）：boost、shield、contact/受损、重复快照、超时清除、关闭和 reduced-motion 均验证；输入对象 JSON 不变。它是渲染 fixture，不是已运行的对战逻辑。
- 300 次同步 Canvas API 绘制更新：本 Dot 云端 headless Chromium，390×844 模拟视口 / 1 DPR，mean 0.289ms、p95 1.10ms、max 3.30ms。这是 JS/API 执行时间、不等于实际设备 GPU 时间或 FPS。真机 FPS、画面手感、初次加载时间、完整 M1/M3 仍待验收。
- 320×568 下视觉尺寸自然缩小，角色仍有颜色、帽子/狐狸轮廓；细面部细节不如大屏。世界坐标不能为填满屏幕而非均匀拉伸，边缘留白维持圆形/旋转方向正确。

### 复验

`npm ci && npm run typecheck && npm test && npm run build`。有 Python Playwright 与已安装 Chromium 时分别启动：

```sh
npm run preview -- --host 127.0.0.1 --port 4183
npm run dev -- --host 127.0.0.1 --port 4184
CHROMIUM_PATH=/path/to/chromium PREVIEW_URL=http://127.0.0.1:4183/ DEV_URL=http://127.0.0.1:4184/ EVIDENCE_DIR=../robot-arena-a03-evidence python tests/renderer_browser.py
```

dev 仅用于测试合成 fixture。M1 集成后 renderer_browser.py 保留独立 fixture，production 真实对战烟测改由 tests/browser_smoke.py 执行；详见 M1_INTEGRATION.md。未启用公开部署或用户电脑。

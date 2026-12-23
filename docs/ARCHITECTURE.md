# 技术架构与开发协作 v0.1

状态：设计契约，未实现。以 A00 落地冻结的可编译公共接口为准；修改需集成负责人更新本文件及依赖方。

## 技术路线
TypeScript + Vite 静态 H5 + Canvas 2D 场地与机器人（不采用重型 3D/网络引擎），DOM/CSS 负责可访问按钮与界面，Web Audio 或静态音频负责声音。由 A00 选兼容当前工具链的版本并写锁文件，不假定已有框架。依赖本地打包、无后端、无账号。npm ci / npm run dev / npm run typecheck / npm test / npm run build（实际命令需 A00 建立），E2E 采用 Playwright 等常见稳定工具，测试与产物分开。仅批准的运行环境；不连接个人本机、不触发私人 runner、未经授权不装非官方包。

## 路径职责
- src/contracts/：共享接口，仅 A00/A05 修改。
- src/core/：确定性游戏规则与固定时间步、状态、事件记录；A01。
- src/content/：虚构部件和对手配置、原始平衡测试数据；A02。
- src/render/：阅读状态画 Canvas，不能改游戏结果；A03。
- src/ui/garage/：拼装选择、配装校验展示；A04。
- src/app/：用户状态流及模块接线；A05 集成主线。
- src/ui/match/：竞技 HUD/输入/结算；A05 审核接口，可交 A06。
- src/persistence/：本地进度与设置版本化；A06/A07 之一按任务边界。
- src/assets/：原创/有明确许可素材；A07。
- src/platform/：浏览器适配、平台桥接抽象；A09。
- tests/unit/、tests/e2e/、tests/fixtures/：独立参考测试与固定种子；模块各自测试，A08 负责集成验证。
- artifacts/：测试截图、录屏与报告可附 PR 或发布候选；勿提交大体积生成物、个人账户数据、外部私有素材。

## 共享合同（命名建议；A00 在实际代码冻结）
- PartSlot = chassis | defense | module | chip；PartDef {id, slot, name, description, cost, modifiers, visualKey}；属性、积分、技能均为虚构游戏量。
- Loadout {chassisId, defenseId, moduleId, chipId}；validateLoadout(loadout,catalog) => {ok,totalCost,reasons}；calcStats(loadout,catalog) 返回只读统计。
- MatchConfig {seed, playerLoadout, opponentId, durationTicks}；纯函数 createMatch(config,catalog) -> MatchState；step(state,commands) -> {state,events}；Command {tick,kind:'activateSkill'}；暂停控制在外层，不消耗逻辑时间。状态含整数 tick、双方只读状态、score、phase、事件序号、终局原因；preview 不是正式结果。
- MatchEvent {tick,kind,actor,detail}，有限可枚举类型：skillUsed、impact、shield、statusChange、ended 等虚构事件；版本化 seed、输入、内容版本用于回放。不导入 UI、Math.random、Date.now 或 DOM；固定随机源和固定步长（建议 60 tick/s），单局上限 150 秒。
- RenderFrame(state,viewport,options) 只读输入；UI 发送命令、通过事件投影更新面板。决策、计时、胜负只在 core，不在动画或 DOM 中判断。
- Session state：首页、改装、战斗（暂停/恢复）、结算，再战；且每次重开创建新 match，不重复挂载监听器。MatchSummary 从真实事件生成。
- SaveV1 本地设置、配装、少量进度；读写接口对损坏、超时、存储不可用做回退；不上传任何数据。
- PlatformAdapter {capabilities,load/save?,onLifecycle?,requestHaptic?}，可选，本地实现默认，平台调用隔离且失败不影响基础玩法。禁止凭空写不存在的 SDK；实际平台文档经核对方可接入。

## 性能、兼容和验收
冷启动可用：从页面入口导航起始到可点击开局，以同一设备浏览器无节流/注明网络与测试条件的 Performance 时间或录屏测量，至少 5 次中位数和最慢值，目标≤3s。记录帧率、长任务、内存；390×844 真机或模拟分别标识，不能以模拟冒充真机。按 GDD 验 viewport、单击、切后台暂停和恢复、防双击重复触发、连续10次开始再战、静音、存储失败、离线资源。
固定 seed 30 套、配装非法/缺失、边界时间、技能冷却、失败/平局、强制暂停/恢复、复现数值与事件顺序、独立解释一致性。测试不能靠删除、跳过、降低验收阈值通过；注明未测试情形。游戏平衡是产品测试而非现实工程验证。

## 分工与版本
从最新 main 创建独立分支 feat/aXX-短名（或由负责人分派）；只改本包路径，不覆盖既有工作。每个任务先读三份 docs 和最新分支/PR，确认依赖交付、合同版本。每次提交报告：任务 ID、基线 SHA、变更、测试命令/结果、截图/录像、剩余问题、下游接口。开放小 PR 或交给负责人审阅，禁止自合并到 main（除非用户明确授权）。若接口冲突，发变更建议由 A05 协调；不得偷偷改合同。
阶段门禁：A00 → A01/A02/A03/A04/A06/A07 并发 → A05 实际集成 → A08 独立验收；A09 可先核对官方规范，不依赖账号；A10 在 A08+A09 通过后打包候选。失败实测优先修可玩循环，禁止只增加空壳预检。用户审批发布，不擅自上线。

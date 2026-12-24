# A01 / 确定性真实单局规则
基线 A00: 3c4ef6493c46b566fa104d4bcd92ef9edbdf03ff。产品范围以 PRODUCT_PLAN_V2.md 为准。此分支仅交核心规则/测试；A00 预览 UI 不改动。集成任务接入后再做实际 M1 的浏览器手感和完整对局验收。

## 接入
`src/core/kartKernel.ts` 导出 `kartKernel: RuleKernel`；`src/core/baselineController.ts` 导出 `createBaselineAiController(actorId)`，仅为 A01 试验用的中性择时策略，A02 的三个风格可通过同一 `CommandController` 替换。LocalSession 保持 A00 合同：
```typescript
const session = new LocalSession(kartKernel, intervalScheduler, [
  createBaselineAiController('rival'),
]);
session.start(config);
```
唯一公共类型补充：`ActorState.lastCommandSeq: number`，初始 0。纯规则检查 actor ID、下一 tick、合法 kind、严格递增 seq、冷却和能量。结构有效但被冷却/能量拒绝的指令也消耗 seq，以免迟到重复指令以后生效；`commandAccepted` 与 `skillUsed` 才是实际规则成功，transport 的 queued 并非技能效果。回放直接注入输入流，不再次运行 AI。

- 60 tick/s。所有坐标和数值均为虚拟游戏抽象单位；左右出生位置受 seed 控制，随后双方自动追逐。比赛空间 360×440，圆形接触半径 44（可视直径约 88），与 A03 占位/正式资产对齐。只做玩具碰碰车触碰、回弹和耐久变化，不模拟实体车辆或任何真实设备。
- 默认 150 秒上限。先耐久耗尽则结束，超时按剩余耐久比例判胜，严格平局允许；终局事件仅一次，终局后不再更新。双方同 tick 计算移动和接触，状态不可由画面决定。
- 加速：26点能量、48 ticks 持续、180 ticks 冷却；护盾：22点能量、60 ticks 持续、210 ticks 冷却。自然恢复7点/秒，能量上限受有效属性约束；until 为排他结束 tick，达到 cooldownUntil 才可用。护盾降低该次接触的耐久损失并发事件，非视觉假效果。四项有效属性上限 D150/M80/I80/E150，与 A02 的候选上限一致。
- 实际事件包含 commandAccepted/Rejected、skillUsed、contact（轻/重）、shieldBlocked、durabilityChanged、ended。接触重叠但无接近速度不重复伤害；最小卡通回弹使双方重获分离空间，不是现实物理模型。A01 参数仅为能运行的初始调试数据，A02/实测后再调，不宣传平衡。
- RuleVersion 必须与 V2 一致；seed、配置与命令序列保存在 Replay 中。A00 preview replay 只能由 previewKernel 重放，真正规则对局由 kartKernel 重放，不能混用两种执行模式。

## 实测（2026-12-24，Dot 云端）
`npm ci --offline` （缓存已填充）、`npm run typecheck`、`npm test`（14/14）、`npm run build` 通过。8+1 个 A01 测试验证种子、纯函数性、真实加速/护盾消耗和冷却/期限、无效/重复命令、边界、耐久/比例终局（含平局）、唯一终局、真实 LocalSession、对称对照、30个固定种子的全对局与逐状态精确回放；另保留 A00 原5个测试。
- 首轮有接触衰减导致约7.7秒超短对局，经最小卡通回弹与伤害量级调整后复测。
- 固定 seed 1–30，三个周期输入脚本对中性择时策略，30/30终局、30/30回放状态严格一致、1001次真实接触、1132次成功技能，全部耐久终局。65.65–104.85s，中位73.73s（模拟时间，非用户试玩）。
- **负结果保留：** 固定周期玩家脚本 30 局全负于择时 AI，不能据此声称首局难度或平衡合格。两个被动等配装车平局；同一个择时策略对被动对手时，无论配置给 player 还是 rival 均赢。A02/A05 需实际验证各 AI 风格、普通玩家操作和胜率，避免新手挫败。
- 真实规则尚未接入 A00 Canvas/DOM 首屏，A03/A06/A05 负责显示状态与反馈、结算和真实浏览器 M1 验收；不声称视觉、录屏、真机性能已完成。

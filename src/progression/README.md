# A04｜工坊、成长和结算逻辑
基线 A02 `8935990f3935b5451797909bf83035386ad5d2ca`。只修改 progression 合同和纯函数、独立测试；不改 A02 数值、core、session、存档接口、UI 或画面。

## 集成 API
从 `src/progression/index.ts` 导入：

- `createInitialSave(): SaveV2`：创建 v2.0、本地第一关、0废料、4件1级基础部件、哈米、单一工坊竞技场、初始设置。实例独立，可 JSON 持久化。A07-S 负责读写、版本迁移、损坏回退；A04 不调用 localStorage 或网络。
- `buildFromSave(save): VehicleBuild`：把拥有/装备记录转为 A02 配置，供 `calculateVehicleStats`、`createStageMatchConfig` 使用。战斗属性只由装备、部件等级和车手计算。车辆等级显示为 1 + 所有已拥有部件的升级次数，最小 1、最大 49；不产生二次战斗加成。
- `getUpgradeQuote(save, partId)`：当前可以购买才返回 A00 Quote 的 `{available:true,cost,nextLevel}`，否则带失败原因。如需给资源不足的玩家显示所需废料，直接引用 A02 `upgradeCost(partId, ownedLevel)`，禁止 UI 写死价格。
- `equip(save,slot,partId)`：校验 ID、槽位、拥有状态、完整配置预算；默认预算12、上限14，替换本身不消耗废料。
- `upgrade(save,partId)`：引用唯一升级报价、检查拥有/等级/废料，成功精确扣费、增加 1 级。未装备的已拥有零件也可以升级。
- `selectDriver(save,driverId)` 只允许已解锁车手；`setVehicleColor(save,color)` 只涉及外观。颜色不改变战斗四维。
- `progression` 对象实现原接口四个方法。个别函数也可直接导入。所有函数不修改传入 save，也不自行写磁盘；调用方只有在 `ok:true` 时提交新 save。

## 结算的必要合同变化
`Settlement = {stage,result,playerActorId,events}`：新增 stage 为**开赛时捕获的**关号，不可在结算时重新读当前关卡。真实 A01 结束事件须恰有一条，tick 与结果一致；events 可为整局真实事件列表（建议累计），仅终局事件也可完成结算但无法提供基于完整行为的建议。校验超时终局 tick 等于此 stage 的配置时长。A02 阶段统一 9000 tick。

`ProgressError` 新增 `over-budget`、`invalid-part`、`stale-stage`、`invalid-settlement`。先检查 matchId 重复，随后检验终局、当前 stage，再计算奖励。当已结算胜利使当前 stage 增加时，相同 matchId 仍正确返回 already-settled；不同 matchId 的旧阶段结果不会误判为当前关。

所有完成局基础12废料，赢+8、平+4、首次本关胜利+8。胜利完成当前 stage 并进入下一关（JS 安全整数上限处饱和）；失败/平局停留当前关，但完成局计数、资源及解锁成长，仍可立即再玩。stage 的已清关 ID 单独记录，不受 matchId 去重影响。解锁取 A02 已达成里程碑与已有集合求并集，不重复授予。20 局中没有强制等待或广告。

A04 保留全部 settledMatchIds，不能仅凭时间修剪以牺牲去重保证；长期本地容量和恢复由持久化层报告。Settlement 是临时输入，新增 stage 不改变现有 SaveV2 结构或版本、无存档迁移要求。此前若有 scaffold 预览 ID，无真实经济成绩；A07-S 需要以已验证的 V2 ID 读取/迁移。A04 不把本地存档当多人服务器可信结算。

## 实测
Node v24.24.0，依赖目录从 exact-lockfile A02 复制至隔离 checkout。严格 TypeScript、生产 Vite build 通过；9项新增 progression tests + 14 项已有 = **23/23** 通过。
- 20 局全败终局夹具实际调用 settle/equip/upgrade：共收入240，实际支出224，余16；10次升级、3种合法配装（基础→轻快轮胎→轻快轮胎+软垫保险杠）；第15局全部零件已开放，第20局12件、2车手、工坊第3阶段。失败不阻断成长，资源守恒，重复结算每次被拒绝。
- 20 局混合终局夹具14胜4败2平：实际收入472，进入第15关（第2章）；每局校验收入-支出=存档余额、重复 matchId 拒绝、已清关不重复。100 场胜利进入第101关，敌方部件等级封顶5。
- 错槽、未拥有、超预算、未知零件、费用不足、满级、重复/陈旧/无效终局均有失败测试；存档 JSON 往返一致、不原位修改；建议只引用本方记录的能量不足、冷却、重碰、护盾等事件。
- 以上使用真实 A04 状态转换与可执行单元测试，输入为构造的终局事件夹具；尚非 A01+A02 实际完整对战、浏览器持久化或玩家留存测试。M2 真实 20 局连战与 UI 上手需 A05/A07-S/A08 接入。

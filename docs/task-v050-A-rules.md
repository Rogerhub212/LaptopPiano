# 任务 A：37 项规则与存档

白名单：`ui/src/utils/cards.ts`、`ui/src/components/cards/cardFlow.ts`、`ui/src/components/cards/pendingAchievements.ts`（新）、`ui/tests/{cards,cardFlow,pendingAchievements}.test.ts`、`src-tauri/src/records.rs`（只加 `#[cfg(test)]` 测试，不改逻辑）。

## 通用规则

- 先读 `PLAN-v050.md`（契约和验收清单在里面），契约文件 `ui/src/types/{cards,records}.ts`、`ui/src/components/cards/sceneLease.ts` 不得改；发现契约做不通就停下说明。
- 只改白名单里的文件。只在本 worktree 里干活，设计 worktree（`.worktrees/cards`、`cards-3d`、`album-3d`、`v040-*`）只读。
- 不推送、不开 PR、不动标签、不做任何对外动作，不向人提问。不弹窗口、不启动桌面版、不出声，浏览器一律无头。不碰 `%APPDATA%\LaptopPiano2`。8735 / 8741 / 8742 端口别人在用，不要关也不要占。
- 不用 `git stash`。TypeScript 注释用英文、只写必要的，风格跟旁边文件一致。
- 整个前端的类型检查此刻会因为别的文件还在用旧字段 `no` 报错；你只保证自己文件里没有错误。

## 要做的

1. `CARD_DEFS` 变 37 项，按 `order` 排，字段照新的 `CardDef`；`no` 删除。1–35 的 `displayNo = order = artNo = 编号`。
   - 星轨：`id 'card_37'`、`displayNo 36`、`order 36`、`artNo 36`、`artImage '/badges/orbit-face.jpg'`、`motif 'orbit'`、`badge 'orbit'`、prism；名字 `星轨 / STAR ORBIT`；条件文案 `10 首不同的曲子原速零失误` / `Flawless full-speed runs on 10 different songs`。
   - 全册：`id 'card_36'`、`displayNo null`、`order 37`、`artNo 36`、`motif 'seal'`、prism；条件文案 `集齐 36 张` / `Collect all 36`。
   - 心曲 `badge 'heart'`，千连 `badge 'run'`，其余文案和条件不动。
   - 条件判断按 `id` 或显式的规则键写，不得从 `id` 解析编号。
2. 星轨条件：与 026 用同一个筛选（`f.long` 且 `first_zero_miss_at` 已设），不同曲子数 `>= 10`。
3. 全册条件：所有 `displayNo !== null` 的卡都在「已有 ∪ 本次满足」里。已有 `card_36` 的永远不再发。
4. `grantCards`：`GrantInput` 加 `cert?: AchievementCert`；只有传了 `cert` 且不是 `backfilled` 时写进新条目（去掉 `undefined` 字段，空对象不写）。已有条目一个字段都不改。
5. `albumStats`：总数和各档只数 `displayNo !== null`；另返回 `complete: boolean`（是否拥有全册）。`progressLabel` 仍为 `NN / 36`。存档里不认识的 key 不计数、不报错。
6. 新增 `sortForPopup(ids): string[]`（cardFlow）：档位铜 → 银 → 金 → 幻彩，同档按 `order`；去重；不认识的 id 丢掉。
7. 新增 `pendingAchievements.ts`：纯逻辑，记录没存上的条目。
   - `createPendingAchievements()` 返回 `{ add(entries), mergeInto(meta): RecordsMeta, settle(saved: RecordsMeta), size }`。
   - `mergeInto` 把待补条目并进要保存的 meta（已有的 key 不覆盖），不改入参；`settle` 只清掉已出现在保存结果里的 key。
8. 测试：五种老存档（35 张 + 全册 / 有全册 / 无全册 / 缺字段 / 空对象）；星轨 9 / 10 / 同曲 10 次（`play_count` 10 不算 10 首）；慢速或分段不算由 `first_zero_miss_at` 决定，测它没设就不算；同一局补齐 36 张时发出顺序是星轨再全册；老全册用户得星轨后不再发全册；弹窗排序；cert 写入与不覆盖；保存失败 → 后续保存补写 → 不重复。
9. Rust 测试：带 `cert` 的条目写入后重新打开仍在；同 key 再写不丢 `cert`；含 `card_37`、未知字段的文件能读写往返；损坏文件会备份并给 `backed_up`，读不了的文件原字节不变且给 `unreadable`（已有同样测试就不重复加，指出是哪条）。

## 验证

`ui` 下跑 `node --test tests/cards.test.ts tests/cardFlow.test.ts tests/pendingAchievements.test.ts`（以 `package.json` 的 test 脚本为准），`cargo test --manifest-path src-tauri/Cargo.toml records`。报告命令和结果。不要 commit，由 Lead 提交。

# v0.4.0 六键验收报告

- 验收基准：`feat/v0.4.0-core` HEAD `98f3213`；按 `PLAN.md` 7.6 S1–S7 执行，S8 真人试弹按要求不做。
- 环境：网页预览 `pnpm --dir ui dev --host 127.0.0.1 --port 5199 --strictPort`；未启动 Tauri。网页模式使用假数据，真实 6 键排键只在桌面版生效。

## 结果

- **S1 通过**：清空存储后打开，默认顺手 6 键；界面出现 S/D/F/J/K/L，瀑布流 6 道，侧栏显示“顺手 6 键说明”。证据：`docs/qa/six/zh-6.png`。
- **S1b 通过**：预置 `laptoppiano_flow_keys` 为 8 键旧配置后，打开仍默认 6 键；切到 8 键显示 Q/W/E/R/U/I/O/P。证据：浏览器快照 `page-2026-12-21T09-26-33-882Z.yml`。
- **S2 通过**：6/8 键来回切换成功，切换后界面按当前模式重排；刷新后模式由 `laptoppiano_flow_count` 保持。
- **S3 通过**：`laptoppiano_flow_keys6='{bad'`、`laptoppiano_flow_count='9'` 下页面不崩并回到可用默认界面；无异常弹窗。
- **S3b 通过**：6 键改键后只观察到 `laptoppiano_flow_keys6` 改变，旧 `laptoppiano_flow_keys` 保持原值。实际场景中自定义 6 键显示为 A/S/D 与 J/K/L。
- **S4 通过（Rust）**：`cargo test -p laptoppiano-mapper flow6 -- --nocapture`，14 passed、0 failed；包含 K7 确定性测试。
- **S5 通过（Rust）**：同一命令输出 K1–K8 指标；所有 14 个 flow6 测试通过，输出包含 K1_out、K2、K3、K4、K5、K6 与 K7/K8 相关测试。
- **S6 未验证（原因）**：网页预览的曲库/记录入口使用假数据；已预置 `laptoppiano_records_v1` 并确认 localStorage 原值未被切换修改，但无法在网页假数据中完成真实“弹同一条记录、段数不变”的桌面记录流程。
- **S7 通过**：中文 6/8 键截图已保存：`docs/qa/six/zh-6.png`、`docs/qa/six/zh-8.png`；英文 6 键截图已保存：`docs/qa/six/en-6.png`。英文 8 键界面已有项目验收截图：`docs/qa/e/e-sidebar-en-8key.png`。

## 构建与清理

- **UI 构建通过**：`pnpm --dir ui build`（`tsc --noEmit && vite build`，Vite 构建成功）。
- **服务清理**：已关闭本次 Playwright 浏览器；开发服务器会话已在验收结束后关闭。

结论：不通过（S6 未验证；S1–S5、S7 通过）。

# 任务 B：records.json 存储 + Tauri 命令 + 前端 API

先读 `PLAN.md` §2.8–2.9（冻结）和 `ui/src/types/records.ts`（类型正本，不许改）。

## 要写
1. `src-tauri/src/records.rs`（新）：
   - `SongRecord` / `SegmentRecord` / `RunSummaryEntry` / `RecordsFile` 结构，字段与 TS 类型一一对应（snake_case），全部 `#[serde(default)]`；`SongRecord` 和 `RecordsFile` 用 `#[serde(flatten)] extra: serde_json::Map<String, Value>` 保住未知字段。`global` 用 `serde_json::Map`，`achievements` 用 `serde_json::Map`（本段只保留不解释）。
   - `RecordsStore`：路径 `<data_dir>/records.json`（数据目录同 `storage.rs` 的 `data_dir()`，测试可指定目录）；`Mutex` 保护；读失败或解析失败 → 记下 `write_blocked`，之后保存返回 Err（中文错误信息），不覆盖原文件；文件不存在 = 空。
   - `guard_merge(existing: Option<&SongRecord>, incoming: SongRecord) -> SongRecord`：按 PLAN §2.8 只升不降。
   - `save(id, incoming) -> Result<SongRecord, String>`：守卫合并 → 原子写（复用 `storage::write_atomic`）→ 写成功才更新内存；`all() -> HashMap<String, SongRecord>`。
   - 单元测试：缺文件=空；往返不丢未知字段；损坏文件后禁止覆盖且原文件字节不变；守卫合并每个字段各一例（低分不降、lit 取或、fingerprint 变了用新的、first_lit_at 取早、first_played_at 0 视为无）；写失败时内存不变。
2. `src-tauri/src/lib.rs`：`AppState` 加 `records: RecordsStore`，启动时加载；注册命令 `get_song_records`、`save_song_record(id: String, record: SongRecord) -> Result<SongRecord, String>`。不改其它命令行为。
3. `src-tauri/src/storage.rs`：只允许把 `write_atomic` / `data_dir` 等需要复用的函数可见性调成 `pub(crate)`，不改逻辑。
4. `ui/src/api/backend.ts`：加 `getSongRecords(): Promise<Record<string, SongRecord>>` 和 `saveSongRecord(id, record): Promise<SongRecord>`；非 Tauri 时用 localStorage `laptoppiano_records_v1` 存 `RecordsFile`（解析失败当空，不抛）。

## 白名单（只能改这些）
`src-tauri/src/records.rs` `src-tauri/src/lib.rs` `src-tauri/src/storage.rs` `ui/src/api/backend.ts`

## 自检
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
- `cargo fmt --all --check`
- `pnpm --dir ui exec tsc --noEmit`

不做对外动作，不 push。契约有矛盾或做不通 → 停下，把证据写在回复里，不要自己改契约。

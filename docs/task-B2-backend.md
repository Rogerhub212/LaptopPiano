# 任务 B2：后端命令 + 前端 API（作品、导出、meta）

执行：codex-impl，工作区 `.worktrees/task-B2`（分支 `task/v040-B2`）。审：claude-review。
契约：`PLAN-next.md` §2.5–§2.6（以它为准）。

## 只许改
- `src-tauri/src/lib.rs`
- `src-tauri/src/records.rs`（meta 读写 + 守卫合并，不动已有 SongRecord 逻辑）
- `src-tauri/src/storage.rs`（只加只读辅助，如按 id 取 MIDI 文件路径/内置 bytes）
- `ui/src/api/backend.ts`
- `ui/src/api/mockSongs.ts`

## 要做
1. Tauri 命令 `save_work`、`rename_song`、`export_song_midi`、`get_records_meta`、`save_records_meta`（§2.5），注册到 invoke handler。
   - `save_work` 复用现有 `register_midi_bytes(bytes, title, "work", Some("作品"))`；曲库列表里 work 曲的 source_type = "work"。确认 `delete_song` 允许删 work。
   - `rename_song` 只认 `work:` 前缀，trim 后 1–40 个字符（按 char 计）。
   - `export_song_midi` 用 rfd（照现有 `pick_file_cross_platform` 的写法）保存对话框，过滤 `.mid`；取消返回 `Ok(None)`；内置曲也能导出。
   - meta 守卫：`global` 每键取大；`achievements` 并集，同键 `unlocked_at` 取早；records.json 读失败时禁写规则照 `save_song_record`；原子写。
2. Rust 单测：守卫合并（取大、并集、取早、不丢已有 songs）、rename 校验（空、41 字、非 work 前缀）、save_work 生成 id 前缀与 source_type。
3. `backend.ts`：`saveWork(title, bytes)`、`renameSong`、`exportSongMidi`、`getRecordsMeta`、`saveRecordsMeta`；网页模式按 §2.5（localStorage `laptoppiano_works_v1`、id `work:web-<ts>`、`listSongs` 合并、`loadSong` 用 `takeToTimelineNotes`、导出 = Blob 下载、meta 存 `laptoppiano_records_v1`）。
   - `takeToTimelineNotes`/`takeToMidi` 由并行任务 F1 写在 `ui/src/utils/midiWrite.ts`；你这边按 §2.4 签名 import 即可，**不要自己建这个文件**（tsc 因缺文件报的错在报告里注明，Lead 合入 F1 后复验）。网页 saveWork 存 take：`saveWork` 网页分支额外接收可选第三参 `take?: RecordedTake`。

## 验收（报告里贴命令和结果）
- `cargo fmt --all --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `node --test ui/tests/*.test.ts`

不做对外动作（不 push、不发消息）。不 git commit（Lead 复跑后代提交）。完成后输出改了哪些文件、测试结果。

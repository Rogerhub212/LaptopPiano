# v0.4.0 结算页文案底稿（gemini-advisor 初稿 + Lead 取舍）

C2 按此实现，键名自定，进 ui/src/i18n/index.ts。C2 实现后文案再过一次顾问审。

## Lead 取舍
- 采纳全部文案；「慢速通过」中文保留原词，英文 Slow tempo。「最长连击」中文保留（App 已有连击概念），英文 Longest run。三色英文 Steady / Improved / Getting there。
- 交互采纳：① A 卡亮灯条每格可点 → 只练该段；② B 层建议句做成一键按钮（带建议的速度/段直接开练）；③ 全段已亮且本次慢速时，A 卡第二个按钮换成「原速再弹」。
- 交互不采纳：④ 慢速隐藏最高分差值（分数口径与速度无关，契约已定）；⑤ 记住 B 展开态（本段保持默认只出 A，简单）。
- 兜底句 3 条按 play_count 取模轮换，不用随机（测试可复现）。

---

以下是 LaptopPiano 结算页的中英两套文案与交互建议（全篇避开「错误/失败/失误」与街机播报腔，零感叹号，克制轻声）。

---

### 一、A 卡（主结算卡）

| 位置 | 中文 | English |
|---|---|---|
| 按钮：再弹一次 | 再弹一次 | Play again |
| 按钮：只练第 N 段 | 只练第 {N} 段 | Practice part {N} |
| 按钮：看细节 | 看细节 | Details |
| 按钮：收起 | 收起 | Hide |
| 小标：慢速通过 | 慢速完成（或保留：慢速通过） | Slow tempo |
| 分段亮灯条说明 | {total} 段亮了 {lit} 段 | {lit} of {total} parts lit |
| 小字：最高分提升 | 最高 {a} → {b} | Best {a} → {b} |
| 小字：最高分未变 | 最高 {b} | Best {b} |
| 小字：本段最高提升 | 本段最高 {a} → {b} | Part best {a} → {b} |
| 小字：本段最高未变 | 本段最高 {b} | Part best {b} |

---

### 二、里程碑一句话（每次只显示一条）

| 场景 | 中文 | English |
|---|---|---|
| 首次三星 | 第一次拿到三星，这首弹得很稳了。 | First three stars. That sounded steady. |
| 首次全段点亮 | 整首每一段都点亮了。 | Every part is lit now. |
| 首次拿到星 | 这首拿到第一颗星了。 | First star on this piece. |
| 第 N 段第一次点亮 | 第 {N} 段第一次点亮了。 | Part {N} lit up for the first time. |
| 最高分提高了 | 比上次高了一点，{from} → {to}。 | A bit higher than before, {from} → {to}. |
| 第一次连上 100 | 第一次顺顺当当连上 100 个音。 | First time flowing through 100 notes in a row. |
| 第一次弹完这首 | 第一次把这首完整弹下来了。 | First full run of this piece. |
| 温和兜底 1（轮换） | 又完整走了一遍，手感会慢慢熟起来的。 | Another full run. Your hands are getting used to it. |
| 温和兜底 2（轮换） | 安静弹完一遍，本身就是练习。 | Playing it through calmly is practice in itself. |
| 温和兜底 3（轮换） | 这一遍落下来了，歇会儿或者再来都行。 | That run is in. Take a breath, or play when ready. |

---

### 三、单练一段结束时的一句话

- **点亮了（2 选）**
  1. 第 {N} 段亮了，这段已经顺手了。 / Part {N} is lit. It’s sitting nicely under your fingers.
  2. 这段点亮了，可以接回整首试试。 / This part is lit. Ready to fold it back into the piece.
- **还没点亮（2 选）**
  1. 第 {N} 段再顺两遍，离点亮很近了。 / A couple more runs on part {N}, it’s getting close.
  2. 指法在慢慢熟，不急，放慢一点也能练。 / The fingering is settling in. Slowing down helps too.

---

### 四、B 细节（展开层）

**标题与提示**
- 星级 / Stars
- 最高分 / Best
- 最长连击（建议可柔和为「最长连续」） / Longest run（避开 Combo 和易联想到打卡的 Streak）
- 时间轴提示：点任意位置从那里开始练 / Click anywhere to start practicing from there
- 三色图例：弹得稳 `Steady` · 这次进步 `Improved` · 还没稳 `Getting there`

**建议句（各 2 选）**
1. **放慢到 80% 单练第 N 段**
   - 把速度调到 80%，单独顺顺第 {N} 段。 / Try part {N} on its own at 80% speed.
   - 第 {N} 段有点赶，80% 速度慢练两遍会轻松些。 / Part {N} feels a bit rushed—80% speed makes it easier to settle.
2. **单练第 N 段**
   - 可以先单独练练第 {N} 段。 / You could spend a minute on part {N} alone.
   - 第 {N} 段再拆出来过两遍，整首会顺很多。 / A few solo runs on part {N} will smooth out the whole piece.
3. **全段都亮了，试试原速**
   - 每一段都亮了，可以试试原速弹一遍。 / Every part is lit—try a run at full tempo.
   - 慢速已经很稳了，原速应该能接住。 / Steady at this pace. Full tempo is within reach.
4. **继续保持**
   - 整体已经很稳了，按自己的节奏弹就好。 / Already steady throughout. Just play at your own pace.
   - 这首已经很熟了，想多弹几遍或换一首都好。 / You’ve got this one comfortably. Stay with it or switch whenever.

---

### 五、Toast 提示

- **数据存不了**：这次记录暂时没存上，不影响继续练，下次弹完会再试。 / Couldn’t save this run just now. You can keep playing—we’ll try saving next time.
- **records 文件坏了已自动备份**：旧的练习记录文件读不出来了，已自动帮你备份好，现在从新文件继续记。 / Your old practice log couldn’t be read, so we backed it up and started a fresh one.

---

### 六、对 A/B 两层交互的建议（5 行）

1. **A 卡亮灯条直接可点**：点击任意分段格子直接进入该段单练，不必为了练某一段先展开 B 层找时间轴。
2. **B 层建议句做成一键动作**：点击「80% 单练第 N 段」或「试试原速」直接带对应倍速切入练习，不要让用户看完建议再去手动调速选段。
3. **A 卡按钮随状态切换重点**：全段点亮且本次为慢速时，把「只练第 N 段」位替换成「原速再弹」，少一步操作。
4. **慢速记录不和原速最高分硬对比**：慢速通过时 A 卡隐藏原速最高分差值，避免旧的原速高分盖住本次慢速练稳的成就感。
5. **同曲连练记住 B 层展开态**：默认只出 A 卡保持安静，但若玩家上一遍主动点了「看细节」，同一首曲子连续练完时保持展开，免得反复点开。
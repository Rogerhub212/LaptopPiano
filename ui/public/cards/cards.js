// 成就卡数据 + 卡面渲染（草案 v1，36 张：铜14 / 银11 / 金8 / 幻彩3）
window.CARDS = [
  // 铜：第一次就能拿到
  [1,'bronze','初响','弹完第一首曲子','note'],
  [2,'bronze','第一颗星','第一次拿到星','star'],
  [3,'bronze','自己的歌','导入第一首自己扒的曲子','quill'],
  [4,'bronze','一段全对','某一段第一次全对','bar'],
  [5,'bronze','再来一次','同一首弹第二遍','loop'],
  [6,'bronze','十连','连续弹对 10 个音','chain10'],
  [7,'bronze','三首','弹过 3 首不同的曲子','three'],
  [8,'bronze','夜曲','晚上十点后弹完一首','moon'],
  [9,'bronze','晨曲','早上八点前弹完一首','sun'],
  [10,'bronze','慢下来','用慢速练完一段','tempo'],
  [11,'bronze','新纪录','第一次刷新最高分','arrow'],
  [12,'bronze','第一首原创','录下第一首自己的曲子','seed'],
  [13,'bronze','拆开练','用「只练某段」练一次','split'],
  [14,'bronze','稳住节奏','一段节奏全部合拍','metro'],
  // 银：坚持一阵
  [15,'silver','满星','一首曲子拿满星','stars3'],
  [16,'silver','全段点亮','一首曲子每段都全对过','lamps'],
  [17,'silver','百连','连续弹对 100 个音','chain100'],
  [18,'silver','十首','弹过 10 首不同的曲子','ten'],
  [19,'silver','进步十分','一首曲子最高分提高 10 分','rise'],
  [20,'silver','五首自扒','导入 5 首自己扒的曲子','quills'],
  [21,'silver','二十遍','同一首弹满 20 遍','rings'],
  [22,'silver','一小时','累计弹满 1 小时','hour'],
  [23,'silver','三首满星','3 首曲子拿满星','stars3x'],
  [24,'silver','三连稳','同一首连续 3 遍两星以上','steps'],
  [25,'silver','三首原创','录下 3 首自己的曲子','sprout'],
  // 金：很难
  [26,'gold','零失误','整首一个错音都没有','zero'],
  [27,'gold','十首满星','10 首曲子拿满星','crown'],
  [28,'gold','三百连','连续弹对 300 个音','chain300'],
  [29,'gold','十首自扒','导入 10 首自己扒的曲子','book'],
  [30,'gold','十小时','累计弹满 10 小时','clock'],
  [31,'gold','十曲全亮','10 首曲子全段点亮','grid'],
  [32,'gold','十首原创','录下 10 首自己的曲子','tree'],
  [33,'gold','百遍','累计弹完 100 遍','hundred'],
  // 幻彩：里程碑
  [34,'prism','心曲','一首自扒曲子满星且零失误','heart'],
  [35,'prism','千连','连续弹对 1000 个音','infinity'],
  [36,'prism','全册','集齐前 35 张','seal'],
].map(([no,tier,name,how,motif])=>({no,tier,name,how,motif}));

const TIER = {
  bronze:{label:'铜', a:'#c08457', b:'#6e4426', ink:'#e9c9a8'},
  silver:{label:'银', a:'#d9dde3', b:'#7c838d', ink:'#eef1f4'},
  gold:  {label:'金', a:'#e6c472', b:'#8a6a24', ink:'#f6e3b0'},
  prism: {label:'幻彩', a:'#cfd8ff', b:'#8a7fb8', ink:'#f3f0ff'},
};

// 图案：统一 100×100 视窗，细线条，五线谱为底
function staff(){let s='';for(let i=0;i<5;i++)s+=`<line x1="6" x2="94" y1="${38+i*6}" y2="${38+i*6}" stroke-width=".5" opacity=".35"/>`;return s;}
const head=(x,y,f=1)=>`<ellipse cx="${x}" cy="${y}" rx="4.2" ry="3.1" transform="rotate(-20 ${x} ${y})" ${f?'fill="currentColor"':'fill="none"'}/>`;
const starP=(cx,cy,r)=>{let p=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.42:r;p.push((cx+rr*Math.cos(a)).toFixed(1)+','+(cy+rr*Math.sin(a)).toFixed(1));}return `<polygon points="${p.join(' ')}"/>`;};
const chain=n=>{let s='';const k=Math.min(n,14);for(let i=0;i<k;i++){const x=12+i*(76/(k-1||1));s+=head(x,62-Math.sin(i/1.6)*14,1);}return s+`<text x="50" y="92" text-anchor="middle" font-size="9" fill="currentColor" stroke="none" letter-spacing="2">${n}</text>`;};
const M = {
  note:()=>staff()+head(50,53)+`<line x1="54" y1="52" x2="54" y2="24"/>`,
  star:()=>staff()+starP(50,48,16),
  quill:()=>staff()+`<path d="M30 78 Q55 50 74 18 Q66 46 36 76Z" fill="none"/><line x1="30" y1="78" x2="24" y2="86"/>`,
  bar:()=>staff()+head(28,56)+head(42,50)+head(56,47)+head(70,44)+`<line x1="82" y1="38" x2="82" y2="62"/><line x1="16" y1="38" x2="16" y2="62"/>`,
  loop:()=>staff()+`<path d="M30 50a20 14 0 1 0 8-12" fill="none"/><path d="M36 32l3 6-6 2"/>`,
  chain10:()=>staff()+chain(10),
  three:()=>staff()+head(34,56)+head(50,50)+head(66,44)+`<line x1="38" y1="55" x2="38" y2="28"/><line x1="54" y1="49" x2="54" y2="22"/><line x1="70" y1="43" x2="70" y2="16"/><line x1="38" y1="28" x2="70" y2="16" stroke-width="2.4"/>`,
  moon:()=>staff()+`<path d="M58 22a18 18 0 1 0 12 30a14 14 0 1 1 -12-30z"/>`,
  sun:()=>staff()+`<circle cx="50" cy="52" r="10"/>`+[...Array(12)].map((_,i)=>{const a=i*Math.PI/6;return `<line x1="${50+15*Math.cos(a)}" y1="${52+15*Math.sin(a)}" x2="${50+20*Math.cos(a)}" y2="${52+20*Math.sin(a)}"/>`}).join(''),
  tempo:()=>staff()+`<path d="M38 80 L50 20 L62 80Z" fill="none"/><line x1="50" y1="70" x2="40" y2="34"/>`,
  arrow:()=>staff()+`<polyline points="18,70 40,58 56,62 82,26" fill="none"/><polyline points="72,26 82,26 82,36" fill="none"/>`,
  seed:()=>staff()+`<ellipse cx="50" cy="66" rx="7" ry="10" fill="none"/><path d="M50 56 Q50 40 62 32" fill="none"/>`,
  split:()=>staff()+`<line x1="36" y1="34" x2="36" y2="66"/><line x1="64" y1="34" x2="64" y2="66"/>`+head(50,50),
  metro:()=>staff()+[0,1,2,3].map(i=>`<line x1="${22+i*18}" y1="72" x2="${22+i*18}" y2="${i%2?62:56}" stroke-width="2"/>`).join(''),
  stars3:()=>staff()+starP(30,52,9)+starP(50,44,11)+starP(70,52,9),
  lamps:()=>staff()+[0,1,2,3,4].map(i=>`<rect x="${14+i*15}" y="70" width="11" height="5" rx="1"/>`).join('')+head(50,48),
  chain100:()=>staff()+chain(100),
  ten:()=>staff()+[...Array(10)].map((_,i)=>head(14+i*8,62-(i%3)*6)).join(''),
  rise:()=>staff()+[0,1,2,3,4].map(i=>`<rect x="${20+i*13}" y="${72-i*9}" width="8" height="${6+i*9}" fill="none"/>`).join(''),
  quills:()=>staff()+[0,1,2,3,4].map(i=>`<path d="M${26+i*10} 80 Q${36+i*10} 52 ${44+i*10} 22" fill="none"/>`).join(''),
  rings:()=>staff()+[6,11,16,21].map(r=>`<circle cx="50" cy="52" r="${r}" fill="none" opacity="${.4+r/40}"/>`).join(''),
  hour:()=>staff()+`<path d="M38 22h24M38 82h24M40 22 Q40 44 50 52 Q60 60 60 82M60 22 Q60 44 50 52 Q40 60 40 82" fill="none"/>`,
  stars3x:()=>staff()+starP(50,34,9)+starP(36,58,9)+starP(64,58,9),
  steps:()=>staff()+`<polyline points="20,74 36,74 36,60 52,60 52,46 68,46 68,32 84,32" fill="none"/>`,
  sprout:()=>staff()+`<line x1="50" y1="84" x2="50" y2="40"/><path d="M50 56 Q34 52 30 36 Q46 40 50 56Z M50 46 Q66 42 70 26 Q54 30 50 46Z" fill="none"/>`,
  zero:()=>staff()+`<ellipse cx="50" cy="52" rx="14" ry="20" fill="none" stroke-width="1.6"/>`,
  crown:()=>staff()+`<path d="M26 70 L30 34 L42 52 L50 28 L58 52 L70 34 L74 70Z" fill="none"/>`,
  chain300:()=>staff()+chain(300),
  book:()=>staff()+`<path d="M50 30 Q34 24 20 30 V76 Q34 70 50 76 Q66 70 80 76 V30 Q66 24 50 30Z M50 30V76" fill="none"/>`,
  clock:()=>staff()+`<circle cx="50" cy="52" r="22" fill="none"/><line x1="50" y1="52" x2="50" y2="36"/><line x1="50" y1="52" x2="62" y2="58"/>`,
  grid:()=>staff()+[...Array(10)].map((_,i)=>`<rect x="${18+(i%5)*13}" y="${38+Math.floor(i/5)*16}" width="10" height="10" rx="1"/>`).join(''),
  tree:()=>staff()+`<line x1="50" y1="86" x2="50" y2="30"/>`+[0,1,2].map(i=>`<path d="M50 ${44+i*12} L${32-i*4} ${34+i*12} M50 ${40+i*12} L${68+i*4} ${30+i*12}" fill="none"/>`).join('')+`<circle cx="50" cy="26" r="5" fill="none"/>`,
  hundred:()=>staff()+`<text x="50" y="62" text-anchor="middle" font-size="26" fill="none" stroke-width=".8" font-family="Georgia,serif">100</text>`,
  heart:()=>staff()+`<path d="M50 78 C20 58 22 30 40 30 C46 30 50 36 50 40 C50 36 54 30 60 30 C78 30 80 58 50 78Z" fill="none"/>`+head(50,52),
  infinity:()=>staff()+`<path d="M50 52 C40 36 18 36 18 52 C18 68 40 68 50 52 C60 36 82 36 82 52 C82 68 60 68 50 52Z" fill="none"/>`,
  seal:()=>`<circle cx="50" cy="50" r="34" fill="none"/><circle cx="50" cy="50" r="28" fill="none" opacity=".5"/>`+starP(50,50,14)+[...Array(36)].map((_,i)=>{const a=i*Math.PI/18;return `<circle cx="${(50+40*Math.cos(a)).toFixed(1)}" cy="${(50+40*Math.sin(a)).toFixed(1)}" r=".9" fill="currentColor"/>`}).join(''),
};

// ---------- v3：金属黑卡风（参考高端信用卡：哑光金属卡体、激光雕刻、浮雕徽记、细无衬线字） ----------
staff=()=>'';   // v3 不再用五线谱底纹
const EN={1:'FIRST NOTE',2:'FIRST STAR',3:'MY OWN SONG',4:'CLEAN BAR',5:'ONCE MORE',6:'TEN IN A ROW',7:'THREE SONGS',8:'NOCTURNE',9:'AUBADE',10:'SLOW DOWN',11:'NEW RECORD',12:'FIRST WORK',13:'TAKE IT APART',14:'IN TIME',
15:'FULL STARS',16:'ALL LIT',17:'HUNDRED RUN',18:'TEN SONGS',19:'PLUS TEN',20:'FIVE TRANSCRIBED',21:'TWENTY TIMES',22:'ONE HOUR',23:'THREE FULL',24:'STEADY THREE',25:'THREE WORKS',
26:'FLAWLESS',27:'TEN FULL',28:'THREE HUNDRED',29:'TEN TRANSCRIBED',30:'TEN HOURS',31:'TEN ALL LIT',32:'TEN WORKS',33:'HUNDRED PLAYS',34:'HEART SONG',35:'THOUSAND RUN',36:'COMPLETE'};
const TIER_EN={bronze:'BRONZE',silver:'SILVER',gold:'GOLD',prism:'PRISM'};
const f1=n=>+n.toFixed(2);
const star=(r,k=.42)=>{let p=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*k:r;p.push(f1(100+rr*Math.cos(a))+','+f1(100+rr*Math.sin(a)));}return p.join(' ');};
const HEART=s=>`<path transform="translate(100 100) scale(${s}) translate(-100 -100)" d="M100 168 C52 136 30 104 30 76 C30 52 48 36 70 36 C84 36 95 44 100 56 C105 44 116 36 130 36 C152 36 170 52 170 76 C170 104 148 136 100 168Z"/>`;
// 徽记：200×200，几何、单一母题、线宽有层次，按"雕刻"来画
const E={
  note:()=>`<g fill="none">${[[30,2.4],[46,1.7],[62,1.2],[78,.8],[94,.5]].map(([r,w])=>`<ellipse cx="100" cy="100" rx="${r}" ry="${f1(r*.74)}" transform="rotate(-20 100 100)" stroke-width="${w}"/>`).join('')}</g><ellipse cx="100" cy="100" rx="15" ry="11" transform="rotate(-20 100 100)" stroke="none"/>`,
  stars3:()=>`<g fill="none"><polygon points="${star(84)}" stroke-width=".7"/><polygon points="${star(64)}" stroke-width="1.4"/></g><polygon points="${star(42)}" stroke="none"/>`,
  zero:()=>`<circle cx="100" cy="100" r="58" fill="none" stroke-width="11"/><circle cx="100" cy="100" r="44" fill="none" stroke-width=".6"/>`+[...Array(60)].map((_,i)=>{const a=i*Math.PI/30,l=i%5?6:13,r=72;return `<line x1="${f1(100+r*Math.cos(a))}" y1="${f1(100+r*Math.sin(a))}" x2="${f1(100+(r+l)*Math.cos(a))}" y2="${f1(100+(r+l)*Math.sin(a))}" stroke-width="${i%5?.7:1.6}"/>`}).join(''),
  heart:()=>`<g fill="none">${HEART(1).replace('<path','<path stroke-width="3.2"')}${HEART(.74).replace('<path','<path stroke-width="1.1"')}</g>${HEART(.52).replace('<path','<path stroke="none"')}`,
};
const C=(r,w,x=100,y=100)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke-width="${w}"/>`;
const D=(x,y,r)=>`<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" stroke="none"/>`;
const L=(x1,y1,x2,y2,w)=>`<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke-width="${w}"/>`;
const ring=(n,r,fn)=>[...Array(n)].map((_,i)=>{const a=-Math.PI/2+i*2*Math.PI/n;return fn(100+r*Math.cos(a),100+r*Math.sin(a),i,a);}).join('');
const NIB=(t='')=>`<path transform="${t}" fill-rule="evenodd" stroke="none" d="M100 34 L134 104 Q120 138 100 166 Q80 138 66 104Z M100 96 a7 7 0 1 0 .01 0Z M98.6 40 h2.8 v52 h-2.8Z"/>`;
const STARP=(r,cx=100,cy=100)=>`<polygon stroke="none" points="${star(r).split(' ').map(p=>{const[x,y]=p.split(',');return f1(+x-100+cx)+','+f1(+y-100+cy)}).join(' ')}"/>`;
Object.assign(E,{
  star:()=>C(80,.6)+C(70,1.4)+STARP(46),
  quill:()=>C(84,.6)+NIB(),
  bar:()=>[64,82,100,118,136].map(y=>L(28,y,172,y,.7)).join('')+`<rect x="78" y="58" width="44" height="84" rx="3" stroke="none"/>`+L(40,58,40,142,2.4)+L(160,58,160,142,2.4),
  loop:()=>`<path d="M100 36 A64 64 0 1 1 46 66" fill="none" stroke-width="7"/><polygon stroke="none" points="34,46 64,58 40,82"/>`+C(46,.6),
  chain10:()=>C(70,.5)+ring(10,70,(x,y)=>D(x,y,8))+C(42,1.6),
  three:()=>[[100,72],[74,118],[126,118]].map(([x,y])=>C(34,2.6,x,y)).join('')+D(100,103,9),
  moon:()=>`<path fill-rule="evenodd" stroke="none" d="M100 34 a66 66 0 1 0 .01 0Z M128 26 a64 64 0 1 0 .01 0Z"/>`+D(150,58,4)+D(166,90,2.5)+D(140,96,2),
  sun:()=>D(100,100,30)+C(44,.8)+ring(16,0,(x,y,i,a)=>L(100+56*Math.cos(a),100+56*Math.sin(a),100+(i%2?72:86)*Math.cos(a),100+(i%2?72:86)*Math.sin(a),i%2?1:3)),
  tempo:()=>[0,1,2,3,4,5,6].map(i=>{const x=30+[0,12,27,45,67,94,140][i];return L(x,50,x,150,4.5-i*.55)}).join('')+D(170,100,7),
  arrow:()=>[0,1,2].map(i=>`<path stroke="none" d="M100 ${40+i*34} L150 ${90+i*34} L134 ${90+i*34} L100 ${56+i*34} L66 ${90+i*34} L50 ${90+i*34}Z" opacity="${1-i*.3}"/>`).join(''),
  seed:()=>`<path stroke="none" d="M100 44 C132 72 136 116 100 142 C64 116 68 72 100 44Z"/>`+`<path d="M44 160 Q100 140 156 160" fill="none" stroke-width="1.4"/>`+L(100,142,100,158,2),
  split:()=>`<path stroke="none" d="M94 36 A64 64 0 0 0 94 164Z"/><path d="M106 36 A64 64 0 0 1 106 164Z" fill="none" stroke-width="2.4"/>`+C(80,.5),
  metro:()=>`<path d="M78 40 L122 40 L148 164 L52 164Z" fill="none" stroke-width="2.6"/>`+L(56,150,144,150,1)+`<line x1="100" y1="146" x2="128" y2="58" stroke-width="6"/>`+D(120,84,9),
  lamps:()=>L(20,100,180,100,.6)+[36,68,100,132,164].map(x=>D(x,100,9)+C(15,.8,x,100)).join(''),
  chain100:()=>ring(10,30,(x,y)=>D(x,y,4))+ring(30,54,(x,y)=>D(x,y,2.6))+ring(60,78,(x,y)=>D(x,y,1.6)),
  ten:()=>ring(10,0,(x,y,i,a)=>L(100+38*Math.cos(a),100+38*Math.sin(a),100+76*Math.cos(a),100+76*Math.sin(a),9))+C(24,1.2),
  rise:()=>L(30,160,170,160,.8)+L(30,40,30,160,.8)+`<polyline points="34,150 70,128 100,132 132,86 162,52" fill="none" stroke-width="4"/>`+D(162,52,9),
  quills:()=>[-26,0,26].map(r=>NIB(`rotate(${r} 100 166) translate(100 166) scale(.72) translate(-100 -166)`)).join(''),
  rings:()=>[...Array(20)].map((_,i)=>C(8+i*4,i%5==4?1.6:.45)).join(''),
  hour:()=>`<path stroke="none" d="M58 34 H142 V42 L106 96 V104 L142 158 V166 H58 V158 L94 104 V96 L58 42Z"/>`+L(50,30,150,30,1)+L(50,170,150,170,1),
  stars3x:()=>STARP(28,56,110)+STARP(36,100,92)+STARP(28,144,110)+C(84,.5),
  steps:()=>[0,1,2].map(i=>`<rect x="${34+i*44}" y="${124-i*36}" width="40" height="${40+i*36}" rx="2" stroke="none"/>`).join('')+L(26,168,174,168,.8),
  sprout:()=>L(100,168,100,82,4)+`<path stroke="none" d="M100 96 C78 98 52 84 46 56 C76 56 96 70 100 96Z"/><path stroke="none" d="M100 82 C110 60 132 46 160 48 C156 76 130 88 100 82Z"/>`+L(60,168,140,168,1),
  crown:()=>`<path stroke="none" d="M40 140 L32 64 L72 100 L100 48 L128 100 L168 64 L160 140Z"/>`+L(40,156,160,156,4)+D(32,58,6)+D(100,40,7)+D(168,58,6),
  chain300:()=>C(36,7,100,74)+C(36,7,76,118)+C(36,7,124,118),
  book:()=>`<path d="M100 60 C80 46 52 46 30 52 V150 C52 144 80 144 100 158Z" stroke="none"/><path d="M100 60 C120 46 148 46 170 52 V150 C148 144 120 144 100 158" fill="none" stroke-width="2.6"/>`+[78,96,114].map(y=>L(118,y,156,y-4,1)).join(''),
  clock:()=>C(70,8)+ring(12,0,(x,y,i,a)=>L(100+50*Math.cos(a),100+50*Math.sin(a),100+(i%3?56:60)*Math.cos(a),100+(i%3?56:60)*Math.sin(a),i%3?1.2:3))+L(100,100,100,56,5)+L(100,100,132,112,3.5)+D(100,100,7),
  grid:()=>[...Array(10)].map((_,i)=>`<rect x="${27+(i%5)*30}" y="${i<5?64:104}" width="24" height="32" rx="2" stroke="none"/>`).join('')+L(24,150,176,150,.8)+L(24,50,176,50,.8),
  tree:()=>L(100,170,100,110,7)+D(100,82,46)+C(60,.8,100,82)+L(56,170,144,170,1.2),
  hundred:()=>`<rect x="30" y="58" width="14" height="84" rx="2" stroke="none"/>`+C(27,8,92,100)+C(27,8,152,100),
  infinity:()=>`<path d="M100 100 C76 64 30 64 30 100 C30 136 76 136 100 100 C124 64 170 64 170 100 C170 136 124 136 100 100Z" fill="none" stroke-width="10"/>`+`<path d="M100 100 C80 76 48 76 48 100 C48 124 80 124 100 100 C120 76 152 76 152 100 C152 124 120 124 100 100Z" fill="none" stroke-width=".7"/>`,
  seal:()=>ring(35,82,(x,y)=>D(x,y,2.4))+C(66,1)+C(58,4)+STARP(34),
});

const emblem=m=>E[m]?E[m]():`<g transform="scale(2)" stroke-width="2.2">${M[m]()}</g>`;
// 芯片：用琴键做触点，向银行卡致意
const chip=id=>`<g transform="translate(44 118)"><rect width="66" height="50" rx="8" fill="url(#chip${id})" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>
  <g stroke="rgba(0,0,0,.38)" stroke-width=".8">${[11,22,33,44,55].map(x=>`<line x1="${x}" y1="1" x2="${x}" y2="49"/>`).join('')}</g>
  <g fill="rgba(0,0,0,.42)">${[7.5,18.5,40.5,51.5].map(x=>`<rect x="${x}" y="0" width="7" height="28" rx="1"/>`).join('')}</g></g>`;
let _uid=0;
// 卡片厚度：前后之间叠几层薄片，倾斜时侧边露出来
const SLICES=Array.from({length:9},(_,i)=>`<div class="sl" style="--k:${(i-4)/4}"></div>`).join('');
// v4 古典雕刻图案（钞票凹版风）：有图的卡用雕刻图，没图的仍用旧几何徽记
const ENGR=Object.fromEntries(Array.from({length:36},(_,i)=>[i+1,`emb/${String(i+1).padStart(2,'0')}-m.png`]));
window.ENGR=ENGR;
// 幻彩：彩色透光彩窗，不用单色雕刻
const GLASS={34:'emb/p34.jpg',35:'emb/p35.jpg',36:'emb/p36.jpg'};
function faceSVG(c,id){
  const t=TIER[c.tier];
  if(c.tier==='prism')return prismFace(c);
  return `<svg class="art" viewBox="0 0 500 700">
  <defs>
    <linearGradient id="chip${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.ink}"/><stop offset=".45" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient>
    <filter id="emb${id}" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="1.4" result="h"/>
      <feSpecularLighting in="h" surfaceScale="3.2" specularConstant=".7" specularExponent="30" lighting-color="${t.a}" result="s"><fePointLight class="lp" x="120" y="60" z="220"/></feSpecularLighting>
      <feComposite in="s" in2="SourceAlpha" operator="in" result="sp"/>
      <feOffset in="SourceAlpha" dx="0" dy="1.2" result="o"/><feComposite in="SourceAlpha" in2="o" operator="out" result="edge"/>
      <feFlood flood-color="#000" flood-opacity=".85"/><feComposite in2="edge" operator="in" result="sh"/>
      <feOffset in="SourceAlpha" dx="0" dy="-1" result="o2"/><feComposite in="SourceAlpha" in2="o2" operator="out" result="edge2"/><feFlood flood-color="#fff" flood-opacity=".10"/><feComposite in2="edge2" operator="in" result="hl"/>
      <feMerge><feMergeNode in="sh"/><feMergeNode in="hl"/><feMergeNode in="SourceGraphic"/><feMergeNode in="sp"/></feMerge>
    </filter>
  </defs>
  <text x="44" y="78" class="wm">LAPTOP PIANO</text>
  <text x="456" y="78" class="wm" text-anchor="end">${TIER_EN[c.tier]}</text>
  ${chip(id)}
  ${ENGR[c.no]?'':`<g transform="translate(110 186) scale(1.4)" class="emb" filter="url(#emb${id})" style="fill:var(--m1);stroke:var(--m1)" stroke-linecap="round" stroke-linejoin="round">${emblem(c.motif)}</g>`}
  <text x="44" y="566" class="nm">${c.name}</text>
  <text x="44" y="600" class="en">${EN[c.no]||''}</text>
  <text x="44" y="648" class="hw">${c.how}</text>
  <text x="456" y="648" class="no" text-anchor="end">${String(c.no).padStart(3,'0')} / 036</text>
  </svg>`;
}
function backSVG(c,id){
  if(c.tier==='prism')return prismBack(c);
  return `<svg class="art" viewBox="0 0 500 700">
  <rect x="0" y="70" width="500" height="92" fill="#050506"/>
  <rect x="44" y="200" width="300" height="46" rx="3" fill="rgba(255,255,255,.06)"/>
  <text x="56" y="229" class="hw" style="opacity:.5">LAPTOP PIANO · COLLECTION</text>
  <text x="44" y="610" class="wm">LAPTOP PIANO</text>
  <text x="44" y="640" class="hw" style="opacity:.4">每张卡都是你弹出来的。</text>
  <text x="456" y="640" class="no" text-anchor="end">${String(c.no).padStart(3,'0')} / 036</text>
  </svg>`;
}
// 幻彩：正面只留图和稀有度；背面是写给这位玩家的收藏证书
const NO=n=>String(n).padStart(3,'0');
function prismFace(c){
  return `<svg class="art" viewBox="0 0 500 700">
  <text x="250" y="646" class="pr-mark" text-anchor="middle">✦  P R I S M  ✦</text>
  <text x="250" y="672" class="pr-no" text-anchor="middle">No.${NO(c.no)}</text></svg>`;
}
// 玩家的解锁记录：真实游戏里由存档传进来（c.rec），这里没有就用演示数据
function prismBack(c){
  const r=c.rec||{player:window.PLAYER||'演奏者',date:'2026.12.21  21:48',song:'月光 · 第一乐章',score:'S  ·  100%',seq:[60,64,67,72,71,67,64,62,65,69,72,74,72,69,65,64]};
  const lo=Math.min(...r.seq),hi=Math.max(...r.seq);
  const bars=r.seq.map((n,i)=>`<rect x="${60+i*24}" y="${430-(n-lo)/(hi-lo||1)*60}" width="16" height="5" rx="2.5" class="pr-note"/>`).join('');
  return `<svg class="art" viewBox="0 0 500 700">
  <text x="250" y="92" class="pr-mark" text-anchor="middle">✦  P R I S M  ✦</text>
  <text x="250" y="190" class="pr-nm" text-anchor="middle">${c.name}</text>
  <text x="250" y="222" class="pr-en" text-anchor="middle">${(EN[c.no]||'').toUpperCase()}</text>
  <text x="250" y="262" class="pr-how" text-anchor="middle">${c.how}</text>
  <line x1="150" y1="300" x2="350" y2="300" class="pr-rule"/>
  <text x="250" y="340" class="pr-lab" text-anchor="middle">这一刻，你弹的是</text>
  ${bars}
  <text x="250" y="470" class="pr-song" text-anchor="middle">${r.song}</text>
  <text x="250" y="498" class="pr-lab" text-anchor="middle">${r.score}</text>
  <text x="250" y="580" class="pr-lab" text-anchor="middle">授予</text>
  <text x="250" y="614" class="pr-player" text-anchor="middle">${r.player}</text>
  <text x="250" y="660" class="pr-no" text-anchor="middle">${r.date}   ·   No.${NO(c.no)} / 036</text></svg>`;
}
window.renderCard = function(c){
  const t=TIER[c.tier],id=++_uid;
  const L=`<div class="brush"></div><div class="sheen"></div><div class="glare"></div><div class="holo"></div><div class="edge"></div>`;
  return `<div class="card tier-${c.tier}" data-no="${c.no}" style="--a:${t.a};--b:${t.b};--ink:${t.ink}"><div class="inner"><div class="flipper">${SLICES}
    <div class="face">${faceSVG(c,id)}${GLASS[c.no]?`<div class="glass" style="--img:url(${GLASS[c.no]})"><i></i><s></s><b></b></div>`:ENGR[c.no]?`<div class="engr" style="--img:url(${ENGR[c.no]})"><i></i><b></b></div>`:''}${L}<div class="sweep"></div></div>
    <div class="back">${backSVG(c,id)}${L}</div>
  </div></div></div>`;
};

// ---------- 交互 ----------
// 悬停：轻微倾斜，光源跟着鼠标（浮雕高光、光带、边缘高光一起动）
// 拖动：按住往任意方向拖，卡片跟手自由旋转；松手带惯性回到最近的正面/背面（始终正立）
// 单击：翻面
const reduceMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
window.attachTilt=function(el,max=8,opt={}){
  const fl=el.querySelector('.flipper'),lps=el.querySelectorAll('.lp');
  let rx=0,ry=0,down=null,vx=0,vy=0,lt=0,lxp=0,lyp=0;
  const apply=anim=>{el.classList.toggle('dragging',!anim);fl.style.transform=`rotateX(${rx}deg) rotateY(${ry}deg)`;};
  const light=(x,y)=>{el.style.setProperty('--mx',(x*100).toFixed(1)+'%');el.style.setProperty('--my',(y*100).toFixed(1)+'%');
    el.style.setProperty('--lx',(x-.5).toFixed(3));el.style.setProperty('--ly',(y-.5).toFixed(3));
    lps.forEach(p=>{p.setAttribute('x',(x*500).toFixed(0));p.setAttribute('y',(y*700-120).toFixed(0));});};
  const pos=e=>{const r=el.getBoundingClientRect();return[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  el.addEventListener('pointermove',e=>{const[x,y]=pos(e);el.classList.add('lit');
    if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>4)down.moved=true;
      if(down.moved){const now=performance.now(),dt=Math.max(1,now-lt);vx=(e.clientX-lxp)/dt;vy=(e.clientY-lyp)/dt;lt=now;lxp=e.clientX;lyp=e.clientY;
        ry=down.ry+dx*.6;rx=down.rx-dy*.6;apply(false);
        // 拖动时光照跟着转角走，看起来是卡在动而不是灯在动
        light(.5-Math.sin(ry*Math.PI/180)*.5,.5+Math.sin(rx*Math.PI/180)*.5);}
      return;}
    light(x,y);if(reduceMotion())return;
    el.style.setProperty('--ry',((x-.5)*2*max).toFixed(2)+'deg');el.style.setProperty('--rx',((.5-y)*2*max).toFixed(2)+'deg');});
  el.addEventListener('pointerdown',e=>{if(opt.onClick)return;down={x:e.clientX,y:e.clientY,rx,ry,moved:false};lt=performance.now();lxp=e.clientX;lyp=e.clientY;vx=vy=0;
    el.style.setProperty('--rx','0deg');el.style.setProperty('--ry','0deg');el.setPointerCapture(e.pointerId);});
  const up=()=>{if(!down)return;
    if(!down.moved){ry=Math.round(ry/180)*180+180;}
    else{ry=Math.round((ry+vx*180)/180)*180;rx=Math.round((rx-vy*180)/360)*360;}
    down=null;el.style.setProperty('--ft',reduceMotion()?'0s':'1s');apply(true);};
  if(opt.onClick)el.addEventListener('click',opt.onClick);
  el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
  el.addEventListener('pointerleave',()=>{if(down)return;el.classList.remove('lit');el.style.setProperty('--rx','0deg');el.style.setProperty('--ry','0deg');light(.3,.15);});
  el._set=(x,y,anim)=>{rx=x;ry=y;apply(anim);};light(.3,.15);
};
// 解锁演示：从背面慢慢翻到正面（约 1.2s），翻完柔光扫过一次
window.flipCard=function(el){
  el.classList.remove('swept','fading');
  if(reduceMotion()){el._set(0,0,true);void el.offsetWidth;el.classList.add('fading');return;}
  el.style.setProperty('--ft','0s');el._set(0,-180,true);void el.offsetWidth;
  el.style.setProperty('--ft','1.2s');el.style.setProperty('--fe','cubic-bezier(.45,.05,.2,1)');el._set(0,0,true);
  setTimeout(()=>{el.style.removeProperty('--fe');el.classList.add('swept');},1200);
};

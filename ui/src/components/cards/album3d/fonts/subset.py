"""封底字体子集：只留感谢文字用到的字。文字改了就重跑一次。
用法：pip install fonttools brotli，然后 python subset.py <放原始字体的目录>
原始字体（可变字重）从 https://github.com/google/fonts 的 ofl/ 下载，存成下面三个文件名：
  noto.ttf  notoserifsc/NotoSerifSC[wght].ttf
  cg.ttf    cormorantgaramond/CormorantGaramond[wght].ttf
  cgi.ttf   cormorantgaramond/CormorantGaramond-Italic[wght].ttf"""
import re, sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

here, src = Path(__file__).parent, Path(sys.argv[1])
block = re.search(r"THANKS\b[^=]*= \{(.*?)\n\};", (here.parent / 'strings.ts').read_text('utf-8'), re.S)[1]
zh, en = (re.findall(r"'([^']*)'", re.search(k + r": \[(.*)\]", block)[1]) for k in ('zh', 'en'))
han = lambda s: ''.join(c for c in s if ord(c) > 0x2000)
latin = lambda s: ''.join(c for c in s if ord(c) < 0x2000)
JOBS = [  # 输出名, 原始字体, 字重, 用到的字
    ('noto-serif-sc-200', 'noto', 200, re.sub('[，。]', '', han(zh[0]))),
    ('noto-serif-sc-300', 'noto', 300, han(''.join(zh))),   # 标点统一用 300，和设计图一样
    ('cormorant-300', 'cg', 300, latin(''.join(zh))),
    ('cormorant-300i', 'cgi', 300, en[0]),
    ('cormorant-400i', 'cgi', 400, en[1] + en[2]),
]
for name, file, wght, text in JOBS:
    f = TTFont(src / (file + '.ttf'))
    o = subset.Options(); o.hinting = False
    s = subset.Subsetter(o); s.populate(text=text); s.subset(f)
    f = instancer.instantiateVariableFont(f, {'wght': wght})
    missing = {c for c in text if ord(c) not in f.getBestCmap()}
    assert not missing, (name, missing)
    f.flavor = 'woff2'; out = here / (name + '.woff2'); f.save(out)
    print(out.name, out.stat().st_size, len(set(text)))

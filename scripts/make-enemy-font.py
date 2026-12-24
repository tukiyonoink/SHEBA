"""敵の名前と HP に使う Web フォントを、源暎ラテミン v2 から作る。

使い方: python3 -I scripts/make-enemy-font.py <GenEiLateMin_v2.ttc>   （要 fonttools, brotli）
配布元: https://okoneya.jp/font/genei-latin.html （SIL OFL 1.1）
形式を変えた改変版には予約名「源暎」「GenEi」を使えないので、"SHEBA Enemy" と名付ける。
ラテン文字・仮名（HP と仮名の名前はこれだけで足りる）と、それ以外（漢字）の 2 つに分ける。
"""
import sys

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTCollection

BASE = [*range(0x20, 0x250), *range(0x2000, 0x2700), *range(0x3000, 0x3100), *range(0xFF00, 0xFFF0)]
OUT = 'src/assets/fonts/'

for part in ('base', 'kanji'):
    font = TTCollection(sys.argv[1]).fonts[0]
    cmap = font.getBestCmap()
    keep = [c for c in cmap if (c in set(BASE)) == (part == 'base')]
    options = Options(name_IDs=['*'], name_languages=['*'], layout_features=['*'], notdef_outline=True)
    sub = Subsetter(options)
    sub.populate(unicodes=keep)
    sub.subset(font)
    for record in font['name'].names:
        new = {1: 'SHEBA Enemy', 3: 'SHEBA Enemy', 4: 'SHEBA Enemy', 6: 'SHEBAEnemy', 16: 'SHEBA Enemy'}.get(record.nameID)
        if new:
            record.string = new
    font.flavor = 'woff2'
    font.save(f'{OUT}enemy-{part}.woff2')
    print(part, len(keep))

"""從 Exiled Exchange 2（MIT）的中英資料產生外掛內建的對照表。

用法: python tools/build_data.py <Exiled-Exchange-2 repo 路徑> [git ref，預設 origin/dev]
產生:
  data/ee_lines.json  詞綴整句 [[英文樣板, 中文樣板], ...]（含 reduced / less 這類反向寫法）
  data/ee_items.json  物品名稱 {英文: 中文}（底材、傳奇、寶石、通貨）
  data/props.json     物品屬性名稱 {英文: 中文}（品質、物理傷害、需求…）
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
repo = sys.argv[1]
ref = sys.argv[2] if len(sys.argv) > 2 else 'origin/dev'


def show(path):
    out = subprocess.run(['git', '-C', repo, 'show', f'{ref}:{path}'], capture_output=True, check=True)
    return out.stdout.decode('utf-8')


def ndjson(lang, name):
    return [json.loads(l) for l in show(f'renderer/public/data/{lang}/{name}').splitlines() if l.strip()]


# 詞綴
en = {o['ref']: o for o in ndjson('en', 'stats.ndjson') if 'ref' in o}
zh = {o['ref']: o for o in ndjson('cmn-Hant', 'stats.ndjson') if 'ref' in o}
lines, seen = [], set()
for r, e in en.items():
    z = zh.get(r)
    if not z:
        continue
    em, zm = e.get('matchers', []), z.get('matchers', [])
    if len(em) != len(zm):
        continue
    for a, b in zip(em, zm):
        s, t = a.get('string'), b.get('string')
        if not s or not t or s == t or s in seen:
            continue
        if s.count('#') != t.count('#'):
            continue
        seen.add(s)
        lines.append([s.strip(), t.strip()])

# 物品
items = {}
for o in ndjson('cmn-Hant', 'items.ndjson'):
    if o.get('name') and o.get('refName') and o['name'] != o['refName']:
        items.setdefault(o['refName'], o['name'])
        # 寶石／傳奇可能有 unique.base 之類的底材欄位，名字本身已足夠


# 屬性名稱：client_strings 是 JS 物件，只取「KEY: '字串'」這種單純字串
def client_strings(lang):
    out = {}
    for line in show(f'renderer/public/data/{lang}/client_strings.js').splitlines():
        line = line.strip()
        if ':' not in line or not line.endswith("',"):
            continue
        k, _, v = line.partition(':')
        v = v.strip()
        if not v.startswith("'"):
            continue
        out[k.strip()] = v[1:-2]
    return out


ce, cz = client_strings('en'), client_strings('cmn-Hant')
props = {}
for k, v in ce.items():
    w = cz.get(k)
    if not w:
        continue
    a, b = v.strip().rstrip(':').strip(), w.strip().rstrip(':').rstrip('：').strip()
    if a and b and a != b and len(a) < 40:
        props.setdefault(a, b)
# 交易網站結果裡常見、client_strings 沒有的
props.update({
    'Str': '力量', 'Dex': '敏捷', 'Int': '智慧', 'Strength': '力量', 'Dexterity': '敏捷',
    'Intelligence': '智慧', 'Level': '等級', 'Requires': '需求', 'Quality': '品質',
    'Item Level': '物品等級', 'Stack Size': '堆疊數量', 'Spirit': '精魂',
    'Runic Ward': '符文保護', 'Reload Time': '重新載入時間', 'Waystone Tier': '換界石階級',
})
for bad in ('Normal', 'Corpse Level'):  # EE2 這兩條是剪貼簿用的怪翻譯
    props.pop(bad, None)

os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
for name, obj in (('ee_lines.json', lines), ('ee_items.json', items), ('props.json', props)):
    with open(os.path.join(ROOT, 'data', name), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
print('lines', len(lines), 'items', len(items), 'props', len(props))

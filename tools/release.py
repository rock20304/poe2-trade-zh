"""出新版：寫 files.json（外掛自動更新看這個）＋打包給新朋友安裝的壓縮檔。

用法：python tools/release.py "這版改了什麼（一句話）"
之後 git commit、git push，大家的外掛就會看到新版。
"""
import json, os, sys, zipfile
sys.stdout.reconfigure(encoding='utf-8')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {'.git', 'tools', '__pycache__'}
SKIP_FILES = {'.gitignore', '.gitattributes', 'files.json', '_update_check.txt'}


def shipped():
    out = []
    for d, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS)
        for f in sorted(files):
            if f in SKIP_FILES or f.endswith('.zip'):
                continue
            p = os.path.join(d, f)
            out.append(os.path.relpath(p, ROOT).replace(os.sep, '/'))
    return out


def main():
    notes = sys.argv[1] if len(sys.argv) > 1 else ''
    with open(os.path.join(ROOT, 'manifest.json'), encoding='utf-8') as f:
        version = json.load(f)['version']
    files = shipped()
    for p in files:
        if p.endswith('.js'):
            sys.exit(f'{p}：請改成 .mjs，.js 會被 Chrome 當成危險檔案擋下來，自動更新會失敗')
    lst = {'version': version, 'notes': notes,
           'files': [{'path': p, 'size': os.path.getsize(os.path.join(ROOT, p))} for p in files]}
    with open(os.path.join(ROOT, 'files.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(lst, f, ensure_ascii=False, indent=1)
    z = os.path.join(os.path.dirname(ROOT), f'poe2-trade-zh-v{version}.zip')
    with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as zf:
        for p in files:
            zf.write(os.path.join(ROOT, p), 'poe2-trade-zh/' + p)
    print(f'v{version}：{len(files)} 個檔案 → files.json、{z}')


main()

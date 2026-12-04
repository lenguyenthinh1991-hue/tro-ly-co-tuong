#!/usr/bin/env python3
"""Ghép brain_core.js + brain_screens.js vào ui.html → fm/src/main/assets/index.html"""
import os
d = os.path.dirname(os.path.abspath(__file__))
brain = ''.join(open(os.path.join(d, f), encoding='utf-8').read() + '\n' for f in ('brain_core.js', 'brain_screens.js', 'brain_plan.js'))
ui = open(os.path.join(d, 'ui.html'), encoding='utf-8').read()
assert '/*BRAIN*/' in ui
out = os.path.join(d, '..', 'src', 'main', 'assets', 'index.html')
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'w', encoding='utf-8').write(ui.replace('/*BRAIN*/', brain))
print('wrote', os.path.normpath(out), os.path.getsize(out))

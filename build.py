#!/usr/bin/env python3
"""Builds index.html: inlines src/codec.js into src/page.html so the app is one self-contained file."""
from pathlib import Path
root = Path(__file__).parent
codec = (root / 'src/codec.js').read_text().replace("if (typeof module !== 'undefined') module.exports = Tape;\n", '')
(root / 'index.html').write_text((root / 'src/page.html').read_text().replace('/*CODEC*/', codec))
print('wrote index.html')

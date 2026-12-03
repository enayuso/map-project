#!/usr/bin/env python3
"""Regenerate the mobile icon font and license from unpacked lucide-static 1.86.0.

Install fonttools, then pass the package directory from the lucide-static npm archive.
The icon names in mobile/src/ui/iconCodepoints.ts are the subset manifest.
"""

import argparse
import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path, help='unpacked lucide-static package directory')
    package = parser.parse_args().package
    mobile = Path(__file__).resolve().parents[1] / 'mobile'
    package_data = json.loads((package / 'package.json').read_text())
    if (package_data['name'], package_data['version']) != ('lucide-static', '1.86.0'):
        parser.error('expected lucide-static 1.86.0')

    manifest = mobile / 'src/ui/iconCodepoints.ts'
    existing = re.findall(r"^  '([a-z0-9-]+)': (0x[0-9a-f]+),$", manifest.read_text(), re.MULTILINE)
    codepoints = json.loads((package / 'font/codepoints.json').read_text())
    wanted = {name: codepoints[name] for name, _ in existing}
    if not wanted or any(int(value, 16) != wanted[name] for name, value in existing):
        parser.error('icon manifest must use the codepoints in lucide-static 1.86.0')

    font = TTFont(package / 'font/lucide.ttf', recalcTimestamp=False)
    # The app uses individual private-use characters, so it needs no ligatures.
    options = subset.Options()
    options.drop_tables += ['GSUB', 'GPOS']
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=wanted.values())
    subsetter.subset(font)
    # Lucide's outlines already have an inset, but the source font sets the
    # left side bearings to zero. Preserve the inset when rendering the icons.
    glyphs = font['glyf']
    for glyph_name in font.getBestCmap().values():
        glyph = glyphs[glyph_name]
        glyph.recalcBounds(glyphs)
        advance, _ = font['hmtx'][glyph_name]
        font['hmtx'][glyph_name] = (advance, glyph.xMin)

    for record in font['name'].names:
        if record.nameID in (1, 4, 6):
            record.string = 'BelizeMapIcons'.encode(record.getEncoding())

    destination = mobile / 'assets/fonts'
    font.save(destination / 'BelizeMapIcons.ttf')
    (destination / 'Lucide-LICENSE.txt').write_bytes((package / 'LICENSE').read_bytes())


if __name__ == '__main__':
    main()

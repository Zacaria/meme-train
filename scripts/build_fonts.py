"""Subset the visual fonts and write their glyph widths.

Usage: uv run --with fonttools python -I scripts/build_fonts.py <inter-dir> <jetbrains-dir>

Sources: Inter 4.1 (https://github.com/rsms/inter/releases, extras/ttf) and
JetBrains Mono 2.304 (https://github.com/JetBrains/JetBrainsMono/releases, fonts/ttf), both OFL.
Writes src/fonts/*.ttf and src/fonts/metrics.json (advance widths per code point,
in em units) so the Worker can wrap text before resvg draws it.
"""

import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

RANGES = [
    (0x20, 0x7E),
    (0xA0, 0x17F),
    (0x2010, 0x2027),
    (0x2030, 0x203A),
    (0x20AC, 0x20AC),
    (0x2190, 0x2199),
    (0x21D2, 0x21D2),
    (0x2212, 0x2212),
    (0x2248, 0x2248),
    (0x2260, 0x2260),
    (0x2264, 0x2265),
    (0x2713, 0x2713),
    (0x2715, 0x2715),
    (0x2717, 0x2717),
    (0x25B6, 0x25B6),
    (0x25CF, 0x25CF),
    (0x2022, 0x2022),
]
FONTS = {
    "inter-regular": ("inter", "Inter-Regular.ttf"),
    "inter-semibold": ("inter", "Inter-SemiBold.ttf"),
    "inter-display-extrabold": ("inter", "InterDisplay-ExtraBold.ttf"),
    "mono-regular": ("mono", "JetBrainsMono-Regular.ttf"),
    "mono-bold": ("mono", "JetBrainsMono-Bold.ttf"),
}


def main(inter_dir: str, mono_dir: str) -> None:
    out = Path(__file__).resolve().parent.parent / "src" / "fonts"
    out.mkdir(parents=True, exist_ok=True)
    dirs = {"inter": Path(inter_dir), "mono": Path(mono_dir)}
    codepoints = [c for lo, hi in RANGES for c in range(lo, hi + 1)]
    metrics = {}
    for key, (group, name) in FONTS.items():
        options = subset.Options()
        options.layout_features = ["kern", "liga", "calt"]
        options.name_IDs = ["*"]
        options.hinting = False
        font = TTFont(dirs[group] / name)
        sub = subset.Subsetter(options)
        sub.populate(unicodes=codepoints)
        sub.subset(font)
        font.save(out / f"{key}.ttf")
        cmap = font.getBestCmap()
        upem = font["head"].unitsPerEm
        hmtx = font["hmtx"]
        metrics[key] = {str(cp): round(hmtx[g][0] / upem, 4) for cp, g in sorted(cmap.items())}
    (out / "metrics.json").write_text(json.dumps(metrics, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

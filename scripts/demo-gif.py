"""Turns the frames written by demo-shots.mjs into an animated GIF.

    python3 scripts/demo-gif.py OUT_DIR docs/assets/demo.gif
"""
import json
import sys
from pathlib import Path

from PIL import Image

src, dst = Path(sys.argv[1]) / "frames", Path(sys.argv[2])
frames = json.loads((src / "frames.json").read_text())
width = 1000
images, durations = [], []
for f in frames:
    im = Image.open(src / f["file"]).convert("RGB")
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    images.append(im)
    durations.append(f["ms"])
# One palette for every frame keeps colours steady from frame to frame.
palette = images[len(images) // 2].quantize(colors=200, method=Image.MEDIANCUT, dither=Image.NONE)
out = [im.quantize(palette=palette, dither=Image.NONE) for im in images]
out[0].save(dst, save_all=True, append_images=out[1:], duration=durations, loop=0, optimize=True, disposal=1)
print(dst, f"{dst.stat().st_size / 1e6:.2f} MB", len(out), "frames")

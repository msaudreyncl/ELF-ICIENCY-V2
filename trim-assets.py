"""Trim transparent padding from the landing-page pixel-art assets."""
import os
import shutil
from PIL import Image

THRESHOLD = 24

FILES = [
    "assets/images/christmas-lights.png",
    "assets/images/christmas-village.png",
]

for path in FILES:
    backup = path.replace(".png", ".orig.png")
    if not os.path.exists(backup):
        shutil.copyfile(path, backup)

    image = Image.open(backup).convert("RGBA")
    alpha = image.getchannel("A").point(lambda value: 255 if value > THRESHOLD else 0)
    box = alpha.getbbox()
    if not box:
        print(f"{path}: nothing above threshold, skipped")
        continue
    image.crop(box).save(path)
    print(f"{path}: {image.size[0]}x{image.size[1]} -> {box[2]-box[0]}x{box[3]-box[1]}")

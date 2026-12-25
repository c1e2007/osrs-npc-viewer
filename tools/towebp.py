import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
for kind in sorted(os.listdir(src)):
    os.makedirs(os.path.join(dst, kind), exist_ok=True)
    for f in os.listdir(os.path.join(src, kind)):
        im = Image.open(os.path.join(src, kind, f))
        im.save(os.path.join(dst, kind, f.replace('.png', '.webp')), 'WEBP', quality=88, method=6, alpha_quality=90)

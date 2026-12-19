# -*- coding: utf-8 -*-
"""生成「底稿」的 PWA 图标：墨底 + 三条宣纸条 + 朱砂起笔点。

Android 的 mipmap 图标另有生成脚本（打包目录里），这里只管 icons/ 下这四张。
"""
from PIL import Image, ImageDraw
import os

BG = (29, 27, 23, 255)
PAPER = (243, 240, 232, 255)
PAPER_SOFT = (243, 240, 232, 150)
DOT = (176, 68, 47, 255)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")


def draw_mark(d, s, scale=1.0, bg=None, rounded=False):
    if bg:
        if rounded:
            d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.225), fill=bg)
        else:
            d.rectangle([0, 0, s - 1, s - 1], fill=bg)

    cx = cy = s / 2.0

    def px(x, y):
        return (cx + (x - 0.5) * s * scale, cy + (y - 0.5) * s * scale)

    bars = [
        (0.255, 0.365, 0.775, 0.070, PAPER),
        (0.255, 0.485, 0.685, 0.070, PAPER),
        (0.255, 0.605, 0.555, 0.070, PAPER_SOFT),
    ]
    for x1, y, x2, h, color in bars:
        a = px(x1, y)
        b = px(x2, y + h)
        d.rounded_rectangle([int(a[0]), int(a[1]), int(b[0]), int(b[1])],
                            radius=int(s * h * scale / 2), fill=color)

    r = s * 0.034 * scale
    c = px(0.155, 0.640)
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=DOT)


def make(size, rounded, name, scale=1.0):
    big = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(big), 1024, scale=scale, bg=BG, rounded=rounded)
    big.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)
    print("wrote", name)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    make(192, True, "icon-192.png")
    make(512, True, "icon-512.png")
    make(180, False, "icon-180.png")            # iOS 自己切圆角，必须铺满
    make(512, False, "icon-maskable-512.png", scale=0.86)  # maskable 留安全区

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成提交用物料：封面图（16:9，1920×1080）与项目 ICON（1024/512，正方形）。

视觉语言与 web/src/styles.css 对齐：
  背景 #070809 / #0C0E12，年轮琥珀 #E8B04B，纸白 #FDF6E8
  阵营色 support #D9A24C / oppose #B95B42 / conditional #5C8A98 / neutral #6B7280

用法： python scripts/make-submit-assets.py [outdir]
"""
from __future__ import annotations

import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "docs/submit")
OUT.mkdir(parents=True, exist_ok=True)

SERIF = r"C:\Windows\Fonts\NotoSerifSC-VF.ttf"
SERIF_FALLBACK = r"C:\Windows\Fonts\STSONG.TTF"
SANS = r"C:\Windows\Fonts\msyh.ttc"
SANS_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

INK = (253, 246, 232)
AMBER = (232, 176, 75)
AMBER_DIM = (176, 116, 31)
MUTED = (122, 106, 85)
BG_TOP = (13, 15, 19)
BG_BOTTOM = (6, 7, 9)
STANCES = [(217, 162, 76), (185, 91, 66), (92, 138, 152), (107, 114, 128)]


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.truetype(SERIF_FALLBACK, size)


def gradient(size: tuple[int, int]) -> Image.Image:
    w, h = size
    top = np.array(BG_TOP, dtype=np.float32)
    bottom = np.array(BG_BOTTOM, dtype=np.float32)
    ramp = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    arr = top * (1 - ramp) + bottom * ramp
    arr = np.repeat(arr, w, axis=1)
    return Image.fromarray(arr.astype(np.uint8), "RGB")


def radial_glow(size, center, radius, color, strength=1.0) -> Image.Image:
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w]
    dist = np.sqrt((xx - center[0]) ** 2 + (yy - center[1]) ** 2)
    falloff = np.clip(1 - dist / radius, 0, 1) ** 2.2 * strength
    layer = np.zeros((h, w, 3), dtype=np.float32)
    for i in range(3):
        layer[..., i] = color[i] * falloff
    return Image.fromarray(np.clip(layer, 0, 255).astype(np.uint8), "RGB")


def screen(base: Image.Image, layer: Image.Image) -> Image.Image:
    a = np.asarray(base, dtype=np.float32)
    b = np.asarray(layer, dtype=np.float32)
    return Image.fromarray(np.clip(255 - (255 - a) * (255 - b) / 255, 0, 255).astype(np.uint8))


def draw_ring(draw, center, radius, thickness, shares, color_boost=1.0, bright=1.0, seed=0, gap=3.2,
              palette=None):
    """一个年份：把 360° 按阵营份额切开，段与段之间留缝。"""
    rnd = random.Random(seed)
    palette = palette or STANCES
    cursor = -90.0 + rnd.uniform(0, 18)
    total = sum(shares)
    for idx, share in enumerate(shares):
        span = 360.0 * share / total - gap
        if span <= 1:
            continue
        base = palette[idx % len(palette)]
        color = tuple(min(255, int(c * color_boost * bright)) for c in base)
        box = [center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius]
        draw.arc(box, cursor, cursor + span, fill=color, width=thickness)
        cursor += span + gap


def yearring_layer(size, center, r_inner, r_outer, rings=10, thickness=16, seed=7, gap=3.2,
                   seg_choices=(2, 3, 3, 4), outer_boost=0.30, palette=None):
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    rnd = random.Random(seed)
    step = (r_outer - r_inner) / max(1, rings - 1)
    for i in range(rings):
        radius = r_inner + step * i
        # 越靠外越新：亮度略升，段数 2—4
        bright = 0.72 + outer_boost * (i / max(1, rings - 1))
        n = rnd.choice(list(seg_choices))
        raw = [rnd.uniform(0.6, 1.0) for _ in range(n)]
        shares = [v / sum(raw) for v in raw]
        draw_ring(draw, center, radius, thickness, shares, bright=bright, seed=seed * 131 + i * 17,
                  gap=gap, palette=palette)
    return layer


def text_block(img, xy, text, fnt, fill, spacing=0.0, anchor_left=True):
    draw = ImageDraw.Draw(img)
    x, y = xy
    if spacing == 0:
        draw.text((x, y), text, font=fnt, fill=fill)
        return
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += fnt.getlength(ch) + spacing


def chip(draw, xy, label, fnt, pad_x=18, pad_y=10):
    x, y = xy
    w = fnt.getlength(label) + pad_x * 2
    ascent, descent = fnt.getmetrics()
    h = ascent + descent + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h / 2, outline=(232, 176, 75, 120), width=2)
    draw.text((x + pad_x, y + pad_y - 2), label, font=fnt, fill=(230, 196, 132))
    return w


# ---------------------------------------------------------------- 封面图
def make_cover(path: Path, w=1920, h=1080, ss=2):
    W, H = w * ss, h * ss
    canvas = gradient((W, H)).convert("RGB")

    ring_center = (int(W * 0.695), int(H * 0.50))
    canvas = screen(canvas, radial_glow((W, H), ring_center, int(W * 0.42), (58, 40, 14)))
    canvas = screen(canvas, radial_glow((W, H), (int(W * 0.08), int(H * 0.92)), int(W * 0.45), (30, 20, 8)))

    r_inner, r_outer = int(W * 0.052), int(W * 0.222)
    rings = yearring_layer((W, H), ring_center, r_inner, r_outer, rings=10, thickness=int(13 * ss), seed=11)

    glow = rings.filter(ImageFilter.GaussianBlur(int(16 * ss)))
    base = Image.alpha_composite(canvas.convert("RGBA"), glow)
    base = Image.alpha_composite(base, rings)
    canvas = base.convert("RGB")

    draw = ImageDraw.Draw(canvas, "RGBA")

    # 树芯
    cx, cy = ring_center
    draw.ellipse([cx - int(9 * ss), cy - int(9 * ss), cx + int(9 * ss), cy + int(9 * ss)], fill=(232, 176, 75, 235))
    draw.ellipse(
        [cx - int(26 * ss), cy - int(26 * ss), cx + int(26 * ss), cy + int(26 * ss)],
        outline=(232, 176, 75, 110),
        width=int(2 * ss),
    )

    f_title = font(SERIF, int(112 * ss))
    f_sub = font(SERIF, int(46 * ss))
    f_label = font(SANS, int(21 * ss))
    f_chip = font(SANS, int(20 * ss))
    f_foot = font(SANS, int(18 * ss))

    x0 = int(118 * ss)

    # 顶部标签
    text_block(canvas, (x0, int(150 * ss)), "知乎黑客松 S3 · 湾区共创季", f_label, (232, 176, 75, 220), spacing=int(2.4 * ss))
    text_block(canvas, (x0, int(186 * ss)), "AI × 知识与探索", f_label, (168, 143, 108, 235), spacing=int(2.4 * ss))

    # 主标题
    title_y = int(268 * ss)
    text_block(canvas, (x0, title_y), "知乎年轮", f_title, INK, spacing=int(6 * ss))
    tw = sum(f_title.getlength(c) + 6 * ss for c in "知乎年轮")

    # 标题下的琥珀细线
    draw.line(
        [x0, title_y + int(170 * ss), x0 + int(92 * ss), title_y + int(170 * ss)],
        fill=(232, 176, 75, 210),
        width=int(3 * ss),
    )

    # 副标题
    text_block(canvas, (x0, title_y + int(186 * ss)), "你要做的决定，", f_sub, (226, 205, 170, 240))
    text_block(canvas, (x0, title_y + int(252 * ss)), "十年前有人替你试过", f_sub, (226, 205, 170, 240))

    # 一句话说明
    f_desc = font(SANS, int(22 * ss))
    text_block(
        canvas,
        (x0, title_y + int(340 * ss)),
        "十年真实回答按年份切开，算出每一年的共识强度，",
        f_desc,
        (150, 138, 120, 245),
        spacing=int(0.6 * ss),
    )
    text_block(
        canvas,
        (x0, title_y + int(374 * ss)),
        "标出共识在哪一年转折——再给你一张「哪条论据还能用」的决策卡。",
        f_desc,
        (150, 138, 120, 245),
        spacing=int(0.6 * ss),
    )

    # 能力标签
    cy_chip = int(838 * ss)
    cx_chip = x0
    for label in ["10 年真实回答", "熵共识度", "转折年", "决策卡"]:
        used = chip(draw, (cx_chip, cy_chip), label, f_chip, pad_x=int(18 * ss), pad_y=int(9 * ss))
        cx_chip += used + int(14 * ss)

    # 年轮注脚
    f_note = font(SANS, int(19 * ss))
    draw.text(
        (cx - int(150 * ss), cy + r_outer + int(58 * ss)),
        "内圈最旧 · 外圈最新 · 弧长 = 当年阵营份额",
        font=f_note,
        fill=(150, 133, 106, 225),
    )

    # 页脚
    draw.text((x0, int(986 * ss)), "zhihu-rings · 队伍「今晚到底吃什么」", font=f_foot, fill=(110, 96, 78, 235))

    out = canvas.resize((w, h), Image.LANCZOS)
    out.save(path, optimize=True)
    return path


# ---------------------------------------------------------------- ICON
def make_icon(path: Path, size: int, ss=4):
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    tile = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(tile)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.235), fill=(18, 20, 26, 255))

    glow = radial_glow((S, S), (S * 0.5, S * 0.52), S * 0.52, (48, 34, 12))
    tile = Image.alpha_composite(tile, glow.convert("RGBA").resize((S, S)))

    center = (S * 0.5, S * 0.51)
    rings = yearring_layer(
        (S, S),
        center,
        S * 0.215,
        S * 0.400,
        rings=3,
        thickness=int(S * 0.048),
        seed=29,
        gap=7.0,
        seg_choices=(1, 2),
        outer_boost=0.22,
        palette=[(240, 198, 120), (208, 152, 66)],
    )
    rings_glow = rings.filter(ImageFilter.GaussianBlur(int(S * 0.014)))
    tile = Image.alpha_composite(tile, rings_glow)
    tile = Image.alpha_composite(tile, rings)

    d = ImageDraw.Draw(tile)
    r = int(S * 0.048)
    d.ellipse([center[0] - r, center[1] - r, center[0] + r, center[1] + r], fill=(244, 206, 132, 255))
    d.ellipse(
        [center[0] - int(S * 0.092), center[1] - int(S * 0.092),
         center[0] + int(S * 0.092), center[1] + int(S * 0.092)],
        outline=(232, 176, 75, 105),
        width=int(S * 0.008),
    )

    # 圆角裁切
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.235), fill=255)
    img.paste(tile, (0, 0), mask)

    out = img.resize((size, size), Image.LANCZOS)
    out.save(path, optimize=True)
    return path


if __name__ == "__main__":
    print(make_cover(OUT / "封面图-1920x1080.png"))
    print(make_icon(OUT / "项目ICON-1024.png", 1024))
    print(make_icon(OUT / "项目ICON-512.png", 512))

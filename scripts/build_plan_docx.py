"""把产品说明计划书的 Markdown 排版成可直接提交的 DOCX。

用法：python build_plan_docx.py
输出：docs/知乎年轮-产品说明计划书.docx
"""

import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "docs" / "产品说明计划书.md"
OUTPUT = ROOT / "docs" / "知乎年轮-产品说明计划书.docx"

AMBER = RGBColor(0xB0, 0x7A, 0x1E)
AMBER_LIGHT = "F6EFDF"
INK = RGBColor(0x1B, 0x1B, 0x1F)
MUTED = RGBColor(0x6A, 0x6A, 0x72)
BODY_FONT = "微软雅黑"
HEAD_FONT = "微软雅黑"
MONO_FONT = "Consolas"


def set_east_asian(run, font_name):
    run.font.name = font_name
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.append(fonts)
    fonts.set(qn("w:eastAsia"), font_name)
    fonts.set(qn("w:ascii"), font_name)
    fonts.set(qn("w:hAnsi"), font_name)


def shade(element, color):
    """给段落或单元格加底色"""
    pr = element._element.get_or_add_pPr() if hasattr(element, "add_run") else element._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    pr.append(shd)


def bottom_border(paragraph, color="D8C79F", size=8):
    pPr = paragraph._element.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    borders.append(bottom)
    pPr.append(borders)


def left_border(paragraph, color="B07A1E", size=18):
    pPr = paragraph._element.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single")
    left.set(qn("w:sz"), str(size))
    left.set(qn("w:space"), "10")
    left.set(qn("w:color"), color)
    borders.append(left)
    pPr.append(borders)


INLINE = re.compile(r"(\*\*.+?\*\*|`.+?`|\[[^\]]+\]\([^)]+\))")


def add_inline(paragraph, text, size=10.5, color=INK, bold=False):
    """解析 **加粗**、`代码`、[链接](url)；加粗内部仍支持行内代码"""
    for piece in INLINE.split(text):
        if not piece:
            continue
        if piece.startswith("**") and piece.endswith("**"):
            inner = piece[2:-2]
            if "`" in inner:
                for part in re.split(r"(`[^`]+`)", inner):
                    if not part:
                        continue
                    if part.startswith("`") and part.endswith("`"):
                        run = paragraph.add_run(part[1:-1])
                        set_east_asian(run, MONO_FONT)
                        run.font.size = Pt(size - 0.5)
                        run.font.color.rgb = AMBER
                        run.bold = True
                    else:
                        run = paragraph.add_run(part)
                        run.bold = True
                        set_east_asian(run, BODY_FONT)
                        run.font.size = Pt(size)
                        run.font.color.rgb = color
                continue
            run = paragraph.add_run(inner)
            run.bold = True
            set_east_asian(run, BODY_FONT)
            run.font.size = Pt(size)
            run.font.color.rgb = color
        elif piece.startswith("`") and piece.endswith("`"):
            run = paragraph.add_run(piece[1:-1])
            set_east_asian(run, MONO_FONT)
            run.font.size = Pt(size - 0.5)
            run.font.color.rgb = AMBER
        elif piece.startswith("[") and "](" in piece:
            label, url = re.match(r"\[([^\]]+)\]\(([^)]+)\)", piece).groups()
            run = paragraph.add_run(f"{label}（{url}）")
            set_east_asian(run, BODY_FONT)
            run.font.size = Pt(size)
            run.font.color.rgb = MUTED
        else:
            run = paragraph.add_run(piece)
            run.bold = bold
            set_east_asian(run, BODY_FONT)
            run.font.size = Pt(size)
            run.font.color.rgb = color


def style_paragraph(paragraph, before=0, after=6, line=1.6, first_indent=0):
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing_rule = WD_LINE_SPACING.MULTIPLE
    fmt.line_spacing = line
    if first_indent:
        fmt.first_line_indent = Pt(first_indent)


def add_heading(document, text, level):
    paragraph = document.add_paragraph()
    paragraph.paragraph_format.keep_with_next = True
    if level == 1:
        style_paragraph(paragraph, before=20, after=10, line=1.3)
        bottom_border(paragraph)
        run = paragraph.add_run(text)
        set_east_asian(run, HEAD_FONT)
        run.bold = True
        run.font.size = Pt(17)
        run.font.color.rgb = INK
    else:
        style_paragraph(paragraph, before=14, after=6, line=1.4)
        run = paragraph.add_run(text)
        set_east_asian(run, HEAD_FONT)
        run.bold = True
        run.font.size = Pt(13)
        run.font.color.rgb = AMBER
    return paragraph


def add_quote(document, lines):
    for index, line in enumerate(lines):
        paragraph = document.add_paragraph()
        style_paragraph(paragraph, before=6 if index == 0 else 0, after=6 if index == len(lines) - 1 else 0, line=1.65)
        left_border(paragraph)
        paragraph.paragraph_format.left_indent = Pt(14)
        shade(paragraph, AMBER_LIGHT)
        add_inline(paragraph, line.lstrip("> ").strip(), size=10.5, color=RGBColor(0x3A, 0x33, 0x24))


TABLE_WIDTHS = {
    2: [4.6, 10.6],
    3: [3.7, 5.9, 5.9],
    4: [3.1, 2.3, 2.3, 7.5],
    5: [3.5, 3.0, 2.8, 1.5, 4.7],
    6: [3.0, 2.6, 2.4, 2.4, 1.6, 3.5],
}


def add_table(document, rows):
    columns = len(rows[0])
    table = document.add_table(rows=len(rows), cols=columns)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    widths = TABLE_WIDTHS.get(columns, [15.2 / columns] * columns)

    for index, _ in enumerate(table.columns):
        table.columns[index].width = Cm(widths[index])

    for row_index, row in enumerate(rows):
        tr_pr = table.rows[row_index]._tr.get_or_add_trPr()
        tr_pr.append(OxmlElement("w:cantSplit"))
        for column_index in range(columns):
            cell = table.cell(row_index, column_index)
            cell.width = Cm(widths[column_index])
            cell.text = ""
            paragraph = cell.paragraphs[0]
            style_paragraph(paragraph, before=3, after=3, line=1.35)
            cell_text = row[column_index] if column_index < len(row) else ""
            add_inline(paragraph, cell_text, size=9, color=INK, bold=row_index == 0)
            # 整张表尽量不跨页：除最后一行外都「与下段同页」
            if row_index < len(rows) - 1:
                paragraph.paragraph_format.keep_with_next = True
            if row_index == 0:
                shade(cell, "EFE5CE")
            cell.vertical_alignment = 1
    # 表格后不再补空段：靠 keep_with_next 与正文间隔，避免把末尾内容顶到下一页


def add_code(document, lines):
    for index, line in enumerate(lines):
        paragraph = document.add_paragraph()
        style_paragraph(
            paragraph,
            before=5 if index == 0 else 0,
            after=5 if index == len(lines) - 1 else 0,
            line=1.15,
        )
        paragraph.paragraph_format.left_indent = Pt(12)
        shade(paragraph, "F4F4F6")
        run = paragraph.add_run(line if line else " ")
        set_east_asian(run, MONO_FONT)
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0x33, 0x33, 0x3A)


def add_bullet(document, text, numbered=False, index=0):
    paragraph = document.add_paragraph()
    style_paragraph(paragraph, before=1, after=3, line=1.6)
    paragraph.paragraph_format.left_indent = Pt(20)
    paragraph.paragraph_format.first_line_indent = Pt(-14)
    marker = f"{index}. " if numbered else "· "
    run = paragraph.add_run(marker)
    set_east_asian(run, BODY_FONT)
    run.font.size = Pt(10.5)
    run.font.color.rgb = AMBER
    run.bold = True
    add_inline(paragraph, text, size=10.5)


def build_cover(document):
    for _ in range(3):
        document.add_paragraph()

    eyebrow = document.add_paragraph()
    style_paragraph(eyebrow, after=4)
    run = eyebrow.add_run("知乎黑客松 S3 · 湾区共创季   |   AI × 知识与探索")
    set_east_asian(run, BODY_FONT)
    run.font.size = Pt(10)
    run.font.color.rgb = MUTED

    title = document.add_paragraph()
    style_paragraph(title, before=6, after=2, line=1.1)
    run = title.add_run("知乎年轮")
    set_east_asian(run, HEAD_FONT)
    run.bold = True
    run.font.size = Pt(44)
    run.font.color.rgb = INK

    subtitle = document.add_paragraph()
    style_paragraph(subtitle, after=10, line=1.2)
    run = subtitle.add_run("你要做的决定，十年前有人替你试过")
    set_east_asian(run, HEAD_FONT)
    run.font.size = Pt(22)
    run.font.color.rgb = AMBER

    rule = document.add_paragraph()
    style_paragraph(rule, before=4, after=14)
    bottom_border(rule, color="B07A1E", size=12)

    desc = document.add_paragraph()
    style_paragraph(desc, after=26, line=1.8)
    add_inline(
        desc,
        "把知乎十年的真实回答按年份切开，用知乎直答提炼每一年的主流答案与观点阵营，"
        "再用信息熵算出每一年的共识强度并自动标出转折年份，最后给出一张决策卡——"
        "哪些论据已经不能用了、哪些穿越十年依然成立、今天真正的分歧在哪。",
        size=11,
        color=MUTED,
    )

    rows = [
        ["作品名称", "知乎年轮 Zhihu Rings"],
        ["参赛赛道", "AI × 知识与探索（社区 × 知识发现）"],
        ["作品形态", "Web 应用（React + Node，单容器部署，公网可访问）"],
        ["核心技术", "知乎搜索 / 全网搜索 / 知乎直答 / 知乎热榜 / 知乎 OAuth（接入中）"],
        ["文档版本", "v2.1 · 2026-12-01"],
    ]
    for key, value in rows:
        paragraph = document.add_paragraph()
        style_paragraph(paragraph, after=5, line=1.5)
        run = paragraph.add_run(f"{key}　　")
        set_east_asian(run, BODY_FONT)
        run.font.size = Pt(10)
        run.font.color.rgb = MUTED
        add_inline(paragraph, value, size=10)

    document.add_page_break()


def add_image(document, path, caption, width_cm=15.6):
    if not path.exists():
        return
    paragraph = document.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    style_paragraph(paragraph, before=8, after=4)
    paragraph.add_run().add_picture(str(path), width=Cm(width_cm))
    cap = document.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    style_paragraph(cap, before=0, after=14)
    run = cap.add_run(caption)
    set_east_asian(run, BODY_FONT)
    run.font.size = Pt(9)
    run.font.color.rgb = MUTED


def build():
    document = Document()

    section = document.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.2)
    section.bottom_margin = Cm(2.2)
    section.left_margin = Cm(2.6)
    section.right_margin = Cm(2.6)

    normal = document.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(10.5)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), BODY_FONT)

    # 页脚
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = footer.add_run("知乎年轮 · 知乎黑客松 S3 湾区共创季")
    set_east_asian(run, BODY_FONT)
    run.font.size = Pt(8.5)
    run.font.color.rgb = MUTED

    build_cover(document)

    lines = SOURCE.read_text(encoding="utf-8").splitlines()
    index = 0
    in_code = False
    code_buffer = []
    image_inserted = set()

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()

        if stripped.startswith("```"):
            if in_code:
                add_code(document, code_buffer)
                code_buffer = []
                in_code = False
            else:
                in_code = True
            index += 1
            continue

        if in_code:
            code_buffer.append(line)
            index += 1
            continue

        if not stripped:
            index += 1
            continue

        # 文档主标题与封面信息在封面页已呈现，避免重复
        if stripped.startswith("# 知乎年轮"):
            index += 1
            continue
        if re.match(r"^\*\*(参赛作品|赛道|赛事|版本)：", stripped):
            index += 1
            continue

        if stripped == "---":
            rule = document.add_paragraph()
            style_paragraph(rule, before=6, after=10)
            bottom_border(rule, color="E2E2E6", size=6)
            index += 1
            continue

        # 显式插图：@@image:<文件名>|<图注>
        image_directive = re.match(r"^@@image:([^\s|]+)\|(.+)$", stripped)
        if image_directive:
            add_image(document, ROOT / "docs/images" / image_directive.group(1), image_directive.group(2))
            index += 1
            continue

        if stripped.startswith("## "):
            # 交付清单单独起一页，避免最后只剩两行孤零零挂在页末
            if stripped.startswith("## 12."):
                document.add_page_break()
            add_heading(document, stripped[3:].strip(), 1)
            if stripped.startswith("## 2.") and "rings" not in image_inserted:
                add_image(document, ROOT / "docs/images/rings.png", "图 1　年轮主视图：径向为时间，角度为阵营份额")
                image_inserted.add("rings")
            index += 1
            continue

        if stripped.startswith("### "):
            add_heading(document, stripped[4:].strip(), 2)
            index += 1
            continue

        if stripped.startswith(">"):
            buffer = []
            while index < len(lines) and lines[index].strip().startswith(">"):
                buffer.append(lines[index].strip())
                index += 1
            add_quote(document, buffer)
            if "duel" not in image_inserted:
                add_image(document, ROOT / "docs/images/duel.png", "图 4　跨时空对质：2014 年与 2026 年的知乎分别作答")
                image_inserted.add("duel")
            continue

        if stripped.startswith("|"):
            rows = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                cells = [cell.strip() for cell in lines[index].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{2,}:?", cell) for cell in cells):
                    rows.append(cells)
                index += 1
            if rows:
                add_table(document, rows)
            continue

        if re.match(r"^\d+\.\s", stripped):
            add_bullet(document, re.sub(r"^\d+\.\s*", "", stripped), numbered=True, index=int(stripped.split(".")[0]))
            index += 1
            continue

        if stripped.startswith("- "):
            add_bullet(document, stripped[2:].strip())
            index += 1
            continue

        paragraph = document.add_paragraph()
        style_paragraph(paragraph, after=6)
        text = stripped.replace("　", "　")
        add_inline(paragraph, text)
        index += 1

    document.core_properties.title = "知乎年轮 · 产品说明计划书"
    document.core_properties.author = "知乎年轮参赛团队"
    document.core_properties.subject = "知乎黑客松 S3 湾区共创季"

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    document.save(OUTPUT)
    print(f"saved: {OUTPUT}")


if __name__ == "__main__":
    build()

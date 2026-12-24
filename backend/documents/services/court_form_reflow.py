"""Expand fixed HTML fields in place, shifting following rows on the same sheet."""
import re
from math import ceil
from .court_form_layout import _line_count


def expanded_field_layout(fields, slots, value_for):
    """Return multiline slot heights and insertion bands in original coordinates."""
    bands = {}
    expanded = {}
    for field in fields:
        name = field['name']
        slot = slots.get(name)
        value = str(value_for(name) or '').strip()
        if not slot or not value:
            continue
        left, top, width, height = slot
        lines = sum(_line_count(line, 12, max(18, width - 8)) for line in value.split('\n'))
        needed = ceil(lines * 12 * 1.2 + 6)
        if (lines == 1 and height >= 14) or needed <= height:
            continue
        expanded[name] = (left, top, width, needed)
        page = field.get('page', 0)
        # Fields sharing a row expand that row once, by the largest increase.
        row = round(top + height, 2)
        page_bands = bands.setdefault(page, {})
        page_bands[row] = max(page_bands.get(row, 0), needed - height)
    return expanded, bands


def reflow_fixed_pages(source, bands, page_width, page_height):
    """Shift printed labels/values/signatures together and fit each original sheet.

    The full text stays at its original field; no continuation appendix is added.
    Scaling the whole expanded sheet preserves its paper size and page count.
    """
    if not bands:
        return source
    starts = list(re.finditer(r'<div\b[^>]*\bid=["\']p(\d+)["\'][^>]*>', source))
    for index in range(len(starts) - 1, -1, -1):
        start = starts[index]
        page = int(start[1])
        insertions = bands.get(page)
        if not insertions:
            continue
        boundary = starts[index + 1].start() if index + 1 < len(starts) else source.rfind('</body>')
        chunk = source[start.start():boundary]
        closing = chunk.rfind('</div>')
        if closing < 0:
            continue
        end = closing + len('</div>')
        page_html, tail = chunk[:end], chunk[end:]
        growth = sum(insertions.values())

        def shifted(y):
            return y + sum(extra for row, extra in insertions.items() if y >= row - 0.01)

        def move_style(match):
            quote, style = match[1], match[2]
            style = re.sub(r'(\btop\s*:\s*)(-?\d+(?:\.\d+)?)px', lambda m: f'{m[1]}{shifted(float(m[2])):g}px', style)
            style = re.sub(r'(matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*)(-?\d+(?:\.\d+)?)(\))', lambda m: f'{m[1]}{shifted(float(m[2])):g}{m[3]}', style)
            return f'style={quote}{style}{quote}'

        page_html = re.sub(r'style=(["\'])(.*?)\1', move_style, page_html, flags=re.S)
        scale = page_height / (page_height + growth)
        offset = (page_width - page_width * scale) / 2
        # An outer fixed-size page prevents an expanded positioning container
        # from generating a blank/overflow sheet in PDF pagination.
        opening_end = page_html.index('>')
        opening = page_html[:opening_end]
        sheet_style = f'height:{page_height + growth:g}px!important;margin:0!important;transform:translateX({offset:g}px) scale({scale:.8f});transform-origin:0 0;'
        if 'style=' in opening:
            opening = re.sub(r'style=(["\'])(.*?)\1', lambda m: f'style={m[1]}{m[2]};{sheet_style}{m[1]}', opening)
        else:
            opening += f' style="{sheet_style}"'
        page_html = opening + page_html[opening_end:]
        wrapper = f'<div class="cf-reflow-sheet" style="width:{page_width:g}px;height:{page_height:g}px;overflow:hidden;position:relative;margin:0 auto;break-inside:avoid;page-break-inside:avoid;">{page_html}</div>'
        source = source[:start.start()] + wrapper + tail + source[boundary:]
    return source

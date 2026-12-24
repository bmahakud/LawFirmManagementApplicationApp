"""Keep fields in the open space on fixed-layout court form pages."""
import base64
import io
import re
from functools import lru_cache
from html import unescape
from math import ceil

from fontTools.ttLib import TTFont
from reportlab.pdfbase.pdfmetrics import stringWidth


def field_label(name):
    parts = name.split('_')
    if len(parts) == 3 and parts[0] == 'doc' and parts[2].isdigit():
        label = {
            'sno': 'Serial number', 'desc': 'Description and date', 'proof': 'What the document proves',
            'status': 'Record or exhibit mark', 'return': 'Return details', 'remarks': 'Remarks',
        }.get(parts[1])
        if label:
            return f'{label} (row {int(parts[2]) + 1})'
    return name.replace('_', ' ').strip().capitalize()


@lru_cache(maxsize=32)
def printed_labels(source):
    """Read coordinates and font metrics from the generated template HTML."""
    fonts = {}
    for family, encoded in re.findall(
        r'@font-face\s*\{\s*font-family:\s*["\'](f\d+)["\'];\s*src:\s*url\(data:font/[^;,]+;base64,([^)]*)',
        source,
    ):
        try:
            with TTFont(io.BytesIO(base64.b64decode(encoded))) as font:
                metrics = font['hmtx'].metrics
                units = font['head'].unitsPerEm
                fonts[family] = {code: metrics[glyph][0] / units for code, glyph in font.getBestCmap().items()}
        except (ValueError, KeyError, OSError):
            continue

    styles = {}
    for name, css in re.findall(r'\.(c\d+)\s*\{([^}]+)\}', source):
        size = re.search(r'font-size:\s*([\d.]+)px', css)
        family = re.search(r'font-family:\s*["\'](f\d+)["\']', css)
        if size:
            styles[name] = (float(size[1]), fonts.get(family[1], {}) if family else {})

    labels = {}
    page = 0
    tokens = re.finditer(
        r'<div\b[^>]*\bid="p(\d+)"[^>]*>|'
        r'<div class="t (c\d+)"[^>]*?transform:\s*matrix\(([^)]+)\)[^>]*>(.*?)</div>',
        source, re.DOTALL,
    )
    for match in tokens:
        if match[1] is not None:
            page = int(match[1])
            continue
        a, b, c, d, x, y = map(float, match[3].split(','))
        if b or c or a <= 0 or d <= 0:
            continue
        size, widths = styles.get(match[2], (14, {}))
        value = unescape(re.sub(r'<[^>]+>', '', match[4]))
        advance = [0.0]
        for character in value:
            advance.append(advance[-1] + size * a * widths.get(ord(character), 0.65))
        # Dotted and underscored leaders are writable space. Retain the words
        # on either side of them as obstacles.
        for words in re.finditer(r'[^.…_]+', value):
            start = words.start() + len(words[0]) - len(words[0].lstrip())
            end = words.start() + len(words[0].rstrip())
            if start < end:
                labels.setdefault(page, []).append((
                    x + advance[start] - 2, y + 3,
                    x + advance[end] + 2, y + size * d - 1,
                ))
    return labels


def field_slots(source, fields, page_width, page_height, *, fixed_positions=False):
    labels = {} if fixed_positions else printed_labels(source)
    occupied = {}
    slots = {}
    for field in fields:
        page = field.get('page', 0)
        left = max(0, field['left'])
        right = min(page_width - 2, left + field['width'])
        top = max(0, field['top'])
        bottom = min(page_height - 2, top + field['height'])

        # Trim adjacent lines before checking the available horizontal space.
        # This avoids hiding the label from the preceding or following row.
        if field['type'] != 'textarea':
            row = top + (bottom - top) / 2
            for x1, y1, x2, y2 in (*labels.get(page, ()), *occupied.get(page, ())):
                if left < x2 and x1 < right:
                    if top < y2 <= row:
                        top = y2
                    if row <= y1 < bottom:
                        bottom = y1

        columns = [(left, right)]
        for x1, y1, x2, y2 in (*labels.get(page, ()), *occupied.get(page, ())):
            if top >= y2 or y1 >= bottom:
                continue
            columns = [
                (start, end)
                for low, high in columns
                for start, end in ((low, min(high, x1)), (max(low, x2), high))
                if end - start >= 18
            ]

        if columns and bottom - top >= 14:
            left, right = max(columns, key=lambda slot: slot[1] - slot[0])
            slots[field['name']] = (left, top, right - left, bottom - top)
            occupied.setdefault(page, []).append((left - 1, top, right + 1, bottom))
    return slots


def fitting_size(value, width, height, multiline):
    """Find a readable field size within a slot; return None when it needs reflow."""
    for size in (12, 11, 10):
        capacity = int((height - 2) / (size * 1.15))
        if capacity < 1:
            continue
        lines = 0
        for paragraph in value.split('\n'):
            if not multiline and lines:
                break
            lines += _line_count(paragraph, size, width - 4)
            if lines > (capacity if multiline else 1):
                break
        else:
            return size
    return None


def _line_count(paragraph, size, width):
    lines = 1
    current_width = 0
    for part in re.findall(r'\S+\s*', paragraph):
        # Reserve extra space for wider fallback glyphs and differences between
        # Helvetica metrics and the actual sans-serif font on the PDF host.
        advance = 1.12 * sum(
            stringWidth(char, 'Helvetica-Bold', size) if char.isascii() else size
            for char in part
        )
        if advance > width:
            lines += ceil(advance / width) - (current_width == 0)
            current_width = width
        elif current_width + advance > width:
            lines += 1
            current_width = advance
        else:
            current_width += advance
    return lines

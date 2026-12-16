"""Physical dimensions only; image pixel sizes never enter this module."""
import re

FIELDS = ('coverWidthMm', 'coverHeightMm', 'thicknessMm')
LIMITS = (1000, 2000, 300)


def dimension_mm(value, maximum):
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
        return round(number) if 0 < number <= maximum and round(number) > 0 else None
    except (ValueError, TypeError, OverflowError):
        return None


def dimensions(values, source):
    result = {key: dimension_mm(value, limit) for key, value, limit in zip(FIELDS, values, LIMITS)}
    result['dimensionSources'] = {key: source for key in FIELDS if result[key] is not None}
    return result


def nlk_dimensions(value):
    # BOOK_SIZE is a free-text catalog field. A lone measurement denotes height.
    text = str(value or '').strip().lower().rstrip(';')
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(cm|mm)', text)
    if match:
        return dimensions((None, float(match[1]) * (10 if match[2] == 'cm' else 1), None), 'national-library')
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(cm|mm)', text)
    if match:
        factor = 10 if match[3] == 'cm' else 1
        return dimensions((float(match[1]) * factor, float(match[2]) * factor, None), 'national-library')
    return dimensions((None, None, None), 'national-library')

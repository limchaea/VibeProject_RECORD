"""ISBN validation and canonical edition identifiers."""
import re


def normalize_isbn13(value) -> str:
    digits = re.sub(r'[^0-9Xx]', '', str(value or '')).upper()
    if len(digits) != 13 or not digits.isdigit() or not digits.startswith(('978', '979')):
        return ''
    checksum = sum(int(digit) * (1 if index % 2 == 0 else 3) for index, digit in enumerate(digits[:12]))
    return digits if (10 - checksum % 10) % 10 == int(digits[12]) else ''


def valid_isbn(value: str) -> str:
    digits = re.sub(r'[^0-9Xx]', '', value or '').upper()
    if len(digits) == 13:
        return normalize_isbn13(digits)
    if len(digits) == 10 and re.fullmatch(r'[0-9]{9}[0-9X]', digits) and (
        sum((10 - i) * (10 if char == 'X' else int(char)) for i, char in enumerate(digits)) % 11 == 0
    ):
        return digits
    return ''


def isbn10_to_isbn13(value: str) -> str:
    isbn10 = valid_isbn(value)
    if len(isbn10) != 10:
        return ''
    body = '978' + isbn10[:9]
    check = (10 - sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(body)) % 10) % 10
    return normalize_isbn13(body + str(check))


def isbn_to_isbn13(value: str) -> str:
    normalized = valid_isbn(value)
    return normalized if len(normalized) == 13 else isbn10_to_isbn13(normalized) if len(normalized) == 10 else ''

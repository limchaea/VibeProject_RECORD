import re
from datetime import date
from urllib.parse import urlsplit
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
if __package__:
    from .isbn import isbn_to_isbn13
else:
    from isbn import isbn_to_isbn13

Theme = Literal['light', 'dark', 'system']
Page = Annotated[int, Field(strict=True, ge=1, le=100_000)]


class CleanText(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class ImageCrop(BaseModel):
    x: float = Field(ge=0, lt=1)
    y: float = Field(ge=0, lt=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)

    @model_validator(mode='after')
    def bounds(self):
        if self.x + self.width > 1.000000001 or self.y + self.height > 1.000000001:
            raise ValueError('크롭 영역은 이미지 내부에 있어야 합니다.')
        return self


class CoverColorCache(CleanText):
    url: str = Field(min_length=1, max_length=2000)
    crop: ImageCrop | None = None
    color: str = Field(pattern=r'^#[0-9A-Fa-f]{6}$')


class BookInput(CleanText):
    title: str = Field(min_length=1, max_length=250)
    author: str = Field(min_length=1, max_length=160)
    publisher: str = Field(default='', max_length=160)
    category: str = Field(default='', max_length=100)
    genre: str = Field(default='', max_length=100)
    status: Literal['reading', 'finished', 'planned'] = 'planned'
    totalPages: int = Field(default=0, strict=True, ge=0, le=100_000)
    description: str = Field(default='', max_length=10000)
    color: str = Field(default='#3E4A87', pattern=r'^#[0-9A-Fa-f]{6}$')
    design: int = Field(default=0, strict=True, ge=0, le=11)
    isbn: str | None = Field(default=None, max_length=32)
    translator: str = Field(default='', max_length=160)
    publicationDate: str = Field(default='', max_length=40)
    series: str = Field(default='', max_length=160)
    language: str = Field(default='', max_length=80)
    bookInfo: str = Field(default='', max_length=1000)
    format: str = Field(default='', max_length=80)
    year: int | None = Field(default=None, strict=True, ge=0, le=9999)
    currentPage: int | None = Field(default=None, strict=True, ge=1, le=100_000)
    startDate: str = Field(default='', max_length=40)
    endDate: str = Field(default='', max_length=40)
    rating: int | None = Field(default=None, strict=True, ge=0, le=5)
    finished: bool = False
    collect: bool = False
    favorite: bool = False
    url: str = Field(default='', max_length=2000)
    playlistUrl: str = Field(default='', max_length=2000)
    coverUrl: str = Field(default='', max_length=2000)
    sideCoverUrl: str = Field(default='', max_length=2000)
    customCoverUrl: str | None = Field(default=None, max_length=2000)
    customSideCoverUrl: str | None = Field(default=None, max_length=2000)
    coverCrops: dict[str, ImageCrop] | None = None
    sideCoverCrops: dict[str, ImageCrop] | None = None
    coverWidthMm: int | None = Field(default=None, strict=True, ge=1, le=1000)
    coverHeightMm: int | None = Field(default=None, strict=True, ge=1, le=2000)
    thicknessMm: int | None = Field(default=None, strict=True, ge=1, le=300)
    dimensionSources: dict[str, str] | None = None

    @field_validator('dimensionSources')
    @classmethod
    def dimension_keys(cls, value):
        if value is not None and not set(value) <= {'coverWidthMm', 'coverHeightMm', 'thicknessMm'}:
            raise ValueError('알 수 없는 규격 항목입니다.')
        if value and any(source not in ('user', 'yes24', 'national-library', 'legacy') and
                         not re.fullmatch(r'edition:97[89][0-9]{10}', source) for source in value.values()):
            raise ValueError('알 수 없는 규격 출처입니다.')
        return value

    @field_validator('customCoverUrl', 'customSideCoverUrl')
    @classmethod
    def image_url(cls, value: str | None) -> str | None:
        if not value:
            return value
        value = value.strip()
        if not value:
            return ''
        try:
            parsed = urlsplit(value)
            valid = (parsed.scheme in ('http', 'https') and parsed.hostname and
                     not parsed.username and not parsed.password and not re.search(r'\s', value))
            _ = parsed.port
        except ValueError:
            valid = False
        if not valid:
            raise ValueError('HTTP 또는 HTTPS 이미지 URL을 입력해 주세요.')
        return value

    @field_validator('isbn')
    @classmethod
    def normalize_isbn(cls, value: str | None) -> str | None:
        if not value:
            return None
        digits = re.sub(r'[\s-]', '', value).upper()
        if not re.fullmatch(r'(?:[0-9]{9}[0-9X]|[0-9]{13})', digits):
            raise ValueError('ISBN은 10자리 또는 13자리로 입력해 주세요.')
        normalized = isbn_to_isbn13(digits)
        if not normalized:
            raise ValueError('ISBN 체크디짓을 확인해 주세요.')
        return normalized


class EntryInput(CleanText):
    bookId: int = Field(strict=True, gt=0, le=2**63 - 1)
    kind: Literal['session', 'quote', 'thought']
    date: str = Field(pattern=r'^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    text: str = Field(default='', max_length=20000)
    page: Page | None = None
    place: str = Field(default='', max_length=160)
    weather: str = Field(default='', max_length=100)
    music: str = Field(default='', max_length=240)
    mood: str = Field(default='', max_length=100)

    @field_validator('date')
    @classmethod
    def calendar_day(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError('올바른 기록 날짜를 입력해 주세요.') from exc
        return value

    @model_validator(mode='after')
    def minimum_content(self):
        if not self.text and not (self.kind == 'session' and self.page is not None):
            raise ValueError('독서 기록에는 끝 페이지나 내용을, 문장과 생각에는 내용을 입력해 주세요.')
        return self


class ThemeInput(BaseModel):
    theme: Theme


class LoginInput(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=256)

    @field_validator('email')
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+', value):
            raise ValueError('올바른 이메일 주소를 입력해 주세요.')
        return value


class SignupInput(LoginInput):
    password: str = Field(min_length=8, max_length=256)
    name: str | None = Field(default=None, max_length=80)

    @field_validator('name')
    @classmethod
    def trim_name(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value else None


class RecordInput(CleanText):
    bookId: int = Field(strict=True, gt=0, le=2**63 - 1)
    content: str = Field(default='', max_length=20000)
    text: str = Field(default='', max_length=20000)
    thoughts: str = Field(default='', max_length=20000)
    category: Literal['highlight', 'favorite'] = 'highlight'
    favorite: bool = False
    word: str = Field(default='', max_length=300)
    meaning: str = Field(default='', max_length=2000)
    sentence: str = Field(default='', max_length=5000)
    date: str = Field(default_factory=lambda: date.today().isoformat(), pattern=r'^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    title: str = Field(default='', max_length=250)
    page: Page | None = None
    notes: str = Field(default='', max_length=20000)
    place: str = Field(default='', max_length=160)
    weather: str = Field(default='', max_length=100)
    music: str = Field(default='', max_length=240)
    mood: str = Field(default='', max_length=100)

    @field_validator('date')
    @classmethod
    def valid_record_date(cls, value: str) -> str:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError('올바른 기록 날짜를 입력해 주세요.') from exc
        return value

from io import BytesIO
from typing import Protocol

from pypdf import PdfReader


class TextExtractionUnavailable(RuntimeError):
    pass


class DocumentTextExtractor(Protocol):
    def extract(self, payload: bytes, media_type: str) -> str: ...


class LocalDocumentTextExtractor:
    """Extract embedded text locally; never sends a document to an OCR service."""

    max_pages = 100
    max_characters = 50000

    def extract(self, payload: bytes, media_type: str) -> str:
        if media_type != "application/pdf":
            raise TextExtractionUnavailable("Image OCR is not configured")
        try:
            reader = PdfReader(BytesIO(payload), strict=False)
            if reader.is_encrypted:
                raise TextExtractionUnavailable("Encrypted PDFs cannot be summarized")
            if len(reader.pages) > self.max_pages:
                raise TextExtractionUnavailable("PDF exceeds the local extraction page limit")
            chunks = []
            size = 0
            for page in reader.pages:
                remaining = self.max_characters - size
                if remaining <= 0:
                    break
                text = page.extract_text() or ""
                chunk = text[:remaining]
                chunks.append(chunk)
                size += len(chunk)
        except TextExtractionUnavailable:
            raise
        except Exception as exc:
            raise TextExtractionUnavailable("PDF text extraction failed") from exc
        extracted = "\n".join(chunks).strip()
        if not extracted:
            raise TextExtractionUnavailable("PDF contains no extractable text; OCR is not configured")
        return extracted

import pytest

from app.integrations.storage import validate_file


@pytest.mark.parametrize(("name", "mime", "payload"), [
    ("record.pdf", "application/pdf", b"%PDF-1.7"),
    ("record.jpg", "image/jpeg", b"\xff\xd8\xff\xe0"),
    ("record.png", "image/png", b"\x89PNG\r\n\x1a\nrest"),
])
def test_accepts_supported_signatures(name, mime, payload):
    resolved, digest = validate_file(name, mime, payload)
    assert resolved == mime
    assert len(digest) == 64


def test_rejects_extension_content_mismatch():
    with pytest.raises(ValueError):
        validate_file("record.pdf", "application/pdf", b"not a pdf")


def test_rejects_unsupported_format():
    with pytest.raises(ValueError):
        validate_file("scan.dcm", "application/dicom", b"DICM")


import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalDocumentTextExtractor } from '../src/integrations/documentText.js';
import { FileValidationError, validateFile } from '../src/integrations/storage.js';

const VALID_CASES = [
  ['record.pdf', 'application/pdf', Buffer.from('%PDF-1.7')],
  ['record.jpg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
  ['record.png', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01])],
];

for (const [name, mime, payload] of VALID_CASES) {
  test(`accepts supported signature for ${name}`, () => {
    const { mediaType, sha256 } = validateFile(name, mime, payload);
    assert.equal(mediaType, mime);
    assert.equal(sha256.length, 64);
  });
}

test('rejects extension content mismatch', () => {
  assert.throws(
    () => validateFile('record.pdf', 'application/pdf', Buffer.from('not a pdf')),
    FileValidationError,
  );
});

test('rejects unsupported format', () => {
  assert.throws(
    () => validateFile('scan.dcm', 'application/dicom', Buffer.from('DICM')),
    FileValidationError,
  );
});

test('document text extractor rejects non-PDF files', async () => {
  const extractor = new LocalDocumentTextExtractor();
  await assert.rejects(
    () => extractor.extract(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg'),
    /Image OCR is not configured/,
  );
});

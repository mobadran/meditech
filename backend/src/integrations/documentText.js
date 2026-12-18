import { extractText, getDocumentProxy } from 'unpdf';

export class TextExtractionUnavailable extends Error {
  constructor(message) {
    super(message);
    this.name = 'TextExtractionUnavailable';
  }
}

export class LocalDocumentTextExtractor {
  constructor({ maxPages = 100, maxCharacters = 50000 } = {}) {
    this.maxPages = maxPages;
    this.maxCharacters = maxCharacters;
  }

  async extract(payload, mediaType) {
    if (mediaType !== 'application/pdf') {
      throw new TextExtractionUnavailable('Image OCR is not configured');
    }

    let extracted = '';
    try {
      const uint8 = new Uint8Array(
        Buffer.isBuffer(payload) ? payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) : payload,
      );
      const pdf = await getDocumentProxy(uint8);
      if (pdf.numPages > this.maxPages) {
        throw new TextExtractionUnavailable('PDF exceeds the local extraction page limit');
      }
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text || '')];
      const chunks = [];
      let size = 0;
      for (const pageText of pages) {
        const remaining = this.maxCharacters - size;
        if (remaining <= 0) break;
        const chunk = String(pageText || '').slice(0, remaining);
        chunks.push(chunk);
        size += chunk.length;
      }
      extracted = chunks.join('\n').trim();
    } catch (err) {
      if (err instanceof TextExtractionUnavailable) throw err;
      if (String(err?.name || '').includes('Password') || /password|encrypt/i.test(String(err?.message || ''))) {
        throw new TextExtractionUnavailable('Encrypted PDFs cannot be summarized');
      }
      throw new TextExtractionUnavailable('PDF text extraction failed');
    }

    if (!extracted) {
      throw new TextExtractionUnavailable('PDF contains no extractable text; OCR is not configured');
    }
    return extracted;
  }
}

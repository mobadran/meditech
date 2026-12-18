import crypto from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSettings } from '../config.js';

const ALLOWED = {
  pdf: { mediaType: 'application/pdf', signature: Buffer.from('%PDF-', 'ascii') },
  jpg: { mediaType: 'image/jpeg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  jpeg: { mediaType: 'image/jpeg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  png: {
    mediaType: 'image/png',
    signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
};

export class StorageUnavailable extends Error {
  constructor(message) {
    super(message);
    this.name = 'StorageUnavailable';
  }
}

export class FileValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FileValidationError';
  }
}

export function validateFile(filename, declaredType, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const name = String(filename || '');
  const dotIdx = name.lastIndexOf('.');
  const suffix = dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
  const spec = ALLOWED[suffix];
  const matchesSignature =
    Boolean(spec) &&
    buf.length >= spec.signature.length &&
    buf.subarray(0, spec.signature.length).equals(spec.signature);

  if (!spec || String(declaredType || '').toLowerCase() !== spec.mediaType || !matchesSignature) {
    throw new FileValidationError('Only valid PDF, JPEG, and PNG files are accepted');
  }

  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { mediaType: spec.mediaType, sha256 };
}

export class R2Storage {
  constructor(settings = getSettings()) {
    this.settings = settings;
  }

  _client() {
    if (!this.settings.r2Configured) {
      throw new StorageUnavailable('R2 is not configured');
    }
    const endpoint =
      this.settings.r2EndpointUrl ||
      `https://${this.settings.r2AccountId}.r2.cloudflarestorage.com`;
    return new S3Client({
      region: this.settings.r2Region || 'auto',
      endpoint,
      credentials: {
        accessKeyId: this.settings.r2AccessKeyId,
        secretAccessKey: this.settings.r2SecretAccessKey,
      },
    });
  }

  async put(patientId, payload, mediaType) {
    const key = `patients/${patientId}/${crypto.randomUUID()}`;
    try {
      await this._client().send(
        new PutObjectCommand({
          Bucket: this.settings.r2Bucket,
          Key: key,
          Body: payload,
          ContentType: mediaType,
        }),
      );
    } catch (err) {
      if (err instanceof StorageUnavailable) throw err;
      throw new StorageUnavailable('R2 upload failed');
    }
    return key;
  }

  async get(key) {
    try {
      const response = await this._client().send(
        new GetObjectCommand({
          Bucket: this.settings.r2Bucket,
          Key: key,
        }),
      );
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (err instanceof StorageUnavailable) throw err;
      throw new StorageUnavailable('R2 retrieval failed');
    }
  }

  async delete(key) {
    await this._client().send(
      new DeleteObjectCommand({
        Bucket: this.settings.r2Bucket,
        Key: key,
      }),
    );
  }
}

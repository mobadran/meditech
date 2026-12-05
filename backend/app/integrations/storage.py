import hashlib
import io
import uuid

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings

ALLOWED = {"pdf": ("application/pdf", b"%PDF-"),
           "jpg": ("image/jpeg", b"\xff\xd8\xff"),
           "jpeg": ("image/jpeg", b"\xff\xd8\xff"),
           "png": ("image/png", b"\x89PNG\r\n\x1a\n")}


class StorageUnavailable(RuntimeError):
    pass


def validate_file(filename: str, declared_type: str, payload: bytes) -> tuple[str, str]:
    suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    spec = ALLOWED.get(suffix)
    if not spec or declared_type.lower() != spec[0] or not payload.startswith(spec[1]):
        raise ValueError("Only valid PDF, JPEG, and PNG files are accepted")
    return spec[0], hashlib.sha256(payload).hexdigest()


class R2Storage:
    def __init__(self):
        self.settings = get_settings()

    def _client(self):
        if not self.settings.r2_configured:
            raise StorageUnavailable("R2 is not configured")
        endpoint = self.settings.r2_endpoint_url or f"https://{self.settings.r2_account_id}.r2.cloudflarestorage.com"
        return boto3.client("s3", endpoint_url=endpoint,
                            aws_access_key_id=self.settings.r2_access_key_id,
                            aws_secret_access_key=self.settings.r2_secret_access_key,
                            region_name=self.settings.r2_region)

    def put(self, patient_id, payload: bytes, media_type: str) -> str:
        key = f"patients/{patient_id}/{uuid.uuid4()}"
        try:
            self._client().put_object(Bucket=self.settings.r2_bucket, Key=key,
                                      Body=io.BytesIO(payload), ContentType=media_type)
        except (BotoCoreError, ClientError) as exc:
            raise StorageUnavailable("R2 upload failed") from exc
        return key

    def get(self, key: str) -> bytes:
        try:
            return self._client().get_object(Bucket=self.settings.r2_bucket, Key=key)["Body"].read()
        except (BotoCoreError, ClientError) as exc:
            raise StorageUnavailable("R2 retrieval failed") from exc

    def delete(self, key: str) -> None:
        self._client().delete_object(Bucket=self.settings.r2_bucket, Key=key)


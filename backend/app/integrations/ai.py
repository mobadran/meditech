import re
from dataclasses import dataclass

from app.core.config import get_settings


@dataclass
class AIResult:
    text: str
    provider: str
    model: str


def deidentify(text: str, identifiers: list[str] | None = None) -> str:
    """Best-effort deterministic redaction; not a guarantee of anonymity."""
    value = text
    for item in sorted((i for i in (identifiers or []) if i), key=len, reverse=True):
        value = re.sub(re.escape(item), "[IDENTIFIER]", value, flags=re.IGNORECASE)
    value = re.sub(r"\b\d{14}\b", "[NATIONAL_ID]", value)
    value = re.sub(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", "[EMAIL]", value, flags=re.I)
    value = re.sub(r"(?<!\w)\+?\d[\d ()-]{7,}\d(?!\w)", "[PHONE]", value)
    value = re.sub(r"(?im)\b(patient\s+name|name|address|date\s+of\s+birth|dob|phone|email|national\s+id)\s*[:=]\s*[^\n,;]+",
                   lambda match: match.group(1) + ": [IDENTIFIER]", value)
    return value


class AIProvider:
    def summarize(self, clinical_text: str) -> AIResult:
        raise NotImplementedError

    def answer(self, clinical_context: str, question: str) -> AIResult:
        raise NotImplementedError


class MockAIProvider(AIProvider):
    """Explicit development adapter; output is never represented as real AI."""
    def __init__(self):
        settings = get_settings()
        self.provider, self.model = "mock", settings.ai_model or "mock-development"

    def summarize(self, clinical_text: str) -> AIResult:
        return AIResult(f"[MOCK SUMMARY] Review required. Source text length: {len(clinical_text)} characters.", self.provider, self.model)

    def answer(self, clinical_context: str, question: str) -> AIResult:
        return AIResult("[MOCK RESPONSE] AI provider is not configured; this is not medical advice.", self.provider, self.model)


def get_provider() -> AIProvider:
    settings = get_settings()
    if settings.ai_provider == "mock" and settings.app_env in {"development", "test"}:
        return MockAIProvider()
    if settings.ai_provider == "mock":
        raise RuntimeError("Mock AI is available only in development and test environments")
    raise RuntimeError(f"AI provider adapter '{settings.ai_provider}' is not implemented/configured")


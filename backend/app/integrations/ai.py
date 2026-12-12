import json
import os
import re
import urllib.error
import urllib.request
from dataclasses import dataclass

from app.core.config import get_settings

API_URL = "https://router.huggingface.co/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-20b"
GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"

_SYSTEM = (
    "You are a careful assistant that processes medical document text. "
    "Use only the supplied text. Do not invent or infer missing facts. "
    "Preserve dates, values, units, reference ranges, and uncertainty as written. "
    "Do not diagnose or recommend treatment."
)
_SUMMARY_TASK = (
    "Summarize this medical record in clear plain language. Include the main events, "
    "dates, medications or procedures mentioned, and unclear or missing details. "
    "Do not add medical conclusions."
)
_CHAT_SYSTEM = (
    "You are a careful assistant that answers a patient's questions using only the "
    "supplied de-identified medical record context and conversation history. "
    "Do not invent or infer missing facts. Preserve dates, values, units, reference ranges, "
    "and uncertainty as written. Do not diagnose or recommend treatment."
)


class MediTechAIError(RuntimeError):
    """Raised when the model request fails or is not configured."""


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

    def answer(self, clinical_context: str, question: str,
               history: list[dict[str, str]] | None = None) -> AIResult:
        raise NotImplementedError


class MockAIProvider(AIProvider):
    """Explicit development adapter; output is never represented as real AI."""
    def __init__(self):
        settings = get_settings()
        self.provider, self.model = "mock", settings.ai_model or "mock-development"

    def summarize(self, clinical_text: str) -> AIResult:
        return AIResult(f"[MOCK SUMMARY] Review required. Source text length: {len(clinical_text)} characters.", self.provider, self.model)

    def answer(self, clinical_context: str, question: str,
               history: list[dict[str, str]] | None = None) -> AIResult:
        return AIResult("[MOCK RESPONSE] AI provider is not configured; this is not medical advice.", self.provider, self.model)


class _OpenAICompatibleAIProvider(AIProvider):
    """Shared OpenAI-compatible chat completions adapter."""
    provider: str
    api_url: str
    token: str
    model: str
    missing_token_message: str

    def _post_chat_completions(self, messages: list[dict[str, str]]) -> str:
        if not self.token:
            raise MediTechAIError(self.missing_token_message)

        payload = json.dumps({
            "model": self.model,
            "messages": messages,
            "temperature": 0.1,
            "max_tokens": 1400,
        }).encode("utf-8")
        request = urllib.request.Request(
            self.api_url,
            data=payload,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "User-Agent": "MediTech-Backend/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                result = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            # Do not include the token in error messages or logs.
            detail = exc.read().decode("utf-8", errors="replace")[:1200]
            raise MediTechAIError(f"{self.provider} returned HTTP {exc.code}: {detail}") from None
        except (urllib.error.URLError, TimeoutError) as exc:
            raise MediTechAIError(f"Could not reach the model API: {exc}") from None
        except (KeyError, IndexError, TypeError, json.JSONDecodeError):
            raise MediTechAIError("The model API returned an unexpected response.") from None

        try:
            content = result["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise MediTechAIError("The model API response did not contain answer text.") from None
        if not isinstance(content, str) or not content.strip():
            raise MediTechAIError("The model API response did not contain answer text.")
        return content

    def summarize(self, clinical_text: str) -> AIResult:
        if not clinical_text or not clinical_text.strip():
            raise MediTechAIError("Cannot summarize empty clinical text.")
        prompt = f"TASK:\n{_SUMMARY_TASK}\n\nSOURCE TEXT:\n{clinical_text.strip()}"
        text = self._post_chat_completions([
            {"role": "system", "content": _SYSTEM},
            {"role": "user", "content": prompt},
        ])
        return AIResult(text=text, provider=self.provider, model=self.model)

    def answer(self, clinical_context: str, question: str,
               history: list[dict[str, str]] | None = None) -> AIResult:
        if not question or not question.strip():
            raise MediTechAIError("Question cannot be empty.")
        context_block = clinical_context.strip() or "No medical records available."
        messages: list[dict[str, str]] = [
            {"role": "system", "content": f"{_CHAT_SYSTEM}\n\nPATIENT RECORDS CONTEXT:\n{context_block}"},
        ]
        for msg in history or []:
            role = msg.get("role", "")
            content = msg.get("content", "").strip()
            if role in {"user", "assistant"} and content:
                messages.append({"role": role, "content": content})
        messages.append({"role": "user", "content": question.strip()})
        text = self._post_chat_completions(messages)
        return AIResult(text=text, provider=self.provider, model=self.model)


class HuggingFaceAIProvider(_OpenAICompatibleAIProvider):
    """Hugging Face router adapter using OpenAI-compatible chat completions."""
    def __init__(self):
        settings = get_settings()
        self.provider = "huggingface"
        self.api_url = API_URL
        self.token = os.getenv("HF_TOKEN", "").strip() or settings.hf_token.strip()
        self.model = os.getenv("HF_MODEL", "").strip() or settings.hf_model.strip() or DEFAULT_MODEL
        self.missing_token_message = "HF_TOKEN is not set. Add it to the backend environment."


class GroqAIProvider(_OpenAICompatibleAIProvider):
    """Groq adapter using OpenAI-compatible chat completions."""
    def __init__(self):
        settings = get_settings()
        self.provider = "groq"
        self.api_url = GROQ_API_URL
        self.token = (
            os.getenv("GROQ_API_KEY", "").strip()
            or settings.groq_api_key.strip()
            or settings.ai_api_key.strip()
        )
        self.model = (
            os.getenv("GROQ_MODEL", "").strip()
            or settings.groq_model.strip()
            or DEFAULT_GROQ_MODEL
        )
        self.missing_token_message = "GROQ_API_KEY is not set. Add it to the backend environment."


def get_provider() -> AIProvider:
    settings = get_settings()
    if settings.ai_provider == "mock" and settings.app_env in {"development", "test"}:
        return MockAIProvider()
    if settings.ai_provider == "mock":
        raise RuntimeError("Mock AI is available only in development and test environments")
    if settings.ai_provider == "huggingface":
        return HuggingFaceAIProvider()
    if settings.ai_provider == "groq":
        return GroqAIProvider()
    raise RuntimeError(f"AI provider adapter '{settings.ai_provider}' is not implemented/configured")


import io
import json
import urllib.error

import pytest

from app.core.config import get_settings
from app.integrations.ai import GroqAIProvider, HuggingFaceAIProvider, MediTechAIError, get_provider


class _FakeResponse:
    def __init__(self, payload: dict):
        self._body = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def test_get_provider_returns_huggingface_by_default(monkeypatch):
    monkeypatch.setattr(get_settings(), "ai_provider", "huggingface")
    provider = get_provider()
    assert isinstance(provider, HuggingFaceAIProvider)


def test_huggingface_missing_token_raises(monkeypatch):
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.setattr(get_settings(), "hf_token", "")
    provider = HuggingFaceAIProvider()
    with pytest.raises(MediTechAIError, match="HF_TOKEN is not set"):
        provider.summarize("Hemoglobin 13.5 g/dL")


def test_huggingface_summarize_posts_expected_payload(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "hf_test_token")
    monkeypatch.setenv("HF_MODEL", "openai/gpt-oss-20b")
    captured = {}

    def fake_urlopen(request, timeout=0):
        captured["url"] = request.full_url
        captured["auth"] = request.headers.get("Authorization")
        captured["body"] = json.loads(request.data.decode("utf-8"))
        captured["timeout"] = timeout
        return _FakeResponse({"choices": [{"message": {"content": "Plain language summary."}}]})

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    result = HuggingFaceAIProvider().summarize("Hemoglobin 13.5 g/dL")

    assert result.provider == "huggingface"
    assert result.model == "openai/gpt-oss-20b"
    assert result.text == "Plain language summary."
    assert captured["url"] == "https://router.huggingface.co/v1/chat/completions"
    assert captured["auth"] == "Bearer hf_test_token"
    assert captured["timeout"] == 90
    assert captured["body"]["model"] == "openai/gpt-oss-20b"
    assert captured["body"]["messages"][0]["role"] == "system"
    assert "Hemoglobin 13.5 g/dL" in captured["body"]["messages"][1]["content"]


def test_huggingface_answer_includes_history_and_context(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "hf_test_token")
    captured = {}

    def fake_urlopen(request, timeout=0):
        captured["body"] = json.loads(request.data.decode("utf-8"))
        return _FakeResponse({"choices": [{"message": {"content": "Your recorded hemoglobin is 13.5 g/dL."}}]})

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    history = [
        {"role": "user", "content": "What was my last test?"},
        {"role": "assistant", "content": "You have a Hemoglobin test recorded."},
    ]
    result = HuggingFaceAIProvider().answer(
        "test_name=Hemoglobin; measured_value=13.5; unit=g/dL",
        "What was the value?",
        history=history,
    )

    assert result.text == "Your recorded hemoglobin is 13.5 g/dL."
    messages = captured["body"]["messages"]
    assert messages[0]["role"] == "system"
    assert "Hemoglobin" in messages[0]["content"]
    assert messages[1] == history[0]
    assert messages[2] == history[1]
    assert messages[3] == {"role": "user", "content": "What was the value?"}


def test_huggingface_http_error_does_not_leak_token(monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "hf_secret_do_not_leak")

    def fake_urlopen(request, timeout=0):
        raise urllib.error.HTTPError(
            request.full_url,
            502,
            "Bad Gateway",
            hdrs=None,
            fp=io.BytesIO(b"upstream error"),
        )

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    with pytest.raises(MediTechAIError, match="huggingface returned HTTP 502: upstream error") as exc_info:
        HuggingFaceAIProvider().summarize("Test text")
    assert "hf_secret_do_not_leak" not in str(exc_info.value)


def test_get_provider_returns_groq(monkeypatch):
    monkeypatch.setattr(get_settings(), "ai_provider", "groq")
    provider = get_provider()
    assert isinstance(provider, GroqAIProvider)


def test_groq_missing_key_raises(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(get_settings(), "groq_api_key", "")
    monkeypatch.setattr(get_settings(), "ai_api_key", "")
    provider = GroqAIProvider()
    with pytest.raises(MediTechAIError, match="GROQ_API_KEY is not set"):
        provider.summarize("Hemoglobin 13.5 g/dL")


def test_groq_summarize_posts_expected_payload(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_token")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-20b")
    captured = {}

    def fake_urlopen(request, timeout=0):
        captured["url"] = request.full_url
        captured["auth"] = request.headers.get("Authorization")
        captured["body"] = json.loads(request.data.decode("utf-8"))
        return _FakeResponse({"choices": [{"message": {"content": "Groq summary."}}]})

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    result = GroqAIProvider().summarize("Hemoglobin 13.5 g/dL")

    assert result.provider == "groq"
    assert result.model == "openai/gpt-oss-20b"
    assert result.text == "Groq summary."
    assert captured["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert captured["auth"] == "Bearer gsk_test_token"
    assert captured["body"]["model"] == "openai/gpt-oss-20b"

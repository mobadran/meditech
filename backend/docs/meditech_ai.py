from __future__ import annotations

import asyncio
import json
import os
import urllib.error
import urllib.request

API_URL = "https://router.huggingface.co/v1/chat/completions"
DEFAULT_MODEL = "openai/gpt-oss-20b"

_SYSTEM = (
    "You are a careful assistant that processes medical document text. "
    "Use only the supplied text. Do not invent or infer missing facts. "
    "Preserve dates, values, units, reference ranges, and uncertainty as written. "
    "Do not diagnose or recommend treatment."
)
_TASKS = {
    "summary": (
        "Summarize this medical record in clear plain language. Include the main events, "
        "dates, medications or procedures mentioned, and unclear or missing details. "
        "Do not add medical conclusions."
    ),
    "lab_extraction": (
        "Extract every lab test into JSON only using this shape: "
        '{"tests":[{"name":"","value":"","unit":null,"reference_range":null,'
        '"flag_as_written":null,"date_as_written":null,"evidence_quote":""}],"notes":[]}. '
        "Copy the text exactly where possible. Use null for information not present. "
        "Do not interpret whether a result is medically concerning."
    ),
    "validation": (
        "Compare the candidate output with the source text. Return JSON only with this shape: "
        '{"status":"PASS|REVIEW|FAIL","issues":[{"claim":"","reason":"",'
        '"source_evidence":null}],"unsupported_or_missing":[],"notes":""}. '
        "Check whether claims are supported by the source, not whether they are medically correct. "
        "Use REVIEW if the source is unclear and FAIL if an important claim conflicts with it."
    ),
}

class MediTechAIError(RuntimeError):
    """Raised when the model request fails or is not configured."""


def _post_to_huggingface(prompt: str) -> str:
    token = os.getenv("HF_TOKEN", "").strip()
    if not token:
        raise MediTechAIError("HF_TOKEN is not set. Add it to the backend environment.")

    model = os.getenv("HF_MODEL", DEFAULT_MODEL).strip()
    payload = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": _SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.1,
        "max_tokens": 1400,
    }).encode("utf-8")
    request = urllib.request.Request(
        API_URL,
        data=payload,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Do not include the token in error messages or logs.
        detail = exc.read().decode("utf-8", errors="replace")[:1200]
        raise MediTechAIError(f"Hugging Face returned HTTP {exc.code}: {detail}") from None
    except (urllib.error.URLError, TimeoutError) as exc:
        raise MediTechAIError(f"Could not reach the model API: {exc}") from None
    except (KeyError, IndexError, TypeError, json.JSONDecodeError):
        raise MediTechAIError("The model API returned an unexpected response.") from None

    try:
        return result["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise MediTechAIError("The model API response did not contain answer text.") from None


async def _ask(task: str, source_text: str, candidate_output: str | None = None) -> str:
    if not source_text or not source_text.strip():
        raise ValueError("source_text cannot be empty")
    prompt = f"TASK:\n{_TASKS[task]}\n\nSOURCE TEXT:\n{source_text.strip()}"
    if task == "validation":
        if not candidate_output or not candidate_output.strip():
            raise ValueError("candidate_output cannot be empty for validation")
        prompt += f"\n\nCANDIDATE OUTPUT:\n{candidate_output.strip()}"
    return await asyncio.to_thread(_post_to_huggingface, prompt)


async def summarize_record(source_text: str) -> str:
    """Return a plain-language summary of supplied record text."""
    return await _ask("summary", source_text)


async def extract_lab_report(source_text: str) -> str:
    """Return model-generated JSON text with lab fields copied from source text."""
    return await _ask("lab_extraction", source_text)


async def validate_output(source_text: str, candidate_output: str) -> str:
    """Return model-generated JSON text checking candidate claims against the source."""
    return await _ask("validation", source_text, candidate_output)

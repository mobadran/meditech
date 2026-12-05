from app.integrations.ai import deidentify


def test_removes_explicit_and_pattern_identifiers():
    text = "Patient Sarah Smith ID 12345678901234 phone +201001234567 email s@example.org"
    safe = deidentify(text, ["Sarah Smith"])
    assert "Sarah Smith" not in safe
    assert "12345678901234" not in safe
    assert "s@example.org" not in safe
    assert "[IDENTIFIER]" in safe
    assert "[NATIONAL_ID]" in safe
    assert "[EMAIL]" in safe


def test_identifier_matching_is_longest_first():
    assert deidentify("Ali Ahmed", ["Ali", "Ali Ahmed"]) == "[IDENTIFIER]"


"""
MediTech Terminal Menu Client (CLI)
-----------------------------------
A simple console application written with Python fundamentals only
(variables, lists, dictionaries, loops, conditionals, functions,
try/except, basic file I/O, and the built-in urllib/json modules).

It connects to the MediTech Node.js REST API so patients can:
  - Check server health and browse hospitals/clinics
  - Register/claim an account or log in
  - View and update their profile
  - View or export their medical history to a text file
  - Approve, reject, grant, or revoke organization access
  - Chat with the MediTech AI assistant
"""

import getpass
import json
import os
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_API_URL = os.environ.get("MEDITECH_API_URL", "https://meditech-xnsy.onrender.com/api/v1")


# ---------------------------------------------------------------------------
# Basic HTTP helper functions (using Python's built-in urllib & json modules)
# ---------------------------------------------------------------------------

def get_server_root(api_url):
    """Return the server base URL without the /api/v1 suffix (used for /health)."""
    cleaned = api_url.rstrip("/")
    if cleaned.endswith("/api/v1"):
        return cleaned[:-7]
    return cleaned


def send_request(url, method="GET", token="", body=None):
    """
    Send an HTTP request and return a tuple: (success, status_code, data_or_error).
    """
    headers = {"Accept": "application/json"}
    if token != "":
        headers["Authorization"] = "Bearer " + token

    payload_bytes = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        payload_bytes = json.dumps(body).encode("utf-8")

    request = urllib.request.Request(url, data=payload_bytes, headers=headers, method=method)

    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw_text = response.read().decode("utf-8")
            if raw_text == "":
                return True, response.status, {}
            return True, response.status, json.loads(raw_text)

    except urllib.error.HTTPError as error:
        raw_error = error.read().decode("utf-8", errors="replace")
        message = extract_error_message(raw_error, error.code)
        return False, error.code, message

    except urllib.error.URLError as error:
        return False, 0, "Could not connect to the server: " + str(error.reason)

    except Exception as error:
        return False, 0, "Unexpected error: " + str(error)


def extract_error_message(raw_text, status_code):
    """Read a friendly error message from the backend JSON response."""
    try:
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict) and "detail" in parsed:
            detail = parsed["detail"]
            if isinstance(detail, str):
                return detail
            if isinstance(detail, list):
                parts = []
                for item in detail:
                    if isinstance(item, dict) and "msg" in item:
                        parts.append(str(item["msg"]))
                    else:
                        parts.append(str(item))
                return "; ".join(parts)
            return str(detail)
    except Exception:
        pass
    return "Request failed with HTTP status " + str(status_code)


def api_call(session, method, path, body=None):
    """Call an API route under the configured /api/v1 base URL."""
    base = session["api_url"].rstrip("/")
    full_url = base + path
    return send_request(full_url, method=method, token=session["token"], body=body)


# ---------------------------------------------------------------------------
# Simple display helpers
# ---------------------------------------------------------------------------

def print_header(title):
    """Print a clean section banner."""
    print()
    print("=" * 55)
    print("  " + title)
    print("=" * 55)


def prompt_non_empty(label):
    """Ask the user for input until they type a non-empty value."""
    while True:
        value = input(label).strip()
        if value != "":
            return value
        print("This field cannot be empty. Please try again.")


def pause():
    """Wait for the user to press Enter before returning to the menu."""
    input("\nPress Enter to continue...")


# ---------------------------------------------------------------------------
# Public / Authentication features
# ---------------------------------------------------------------------------

def check_server_health(session):
    """Check if the Node.js backend and PostgreSQL database are reachable."""
    print_header("Server Health Check")
    health_url = get_server_root(session["api_url"]) + "/health"
    ok, status, data = send_request(health_url, method="GET")
    if ok:
        print("Server Status   :", data.get("status", "unknown"))
        print("Database Status :", data.get("database", "unknown"))
    else:
        print("Health check failed (HTTP " + str(status) + "):", data)
    pause()


def browse_organizations(session):
    """List active hospitals, clinics, and laboratories."""
    print_header("Browse Active Healthcare Organizations")
    search = input("Search by name (press Enter to list all): ").strip()
    query = urllib.parse.urlencode({"q": search, "limit": 50})
    ok, _status, data = api_call(session, "GET", "/organizations?" + query)
    if not ok:
        print("Error:", data)
        pause()
        return

    if len(data) == 0:
        print("No active organizations found.")
    else:
        print(f"\nFound {len(data)} organization(s):\n")
        for index, org in enumerate(data, start=1):
            print(f"{index}. {org.get('name')}  [{org.get('type')}]")
    pause()


def patient_login(session):
    """Log in as an existing patient and store the bearer token in session."""
    print_header("Patient Login")
    username = prompt_non_empty("Username: ")
    password = getpass.getpass("Password: ")

    body = {"username": username, "password": password}
    ok, _status, data = api_call(session, "POST", "/auth/patients/login", body=body)
    if not ok:
        print("\nLogin failed:", data)
        pause()
        return False

    session["token"] = data.get("access_token", "")
    session["patient_id"] = data.get("subject_id", "")
    session["username"] = username
    print("\nLogged in successfully as " + username + "!")
    return True


def patient_register(session):
    """Register a new patient account or claim a temporary hospital account."""
    print_header("Patient Registration / Claim Account")
    national_id = prompt_non_empty("National ID: ")
    full_name = input("Full name (optional): ").strip()
    username = prompt_non_empty("Choose a username (min 2 chars): ")
    password = getpass.getpass("Choose a password (min 10 chars): ")

    body = {
        "national_id": national_id,
        "username": username,
        "password": password,
    }
    if full_name != "":
        body["full_name"] = full_name

    ok, _status, data = api_call(session, "POST", "/auth/patients/register", body=body)
    if not ok:
        print("\nRegistration failed:", data)
        pause()
        return False

    session["token"] = data.get("access_token", "")
    session["patient_id"] = data.get("subject_id", "")
    session["username"] = username
    print("\nAccount created / claimed! You are now logged in.")
    return True


def change_server_url(session):
    """Let the user change the backend API URL."""
    print_header("Change Server URL")
    print("Current API URL:", session["api_url"])
    new_url = input("Enter new API URL (or press Enter to keep current): ").strip()
    if new_url != "":
        session["api_url"] = new_url.rstrip("/")
        print("Updated API URL to:", session["api_url"])
    pause()


# ---------------------------------------------------------------------------
# Logged-in Patient features
# ---------------------------------------------------------------------------

def view_profile(session):
    """Fetch and print the logged-in patient's profile."""
    print_header("My Profile")
    ok, _status, data = api_call(session, "GET", "/patients/me")
    if not ok:
        print("Could not load profile:", data)
        pause()
        return

    print("National ID    :", data.get("national_id") or "(not set)")
    print("Full Name      :", data.get("full_name") or "(not set)")
    print("Phone          :", data.get("phone") or "(not set)")
    print("Email          :", data.get("email") or "(not set)")
    print("Address        :", data.get("address") or "(not set)")
    print("Account Status :", data.get("account_status"))
    pause()


def update_profile(session):
    """Update one or more contact fields on the patient's profile."""
    print_header("Update My Contact Info")
    print("Leave any field blank to keep its current value.\n")
    full_name = input("Full Name : ").strip()
    phone = input("Phone     : ").strip()
    email = input("Email     : ").strip()
    address = input("Address   : ").strip()

    updates = {}
    if full_name != "":
        updates["full_name"] = full_name
    if phone != "":
        updates["phone"] = phone
    if email != "":
        updates["email"] = email
    if address != "":
        updates["address"] = address

    if len(updates) == 0:
        print("\nNo changes entered.")
        pause()
        return

    ok, _status, data = api_call(session, "PATCH", "/patients/me", body=updates)
    if ok:
        print("\nProfile updated successfully.")
    else:
        print("\nUpdate failed:", data)
    pause()


def format_history_lines(history):
    """Convert the medical history dictionary into readable lines of text."""
    lines = []
    patient = history.get("patient", {})
    org_names = history.get("organization_names", {})

    lines.append("MEDITECH MEDICAL HISTORY REPORT")
    lines.append("=" * 55)
    lines.append("Patient Name   : " + str(patient.get("full_name") or "(not set)"))
    lines.append("Account Status : " + str(patient.get("account_status") or "unknown"))
    lines.append("")

    # 1. Visits
    visits = history.get("visits", [])
    lines.append(f"--- Visits ({len(visits)}) ---")
    if len(visits) == 0:
        lines.append("  No visits recorded.")
    for item in visits:
        org = org_names.get(item.get("organization_id"), "Unknown org")
        lines.append(f"  * Date: {item.get('occurred_at')} | Org: {org}")
        if item.get("reason"):
            lines.append(f"    Reason: {item.get('reason')}")
        if item.get("notes"):
            lines.append(f"    Notes : {item.get('notes')}")
    lines.append("")

    # 2. Diagnoses
    diagnoses = history.get("diagnoses", [])
    lines.append(f"--- Diagnoses ({len(diagnoses)}) ---")
    if len(diagnoses) == 0:
        lines.append("  No diagnoses recorded.")
    for item in diagnoses:
        lines.append(f"  * {item.get('description')} [{item.get('status')}]")
    lines.append("")

    # 3. Medications
    medications = history.get("medications", [])
    lines.append(f"--- Medications ({len(medications)}) ---")
    if len(medications) == 0:
        lines.append("  No medications recorded.")
    for item in medications:
        dose = item.get("dose") or ""
        freq = item.get("frequency") or ""
        lines.append(f"  * {item.get('name')} {dose} {freq} [{item.get('status')}]".strip())
    lines.append("")

    # 4. Allergies
    allergies = history.get("allergies", [])
    lines.append(f"--- Allergies ({len(allergies)}) ---")
    if len(allergies) == 0:
        lines.append("  No allergies recorded.")
    for item in allergies:
        reaction = item.get("reaction") or "no reaction noted"
        severity = item.get("severity") or "unspecified"
        lines.append(f"  * {item.get('substance')} - {reaction} (severity: {severity})")
    lines.append("")

    # 5. Chronic Conditions
    conditions = history.get("conditions", [])
    lines.append(f"--- Conditions ({len(conditions)}) ---")
    if len(conditions) == 0:
        lines.append("  No conditions recorded.")
    for item in conditions:
        lines.append(f"  * {item.get('name')} [{item.get('status')}]")
    lines.append("")

    # 6. Lab & Scan Results
    results = history.get("results", [])
    lines.append(f"--- Lab & Scan Results ({len(results)}) ---")
    if len(results) == 0:
        lines.append("  No results recorded.")
    for item in results:
        if item.get("result_kind") == "quantitative":
            value = str(item.get("measured_value") or "")
            unit = str(item.get("unit") or "")
            ref = str(item.get("reference_range") or "n/a")
            lines.append(f"  * {item.get('test_name')}: {value} {unit} (ref: {ref})")
        else:
            lines.append(f"  * {item.get('test_name')}: {item.get('narrative')}")
    lines.append("")

    # 7. AI Summaries
    summaries = history.get("summaries", [])
    lines.append(f"--- AI Summaries ({len(summaries)}) ---")
    if len(summaries) == 0:
        lines.append("  No AI summaries generated yet.")
    for item in summaries:
        lines.append(f"  * [{item.get('created_at')}] {item.get('summary_text')}")

    return lines


def view_medical_history(session):
    """Display the patient's full medical history in the terminal."""
    print_header("My Medical History")
    path = "/patients/" + session["patient_id"] + "/history?limit=100"
    ok, _status, data = api_call(session, "GET", path)
    if not ok:
        print("Could not load medical history:", data)
        pause()
        return

    lines = format_history_lines(data)
    for line in lines:
        print(line)
    pause()


def export_medical_history(session):
    """Save the patient's medical history to a local plain-text file."""
    print_header("Export Medical History to File")
    path = "/patients/" + session["patient_id"] + "/history?limit=100"
    ok, _status, data = api_call(session, "GET", path)
    if not ok:
        print("Could not load medical history:", data)
        pause()
        return

    default_name = "meditech_history.txt"
    filename = input(f"Output filename (default: {default_name}): ").strip()
    if filename == "":
        filename = default_name

    lines = format_history_lines(data)
    try:
        with open(filename, "w", encoding="utf-8") as output_file:
            for line in lines:
                output_file.write(line + "\n")
        print("\nSaved medical history to:", os.path.abspath(filename))
    except OSError as error:
        print("\nCould not write file:", error)
    pause()


def manage_access_menu(session):
    """Sub-menu for reviewing organization access requests and permissions."""
    while True:
        print_header("Organization Access & Requests")
        print("1. View Pending Access Requests")
        print("2. Approve or Reject a Request")
        print("3. View My Authorized Organizations")
        print("4. Grant / Change Organization Access")
        print("5. Revoke Organization Access")
        print("0. Back to Patient Menu")

        choice = input("\nChoose an option: ").strip()

        if choice == "1":
            ok, _status, rows = api_call(session, "GET", "/patients/me/access-requests")
            if not ok:
                print("Error:", rows)
            elif len(rows) == 0:
                print("\nNo access requests found.")
            else:
                print()
                for index, item in enumerate(rows, start=1):
                    print(
                        f"{index}. {item.get('organization_name')} | "
                        f"Status: {item.get('status')}"
                    )
            pause()

        elif choice == "2":
            ok, _status, rows = api_call(session, "GET", "/patients/me/access-requests")
            if not ok:
                print("Error:", rows)
                pause()
                continue
            pending = [item for item in rows if item.get("status") == "pending"]
            if len(pending) == 0:
                print("\nNo pending access requests found.")
                pause()
                continue
            print()
            for index, item in enumerate(pending, start=1):
                print(
                    f"{index}. {item.get('organization_name')} | "
                    f"Status: {item.get('status')}"
                )
            selection = input("\nChoose a request number (or press Enter to cancel): ").strip()
            if selection == "":
                continue
            try:
                idx = int(selection) - 1
                if idx < 0 or idx >= len(pending):
                    print("Invalid request number.")
                    pause()
                    continue
                request_id = pending[idx].get("id", "")
            except ValueError:
                print("Please enter a valid number.")
                pause()
                continue
            decision = prompt_non_empty("Decision (approve / reject): ").lower()
            body = {"decision": decision}
            if decision == "approve":
                level = prompt_non_empty("Permission level (read / write): ").lower()
                body["level"] = level
            ok, _status, data = api_call(
                session,
                "POST",
                "/patients/me/access-requests/" + request_id + "/decision",
                body=body,
            )
            if ok:
                print("\nRequest updated:", data.get("status"))
            else:
                print("\nCould not process decision:", data)
            pause()

        elif choice == "3":
            ok, _status, rows = api_call(session, "GET", "/patients/me/organizations")
            if not ok:
                print("Error:", rows)
            elif len(rows) == 0:
                print("\nNo organization permissions on file.")
            else:
                print()
                for index, item in enumerate(rows, start=1):
                    state = "REVOKED" if item.get("revoked_at") else "ACTIVE"
                    print(
                        f"{index}. {item.get('organization_name')} | "
                        f"Level: {item.get('level')} | {state}"
                    )
            pause()

        elif choice == "4":
            search = input("Search organization by name (press Enter to list all): ").strip()
            query = urllib.parse.urlencode({"q": search, "limit": 50})
            ok, _status, orgs = api_call(session, "GET", "/organizations?" + query)
            if not ok:
                print("Error:", orgs)
                pause()
                continue
            if len(orgs) == 0:
                print("\nNo active organizations found.")
                pause()
                continue
            print()
            for index, org in enumerate(orgs, start=1):
                print(f"{index}. {org.get('name')}  [{org.get('type')}]")
            selection = input("\nChoose an organization number (or press Enter to cancel): ").strip()
            if selection == "":
                continue
            try:
                idx = int(selection) - 1
                if idx < 0 or idx >= len(orgs):
                    print("Invalid organization number.")
                    pause()
                    continue
                org_id = orgs[idx].get("id", "")
            except ValueError:
                print("Please enter a valid number.")
                pause()
                continue
            level = prompt_non_empty("Permission level (read / write): ").lower()
            ok, _status, data = api_call(
                session,
                "PUT",
                "/patients/me/organizations/" + org_id,
                body={"level": level},
            )
            if ok:
                print("\nAccess granted! Level:", data.get("level"))
            else:
                print("\nCould not grant access:", data)
            pause()

        elif choice == "5":
            ok, _status, rows = api_call(session, "GET", "/patients/me/organizations")
            if not ok:
                print("Error:", rows)
                pause()
                continue
            active_orgs = [item for item in rows if not item.get("revoked_at")]
            if len(active_orgs) == 0:
                print("\nNo active organization permissions to revoke.")
                pause()
                continue
            print()
            for index, item in enumerate(active_orgs, start=1):
                print(
                    f"{index}. {item.get('organization_name')} | "
                    f"Level: {item.get('level')}"
                )
            selection = input("\nChoose an organization number to revoke (or press Enter to cancel): ").strip()
            if selection == "":
                continue
            try:
                idx = int(selection) - 1
                if idx < 0 or idx >= len(active_orgs):
                    print("Invalid organization number.")
                    pause()
                    continue
                org_id = active_orgs[idx].get("organization_id", "")
            except ValueError:
                print("Please enter a valid number.")
                pause()
                continue
            ok, _status, data = api_call(session, "DELETE", "/patients/me/organizations/" + org_id)
            if ok:
                print("\nAccess revoked successfully.")
            else:
                print("\nCould not revoke access:", data)
            pause()

        elif choice == "0":
            return

        else:
            print("Invalid option. Please choose 0-5.")


def ai_chat_menu(session):
    """Start or resume a conversation with the patient-only MediTech AI chatbot."""
    print_header("MediTech AI Medical Assistant")
    ok, _status, conversations = api_call(session, "GET", "/patients/me/ai/conversations")
    if not ok:
        print("Could not load conversations:", conversations)
        pause()
        return

    print("0. Start a new conversation")
    for index, conv in enumerate(conversations, start=1):
        title = conv.get("title") or "Conversation"
        print(f"{index}. {title} (created: {conv.get('created_at')})")

    selection = input("\nChoose a conversation number (or press Enter to go back): ").strip()
    if selection == "":
        return

    conversation_id = ""
    if selection == "0":
        ok, _status, created = api_call(session, "POST", "/patients/me/ai/conversations", body={})
        if not ok:
            print("Could not start conversation:", created)
            pause()
            return
        conversation_id = created.get("id", "")
        print("\nStarted new conversation.")
    else:
        try:
            idx = int(selection) - 1
            if idx < 0 or idx >= len(conversations):
                print("Invalid conversation number.")
                pause()
                return
            conversation_id = conversations[idx].get("id", "")
        except ValueError:
            print("Please enter a valid number.")
            pause()
            return

        ok, _status, messages = api_call(
            session,
            "GET",
            "/patients/me/ai/conversations/" + conversation_id + "/messages",
        )
        if ok and len(messages) > 0:
            print("\n--- Previous Messages ---")
            for msg in messages:
                speaker = "You" if msg.get("role") == "user" else "MediTech AI"
                print(f"{speaker}: {msg.get('content')}\n")

    print("\nType your question below. Type 'back' to return to the menu.")
    while True:
        question = input("\nYou: ").strip()
        if question.lower() in ("back", "exit", "quit"):
            break
        if question == "":
            continue

        ok, _status, reply = api_call(
            session,
            "POST",
            "/patients/me/ai/conversations/" + conversation_id + "/messages",
            body={"content": question},
        )
        if not ok:
            print("AI Error:", reply)
            continue

        assistant_msg = reply.get("assistant_message", {})
        print("\nMediTech AI:", assistant_msg.get("content", "(no response)"))


def logout(session):
    """Revoke the active token on the server and clear local session state."""
    api_call(session, "POST", "/auth/logout", body={})
    session["token"] = ""
    session["patient_id"] = ""
    session["username"] = ""
    print("\nYou have been logged out.")
    pause()


# ---------------------------------------------------------------------------
# Menus & program entry point
# ---------------------------------------------------------------------------

def patient_menu(session):
    """Main menu shown after a patient logs in."""
    while session["token"] != "":
        print_header("MediTech Patient Menu (" + session["username"] + ")")
        print("1. View My Profile")
        print("2. Update My Contact Info")
        print("3. View My Medical History")
        print("4. Export Medical History to Text File")
        print("5. Manage Organization Access & Requests")
        print("6. AI Medical Assistant Chat")
        print("7. Logout")

        choice = input("\nChoose an option: ").strip()

        if choice == "1":
            view_profile(session)
        elif choice == "2":
            update_profile(session)
        elif choice == "3":
            view_medical_history(session)
        elif choice == "4":
            export_medical_history(session)
        elif choice == "5":
            manage_access_menu(session)
        elif choice == "6":
            ai_chat_menu(session)
        elif choice == "7":
            logout(session)
        else:
            print("Invalid option. Please choose 1-7.")


def main():
    """Program entry point: show the main menu in a loop until the user exits."""
    session = {
        "api_url": DEFAULT_API_URL.rstrip("/"),
        "token": "",
        "patient_id": "",
        "username": "",
    }

    while True:
        print_header("MediTech Terminal Menu Client")
        print("Connected API:", session["api_url"])
        print()
        print("1. Patient Login")
        print("2. Register / Claim Patient Account")
        print("3. Browse Active Hospitals & Clinics")
        print("4. Check Server Health")
        print("5. Change Server URL")
        print("0. Exit")

        choice = input("\nChoose an option: ").strip()

        if choice == "1":
            if patient_login(session):
                patient_menu(session)
        elif choice == "2":
            if patient_register(session):
                patient_menu(session)
        elif choice == "3":
            browse_organizations(session)
        elif choice == "4":
            check_server_health(session)
        elif choice == "5":
            change_server_url(session)
        elif choice == "0":
            print("\nGoodbye!")
            break
        else:
            print("Invalid option. Please choose 0-5.")


if __name__ == "__main__":
    main()

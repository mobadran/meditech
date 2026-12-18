# MediTech CLI — Code Explanation (`cli/meditech_cli.py`)

This document explains the logic and structure of `cli/meditech_cli.py` function by function, focusing on **what each part does, how it works, and how the pieces connect** to the MediTech Node.js backend.

---

## 1. Big Picture: How the Program Works

`cli/meditech_cli.py` is a console client that talks to the MediTech REST API over HTTP using JSON. Instead of storing any medical data locally, it acts as a thin user interface:

1. **`main()`** creates a single `session` dictionary that holds the active state:
   - `api_url`: base URL of the backend API (defaults to `MEDITECH_API_URL` or `http://127.0.0.1:8000/api/v1`)
   - `token`: bearer session token returned after login/registration (empty string when logged out)
   - `patient_id`: UUID of the logged-in patient
   - `username`: display name for the patient menu banner
2. **`main()`** passes that `session` dictionary into every feature function so login state and server URL stay shared across the whole program without using global variables.
3. Every API call flows through a single pipeline:
   **Feature function** -> `api_call()` -> `send_request()` -> Node.js backend -> returns `(ok, status_code, data_or_error)`.
4. When `patient_login()` or `patient_register()` succeeds, it populates `session["token"]` and hands control to `patient_menu(session)`, which loops until `logout(session)` clears `session["token"]`.

### Standard Library Modules Used
- `urllib.request`, `urllib.error`, `urllib.parse`: build URLs/query strings, send HTTP requests (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`), and catch HTTP/network errors.
- `json`: serialize Python dicts into JSON request bodies and parse JSON responses back into Python dicts/lists.
- `getpass`: read passwords from the terminal without echoing characters on screen.
- `os`: read `MEDITECH_API_URL` from environment variables and resolve the absolute path of exported files.

---

## 2. HTTP Helper Layer (Lines 31–100)

All networking logic is isolated in four helper functions so the rest of the program never deals with raw sockets, headers, or JSON encoding.

### `get_server_root(api_url)`
- **What it does:** Derives the server root URL for calling `/health`.
- **How it works:** Strips any trailing `/` from `api_url`, and if the URL ends with `/api/v1`, slices off the last 7 characters (`cleaned[:-7]`) because `/health` is mounted at the server root, not under `/api/v1`.

### `send_request(url, method="GET", token="", body=None)`
- **What it does:** Performs one HTTP request and returns a consistent 3-value tuple: `(success, status_code, data_or_error)`.
- **How it works:**
  1. Sets the `Accept: application/json` header. If `token` is non-empty, attaches `Authorization: Bearer <token>`.
  2. If `body` is provided, sets `Content-Type: application/json` and encodes `json.dumps(body)` into UTF-8 bytes.
  3. Sends the request with a 30-second timeout via `urllib.request.urlopen`.
  4. On success (`2xx`), decodes the UTF-8 response body and parses it with `json.loads()` (returning `{}` if the body is empty), returning `(True, response.status, parsed_data)`.
  5. On failure, catches three cases so the CLI never crashes:
     - `HTTPError` (4xx/5xx from the server): reads the error body, formats it using `extract_error_message()`, and returns `(False, error.code, message)`.
     - `URLError` (server offline, wrong host, no internet): returns `(False, 0, "Could not connect...")`.
     - Any other `Exception`: returns `(False, 0, "Unexpected error...")`.

### `extract_error_message(raw_text, status_code)`
- **What it does:** Turns the backend's JSON error body into a readable string for the user.
- **How it works:** Parses `raw_text` as JSON and checks for the backend's `"detail"` key.
  - If `"detail"` is a string (e.g. `"Invalid credentials"`), returns it directly.
  - If `"detail"` is a list of validation errors (e.g. `422` field errors), extracts each item's `"msg"` field and joins them with `"; "`.
  - If parsing fails or `"detail"` is missing, falls back to `"Request failed with HTTP status <code>"`.

### `api_call(session, method, path, body=None)`
- **What it does:** Convenience wrapper around `send_request()` for all `/api/v1/...` routes.
- **How it works:** Joins `session["api_url"]` (without trailing slash) with `path` and automatically passes `session["token"]` so individual feature functions do not have to repeat URL building or token wiring.

---

## 3. Terminal Display & Input Helpers (Lines 106–126)

### `print_header(title)`
- **What it does:** Prints a formatted 55-character `=` banner around `title` to visually separate each screen/menu in the terminal.

### `prompt_non_empty(label)`
- **What it does:** Forces the user to enter a non-blank value for required fields (such as username, national ID, or organization ID).
- **How it works:** Loops until `input(label).strip()` is not empty, printing a reminder whenever the user submits blank input.

### `pause()`
- **What it does:** Halts execution with `"Press Enter to continue..."` so the user can read output before the menu redraws.

---

## 4. Public & Authentication Features (Lines 132–224)

These functions are available from the initial main menu before logging in.

### `check_server_health(session)`
- **What it does:** Verifies that both the Node.js API server and PostgreSQL database are reachable.
- **How it works:** Builds `<server_root>/health` using `get_server_root()`, calls `send_request()` with `GET`, and prints `status` and `database` from the JSON response (or the error message if unreachable).

### `browse_organizations(session)`
- **What it does:** Lets anyone search or list active hospitals, clinics, and laboratory centers.
- **How it works:** Prompts for an optional search term, URL-encodes `{"q": search, "limit": 50}` with `urllib.parse.urlencode()`, calls `GET /organizations?...`, and prints each organization's name, type, and UUID (which a patient can later copy to grant access).

### `patient_login(session)`
- **What it does:** Authenticates an existing patient and populates `session`. Returns `True` on success or `False` on failure.
- **How it works:** Reads `username` (via `prompt_non_empty`) and `password` (hidden via `getpass.getpass`), sends `POST /auth/patients/login`, and if `ok` is `True`, saves `access_token`, `subject_id`, and `username` into `session`.

### `patient_register(session)`
- **What it does:** Creates a new patient account or claims an unclaimed temporary account created by a hospital, then logs the patient in immediately.
- **How it works:** Collects `national_id`, optional `full_name`, `username`, and hidden `password`. Builds the JSON body (only adding `"full_name"` if non-empty), calls `POST /auth/patients/register`, and on success stores the returned `access_token` and `subject_id` in `session` and returns `True`.

### `change_server_url(session)`
- **What it does:** Allows switching the target backend at runtime (e.g., from localhost to Render) without restarting the CLI.
- **How it works:** Prints the current `session["api_url"]`, reads a new URL, and if non-empty replaces `session["api_url"]` after stripping any trailing `/`.

---

## 5. Logged-In Patient Features (Lines 230–590)

Every function below requires a valid `session["token"]` and is triggered from `patient_menu()`.

### `view_profile(session)`
- **What it does:** Displays the logged-in patient's profile and account status.
- **How it works:** Calls `GET /patients/me` and prints `id`, `full_name`, `phone`, `email`, `address` (showing `"(not set)"` for empty/null values), and `account_status` (`claimed` or `temporary`).

### `update_profile(session)`
- **What it does:** Partially updates the patient's contact details without overwriting unchanged fields.
- **How it works:** Prompts for `full_name`, `phone`, `email`, and `address`, adding **only non-empty inputs** into an `updates` dictionary. If `updates` is empty, it skips the API call; otherwise it sends `PATCH /patients/me` with only the modified fields.

### `format_history_lines(history)`
- **What it does:** Transforms the backend's nested medical history JSON into a clean list of formatted text lines.
- **How it works:**
  1. Reads `patient` metadata and the `organization_names` ID-to-name lookup map from `history`.
  2. Builds a `lines` list across 7 clinical sections in order:
     - **Visits**: resolves each visit's `organization_id` to its human-readable name via `org_names.get(...)`, and includes optional `reason` and `notes`.
     - **Diagnoses**: prints description and status.
     - **Medications**: combines name, dose, frequency, and status.
     - **Allergies**: prints substance, reaction, and severity with readable fallbacks.
     - **Conditions**: prints condition name and status.
     - **Lab & Scan Results**: branches on `result_kind` — for `"quantitative"` results it formats `measured_value`, `unit`, and `reference_range`; for `"narrative"` results it prints `narrative`.
     - **AI Summaries**: prints creation timestamp and `summary_text`.
  3. **Why it is a separate function:** Both `view_medical_history()` (screen output) and `export_medical_history()` (file output) reuse `format_history_lines()` so the formatting logic exists in only one place.

### `view_medical_history(session)`
- **What it does:** Fetches and prints the patient's medical history in the terminal.
- **How it works:** Calls `GET /patients/<patient_id>/history?limit=100`, passes the response to `format_history_lines()`, and prints each returned line.

### `export_medical_history(session)`
- **What it does:** Saves the patient's full medical history to a local plain-text file.
- **How it works:** Calls `GET /patients/<patient_id>/history?limit=100`, asks for an output filename (defaulting to `meditech_history.txt`), formats the report using `format_history_lines()`, and writes every line with UTF-8 encoding inside a `try / except OSError` block, printing the full saved path via `os.path.abspath()`.

### `manage_access_menu(session)`
- **What it does:** Runs a dedicated sub-menu for controlling which healthcare organizations can access the patient's records.
- **How it works:** Loops over 6 choices until the user selects `0` to return:
  - **Option 1 (`GET /patients/me/access-requests`)**: lists all access requests sent by hospitals/clinics along with their status and request ID.
  - **Option 2 (`POST /patients/me/access-requests/<request_id>/decision`)**: collects a request ID and decision (`approve` or `reject`). If `"approve"`, also asks for the permission level (`read` or `write`) and includes it in the request body.
  - **Option 3 (`GET /patients/me/organizations`)**: lists the patient's full grant history, labeling each entry `REVOKED` if `revoked_at` is set or `ACTIVE` otherwise.
  - **Option 4 (`PUT /patients/me/organizations/<org_id>`)**: directly grants or updates an organization's permission level (`read` or `write`).
  - **Option 5 (`DELETE /patients/me/organizations/<org_id>`)**: revokes the active grant for the specified organization ID.

### `ai_chat_menu(session)`
- **What it does:** Provides an interactive multi-turn chat loop with the patient-only MediTech AI assistant.
- **How it works:**
  1. Calls `GET /patients/me/ai/conversations` and displays existing conversations alongside option `0` ("Start a new conversation").
  2. If the user picks `0`, calls `POST /patients/me/ai/conversations` to create a new conversation and stores its returned `id`.
  3. If the user picks an existing conversation number, validates that the input is an integer in range, fetches prior messages via `GET /patients/me/ai/conversations/<id>/messages`, and prints the transcript labeled `"You"` / `"MediTech AI"`.
  4. Enters a chat loop that sends each typed question to `POST /patients/me/ai/conversations/<id>/messages` and prints `reply["assistant_message"]["content"]` until the user types `back`, `exit`, or `quit`.

### `logout(session)`
- **What it does:** Ends the session on both the backend and the CLI.
- **How it works:** Calls `POST /auth/logout` to revoke the current bearer token in PostgreSQL, then resets `session["token"]`, `session["patient_id"]`, and `session["username"]` to `""`. Clearing `session["token"]` causes `patient_menu()`'s loop condition (`while session["token"] != ""`) to exit back to `main()`.

---

## 6. Menu Controllers & Entry Point (Lines 596–670)

### `patient_menu(session)`
- **What it does:** Displays the 7-option logged-in patient dashboard and dispatches each selection to its corresponding feature function.
- **How it works:** Loops as long as `session["token"] != ""`. Choosing option `7` calls `logout(session)`, which clears the token and exits the loop cleanly back to the main menu.

### `main()`
- **What it does:** Entry point of the application.
- **How it works:** Initializes the `session` dictionary with `DEFAULT_API_URL`, then runs the top-level menu loop (Login, Register/Claim, Browse Organizations, Health Check, Change Server URL, Exit). When `patient_login()` or `patient_register()` returns `True`, `main()` immediately enters `patient_menu(session)`. Option `0` breaks out of the loop and terminates the program.

---

## 7. Quick Reference for Project Discussion

- **How does the CLI stay authenticated across requests?**
  When login or registration succeeds, the backend returns a bearer `access_token`. The CLI stores it in `session["token"]`, and `api_call()` automatically attaches `Authorization: Bearer <token>` on every subsequent request until `logout()` revokes and clears it.
- **Why does `send_request()` return `(ok, status, data)` instead of raising exceptions?**
  Returning a tuple keeps every feature function simple and predictable: each caller only checks `if not ok:` and prints the friendly error message instead of duplicating `try/except` network blocks in every menu option.
- **Why doesn't the CLI need CSRF tokens?**
  The backend enforces CSRF only for cookie-authenticated browser sessions (`web/`). The CLI uses `Authorization: Bearer` tokens (just like the Flutter mobile app), which bypass cookie CSRF checks by design.
- **How does the CLI avoid duplicate code between viewing and exporting history?**
  Both `view_medical_history()` and `export_medical_history()` call `format_history_lines()` to build the exact same report lines; one prints them to the console, and the other writes them to a `.txt` file.

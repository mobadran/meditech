# MediTech Python CLI (`cli/`)

This is the **only Python component** in the MediTech monorepo. It is a beginner-friendly terminal menu client written strictly with **Python fundamentals** and the Python standard library (zero external packages).

## How to run

Make sure the Node.js backend is running (default: `http://127.0.0.1:8000/api/v1`), then run:

```sh
python cli/meditech_cli.py
```

To point the CLI at another backend URL (such as a deployed server), set `MEDITECH_API_URL` or use option `5` in the main menu:

```sh
MEDITECH_API_URL=https://meditech-xnsy.onrender.com/api/v1 python cli/meditech_cli.py
```

## Features

- Check backend and database `/health`
- Browse active hospitals, clinics, and laboratory centers
- Register a new patient account or claim a temporary account
- Log in and log out with bearer sessions
- View and update patient contact profile
- View medical history (visits, diagnoses, medications, allergies, conditions, lab results, AI summaries)
- Export medical history to a plain-text file
- Review, approve, reject, grant, or revoke organization access permissions
- Chat with the patient-only AI assistant

## Python fundamentals demonstrated

- **Variables & dictionaries**: `session` dictionary stores the API URL, token, patient ID, and username.
- **Lists & `for` loops**: iterating over organizations, visits, diagnoses, medications, lab results, and chat messages.
- **`while` loops & `if / elif / else`**: interactive text menus and input validation.
- **Functions**: small, single-purpose functions for each menu action and API call.
- **Error handling (`try / except`)**: catching HTTP errors, connection errors, invalid menu numbers, and file write errors.
- **File I/O (`with open(...)`)**: exporting the patient's formatted medical history to a `.txt` file.

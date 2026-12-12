# MediTech clinical workspace

MediTech is a React and TypeScript frontend for organization and admin workflows, patient charts, clinical records, medical files, and audit review. Backend requests use a shared client and route registry so the API team can align paths and contracts in one place.

## Start the app

Use Node.js with pnpm. From the repository root:

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Vite serves the app at `http://localhost:3000`. The default API base is `/api/v1`, so the backend must be available on the same origin through a reverse proxy, or the local environment must point `VITE_API_BASE_URL` at the backend's full API URL. Restart Vite after changing the environment file.

For example, a backend listening on port 8000 can be configured with:

```env
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

The frontend does not define a Vite development proxy. For a cross-origin API, configure backend CORS and cookie settings as described in [the API integration guide](docs/API_INTEGRATION.md).

## Check changes

```sh
pnpm typecheck
pnpm build
```

## Integration guide

Read [docs/API_INTEGRATION.md](docs/API_INTEGRATION.md) before connecting a backend. It lists the frontend's current endpoint paths, payloads, response assumptions, cookie and CSRF behavior, and the contract questions to verify against the backend's OpenAPI schema.

Route construction lives in `src/api/routes.ts`. Request transport, credentials, CSRF headers, error handling, and file downloads live in `src/api/client.ts`. Session parsing and login/logout behavior live in `src/app/AuthContext.tsx`. Feature-level query and mutation handling remains in `src/features/`.

## Demo preview

Choose **Demo preview** on the sign-in page to inspect the interface without a backend. Demo records are synthetic. Demo mutations are not persisted to the API or to a medical record.

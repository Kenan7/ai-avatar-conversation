# Persona Voice Arena

A lean proof-of-concept web game where the user talks to a role-based AI avatar. It includes:

- A Three.js animated avatar with idle, thinking, listening, and speaking states.
- Three hardcoded personas in `src/roles.ts`.
- Text demo mode with browser speech synthesis.
- Hume EVI voice integration through a local Vite token endpoint.

## Run

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`.

## Hume Setup

Create `.env` from `.env.example` and add:

```bash
HUME_API_KEY=...
HUME_SECRET_KEY=...
```

Optional:

```bash
VITE_HUME_CONFIG_ID=...
VITE_HUME_VOICE_ID=...
```

The browser calls `/api/hume-token`, and Vite exchanges your Hume API key plus secret key for a short-lived access token. The secret key is not shipped to the client.

## Notes

The role prompts live in `src/roles.ts`. When a Hume voice call starts, the active role prompt is sent as session settings/context so the voice session can follow the selected game persona.

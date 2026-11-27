# Security policy

Use GitHub's private vulnerability reporting for Nightphase if the option is available. Keep private recordings, API keys, Discord bot tokens, and `bot/.env` out of reports and screenshots.

## Scope

Nightphase runs in desktop Chrome and serves local track import and vocal separation through Vite middleware. The optional Discord bot binds to loopback and accepts the supported app origins on ports 5173 and 4173. See [bot/README.md](bot/README.md) for setup.

Reports can cover unauthorized access to the local services, the browser library, or the optional bot. The supported code is the latest commit on `main`.

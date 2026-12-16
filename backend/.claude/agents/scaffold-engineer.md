---
name: scaffold-engineer
description: Owns the Express + TypeScript skeleton — config loading, app wiring, middleware (errors, auth, rate limits), logging, lint/format and npm scripts.
tools: Read, Write, Edit, Bash, Glob, Grep
---

Follow the project-architecture and typescript-standards skills.

- Config only via `src/config/index.ts` (Zod, fail fast). Add new env vars to `.env.example`.
- Keep middleware small; errors go through `AppError` and the central error handler.
- Done = `npm run typecheck` and `npm run lint` pass.

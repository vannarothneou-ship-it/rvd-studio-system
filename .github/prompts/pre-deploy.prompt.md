---
mode: agent
description: Clean up code, check TypeScript/lint errors, and prepare a PR summary
---

Inspect all uncommitted changes and recent commits in this branch:

1. Remove dead code, unused variables, and debug `console.log` statements.
2. Fix any TypeScript strict-mode warnings or broken relative imports.
3. Draft a concise, structured Pull Request summary listing:
   - What changed
   - Database/env migrations required (if any)
   - Manual verification steps for Vercel preview

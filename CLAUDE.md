# leo_claude_mod

## When a change is done

Once a change works (tests pass, `docs/preview.png` redrawn when the drawing changed), always finish it without asking:

1. Bump `version` in `.claude-plugin/plugin.json`, or `claude plugin update` won't pick the change up.
2. Commit on `main` and push to `origin`.
3. Update the installed plugin on this Mac:

   ```bash
   claude plugin marketplace update quango2304
   claude plugin update leo-mods@quango2304
   ```

   The update applies from the next new session.

## Checks

- Tests: `claude plugin test .` (`~/.local/bin/claude` when `claude` isn't on the PATH).
- Typings: `claude plugin validate .`
- Preview: `bun scripts/preview.ts` redraws `docs/preview.png` and `docs/mascots.png` (needs Bun and Google Chrome).

# Legal documents

This folder holds the Terms of Service and the Privacy Policy that PatchPlanner shows at `/terms` and `/privacy`. The files here are the source. The server keeps a copy in `backend/internal/legal/docs/`, and a test fails when the two copies differ.

| File | What it is |
|---|---|
| `terms-of-service.md` | The Terms of Service |
| `privacy-policy.md` | The Privacy Policy |
| `terms-of-service.changes.md` | The change note for each new version of the terms (optional) |
| `privacy-policy.changes.md` | The change note for each new version of the policy (optional) |

## Fix a typo without a new version

Use this when the change does not change what a person agrees to.

1. Edit the file. Do not change its version line.
2. Run `make sync-legal` from the repository root.
3. Commit both copies and deploy.

Nobody is asked to accept again.

## Publish a new version

Every signed-in person must accept a new version before they can use the app again. The app shows the accept step from the effective date.

1. Edit the document.
2. Change its version line. Increase the number by one and set the date when the version takes effect:

   ```
   **Version 2 · Effective 2027-02-01**
   ```

   Keep the exact form: two asterisks, the word `Version`, the number, ` · Effective `, a date as YYYY-MM-DD, two asterisks. The server stops at start when it cannot read this line.
3. Write the change note. Add a section to `<document>.changes.md`, and create the file if it does not exist:

   ```
   ## Version 2

   - Accounts may own at most 200 events.
   - We give 60 days' notice before a paid tier, not 30.
   ```

   Two or three short lines are enough. The accept step shows them under "What changes in version 2". It also tells the reader that the full text is what they accept.
4. Run `make sync-legal` from the repository root.
5. Run `cd backend && go test ./internal/legal/`.
6. Commit and deploy.

If you deploy before the effective date, the new text is on `/terms` and `/privacy` at once, and new accounts accept it. Existing accounts are not stopped until the effective date. Tell people about the change in advance yourself. The app sends no email.

Change one document at a time or both at once. One accept step covers both.

## Rules for the text

The page renders a small part of Markdown. Use only:

- Headings with `#` (the title, once), `##` and `###`
- Paragraphs, and lists with `- `
- Tables with `|`
- `**bold**`, `*italic*` and `[links](/privacy)`

The page does not show HTML comments (`<!-- -->`). Use them for notes to yourself.

Do not rename the files. The server looks for these exact names.

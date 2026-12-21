## 1. Texts

- [x] 1.1 `legal/` edits: terms opening and §11, privacy §7 button name; `legal/README.md`
- [x] 1.2 `internal/legal`: embedded mirror, parser (title, version line, body, change notes), `InForce`; `make sync-legal`
- [x] 1.3 Tests: parse both real files; mirror equals `legal/`; version in force before and after the date; change note lookup

## 2. Schema and data access

- [x] 2.1 Migration 065 (up and down): `terms_acceptances`
- [x] 2.2 `db/terms.go`: insert acceptance, latest acceptance, all acceptances
- [x] 2.3 `db/account.go`: account summary (counts, shared events with members), `DeletedOnDecline`
- [x] 2.4 `db/export.go`: FK closures from `events` and `inventories`, nested-subquery row selection, account/sign-ins/memberships
- [x] 2.5 Tests (in `api/account_test.go`, through the API): the inventory file holds no event tables; an event export holds a stage-plot element and an input source; another owner's event content is absent; delete removes sessions and acceptances

## 3. API

- [x] 3.1 `GET /legal/{doc}` (public)
- [x] 3.2 `RequireAcceptance` middleware with the exempt paths; `/auth/me` carries acceptance and `needsAcceptance`
- [x] 3.3 `api/account.go`: summary, accept (409 on stale versions), decline, export (export limit), delete (403 admin); audit kind `deleted_own_account`
- [x] 3.4 API tests: gate 403 and exemptions; accept; decline deletes a new empty account and keeps one with events; export ZIP file list and contents; admin self-delete refused; delete ends sessions and writes one audit row without the email

## 4. Frontend

- [x] 4.1 `lib/legalMarkdown.ts` and tests
- [x] 4.2 `api/legal.ts`, `api/account.ts`; `CurrentUser` gains acceptance; `client.ts` reloads on `terms_not_accepted`
- [x] 4.3 `pages/Legal.tsx`: reading page, desk rail, phone stacking; routes `/terms`, `/privacy`
- [x] 4.4 `components/AcceptStep.tsx` in `RootGate`: first-time and changed cases, decline
- [x] 4.5 `pages/Account.tsx` and `DeleteAccountDialog`; `ConfirmDialog` pinned footer
- [x] 4.6 Entrances: header name link, sidebar legal links, More's Account row and legal links, Login links and notes, start page footer; `lib/admin.ts` kind label
- [x] 4.7 Vitest: markdown parse; accept step both cases; delete sentences with and without shared events; admin has no delete button; nav links present

## 5. Design and close-out

- [x] 5.1 `design/`: patterns.md reading page, §5, §6, §7a; tokens.md §2, §4; components.md ConfirmDialog
- [x] 5.2 Gates, plus golangci-lint
- [x] 5.3 Browser walk on a DB copy (desk and phone width)
- [x] 5.4 Reviewer pass; fix findings
- [x] 5.5 ROADMAP.md: Slice 61 status and outcome

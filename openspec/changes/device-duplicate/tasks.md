## 1. Naming

- [ ] 1.1 Add `nextCopyName(name, taken)` to `frontend/src/lib/utils.ts`
- [ ] 1.2 Test it: a trailing number, used numbers skipped, a name with no number, zero padding, no space before the number

## 2. Duplicate button

- [ ] 2.1 In `DeviceSection.tsx`, add a ghost xs Duplicate button before Edit in the `GearTop` actions, hidden when `readOnly`
- [ ] 2.2 On press, call `onCreate` with the row's item, counts, connectors, a cloned profile, the next copy name and the staggered position
- [ ] 2.3 Test in `DeviceSection.test.tsx`: Duplicate shown when editable and absent when read-only

## 3. Close out

- [ ] 3.1 Run the Gates (backend and frontend)
- [ ] 3.2 Independent review against the spec
- [ ] 3.3 Record the change in `ROADMAP.md`

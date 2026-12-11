# Changes in this copy

This is a fork of [abbsol/obsidian-activity-timeline](https://github.com/abbsol/obsidian-activity-timeline)
(0BSD) with a few personal changes. Upstream is `upstream`, this work is on `custom`.

| Change | Where |
| --- | --- |
| Smaller header, chips, cards and time/icon column; narrower summary panel | `styles.css` |
| Summary panel can be hidden with the chevrons button; the choice is saved as `sidebarCollapsed` | `src/ui.ts`, `src/view.ts`, `src/types.ts` |
| Filter chips accumulate instead of replacing each other; All clears the selection | `src/view.ts`, `src/ui.ts`, `src/aggregate.ts` |
| User-defined filter chips (tag / folder / text in path or title) | `src/types.ts`, `src/settings.ts`, `src/view.ts`, `src/ui.ts` |
| Tasks filter has Completed / Open / Dropped sub-filters | `src/ui.ts`, `src/types.ts` |
| New open tasks are recorded as `task-added` events (setting: Show new open tasks) | `src/classify.ts`, `src/settings.ts` |
| Closing a task replaces its "added" card, so a card always shows the task's current state | `src/store.ts` |
| Created / deleted / task events use ids that do not depend on when they were seen, and old duplicates are collapsed on load | `src/classify.ts`, `src/store.ts` |

## Installing

```bash
npm install
./scripts/install.sh                      # defaults to the Dropbox/Notes vault
./scripts/install.sh "/path/to/other vault"
```

The script builds and copies `main.js`, `manifest.json` and `styles.css` into
`<vault>/.obsidian/plugins/activity-timeline/`. `data.json` and `events.jsonl` are left alone.

## Keeping it from being overwritten

Do not add this plugin to BRAT through another repository, and do not update it from the
community list: both replace `main.js`. Install it from this repository's own releases
(`j3hn/obsidian-activity-timeline`), or run `./scripts/install.sh` after changing something.

The **+** chip in the filter row opens **Settings → Activity Timeline**, where the custom
filter chips are edited.

## Merging upstream

```bash
git fetch upstream --tags
git merge 0.1.x        # resolve in src/, then npm test && npm run build
```

The edits are small and kept close to the original functions, so a three-way merge should
usually work. `styles.css` is the most likely conflict: everything is numeric changes.

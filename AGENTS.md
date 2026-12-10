# Working in this repository

Read the `m3te` skill before committing. The short version:

- Commit author is always `j3hn <41158963+j3hn@users.noreply.github.com>`, so
  the work lands on John's contribution graph.
- Commit committer and pull request author are always m3te (`autom3te`), so the
  pull request can only be approved by John.
- Only John approves and merges. Never approve, merge, dismiss a review, or
  force-push. Never push to a default branch.
- Run `eval "$(m3te-identity env)"` before the first commit, and
  `m3te-check-repo` before starting work, in every session.

Merge with a merge commit or a rebase. Squash rewrites the author to the pull
request opener and loses John's contribution credit.

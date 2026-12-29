# diff-review

Review diffs beside Codex, Claude Code or Pi in Rex. Select lines and write a comment to put a short token in the agent's prompt. When you submit the prompt, the agent's integration expands each token into the comment and the selected code.

## What it shows

The viewer has five modes, switched with `m` or the number keys `1`–`5`:

| Mode | Shows |
| --- | --- |
| Worktree | Uncommitted changes. |
| Branch | Everything since a base you pick with `b`. |
| Commit | One commit's changes. |
| Turn | What one turn changed, including files changed through Bash. |
| Since review | What changed after you last sent comments, so you can check how the agent answered them. |

`a` lists what the diff adds to the code's structure, such as new files, types, functions, database columns, bool flags and dependencies, with a count of each at the top. Picking one jumps to its line and opens a comment there, so you can question whether it should exist before reading the rest. It matches declarations in added lines, and leaves out one the same file also removes, since that is an edit rather than an addition.

Files can be shown in a tree by folder or grouped by change. Grouping (`o`) asks Haiku, through `claude -p`, to sort the changed files into the parts a reviewer would read together and order them the way the author would explain the change. Markdown files have a rendered preview (`v`) that draws Mermaid diagrams as text, and you can comment on the preview as well as the source.

## Requirements

- [Bun](https://bun.sh) to run the built binary, and Node 22 or later with npm to build it.
- Git.
- Rex for opening beside the agent and typing comment tokens into its prompt. Without Rex the viewer still runs in the current terminal, and tells you which token to type yourself.
- The `claude` CLI on your PATH, only for grouping.

## Install

```sh
npm install
npm run build
ln -s "$PWD/dist/diff-review.mjs" ~/.local/bin/diff-review
```

### Codex CLI

Merge these commands into `~/.codex/hooks.json`, keeping any existing hooks. Open `/hooks` in Codex and trust the new commands. See [Codex hooks](https://developers.openai.com/codex/hooks/) for details.

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          { "type": "command", "command": "diff-review hook prompt-submit", "timeout": 15 },
          { "type": "command", "command": "diff-review hook turn-start", "timeout": 15 }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "diff-review hook stop", "timeout": 15 }]
      }
    ],
    "Interrupt": [
      {
        "hooks": [{ "type": "command", "command": "diff-review hook stop", "timeout": 15 }]
      }
    ]
  }
}
```

`Interrupt` saves edits made before you stopped a turn.

### Pi

Install the extension alongside the binary, then run `/reload` in Pi.

```sh
mkdir -p ~/.pi/agent/extensions
cp integrations/diff-review.ts ~/.pi/agent/extensions/
```

In interactive Pi sessions, the extension snapshots the worktree before a prompt runs and when the agent settles, including retries and queued follow-ups. It also expands comment tokens. Use `/diff-review turn` to open the latest turn and `b` to pick an earlier one.

### Claude Code

Add these hooks to `~/.claude/settings.json`. Claude waits for `prompt-submit` to supply the comment text. The other two hooks record turns in the background.

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          { "type": "command", "command": "diff-review hook prompt-submit", "timeout": 15 },
          { "type": "command", "command": "diff-review hook turn-start", "async": true }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "diff-review hook stop", "async": true }]
      }
    ]
  }
}
```

Without the hooks the viewer still works for Worktree, Branch and Commit, but comments are never expanded for Claude and Turn mode has nothing to show.

## Usage

Run `diff-review` in a Rex pane in the same worktree as your agent. The viewer prefers an agent in the same tab. From inside Claude Code, `! diff-review` opens the viewer to the right. You can pass a mode, such as `diff-review branch`.

```
diff-review [worktree|branch|commit|turn|review]
diff-review --here [mode] [--agent-pane ID]
diff-review hook prompt-submit|turn-start|stop
```

`--here` keeps the viewer in the current terminal. Use `--agent-pane ID` to target a specific Rex pane when several agents are open. `--claude-pane` still works as an alias.

To comment, click a line, or drag or shift-click to select a range, then write the comment in the box that opens. Its token, such as `[#3 git.ts:L40-52]`, appears in the agent's prompt. You can write around it and send several comments at once.

### Keys

| Key | Action |
| --- | --- |
| `j` `k`, arrows, `space`, `pageup` `pagedown`, `g` `G` | Scroll |
| `h` `l` | Scroll sideways |
| `n` `p` (or `]` `[`) | Next or previous change |
| `J` `K` | Next or previous file |
| `/` | Search files |
| `a` | What the diff adds |
| `x` | Mark the file viewed |
| `e` | Expand all hidden context |
| `m`, `1`–`5` | Change mode |
| `b` | Pick the base, commit or turn for the current mode |
| `s` | Side by side or unified |
| `t` | File tree |
| `o` | Group by change; `O` regroups |
| `#` | Line numbers |
| `w` | Wrap long lines |
| `v` | Markdown preview |
| `r` | Refresh |
| `V` | View menu |
| `q` | Quit |

## How it works

The viewer and the hooks share state through JSON files in `.git/diff-review/` of each worktree: comments not yet sent, recorded turns, each session’s turn in progress, files marked viewed, and the last review point. The `turn-start` hook snapshots the worktree when a prompt is sent and `stop` records the turn when the agent finishes, so Turn mode sees every file change regardless of which tool made it. When a prompt carries comment tokens, `prompt-submit` returns their text as additional context for the agent, removes them from the pending list, and snapshots the worktree as the start of Since review mode.

Display options and file groupings are cached under `$XDG_CACHE_HOME/diff-review` (or `~/.cache/diff-review`).

The source is in `src/`: `main.ts` reads arguments, `app.ts` sets up the terminal and Rex, `controller.ts` holds the review state, `git.ts` builds listings and diffs, `hooks.ts` handles prompt and turn hooks, and `viewer.ts` with `src/viewer/` draws everything. `vendor/grok-mermaid` is a modified copy of [grok-mermaid](https://github.com/xl0/grok-mermaid) used for the diagrams; its README lists the changes.

## Development

```sh
npm test           # vitest
npm run typecheck  # tsc for src, test and the vendored package
npm run build      # bundle to dist/diff-review.mjs
```

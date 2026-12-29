import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

const BIN = join(homedir(), '.local', 'bin', 'diff-review')
type Turn = { cwd: string; session_id: string; turn_id: string }

function hook(name: string, input: Turn & { prompt?: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(BIN, ['hook', name], { timeout: 15_000 }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
    child.stdin?.on('error', reject).end(JSON.stringify(input))
  })
}

export default function (pi: ExtensionAPI) {
  let active: Turn | undefined

  pi.on('before_agent_start', async (event, ctx) => {
    // Headless subagents contribute to the parent turn.
    if (!ctx.hasUI || event.messageType === 'custom') return
    const turn = { cwd: ctx.cwd, session_id: ctx.sessionManager.getSessionId(), turn_id: randomUUID() }
    const input = { ...turn, prompt: event.prompt }
    await hook('turn-start', input)
    active = turn

    if (!event.prompt.includes('[#')) return
    const output = await hook('prompt-submit', input)
    if (!output) return
    const content = JSON.parse(output).hookSpecificOutput?.additionalContext
    if (content) return { message: { customType: 'diff-review', content, display: false } }
  })

  pi.on('agent_settled', async () => {
    if (!active) return
    const turn = active
    active = undefined
    await hook('stop', turn)
  })

  pi.registerCommand('diff-review', {
    description: 'Open diff-review beside Pi: worktree, branch, commit, turn or review',
    handler: async (args, ctx) => {
      const argv = args.trim() === '' ? [] : args.trim().split(/\s+/)
      const child = spawn(BIN, argv, { cwd: ctx.cwd, stdio: 'ignore', detached: true })
      child.on('error', error => ctx.ui.notify(`diff-review: ${error.message}`, 'error'))
      child.unref()
    },
  })
}

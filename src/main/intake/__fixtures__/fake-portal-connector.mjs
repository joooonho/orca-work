#!/usr/bin/env node
// Stands in for the portal-connector connector: FAKE_PORTAL_CONNECTOR_SCENARIO maps each command to its stdout and exit code.
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const command = args[0] ?? ''
if (process.env.FAKE_PORTAL_CONNECTOR_LOG) {
  appendFileSync(process.env.FAKE_PORTAL_CONNECTOR_LOG, `${args.join(' ')}\n`)
}
const scenario = JSON.parse(process.env.FAKE_PORTAL_CONNECTOR_SCENARIO ?? '{}')
// Why: `sources --all` answers apart from the default list, under its own scenario key (43).
const variant = args.includes('--all') ? scenario[`${command} --all`] : undefined
// Why `unknownFlags`: stands in for an older portal-connector, which refuses a flag it does not know.
const unknownFlag = scenario[command]?.unknownFlags?.find((flag) => args.includes(flag))
const step = unknownFlag
  ? {
      exit: 2,
      stdout: {
        error: { kind: 'usage', message: `${command} 가 모르는 인자입니다: ${unknownFlag}` }
      }
    }
  : (variant ??
    scenario[command] ?? {
      exit: 2,
      stdout: { error: { kind: 'usage', message: `unknown command: ${command}` } }
    })
if (step.echoStdinTo) {
  appendFileSync(step.echoStdinTo, readFileSync(0, 'utf8'))
}
// 'group' stays in the connector's process group; 'escaped' leaves it, as a setsid grandchild would.
if (step.orphan) {
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: step.orphan === 'escaped',
    stdio: ['ignore', 'inherit', 'ignore']
  })
  appendFileSync(process.env.FAKE_PORTAL_CONNECTOR_PIDS, `${grandchild.pid}\n`)
  grandchild.unref()
}
// Why `attach`: room-attach must really write into the `--out` folder Orca picked (30 §4).
function saveAttachment(attach) {
  const flag = (name) => args[args.indexOf(name) + 1]
  const path = join(flag('--out'), `${flag('--id')}-${attach.name}`)
  const bytes = Buffer.from(attach.content ?? 'x'.repeat(attach.size ?? 1))
  const reused = existsSync(path) && statSync(path).size === bytes.length
  if (!reused) {
    writeFileSync(path, bytes, { mode: 0o600 })
  }
  return { path, name: attach.name, size: bytes.length, image: attach.image ?? false, reused }
}
process.stderr.write(`[fake-portal-connector] ${command} started\n`)
if (step.hang) {
  setInterval(() => process.stderr.write('[fake-portal-connector] still judging\n'), 200)
} else {
  // Why: the real connector writes its JSON on one line; re-serializing keeps fixtures readable.
  const body = step.stdoutFile
    ? JSON.stringify(JSON.parse(readFileSync(new URL(step.stdoutFile, import.meta.url), 'utf8')))
    : (step.raw ?? JSON.stringify(step.attach ? saveAttachment(step.attach) : step.stdout))
  const answer = () => process.stdout.write(`${body}\n`, () => process.exit(step.exit ?? 0))
  // Why: a UI test needs a round that stays running long enough to be seen.
  if (step.delayMs) {
    setTimeout(answer, step.delayMs)
  } else {
    answer()
  }
}

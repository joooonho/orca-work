#!/usr/bin/env node
// A standalone sample connector: fictional data, no network, no saved state.
// Output schemas: src/main/intake/connector-{output,hub-output,room-output,send-output}.ts
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const CONTRACT_VERSION = 1
const CURSOR = 'sample.v1.1006-501'
const SEND_LIMIT = 4000
const DEFAULT_LIMIT = 50
const DAY_MS = 86_400_000
const KST_OFFSET_MS = 9 * 3_600_000

const HELP = `sample-portal-connector - fictional Acme Corp data for trying Orca's intake

Usage: sample-portal-connector.mjs <command> [options]

  status                                     login state and new counts
  sources [--all]                            rooms and mailboxes (--all adds quiet rooms)
  pull [--source messenger|mail]             one intake round; repeats the same candidates
  ack --cursor <cursor>                      accept a pull's cursor (nothing is saved)
  read --room <ref>                          new messages or mails of one source
  room-sync --key <key> [--days <n>]         report the room's coverage
  room-history --key <key> [mode]            messages, oldest first (alias: room-read)
      mode: --around <id> [--context <n>] | --since <date> [--until <date>] | --before <id>
      [--limit <n>] applies to every mode but --around; no mode means the newest messages
  room-search --keys <k,k> --query=<text> [--since <date>] [--until <date>]
      [--context <n>] [--limit <n>]
  room-forget --key <key>                    pretend to drop the room's cache
  room-attach --key <key> --id <id> --out <dir>   save a sample text file into <dir>
  send --key <key> [--text <text>] [--cmid <n>] [--dry-run]
      simulated; the text comes from stdin without --text
  help, --help                               this text

Every command also accepts --json; output is always one line of JSON.
Orca runs sends through a file named portal-connector-send next to the connector, without a
subcommand. A copy or symlink of this file under that name works (macOS and Linux).
Exit codes: 0 ok, 1 failed, 2 bad invocation.
`

class ConnectorError extends Error {
  constructor(kind, message, exitCode = 1, extra = {}) {
    super(message)
    Object.assign(this, { kind, exitCode, extra })
  }
}

const usage = (message) => new ConnectorError('usage', message, 2)

// Why relative days: fixed dates would soon fall outside every `--since` window Orca asks for.
const kstDate = (daysFromNow) =>
  new Date(Date.now() + KST_OFFSET_MS + daysFromNow * DAY_MS).toISOString().slice(0, 10)
const kstTime = (daysFromNow, time) => `${kstDate(daysFromNow)}T${time}:00+09:00`
const DUE_DATE = kstDate(7)
const DUE_PHRASE = `${Number(DUE_DATE.slice(5, 7))}/${Number(DUE_DATE.slice(8, 10))}까지`

const ATTACHMENT_TEXT = `Acme Corp 샘플 결제 포털 점검 메모 (가상 데이터)

1. 스테이징에서 새 인증서 확인
2. 운영 반영 후 결제 테스트
`

const MINSU = { senderSeq: 101, sender: '김민수', mine: false }
const SEOYEON = { senderSeq: 102, sender: '이서연', mine: false }
const ME = { senderSeq: 100, sender: '나', mine: true }

const ROOMS = [
  {
    ref: 'direct-101',
    label: '김민수',
    kind: 'direct',
    fetchKey: 'buddy:101',
    newRefs: ['1005', '1006'],
    messages: [
      {
        id: '1001',
        at: kstTime(-2, '10:00'),
        ...MINSU,
        text: '샘플 결제 포털 점검 일정 공유드립니다'
      },
      { id: '1002', at: kstTime(-2, '10:05'), ...ME, text: '네, 확인했습니다' },
      {
        id: '1005',
        at: kstTime(-1, '14:00'),
        ...MINSU,
        text: '샘플 결제 포털 인증서가 곧 만료됩니다.'
      },
      { id: '1006', at: kstTime(-1, '14:01'), ...MINSU, text: `${DUE_PHRASE} 교체 부탁드려요` }
    ]
  },
  {
    ref: 'group-201',
    label: '서비스 알림방',
    kind: 'group',
    fetchKey: 'room:201',
    newRefs: ['2003'],
    messages: [
      {
        id: '2001',
        at: kstTime(-2, '09:00'),
        ...SEOYEON,
        text: '',
        empty: true,
        event: 'ROOMJOIN'
      },
      {
        id: '2002',
        at: kstTime(-1, '11:00'),
        ...MINSU,
        text: 'sample-note.txt',
        attachment: {
          name: 'sample-note.txt',
          size: Buffer.byteLength(ATTACHMENT_TEXT),
          ext: 'txt',
          image: false
        }
      },
      { id: '2003', at: kstTime(-1, '11:10'), ...SEOYEON, text: '네 확인했습니다' }
    ]
  },
  {
    ref: 'group-202',
    label: 'Acme Corp 지난 프로젝트방',
    kind: 'group',
    fetchKey: 'room:202',
    quiet: true,
    newRefs: [],
    messages: [
      {
        id: '3001',
        at: kstTime(-60, '16:00'),
        ...SEOYEON,
        text: '프로젝트 마무리되었습니다. 수고하셨습니다'
      }
    ]
  }
]

const MAILBOX = { ref: 'mailbox-Inbox', label: '받은메일함', kind: 'mailbox' }
const MAIL = {
  ref: '501',
  sender: '이서연',
  subject: '[Acme Corp] 샘플 결제 포털 점검 결과 회신 요청',
  at: kstTime(-1, '15:30'),
  preview: '점검 결과를 확인하고 회신 부탁드립니다.'
}

function findRoom(key) {
  const room = ROOMS.find((entry) => entry.fetchKey === key)
  if (!room) {
    throw new ConnectorError('not-found', `no such sample room: ${key}`)
  }
  return room
}

function coverageOf(room) {
  return {
    from: room.messages[0].at,
    to: new Date().toISOString(),
    count: room.messages.length,
    reachedPortalEnd: true
  }
}

function newMessages(room) {
  return room.messages.filter((message) => room.newRefs.includes(message.id))
}

function status() {
  return {
    contractVersion: CONTRACT_VERSION,
    state: 'authenticated',
    account: 'sample-user',
    sessionRestored: false,
    sources: [
      {
        source: 'messenger',
        newCount: ROOMS.filter((room) => room.newRefs.length > 0).length,
        unit: 'rooms'
      },
      { source: 'mail', enabled: true, newCount: 1, unit: 'mails' }
    ]
  }
}

function sources(flags) {
  const rooms = ROOMS.filter((room) => flags.all || !room.quiet).map((room) => ({
    ref: room.ref,
    label: room.label,
    kind: room.kind,
    source: 'messenger',
    hasNew: room.newRefs.length > 0,
    lastRef: room.messages.at(-1).id,
    fetchKey: room.fetchKey,
    newCount: room.newRefs.length
  }))
  const mailbox = {
    ...MAILBOX,
    source: 'mail',
    hasNew: true,
    lastRef: MAIL.ref,
    newCount: 1,
    unseen: 1,
    total: 1
  }
  return { sources: [...rooms, mailbox], ...(flags.all ? { complete: true } : {}) }
}

function messengerOrigin(room, messages) {
  return {
    source: 'messenger',
    roomRef: room.ref,
    roomLabel: room.label,
    roomKind: room.kind,
    sender: messages[0].sender,
    at: messages.at(-1).at,
    refs: messages.map((message) => message.id),
    excerpt: messages.map((message) => message.text).join('\n')
  }
}

function pull(flags) {
  if (flags.source !== undefined && !['messenger', 'mail'].includes(flags.source)) {
    throw usage(`--source must be messenger or mail: ${flags.source}`)
  }
  const messenger = flags.source !== 'mail'
  const mail = flags.source !== 'messenger'
  const [direct, group] = ROOMS
  const workId = `messenger:${direct.ref}:${direct.newRefs.join('-')}`
  const itemId = `${workId}#item0`
  const origin = messengerOrigin(direct, newMessages(direct))
  const due = { date: DUE_DATE, phrase: DUE_PHRASE }
  const messengerCandidates = [
    {
      id: workId,
      kind: 'work',
      title: '샘플 결제 포털 인증서 교체',
      due,
      origin,
      confidence: 'high',
      relatedIds: [itemId]
    },
    {
      id: itemId,
      kind: 'item',
      title: '샘플 결제 포털 인증서 교체 마감',
      due,
      origin,
      confidence: 'medium',
      relatedIds: [workId]
    }
  ]
  const mailCandidate = {
    id: `mail:${MAILBOX.ref}:${MAIL.ref}#item0`,
    kind: 'item',
    title: '샘플 결제 포털 점검 결과 회신',
    origin: {
      source: 'mail',
      roomRef: MAILBOX.ref,
      roomLabel: MAILBOX.label,
      roomKind: MAILBOX.kind,
      sender: MAIL.sender,
      at: MAIL.at,
      refs: [MAIL.ref],
      excerpt: MAIL.subject
    },
    confidence: 'low'
  }
  const excluded = {
    id: `messenger:${group.ref}:${group.newRefs.join('-')}#excluded`,
    reason: 'ack-only',
    origin: messengerOrigin(group, newMessages(group))
  }
  return {
    contractVersion: CONTRACT_VERSION,
    round: new Date().toISOString(),
    read: { rooms: messenger ? 2 : 0, mails: mail ? 1 : 0 },
    deferred: { rooms: 0 },
    candidates: [...(messenger ? messengerCandidates : []), ...(mail ? [mailCandidate] : [])],
    excluded: messenger ? [excluded] : [],
    errors: [],
    cursor: CURSOR,
    usage: { costUsd: 0, durationMs: 0 }
  }
}

function ack(flags) {
  if (required(flags, 'cursor') !== CURSOR) {
    throw usage('--cursor is not one this connector issued')
  }
  return { acked: true, advanced: [] }
}

function read(flags) {
  const ref = required(flags, 'room')
  if (ref === MAILBOX.ref) {
    return { room: { ...MAILBOX, source: 'mail' }, since: null, bundles: [], mails: [MAIL] }
  }
  const room = ROOMS.find((entry) => entry.ref === ref)
  if (!room) {
    throw new ConnectorError('not-found', `no such sample source: ${ref}`)
  }
  const fresh = newMessages(room)
  const bundle = {
    sender: fresh[0]?.sender ?? '',
    at: fresh.at(-1)?.at ?? null,
    refs: fresh.map((message) => message.id),
    texts: fresh.map((message) => message.text)
  }
  return {
    room: { ref: room.ref, label: room.label, kind: room.kind, source: 'messenger' },
    since: null,
    bundles: fresh.length > 0 ? [bundle] : [],
    mails: []
  }
}

function roomSync(flags) {
  const room = findRoom(required(flags, 'key'))
  count(flags, 'days', 7)
  return {
    key: room.fetchKey,
    coverage: coverageOf(room),
    added: { newer: 0, older: 0 },
    reachedPortalEnd: true,
    durationMs: 0
  }
}

function inPeriod(messages, flags) {
  const bound = (name, dayTime) => {
    const value = flags[name]
    if (value === undefined) {
      return null
    }
    const at = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${dayTime}+09:00` : value)
    if (Number.isNaN(at)) {
      throw usage(`--${name} is not a date: ${value}`)
    }
    return at
  }
  const since = bound('since', '00:00:00') ?? -Infinity
  const until = bound('until', '23:59:59.999') ?? Infinity
  return messages.filter(({ at }) => Date.parse(at) >= since && Date.parse(at) <= until)
}

function indexOfMessage(room, id) {
  const index = room.messages.findIndex((message) => message.id === id)
  if (index === -1) {
    throw new ConnectorError('not-found', `no message ${id} in ${room.fetchKey}`)
  }
  return index
}

function roomHistory(flags) {
  const room = findRoom(required(flags, 'key'))
  const modes = ['around', 'since', 'before'].filter((name) => flags[name] !== undefined)
  if (modes.length > 1) {
    throw usage('use only one of --around, --since, --before')
  }
  if (flags.until !== undefined && flags.since === undefined) {
    throw usage('--until needs --since')
  }
  const limit = count(flags, 'limit', DEFAULT_LIMIT, 1)
  const context = count(flags, 'context', 5)
  let picked
  let truncated = false
  if (flags.around !== undefined) {
    const index = indexOfMessage(room, flags.around)
    picked = room.messages.slice(Math.max(0, index - context), index + context + 1)
  } else {
    let matching = inPeriod(room.messages, flags)
    if (flags.before !== undefined) {
      if (!/^\d+$/.test(flags.before)) {
        throw usage(`--before is not a message id: ${flags.before}`)
      }
      matching = matching.filter((message) => BigInt(message.id) < BigInt(flags.before))
    }
    picked = matching.slice(-limit)
    truncated = picked.length < matching.length
  }
  const hasOlder = picked.length > 0 && picked[0].id !== room.messages[0].id
  return {
    key: room.fetchKey,
    coverage: coverageOf(room),
    messages: picked,
    truncated,
    nextBefore: hasOlder ? picked[0].id : null
  }
}

function roomSearch(flags) {
  const keys = required(flags, 'keys').split(',')
  const query = required(flags, 'query').trim()
  if (!query) {
    throw usage('--query is empty')
  }
  const context = count(flags, 'context', 0)
  const limit = count(flags, 'limit', DEFAULT_LIMIT, 1)
  const rooms = keys.map((key) => ROOMS.find((room) => room.fetchKey === key))
  const hits = rooms
    .filter((room) => room !== undefined)
    .flatMap((room) =>
      inPeriod(room.messages, flags)
        .filter((message) => message.text.toLowerCase().includes(query.toLowerCase()))
        .map((message) => {
          const index = room.messages.indexOf(message)
          return {
            key: room.fetchKey,
            message,
            before: room.messages.slice(Math.max(0, index - context), index),
            after: room.messages.slice(index + 1, index + 1 + context)
          }
        })
    )
    .sort((a, b) => Date.parse(b.message.at) - Date.parse(a.message.at))
  return {
    query,
    hits: hits.slice(0, limit),
    matched: hits.length,
    truncated: hits.length > limit,
    coverage: Object.fromEntries(
      keys.map((key, index) => [key, rooms[index] ? coverageOf(rooms[index]) : null])
    )
  }
}

function roomForget(flags) {
  return { key: findRoom(required(flags, 'key')).fetchKey, removed: true }
}

function roomAttach(flags) {
  const room = findRoom(required(flags, 'key'))
  const message = room.messages[indexOfMessage(room, required(flags, 'id'))]
  const out = resolve(required(flags, 'out'))
  if (!message.attachment) {
    throw new ConnectorError('not-found', `message ${message.id} has no attachment`)
  }
  const { name, size, image } = message.attachment
  const path = join(out, `${message.id}-${name}`)
  const reused = existsSync(path) && statSync(path).size === size
  if (!reused) {
    mkdirSync(out, { recursive: true })
    writeFileSync(path, ATTACHMENT_TEXT, { mode: 0o600 })
  }
  return { path, name, size, image, reused }
}

function send(flags) {
  const room = findRoom(required(flags, 'key'))
  const cmid = count(flags, 'cmid', Date.now())
  if (flags.text === undefined && process.stdin.isTTY) {
    throw usage('pass --text or pipe the text through stdin')
  }
  const text = (flags.text ?? readFileSync(0, 'utf8')).trimEnd()
  if (!text.trim()) {
    throw usage('the text is empty')
  }
  const sentText = `${text}\n\n[AI 작성]`
  const chars = Array.from(sentText).length
  if (chars > SEND_LIMIT) {
    throw new ConnectorError('too-long', `본문이 ${SEND_LIMIT}자를 넘습니다 (${chars}자)`, 1, {
      limit: SEND_LIMIT
    })
  }
  const dryRun = flags['dry-run'] === true
  const messageId = String(cmid)
  return {
    ok: true,
    contractVersion: CONTRACT_VERSION,
    key: room.fetchKey,
    kind: room.kind,
    cmid,
    dryRun,
    sentText,
    chars,
    portal: dryRun
      ? null
      : {
          status: 200,
          code: '200',
          messageId,
          body: { code: '200', data: { messageId }, simulated: true }
        }
  }
}

const ROOM_HISTORY = {
  run: roomHistory,
  flags: ['key', 'around', 'context', 'since', 'until', 'before', 'limit']
}
const COMMANDS = {
  status: { run: status, flags: [] },
  sources: { run: sources, flags: ['all'] },
  pull: { run: pull, flags: ['source'] },
  ack: { run: ack, flags: ['cursor'] },
  read: { run: read, flags: ['room'] },
  'room-sync': { run: roomSync, flags: ['key', 'days'] },
  'room-history': ROOM_HISTORY,
  'room-read': ROOM_HISTORY,
  'room-search': {
    run: roomSearch,
    flags: ['keys', 'query', 'since', 'until', 'context', 'limit']
  },
  'room-forget': { run: roomForget, flags: ['key'] },
  'room-attach': { run: roomAttach, flags: ['key', 'id', 'out'] },
  send: { run: send, flags: ['key', 'text', 'cmid', 'dry-run'] }
}
const SWITCHES = new Set(['json', 'all', 'dry-run'])

function parseFlags(args, allowed) {
  const flags = {}
  for (let index = 0; index < args.length; index += 1) {
    const [, name, inline] = /^--([a-z-]+)(?:=([\s\S]*))?$/.exec(args[index]) ?? []
    if (!name || (name !== 'json' && !allowed.includes(name))) {
      throw usage(`unknown argument: ${args[index]}`)
    }
    if (SWITCHES.has(name)) {
      if (inline !== undefined) {
        throw usage(`--${name} takes no value`)
      }
      flags[name] = true
      continue
    }
    const value = inline ?? args[(index += 1)]
    if (value === undefined || (inline === undefined && value.startsWith('--'))) {
      throw usage(`--${name} needs a value`)
    }
    flags[name] = value
  }
  return flags
}

function required(flags, name) {
  if (!flags[name]) {
    throw usage(`--${name} is required`)
  }
  return flags[name]
}

function count(flags, name, fallback, min = 0) {
  const value = flags[name] === undefined ? fallback : Number(flags[name])
  if (!Number.isSafeInteger(value) || value < min) {
    throw usage(`--${name} must be a whole number of at least ${min}`)
  }
  return value
}

function main(argv) {
  if (argv.length === 0 || argv[0] === 'help' || argv.includes('--help')) {
    process.stdout.write(HELP)
    return
  }
  // Why: Orca runs the send binary with flags only, so a leading flag means `send`.
  const [name, args] = argv[0].startsWith('--') ? ['send', argv] : [argv[0], argv.slice(1)]
  let body
  try {
    if (!Object.hasOwn(COMMANDS, name)) {
      throw usage(`unknown command: ${name}`)
    }
    const command = COMMANDS[name]
    body = command.run(parseFlags(args, command.flags))
  } catch (error) {
    const known = error instanceof ConnectorError
    body = {
      // Why: nothing here reaches a portal, so a failed send is always known to be undelivered.
      ...(name === 'send'
        ? { ok: false, contractVersion: CONTRACT_VERSION, delivered: 'no', portal: null }
        : {}),
      error: { kind: known ? error.kind : 'internal', message: error.message },
      ...(known ? error.extra : {})
    }
    process.exitCode = known ? error.exitCode : 1
  }
  process.stdout.write(`${JSON.stringify(body)}\n`)
}

main(process.argv.slice(2))

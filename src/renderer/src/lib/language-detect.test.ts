import { describe, expect, it } from 'vitest'
import { detectLanguage, isExcalidrawMarkdownPath, toMonacoLanguage } from './language-detect'

describe('detectLanguage', () => {
  it('maps .vue files to the custom vue language id', () => {
    expect(detectLanguage('src/components/App.vue')).toBe('vue')
  })

  it('maps .excalidraw files to the excalidraw viewer and edits their source as JSON', () => {
    const language = detectLanguage('docs/Схема процесса.Excalidraw')
    expect(language).toBe('excalidraw')
    expect(toMonacoLanguage(language)).toBe('json')
  })

  it('keeps Obsidian .excalidraw.md drawings as markdown and recognizes them by name', () => {
    expect(detectLanguage('Excalidraw/Drawing 2026-01-28 18.12.13.excalidraw.md')).toBe('markdown')
    expect(isExcalidrawMarkdownPath('/vault/흐름 (10월 6일).Excalidraw.MD')).toBe(true)
    expect(isExcalidrawMarkdownPath('C:\\vault\\a.excalidraw.md')).toBe(true)
    expect(isExcalidrawMarkdownPath('/vault/notes.md')).toBe(false)
    expect(isExcalidrawMarkdownPath('/vault/a.excalidraw')).toBe(false)
    expect(isExcalidrawMarkdownPath('/vault/a.excalidraw.md.bak')).toBe(false)
  })

  it('maps .svelte files to the custom svelte language id', () => {
    expect(detectLanguage('src/components/Widget.svelte')).toBe('svelte')
  })

  it('maps .astro files to the custom astro language id', () => {
    expect(detectLanguage('src/routes/index.astro')).toBe('astro')
  })

  it('maps Nim files to the nim language id', () => {
    expect(detectLanguage('src/main.nim')).toBe('nim')
    expect(detectLanguage('tasks/build.nims')).toBe('nim')
    expect(detectLanguage('packages/app.nimble')).toBe('nim')
  })

  it('maps exact filenames from Windows paths', () => {
    expect(detectLanguage('C:\\Users\\alice\\repo\\Dockerfile')).toBe('dockerfile')
    expect(detectLanguage('C:\\Users\\alice\\repo\\CMakeLists.txt')).toBe('cmake')
  })

  it('maps Windows Batch files to Monaco built-in Batch language id', () => {
    expect(detectLanguage('scripts/setup.bat')).toBe('bat')
    expect(detectLanguage('C:\\repo\\scripts\\bootstrap.CMD')).toBe('bat')
  })

  it('maps SystemVerilog and Verilog files to their Monaco language ids', () => {
    expect(detectLanguage('rtl/cpu.sv')).toBe('systemverilog')
    expect(detectLanguage('rtl/pkg.svh')).toBe('systemverilog')
    expect(detectLanguage('rtl/alu.v')).toBe('verilog')
    expect(detectLanguage('rtl/defs.vh')).toBe('verilog')
    expect(detectLanguage('C:\\rtl\\TOP.SV')).toBe('systemverilog')
  })

  it('maps .proto files to the Monaco built-in proto language id, not the alias', () => {
    expect(detectLanguage('api/v1/service.proto')).toBe('proto')
  })

  it('maps .jsonl files to the dedicated jsonl language id (case-insensitive)', () => {
    expect(detectLanguage('/home/user/.claude/sessions/transcript.jsonl')).toBe('jsonl')
    expect(detectLanguage('C:\\Users\\alice\\.codex\\LOG.JSONL')).toBe('jsonl')
  })

  it('keeps .json/.jsonc on the built-in json language and unknown on plaintext', () => {
    expect(detectLanguage('config/settings.json')).toBe('json')
    expect(detectLanguage('config/tsconfig.jsonc')).toBe('json')
    expect(detectLanguage('notes/scratch.unknownext')).toBe('plaintext')
  })
})

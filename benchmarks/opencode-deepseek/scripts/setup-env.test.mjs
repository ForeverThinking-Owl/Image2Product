import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWindowsCmdCommand,
  detectOpenCodeBinary,
  selectWindowsOpenCodeCandidates
} from './setup-env.mjs'

test('selectWindowsOpenCodeCandidates prioritizes .cmd, excludes .ps1 and extensionless shims', () => {
  const stdout = [
    'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode',
    'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.ps1',
    'C:\\Tools\\opencode.bat',
    'C:\\Tools\\opencode.exe',
    'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd',
    'c:\\users\\test-user\\appdata\\roaming\\npm\\opencode.cmd',
    'C:\\Tools\\opencode.com'
  ].join('\r\n')

  assert.deepEqual(selectWindowsOpenCodeCandidates(stdout), [
    'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd',
    'C:\\Tools\\opencode.exe',
    'C:\\Tools\\opencode.bat',
    'C:\\Tools\\opencode.com'
  ])
})

test('buildWindowsCmdCommand wraps binary path and full cmd line in quotes', () => {
  assert.equal(
    buildWindowsCmdCommand('C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd', ['--version']),
    '""C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd" --version"'
  )
  assert.equal(
    buildWindowsCmdCommand('C:\\Program Files (x86)\\Open Code\\opencode.cmd', ['--version', 'arg with space']),
    '""C:\\Program Files (x86)\\Open Code\\opencode.cmd" --version "arg with space""'
  )
})

test('Windows: prefers opencode.cmd from where.exe, skips extensionless shim and opencode.ps1', () => {
  const calls = []
  const spawnSyncImpl = (cmd, args, opts) => {
    calls.push({ cmd, args, opts })
    if (cmd === 'where.exe') {
      return {
        status: 0,
        stdout: [
          'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode',
          'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.ps1',
          'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd'
        ].join('\r\n'),
        stderr: ''
      }
    }
    if (cmd === 'cmd.exe') {
      return { status: 0, stdout: '1.19.6\r\n', stderr: '' }
    }
    throw new Error(`Unexpected command: ${cmd}`)
  }

  const res = detectOpenCodeBinary({ platform: 'win32', spawnSyncImpl })
  assert.deepEqual(res, {
    installed: true,
    command: 'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd',
    version: '1.19.6'
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].cmd, 'where.exe')
  assert.deepEqual(calls[0].args, ['opencode'])
  assert.equal(calls[1].cmd, 'cmd.exe')
  assert.deepEqual(calls[1].args, [
    '/d',
    '/s',
    '/c',
    '""C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd" --version"'
  ])
  assert.equal(calls[1].opts.windowsVerbatimArguments, true)
})

test('Windows: handles spaced path with cmd.exe quoting and stderr fallback when stdout is blank', () => {
  const calls = []
  const spawnSyncImpl = (cmd, args, opts) => {
    calls.push({ cmd, args, opts })
    if (cmd === 'where.exe') {
      return {
        status: 0,
        stdout: 'C:\\Program Files\\Open Code\\opencode.cmd\r\n',
        stderr: ''
      }
    }
    return { status: 0, stdout: '   \r\n', stderr: '1.19.6\r\n' }
  }

  const res = detectOpenCodeBinary({ platform: 'win32', spawnSyncImpl })
  assert.deepEqual(res, {
    installed: true,
    command: 'C:\\Program Files\\Open Code\\opencode.cmd',
    version: '1.19.6'
  })
  assert.deepEqual(calls[1].args, [
    '/d',
    '/s',
    '/c',
    '""C:\\Program Files\\Open Code\\opencode.cmd" --version"'
  ])
  assert.equal(calls[1].opts.windowsVerbatimArguments, true)
})

test('Windows: prefers opencode.cmd over opencode.exe and falls back to .exe when .cmd fails', () => {
  const calls = []
  const spawnSyncImpl = (cmd, args) => {
    calls.push({ cmd, args })
    if (cmd === 'where.exe') {
      return {
        status: 0,
        stdout: 'C:\\Tools\\opencode.exe\r\nC:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd\r\n',
        stderr: ''
      }
    }
    if (cmd === 'cmd.exe') {
      return { status: 1, stdout: '', stderr: 'broken shim' }
    }
    if (cmd === 'C:\\Tools\\opencode.exe') {
      return { status: 0, stdout: '1.19.6\n', stderr: '' }
    }
    throw new Error(`Unexpected command: ${cmd}`)
  }

  const res = detectOpenCodeBinary({ platform: 'win32', spawnSyncImpl })
  assert.deepEqual(res, {
    installed: true,
    command: 'C:\\Tools\\opencode.exe',
    version: '1.19.6'
  })
  assert.equal(calls.length, 3)
  assert.equal(calls[1].cmd, 'cmd.exe')
  assert.equal(calls[2].cmd, 'C:\\Tools\\opencode.exe')
  assert.deepEqual(calls[2].args, ['--version'])
})

test('Windows: never executes opencode.ps1 even if no other executable candidate exists', () => {
  const calls = []
  const spawnSyncImpl = (cmd, args) => {
    calls.push({ cmd, args })
    if (cmd === 'where.exe') {
      return {
        status: 0,
        stdout: [
          'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode',
          'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.ps1'
        ].join('\r\n'),
        stderr: ''
      }
    }
    throw new Error(`Must not execute non-runnable candidate: ${cmd}`)
  }

  const res = detectOpenCodeBinary({ platform: 'win32', spawnSyncImpl })
  assert.deepEqual(res, { installed: false, command: null, version: null })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].cmd, 'where.exe')
})

test('Windows: returns installed=false when where.exe fails or version probe errors', () => {
  const missing = detectOpenCodeBinary({
    platform: 'win32',
    spawnSyncImpl: () => ({ status: 1, stdout: '', stderr: 'INFO: Could not find files' })
  })
  assert.deepEqual(missing, { installed: false, command: null, version: null })

  const errored = detectOpenCodeBinary({
    platform: 'win32',
    spawnSyncImpl: cmd => {
      if (cmd === 'where.exe') {
        return { status: 0, stdout: 'C:\\Users\\test-user\\AppData\\Roaming\\npm\\opencode.cmd\r\n', stderr: '' }
      }
      return { status: null, stdout: '', stderr: '', error: new Error('ETIMEDOUT') }
    }
  })
  assert.deepEqual(errored, { installed: false, command: null, version: null })
})

test('Linux: preserves direct opencode --version detection', () => {
  const calls = []
  const res = detectOpenCodeBinary({
    platform: 'linux',
    spawnSyncImpl: (cmd, args) => {
      calls.push({ cmd, args })
      return { status: 0, stdout: '1.19.6\n', stderr: '' }
    }
  })
  assert.deepEqual(res, { installed: true, command: 'opencode', version: '1.19.6' })
  assert.deepEqual(calls, [{ cmd: 'opencode', args: ['--version'] }])

  const missing = detectOpenCodeBinary({
    platform: 'linux',
    spawnSyncImpl: () => ({ status: null, stdout: '', stderr: '', error: new Error('ENOENT') })
  })
  assert.deepEqual(missing, { installed: false, command: null, version: null })
})

test('macOS: preserves direct opencode --version detection', () => {
  const calls = []
  const res = detectOpenCodeBinary({
    platform: 'darwin',
    spawnSyncImpl: (cmd, args) => {
      calls.push({ cmd, args })
      return { status: 0, stdout: '', stderr: '1.19.6\n' }
    }
  })
  assert.deepEqual(res, { installed: true, command: 'opencode', version: '1.19.6' })
  assert.deepEqual(calls, [{ cmd: 'opencode', args: ['--version'] }])

  const failed = detectOpenCodeBinary({
    platform: 'darwin',
    spawnSyncImpl: () => ({ status: 127, stdout: '', stderr: 'command not found' })
  })
  assert.deepEqual(failed, { installed: false, command: null, version: null })
})

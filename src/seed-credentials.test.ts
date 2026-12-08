import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { accounts, seedPasswords } from './seed-data.ts'

const usernames = ['slumpa', 'wonkhem', 'fotterhus', 'backoffice']
const valid = Object.fromEntries(usernames.map((u) => [u, `${u}-workshop-pw`]))

describe('seedPasswords', () => {
  test('local uses abc123 for every seeded account', () => {
    expect(accounts.map((a) => a.username)).toEqual(usernames)
    expect(seedPasswords(true, undefined)).toEqual(Object.fromEntries(usernames.map((u) => [u, 'abc123'])))
  })

  test('non-local uses the supplied per-account passwords', () => {
    expect(seedPasswords(false, JSON.stringify(valid))).toEqual(valid)
  })

  test('non-local rejects missing, malformed and short passwords without echoing them', () => {
    expect(() => seedPasswords(false, undefined)).toThrow('SEED_PASSWORDS is not set')
    expect(() => seedPasswords(false, '{nope')).toThrow('not valid JSON')
    expect(() => seedPasswords(false, '["x"]')).toThrow('must be a JSON object')
    expect(() => seedPasswords(false, JSON.stringify({ ...valid, backoffice: undefined }))).toThrow('for: backoffice')
    expect(() => seedPasswords(false, JSON.stringify({ ...valid, wonkhem: 'abc123', fotterhus: 42 }))).toThrow('for: wonkhem, fotterhus')
    expect(() => seedPasswords(false, JSON.stringify({ ...valid, slumpa: 'abc123' }))).toThrow(/^(?!.*abc123)/s)
  })
})

describe('non-local reset', () => {
  const unreachable = 'http://127.0.0.1:9'
  const script = `${import.meta.dir}/../scripts/reset.ts`
  const directories: string[] = []
  afterAll(() => directories.forEach((directory) => rmSync(directory, { recursive: true, force: true })))

  const run = (args: string[], seedPasswordsEnv?: string, saved?: Record<string, string>) => {
    const cwd = mkdtempSync(join(tmpdir(), 'blamfshop-seed-'))
    directories.push(cwd)
    const file = join(cwd, '.env.workshop')
    if (saved) writeFileSync(file, `SEED_PASSWORDS='${JSON.stringify(saved)}'\n`, { mode: 0o600 })
    const res = Bun.spawnSync(['bun', '--no-env-file', ...args], {
      cwd,
      env: {
        PATH: process.env.PATH ?? '',
        APP_ENV: 'production',
        TABLE_NAME: 'blamfshop-test',
        BUCKET_NAME: 'blamfshop-test',
        AWS_REGION: 'eu-north-1',
        AWS_ACCESS_KEY_ID: 'test',
        AWS_SECRET_ACCESS_KEY: 'test',
        AWS_EC2_METADATA_DISABLED: 'true',
        AWS_ENDPOINT_URL: unreachable,
        AWS_ENDPOINT_URL_DYNAMODB: unreachable,
        AWS_ENDPOINT_URL_S3: unreachable,
        ...(seedPasswordsEnv ? { SEED_PASSWORDS: seedPasswordsEnv } : {}),
      },
    })
    return { res, file }
  }

  const passwordArgs = ['-e', `
    import { workshopPasswords } from ${JSON.stringify(script)};
    const first = await workshopPasswords();
    const second = await workshopPasswords();
    if (JSON.stringify(first) !== JSON.stringify(second)) throw new Error('passwords changed');
  `]
  const readPasswords = (file: string) => seedPasswords(false, parseEnv(readFileSync(file, 'utf8')).SEED_PASSWORDS)

  test('generates and persists missing passwords without rotating them', () => {
    const { res, file } = run(passwordArgs)
    expect(res.exitCode).toBe(0)
    const passwords = readPasswords(file)
    expect(Object.keys(passwords)).toEqual(usernames)
    expect(new Set(Object.values(passwords)).size).toBe(4)
    for (const password of Object.values(passwords)) expect(password).toMatch(/^[a-zA-Z0-9]{16}$/)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(`${res.stdout}${res.stderr}`).toBe('')
  })

  test('preserves saved passwords and fills missing or empty accounts', () => {
    const { res, file } = run(passwordArgs, undefined, { slumpa: 'forest-maple-kettle', wonkhem: '' })
    expect(res.exitCode).toBe(0)
    const passwords = readPasswords(file)
    expect(passwords.slumpa).toBe('forest-maple-kettle')
    for (const username of usernames.slice(1)) expect(passwords[username]).toMatch(/^[a-zA-Z0-9]{16}$/)
  })

  test('saves supplied passwords for later resets', () => {
    const { res, file } = run(passwordArgs, JSON.stringify(valid))
    expect(res.exitCode).toBe(0)
    expect(readPasswords(file)).toEqual(valid)
  })

  test('fails without confirmation before creating passwords or touching the table', () => {
    const { res, file } = run([script])
    expect(res.exitCode).not.toBe(0)
    expect(`${res.stdout}${res.stderr}`).toContain('Refusing to wipe blamfshop-test')
    expect(existsSync(file)).toBe(false)
  })

  test('fails on a weak password before saving or touching the table', () => {
    const { res, file } = run([script, '--confirm', 'blamfshop-test'], JSON.stringify({ ...valid, backoffice: 'abc123' }))
    expect(res.exitCode).not.toBe(0)
    const output = `${res.stdout}${res.stderr}`
    expect(output).toContain('for: backoffice')
    expect(output).not.toContain('deleted')
    expect(existsSync(file)).toBe(false)
  })

  test('loadSeedData does not default to known passwords', () => {
    const { res } = run(['-e', `import { loadSeedData } from ${JSON.stringify(script)}; await loadSeedData()`])
    expect(res.exitCode).not.toBe(0)
    expect(`${res.stderr}`).toContain('SEED_PASSWORDS is not set')
  })
})

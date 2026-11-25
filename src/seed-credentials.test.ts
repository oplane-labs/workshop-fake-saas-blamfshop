import { describe, expect, test } from 'bun:test'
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
  const run = (args: string[], seedPasswordsEnv?: string) =>
    Bun.spawnSync(['bun', ...args], {
      cwd: `${import.meta.dir}/..`,
      env: {
        PATH: process.env.PATH ?? '',
        TABLE_NAME: 'blamfshop-test',
        AWS_REGION: 'eu-north-1',
        AWS_ACCESS_KEY_ID: 'test',
        AWS_SECRET_ACCESS_KEY: 'test',
        AWS_EC2_METADATA_DISABLED: 'true',
        AWS_ENDPOINT_URL: unreachable,
        AWS_ENDPOINT_URL_DYNAMODB: unreachable,
        ...(seedPasswordsEnv ? { SEED_PASSWORDS: seedPasswordsEnv } : {}),
      },
    })

  test('fails on missing passwords before touching the table', () => {
    const res = run(['scripts/reset.ts', '--confirm', 'blamfshop-test'])
    expect(res.exitCode).not.toBe(0)
    const output = `${res.stdout}${res.stderr}`
    expect(output).toContain('SEED_PASSWORDS is not set')
    expect(output).not.toContain('deleted')
  })

  test('fails on a weak password before touching the table', () => {
    const res = run(['scripts/reset.ts', '--confirm', 'blamfshop-test'], JSON.stringify({ ...valid, backoffice: 'abc123' }))
    expect(res.exitCode).not.toBe(0)
    expect(`${res.stdout}${res.stderr}`).toContain('for: backoffice')
  })

  test('loadSeedData does not default to known passwords', () => {
    const res = run(['-e', "import { loadSeedData } from './scripts/reset.ts'; await loadSeedData()"])
    expect(res.exitCode).not.toBe(0)
    expect(`${res.stderr}`).toContain('SEED_PASSWORDS is not set')
  })
})

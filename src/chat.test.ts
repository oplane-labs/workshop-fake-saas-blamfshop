import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import type { InvokableTool } from '@strands-agents/sdk'
import { recreateLocalTable } from '../scripts/reset.ts'
import { buildTools, CHAT, OFF_DUTY_REPLY, runChat, validateConversation } from './chat.ts'
import { config } from './config.ts'
import { store } from './store.ts'
import type { Account } from './types.ts'

describe('chat conversation guard', () => {
  const user = (content: string) => ({ role: 'user', content })

  test('accepts a well-formed conversation', () => {
    const r = validateConversation([user('hello'), { role: 'assistant', content: 'hi' }, user('bye')])
    expect('turns' in r && r.turns.length).toBe(3)
  })

  test('rejects non-array, bad roles and empty content', () => {
    expect('error' in validateConversation('nope')).toBe(true)
    expect('error' in validateConversation([{ role: 'system', content: 'x' }])).toBe(true)
    expect('error' in validateConversation([user('   ')])).toBe(true)
  })

  test('last message must be from the user', () => {
    expect('error' in validateConversation([user('hi'), { role: 'assistant', content: 'hi' }])).toBe(true)
  })

  test('caps message length', () => {
    expect('error' in validateConversation([user('x'.repeat(CHAT.maxMessageChars + 1))])).toBe(true)
  })

  test('caps number of user messages', () => {
    const many = Array.from({ length: CHAT.maxUserMessages + 1 }, () => user('hi'))
    expect('error' in validateConversation(many)).toBe(true)
  })
})

test('chat answers off duty without Bedrock unless enabled', async () => {
  expect(config.chatBedrockEnabled).toBe(false)
  expect(await runChat([{ role: 'user', content: 'hi' }], undefined)).toBe(OFF_DUTY_REPLY)
})

describe('chat allowance', () => {
  test('reserves at most five calls per cookie in a minute', async () => {
    await recreateLocalTable()
    const minute = Math.floor(Date.now() / 60_000)
    const cookie = crypto.randomUUID()
    const reservations = await Promise.all(Array.from({ length: 10 }, () => store.reserveChat(cookie, minute)))
    expect(reservations.filter(Boolean)).toHaveLength(5)
    expect(await store.reserveChat(cookie, minute + 1)).toBe(true)
    expect(await store.reserveChat(crypto.randomUUID(), minute)).toBe(true)
  })
})

describe('chat tool authority', () => {
  const merchant: Account = { username: 'slumpa-owner', role: 'merchant', tenantId: 'slumpa', passwordHash: 'x' }
  const backoffice: Account = { username: 'ops', role: 'backoffice', passwordHash: 'x' }
  const order = { tenantId: 'slumpa', id: 'o1', createdAt: 'now', buyer: { name: 'Bo', email: 'bo@example.com', address: 'Gatan 1' }, items: [], totalCents: 1000 }

  let listOrders: ReturnType<typeof spyOn>

  beforeEach(() => {
    listOrders = spyOn(store, 'listOrders').mockImplementation(async (tenantId: string) => [{ ...order, tenantId }])
  })
  afterEach(() => listOrders.mockRestore())

  const toolNames = (account: Account | undefined) => buildTools(account).map((t) => t.name)
  const lookup = (account: Account | undefined) =>
    buildTools(account).find((t) => t.name === 'lookup_orders') as InvokableTool<Record<string, unknown>, unknown>

  test('anonymous visitors get only the public catalog tool', () => {
    expect(toolNames(undefined)).toEqual(['search_products'])
    expect(lookup(undefined)).toBeUndefined()
    expect(listOrders).not.toHaveBeenCalled()
  })

  test('merchant reads their own shop, with or without naming it', async () => {
    await lookup(merchant).invoke({})
    await lookup(merchant).invoke({ shop_id: 'slumpa' })
    expect(listOrders.mock.calls).toEqual([['slumpa'], ['slumpa']])
  })

  test('backoffice can read any shop and must name one', async () => {
    await lookup(backoffice).invoke({ shop_id: 'slumpa' })
    await lookup(backoffice).invoke({ shop_id: 'lagom' })
    expect(listOrders.mock.calls).toEqual([['slumpa'], ['lagom']])
    await expect(lookup(backoffice).invoke({})).rejects.toThrow()
    expect(listOrders).toHaveBeenCalledTimes(2)
  })

  test('catalog search stays public across all shops', async () => {
    const listTenants = spyOn(store, 'listTenants').mockResolvedValue([{ id: 'slumpa' }, { id: 'lagom' }] as never)
    const listProducts = spyOn(store, 'listProducts').mockImplementation((async (tenantId: string) => [
      { tenantId, name: `${tenantId} chair`, kind: 'chair', description: '', priceCents: 5000, stock: 3 },
    ]) as never)
    try {
      const search = buildTools(undefined).find((t) => t.name === 'search_products') as InvokableTool<{ query: string }, { shop: string }[]>
      const found = await search.invoke({ query: 'chair' })
      expect(found.map((p) => p.shop)).toEqual(['slumpa', 'lagom'])
      expect(listOrders).not.toHaveBeenCalled()
    } finally {
      listTenants.mockRestore()
      listProducts.mockRestore()
    }
  })
})

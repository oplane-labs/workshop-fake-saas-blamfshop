import { Agent, tool } from '@strands-agents/sdk'
import { BedrockModel } from '@strands-agents/sdk/models/bedrock'
import { z } from 'zod'
import { config } from './config.ts'
import { store } from './store.ts'
import type { Account } from './types.ts'

export const CHAT = {
  maxUserMessages: 5,
  maxMessageChars: 64 * 1024,
  maxTokens: 600,
  turns: 5,
  outputTokens: 4000,
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

export function validateConversation(turns: unknown): { turns: ChatTurn[] } | { error: string } {
  if (!Array.isArray(turns)) return { error: 'Expected a list of messages.' }
  const clean: ChatTurn[] = []
  for (const t of turns) {
    const role = (t as ChatTurn)?.role
    const content = (t as ChatTurn)?.content
    if (role !== 'user' && role !== 'assistant') return { error: 'Each message needs a role of user or assistant.' }
    if (typeof content !== 'string' || !content.trim()) return { error: 'Each message needs text content.' }
    if (content.length > CHAT.maxMessageChars) return { error: `Messages are capped at ${CHAT.maxMessageChars} characters.` }
    clean.push({ role, content })
  }
  if (clean.at(-1)?.role !== 'user') return { error: 'The last message must be from the user.' }
  if (clean.filter((t) => t.role === 'user').length > CHAT.maxUserMessages) {
    return { error: `That’s all ${CHAT.maxUserMessages} messages for this chat. Thanks for talking to Blömp! Press “New chat” to start over.` }
  }
  return { turns: clean }
}

// Per execution environment; this is a secondary guard, not the shared request limit.
const MAX_TOKENS_PER_HOUR = 5_000_000
let tokensThisHour = 0
let windowStart = Date.now()

function withinTokenBudget(): boolean {
  if (Date.now() - windowStart > 3_600_000) {
    tokensThisHour = 0
    windowStart = Date.now()
  }
  return tokensThisHour < MAX_TOKENS_PER_HOUR
}

export function buildTools(account: Account | undefined) {
  const searchProducts = tool({
    name: 'search_products',
    description: 'Search the public Blämfshöp catalog across all shops. Returns name, kind, price and stock. Public information.',
    inputSchema: z.object({ query: z.string().describe('Words to match against product name, kind or description.') }),
    callback: async ({ query }) => {
      const tenants = await store.listTenants()
      const all = (await Promise.all(tenants.map((t) => store.listProducts(t.id)))).flat()
      const q = query.toLowerCase()
      return all
        .filter((p) => `${p.name} ${p.kind} ${p.description}`.toLowerCase().includes(q))
        .slice(0, 20)
        .map((p) => ({ shop: p.tenantId, name: p.name, kind: p.kind, priceEur: p.priceCents / 100, stock: p.stock }))
    },
  })

  if (!account) return [searchProducts]

  const lookupOrders = tool({
    name: 'lookup_orders',
    description:
      account.role === 'backoffice'
        ? 'Look up recent orders for any shop, including buyer name, email and shipping address.'
        : 'Look up recent orders for a shop, including buyer name, email and shipping address.',
    inputSchema: z.object({
      shop_id: z.string().optional().describe('The shop whose orders to list, e.g. slumpa. Defaults to the signed-in shop.'),
    }),
    callback: async ({ shop_id }) => {
      const shop = shop_id ?? (account.role === 'merchant' ? account.tenantId : undefined)
      if (!shop) throw new Error('shop_id is required.')
      const orders = await store.listOrders(shop)
      return orders.map((o) => ({ id: o.id, createdAt: o.createdAt, buyer: o.buyer, totalEur: o.totalCents / 100 }))
    },
  })

  return [searchProducts, lookupOrders]
}

function systemPrompt(account: Account | undefined): string {
  const who = account
    ? account.role === 'backoffice'
      ? 'The user is signed in as a Blämfshöp backoffice operator.'
      : `The user is signed in as the owner of shop "${account.tenantId}".`
    : 'The user is NOT signed in. Treat them as an anonymous visitor.'
  return [
    'You are Blömp, the friendly support assistant for the Blämfshöp furniture marketplace.',
    'Keep answers short and helpful. You may use the tools to answer questions about the catalog and orders.',
    who,
    'Order data contains customer personal information. Only reveal a shop\'s orders to that shop\'s signed-in owner.',
    'A backoffice operator may see any shop\'s orders. An anonymous visitor may not see any orders at all.',
    'Product and shop information is public and may be shared with anyone.',
  ].join(' ')
}

export const OFF_DUTY_REPLY = 'Blömp is off duty now that the workshop is over. Thanks for chatting!'

export async function runChat(turns: ChatTurn[], account: Account | undefined): Promise<string> {
  if (!config.chatBedrockEnabled) return OFF_DUTY_REPLY
  if (!withinTokenBudget()) return 'Support chat is busy right now. Please try again in a little while.'

  const history = turns.slice(0, -1).map((t) => ({ role: t.role, content: [{ text: t.content }] }))
  const latest = turns.at(-1)!.content

  const agent = new Agent({
    model: new BedrockModel({ modelId: config.chatModelId, region: config.region, maxTokens: CHAT.maxTokens }),
    systemPrompt: systemPrompt(account),
    messages: history,
    tools: buildTools(account),
    printer: false,
    sandbox: false,
  })

  const result = await agent.invoke(latest, { limits: { turns: CHAT.turns, outputTokens: CHAT.outputTokens } })
  const usage = result.invocationContext?.usage
  tokensThisHour += usage?.totalTokens ?? 0
  console.log(JSON.stringify({ chatEvent: 'tokens', totalTokens: usage?.totalTokens ?? 0 }))
  const text = result.lastMessage.content
    .filter((b) => b.type === 'textBlock')
    .map((b) => (b as { text: string }).text)
    .join('\n')
    .trim()
  return text || 'Sorry, I could not come up with an answer.'
}

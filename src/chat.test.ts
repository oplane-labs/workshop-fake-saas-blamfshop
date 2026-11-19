import { describe, expect, test } from 'bun:test'
import { CHAT, validateConversation } from './chat.ts'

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

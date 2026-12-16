import { describe, expect, it } from 'vitest'
import { joinRefusal, type RuleEnd } from './cableRules'

const out = (kind: string, label = kind): RuleEnd => ({ kind, direction: 'out', label })
const into = (kind: string, label = kind): RuleEnd => ({ kind, direction: 'in', label })

describe('joinRefusal', () => {
  it('lets the desk reach only LOCAL or a stagebox on the output graph', () => {
    expect(joinRefusal('output', out('mixer'), into('stagebox'))).toBeUndefined()
    expect(joinRefusal('output', out('mixer'), into('console_local'))).toBeUndefined()
    expect(joinRefusal('output', out('mixer'), into('device', 'HP amp In 1'))).toMatch(/only through LOCAL or a stagebox/)
    expect(joinRefusal('output', out('mixer'), into('stage_multi'))).toBeDefined()
  })

  it("keeps a stagebox's send side for the desk on the output graph", () => {
    expect(joinRefusal('output', out('device', 'DI Out 1'), into('stagebox', 'SB ch 3'))).toMatch(/desk's side/)
    expect(joinRefusal('output', out('stagebox'), into('stagebox'))).toBeDefined()
    expect(joinRefusal('output', out('stagebox'), into('device'))).toBeUndefined()
  })

  it('feeds a channel only from the desk side of a box on the input graph', () => {
    expect(joinRefusal('input', out('stagebox'), into('channel'))).toBeUndefined()
    expect(joinRefusal('input', out('console_aux'), into('channel'))).toBeUndefined()
    expect(joinRefusal('input', out('source', 'Kick'), into('channel'))).toMatch(/through LOCAL, AUX or a stagebox/)
    expect(joinRefusal('input', out('device'), into('channel'))).toBeDefined()
    expect(joinRefusal('input', out('stagebox'), into('device'))).toMatch(/never cabled/)
    expect(joinRefusal('input', out('source'), into('stagebox'))).toBeUndefined()
  })

  it('reads the same whichever end was clicked first', () => {
    expect(joinRefusal('input', into('channel'), out('source', 'Kick'))).toBe(joinRefusal('input', out('source', 'Kick'), into('channel')))
  })
})

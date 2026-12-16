import { describe, expect, it } from 'vitest'
import { routingPosts } from './mobileOutputList'


describe('routingPosts', () => {
  const send = { from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stagebox', to_id: 2, to_port: 4 }
  const intoChannel = { from_kind: 'stagebox', from_id: 2, from_port: 4, to_kind: 'channel', to_id: 9, to_port: 0 }
  const fromSource = { from_kind: 'source', from_id: 3, from_port: 0, to_kind: 'stagebox', to_id: 2, to_port: 4 }

  it('posts a stereo row as a Y, its source cable as a plain one', () => {
    expect(routingPosts([send], true)).toEqual([{ group: true, cable: send }])
    expect(routingPosts([fromSource, intoChannel], true)).toEqual([
      { group: false, cable: fromSource },
      { group: true, cable: intoChannel },
    ])
  })

  it('posts a mono row as plain cables', () => {
    expect(routingPosts([send, intoChannel], false).every((post) => !post.group)).toBe(true)
  })
})

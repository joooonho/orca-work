import { describe, expect, it } from 'vitest'
import { compareWorkRoomMessageIds, toWorkRoomMessageId } from './work-room-message-id'

const LONG = '1000000000000000001'

describe('toWorkRoomMessageId', () => {
  it('turns a number and a decimal string into the same id', () => {
    expect(toWorkRoomMessageId(100001)).toBe('100001')
    expect(toWorkRoomMessageId('100001')).toBe('100001')
    expect(toWorkRoomMessageId('00100001')).toBe('100001')
    expect(toWorkRoomMessageId(0)).toBe('0')
    expect(toWorkRoomMessageId('000')).toBe('0')
    expect(toWorkRoomMessageId(Number.MAX_SAFE_INTEGER)).toBe('9007199254740991')
    expect(toWorkRoomMessageId(LONG)).toBe(LONG)
  })

  it('refuses a number that may have lost digits, and anything that is no id', () => {
    for (const value of [Number(LONG), 2 ** 53, 1.5, -1, Number.NaN, '', ' 1', '1e3', '-1', null]) {
      expect(toWorkRoomMessageId(value)).toBeNull()
    }
  })
})

describe('compareWorkRoomMessageIds', () => {
  it('orders by value across lengths and down to the last digit', () => {
    const ids = [LONG, '9', '1000000000000000002', '998', '0', '10']
    expect(ids.sort(compareWorkRoomMessageIds)).toEqual([
      '0',
      '9',
      '10',
      '998',
      LONG,
      '1000000000000000002'
    ])
    expect(compareWorkRoomMessageIds(LONG, LONG)).toBe(0)
  })
})

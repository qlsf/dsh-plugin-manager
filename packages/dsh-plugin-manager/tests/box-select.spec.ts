import { describe, expect, it } from 'vitest'
import { boxesIntersect, dragPayload, parseDragPayload, rowsInBox } from '../src/client/panel/box-select.ts'

describe('box selection geometry', () => {
  it('detects rectangle intersections (edges do not count)', () => {
    const box = { left: 10, top: 10, right: 100, bottom: 100 }
    expect(boxesIntersect(box, { left: 20, top: 20, right: 30, bottom: 30 })).toBe(true)
    expect(boxesIntersect(box, { left: 0, top: 0, right: 9, bottom: 200 })).toBe(false)
    expect(boxesIntersect(box, { left: 100, top: 20, right: 120, bottom: 40 })).toBe(false)
    expect(boxesIntersect(box, { left: 5, top: 5, right: 200, bottom: 200 })).toBe(true)
  })

  it('collects rows inside the box', () => {
    const rows = [
      { id: 'a', rect: { left: 0, top: 0, right: 200, bottom: 20 } },
      { id: 'b', rect: { left: 0, top: 20, right: 200, bottom: 40 } },
      { id: 'c', rect: { left: 0, top: 40, right: 200, bottom: 60 } },
    ]
    expect(rowsInBox(rows, { left: 0, top: 0, right: 200, bottom: 39 })).toEqual(['a', 'b'])
    expect(rowsInBox(rows, { left: 0, top: 100, right: 200, bottom: 120 })).toEqual([])
  })
})

describe('drag payload', () => {
  it('round-trips multi-ids and tolerates legacy bare ids', () => {
    expect(parseDragPayload(dragPayload(['a', 'b', 'c']))).toEqual(['a', 'b', 'c'])
    expect(parseDragPayload('plain-id')).toEqual(['plain-id'])
    expect(parseDragPayload('')).toEqual([])
    expect(parseDragPayload('{not json')).toEqual(['{not json'])
    expect(parseDragPayload(JSON.stringify({ ids: ['x', 42, 'y'] }))).toEqual(['x', 'y'])
  })
})

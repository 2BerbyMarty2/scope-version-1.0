import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GraphSaver, MAX_NAME, copyName, durableContent, isResolved, toFlows } from '../../client/src/components/graph/persist.ts'
import type { GraphFlow } from '../../client/src/components/graph/types.ts'
import { graphContent, type GraphContent, type SavedGraph } from '../../client/src/data/graphSchema.ts'

const flow: GraphFlow = {
  id: 'f1',
  name: 'Main flow',
  nodes: [{ id: 'n1', type: 'graphNode', position: { x: 1.004, y: 2 }, data: { kind: 'model', refId: 'yolo11n' } }],
  edges: [{ id: 'e1', source: 'n1', target: 'n2', sourceHandle: null, type: 'graphEdge', data: { kind: 'trains' } }],
  viewport: { x: 0, y: 0, zoom: 1.00000001 },
}
const content = (name: string): GraphContent => durableContent([{ ...flow, name }], 'f1')

describe('what of a graph is saved', () => {
  it('leaves out selection, dragging and measured sizes, and matches the schema as text', () => {
    const busy = { ...flow, nodes: [{ ...flow.nodes[0], selected: true, dragging: false, measured: { width: 1, height: 1 } }] }
    const saved = durableContent([busy], 'f1')
    assert.deepEqual(saved, durableContent([flow], 'f1'))
    assert.equal(JSON.stringify(graphContent.parse(saved)), JSON.stringify(saved))
    assert.deepEqual(durableContent(toFlows(saved), 'f1'), saved)
  })

  it('keeps a copied name within the limit', () => {
    const copy = copyName('x'.repeat(MAX_NAME))
    assert.equal(copy.length, MAX_NAME)
    assert.ok(copy.endsWith(' copy'))
  })

  it('knows which references are still assigned', () => {
    assert.equal(isResolved({ kind: 'model', refId: 'a' }, ['a'], []), true)
    assert.equal(isResolved({ kind: 'directory', refId: 'a' }, ['a'], ['b']), false)
  })
})

// A pretend server, whose saves can be held back or made to fail.
function server() {
  const state = { stored: { revision: 0, content: null } as SavedGraph, sent: [] as string[], fail: false, hold: undefined as Promise<void> | undefined }
  const saver = new GraphSaver({
    content: content('a'),
    revision: 0,
    delay: 5,
    send: async (revision, next) => {
      state.sent.push(next.flows[0].name)
      await state.hold
      if (state.fail) throw new Error('offline')
      if (revision !== state.stored.revision) throw new Error('stale')
      state.stored = { revision: revision + 1, content: next }
      return { revision: revision + 1 }
    },
    check: async () => state.stored,
  })
  return { state, saver }
}
const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('saving a graph', () => {
  it('saves nothing until something changes', async () => {
    const { state, saver } = server()
    saver.change(content('a'))
    await saver.flush()
    assert.deepEqual(state.sent, [])
    assert.equal(saver.status, 'clean')
  })

  it('debounces, and sends one at a time with the latest queued', async () => {
    const { state, saver } = server()
    let release = () => {}
    state.hold = new Promise((resolve) => { release = resolve })
    saver.change(content('b'))
    saver.change(content('c'))
    await wait()
    saver.change(content('d'))
    saver.change(content('e'))
    await wait()
    assert.deepEqual(state.sent, ['c'])
    release()
    await wait()
    assert.deepEqual(state.sent, ['c', 'e'])
    assert.equal(saver.status, 'saved')
    assert.equal(saver.dirty, false)
  })

  it('flushes a waiting save at once', async () => {
    const { state, saver } = server()
    saver.change(content('b'))
    await saver.flush()
    assert.deepEqual(state.sent, ['b'])
  })

  it('keeps a failed save for retry', async () => {
    const { state, saver } = server()
    state.fail = true
    saver.change(content('b'))
    await saver.flush()
    assert.equal(saver.status, 'error')
    assert.equal(saver.dirty, true)
    state.fail = false
    await saver.flush()
    assert.equal(saver.status, 'saved')
  })

  it('stops for good when the graph was changed elsewhere', async () => {
    const { state, saver } = server()
    state.stored = { revision: 3, content: content('other') }
    saver.change(content('b'))
    await saver.flush()
    saver.change(content('c'))
    await saver.flush()
    await wait()
    assert.equal(saver.status, 'conflict')
    assert.deepEqual(state.sent, ['b'])
    assert.deepEqual(state.stored.content, content('other'))
  })

  it('takes a save whose reply was lost as saved', async () => {
    const { state, saver } = server()
    state.fail = true
    state.stored = { revision: 1, content: content('b') }
    saver.change(content('b'))
    await saver.flush()
    assert.equal(saver.status, 'saved')
  })
})

it('an earlier save whose reply was lost is not reported as a conflict', async () => {
  let stored = { revision: 0, content: null as unknown }
  let online = false
  const content = (name: string) => ({ flows: [{ id: 'f', name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }], activeFlowId: 'f' })
  const saver = new GraphSaver({
    content: content('a'), revision: 0,
    send: async (revision, next) => {
      if (revision !== stored.revision) throw new Error('stale')
      stored = { revision: revision + 1, content: next }
      if (!online) throw new Error('lost')
      return { revision: stored.revision }
    },
    check: async () => {
      if (!online) throw new Error('offline')
      return stored as never
    },
    delay: 1,
  })
  saver.change(content('b'))
  await saver.flush()
  assert.equal(saver.status, 'error')
  online = true
  saver.change(content('c'))
  await saver.flush()
  assert.equal(saver.status, 'saved')
  assert.deepEqual(stored.content, content('c'))
})

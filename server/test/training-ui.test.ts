import assert from 'node:assert/strict'
import { test } from 'node:test'
import { elapsed, fieldErrors, formatDuration, formatMetric, isActive, NUMBER_FIELDS, toNumber, trainable } from '../../client/src/components/training/runs.ts'

test('only queued, running and cancelling runs are active', () => {
  const states = ['queued', 'running', 'cancelling', 'cancelled', 'failed', 'interrupted', 'completed'] as const
  assert.deepEqual(states.filter((state) => isActive({ state })), ['queued', 'running', 'cancelling'])
})

test('a dataset needs to be present with training and validation images', () => {
  const split = { images: 2, boxes: [1] }
  assert.equal(trainable({ present: true, counts: { train: split, val: split } }), true)
  assert.equal(trainable({ present: false, counts: { train: split, val: split } }), false)
  assert.equal(trainable({ present: true, counts: { train: split } }), false)
  assert.equal(trainable({ present: true, counts: { train: split, val: { images: 0, boxes: [0] } } }), false)
})

test('field errors use the field hint, and empty input is not zero', () => {
  assert.ok(Number.isNaN(toNumber(' ')))
  assert.deepEqual(fieldErrors([{ path: ['seed'], message: 'x' }, { path: ['modelId'], message: 'bad' }]),
    { seed: NUMBER_FIELDS.seed.hint, modelId: 'bad' })
})

test('missing figures show a dash, and a stopped run without an end has no length', () => {
  assert.equal(formatMetric(null), '—')
  assert.equal(formatMetric(0), '0.000')
  assert.equal(formatDuration(3_725_000), '1 h 2 min')
  const startedAt = '2026-01-01T00:00:00Z'
  assert.equal(elapsed({ state: 'running', startedAt, finishedAt: null }, Date.parse(startedAt) + 65_000), '1 min 5 s')
  assert.equal(elapsed({ state: 'interrupted', startedAt, finishedAt: null }, Date.now()), '—')
})

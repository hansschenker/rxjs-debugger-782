// Run with Node.js 24 and a built checkout of the pinned Inspector. See docs/verification.md.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const directory = resolve(process.argv[2] ?? '../rxjs-inspector')
const requireFromInspector = createRequire(resolve(directory, 'package.json'))
const { createInspector, explainEvent, getSubscriptionGraph, getSwitchMapState, parseTrace, serializeTrace } =
  await import(pathToFileURL(resolve(directory, 'dist/index.js')))
const { of, switchMap } = requireFromInspector('rxjs')
const { TestScheduler } = requireFromInspector('rxjs/testing')
assert.equal(requireFromInspector('rxjs/package.json').version, '7.8.2')

function record(mode, maxEvents = 100) {
  const clock = new TestScheduler(assert.deepStrictEqual)
  const inspector = createInspector({
    name: 'A preview survives replacement',
    maxEvents,
    clock: { name: 'TestScheduler', kind: 'virtual', now: () => clock.now() },
    nodes: [
      { id: 'query', label: 'Selected item', kind: 'source' },
      { id: 'latest', label: 'Latest preview', kind: 'operator', operator: 'switchMap', domain: 'loadPreview' },
      { id: 'view', label: 'Visible results', kind: 'sink' }
    ],
    edges: [{ from: 'query', to: 'latest' }, { from: 'latest', to: 'view' }]
  })
  const projections = []
  clock.run(({ cold, expectObservable, expectSubscriptions }) => {
    const queries = cold('a-b|')
    const a = cold('-p---a|')
    const b = cold('---b|')
    function loadPreview(key) {
      projections.push([clock.now(), key])
      return key === 'a' ? a : b
    }
    const results = mode === 'plain'
      ? queries.pipe(switchMap(loadPreview))
      : queries.pipe(
          inspector.inspect('query'),
          mode === 'dedicated'
            ? inspector.switchMap('latest', loadPreview)
            : inspector.operator('latest', switchMap(loadPreview)),
          inspector.inspect('view')
        )
    expectObservable(results).toBe('-p---b|')
    expectSubscriptions(queries.subscriptions).toBe('^--!')
    expectSubscriptions(a.subscriptions).toBe('^-!')
    expectSubscriptions(b.subscriptions).toBe('--^---!')
  })
  assert.deepEqual(projections, [[0, 'a'], [2, 'b']])
  return parseTrace(serializeTrace(inspector.getTrace()))
}

record('plain')
const trace = record('dedicated')
const fixture = new URL('../fixtures/latest-preview.json', import.meta.url)
assert.deepEqual(trace, parseTrace(readFileSync(fixture, 'utf8')))
assert.equal(trace.events.length, 25)

const at = seq => getSwitchMapState(trace, 'e2', seq)
const replacement = trace.events.find(event => event.seq === 15)
assert.equal(replacement.kind, 'unsubscribe')
assert.equal(replacement.executionId, 'e4')
assert.equal(replacement.causeEventSeq, 14)
assert.equal(at(14).activeInnerId, 'e4')
assert.equal(at(15).activeInnerId, null)
assert.equal(at(16).activeInnerId, 'e5')
assert.equal(at(19).outerCompleted, true)
assert.equal(at(19).activeInnerId, 'e5')
assert.equal(at(19).outputStatus, 'active')
assert.equal(at(24).outputStatus, 'completed')
const innerLinks = getSubscriptionGraph(trace, 19).edges.filter(edge => edge.kind === 'inner')
assert.deepEqual(innerLinks.map(edge => [edge.sourceExecutionId, edge.status]), [['e4', 'closed'], ['e5', 'active']])
console.log('Full trace matches the fixture.', explainEvent(trace, replacement))
console.log('At #19:', at(19).explanation)

// Control 1. Declaring a name does not observe the inner subscriptions.
const generic = record('generic')
assert.equal(generic.events.some(event => event.role === 'inner'), false)
const boundary = generic.events.find(event => event.nodeId === 'latest')
assert.equal(getSwitchMapState(generic, boundary.executionId).provenance, 'unavailable')

// Control 2. Evict the start of the operator execution.
const partial = record('dedicated', 12)
assert.equal(partial.capture.droppedEvents, 13)
assert.equal(getSubscriptionGraph(partial).evidence, 'partial')
assert.equal(getSwitchMapState(partial, 'e2').provenance, 'unavailable')

// Control 3. A plain enumerable getter should never run just for inspection.
let reads = 0
const item = { get amount() { reads++; return 1 } }
const probe = createInspector({ nodes: [{ id: 'item', label: 'Item', kind: 'source' }], edges: [] })
const received = []
of(item).pipe(probe.inspect('item')).subscribe(value => received.push(value))
serializeTrace(probe.getTrace())
assert.equal(received[0], item)
assert.equal(reads, 0)
console.log('Generic label, truncated history and getter controls passed.')

// Collector experiment only. Use the three unminified RxJS browser bundles.
// No UI, socket, application server or remote trace transport is involved.
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const releases = [
  ['rxjs5', '5.5.12', 'bundles/Rx.js'],
  ['rxjs6', '6.5.1', 'bundles/rxjs.umd.js'],
  ['rxjs', '7.8.2', 'dist/bundles/rxjs.umd.js']
]
const latest = releases[2]
const collector = readFileSync(require.resolve('rxfiddle'), 'utf8')
assert.equal(require('rxfiddle/package.json').version, '1.1.1')

// A fresh realm per run keeps prototype changes local to that run.
function experiment([pkg, version, bundle], program, source = collector) {
  const manifest = require.resolve(pkg + '/package.json')
  assert.equal(require(manifest).version, version)
  const context = vm.createContext({ console, performance, setTimeout, clearTimeout, setInterval, clearInterval })
  const run = code => vm.runInContext(code, context)
  run('var global = this, self = this, window = this')
  run(readFileSync(join(dirname(manifest), bundle), 'utf8'))
  if (context.rxjs) {
    // The historical collector expects the RxJS 5 scheduler namespace.
    run('var Rx = { ...rxjs, Scheduler: { async: rxjs.asyncScheduler }, TestScheduler: rxjs.testing.TestScheduler }')
  }
  run('const before = Rx.Observable.prototype.lift, messages = []')
  if (source) {
    run(source)
    run(`
      const stop = new RxFiddle.default({
        Rx, Subject: Rx.Subject, Scheduler: Rx.Scheduler,
        VirtualTimeScheduler: Rx.VirtualTimeScheduler, TestScheduler: Rx.TestScheduler
      }).subscribe(message => messages.push(message))
    `)
  }
  try {
    return JSON.parse(run(program))
  } finally {
    if (source) run('stop()')
  }
}

const pipeline = `
  const after = Rx.Observable.prototype.lift
  const wrapped = after !== before && after.__originalFunction === before
  const source$ = Rx.Observable.of ? Rx.Observable.of(1, 2, 3) : Rx.of(1, 2, 3)
  const result$ = source$.pipe(Rx.operators.map(n => n * 2), Rx.operators.filter(n => n > 2))
  const mapped$ = result$.source
  const linked = mapped$ !== source$ && mapped$.source === source$
  const liftArgs = messages.filter(m => m.meta?.calls?.method === 'lift')
    .map(m => m.meta.calls.args[0].value)
  const edges = () => messages.filter(m => m.type === 'addSource').map(m => [m.v, m.w])
  const beforeEdges = edges()
  const beforeValues = messages.filter(m => m.meta?.events?.type === 'next').length
  const output = []
  result$.subscribe(value => output.push(value))
  const lanes = new Map()
  for (const message of messages) {
    const event = message.meta?.events
    if (event?.type !== 'next') continue
    if (!lanes.has(message.id)) lanes.set(message.id, [])
    lanes.get(message.id).push(Number(event.value))
  }
  JSON.stringify({
    wrapped, linked, liftArgs, beforeValues, beforeEdges, afterEdges: edges(),
    lanes: [...lanes.values()], output,
    observerSources: messages.filter(m => m.type === 'setObserverSource').length,
    destinations: messages.filter(m => m.type === 'addObserverDestination').length
  })
`

for (const release of releases) {
  test('Published RxFiddle 1.1.1 collector with RxJS ' + release[1], () => {
    const trace = experiment(release, pipeline)
    assert.equal(trace.wrapped, true)
    assert.equal(trace.linked, true)
    assert.equal(trace.beforeValues, 0)
    assert.equal(trace.liftArgs.length, 2)
    const [first, second] = trace.liftArgs
    if (release === latest) {
      assert.match(first, /function\s*\(liftedSource\)/)
      assert.equal(first, second) // Same rendered text. Function identity is a different question.
      assert.equal(trace.observerSources, 3)
      assert.equal(trace.destinations, 3)
    } else {
      assert.match(first, /MapOperator/)
      assert.match(second, /FilterOperator/)
    }
    assert.deepEqual(trace.beforeEdges, [])
    assert.deepEqual(trace.afterEdges, [])
    assert.deepEqual(trace.lanes, [[1, 2, 3], [2, 4, 6], [4, 6]])
    assert.deepEqual(trace.output, [4, 6])
    console.log(release[1], trace)
  })
}

test('Diagnostic control on 7.8.2 supplies both predicate arguments in memory', () => {
  const expression = '.filter(isObservable)'
  assert.equal(collector.split(expression).length, 2)
  const diagnostic = collector.replace(expression, '.filter(value => isObservable(this.Rx, value))')
  const trace = experiment(latest, pipeline, diagnostic)
  const distinct = [...new Set(trace.beforeEdges.map(pair => pair.join('->')))]
  assert.deepEqual(distinct, ['1->2', '2->3'])
  assert.equal(trace.beforeEdges.length, 7)
  assert.deepEqual(trace.output, [4, 6])
  console.log('Diagnostic addSource records before subscription', trace.beforeEdges)
})

test('An enumerable getter reveals a change to the inspected computation', () => {
  const program = `
    let reads = 0
    const item = { get amount() { reads++; return 1 } }
    let original = false
    Rx.of(item).subscribe(value => { original = value === item })
    JSON.stringify({ reads, original })
  `
  const plain = experiment(latest, program, null)
  const observed = experiment(latest, program)
  assert.deepEqual(plain, { reads: 0, original: true })
  assert.deepEqual(observed, { reads: 2, original: true })
  console.log('Getter reads', { plain: plain.reads, observed: observed.reads })
})

# Design for an RxJS 7.8.2 semantic debugger

[Overview](../README.md) · [RxFiddle architecture](rxfiddle.md) · [Verification](verification.md)

## Decision

**Build the first reader around the existing Inspector v2 trace.** Reuse the graph and event navigation already available in Inspector. Borrow RxFiddle’s ability to select a path and line up its marbles. Add an explanation that names the applicable rule and lets a reader visit every supporting event.

A useful first release can work entirely on a saved file. It needs no global prototype patch, live application connection, server or second execution of user code. This is a proposed design. The [example recording](../fixtures/latest-preview.json) and [checks](verification.md) run today.

## A concrete question for the reader

At 3 ms the source of selections has completed. Why is the view still waiting?

![Timeline of the two inner subscriptions, input and output](../figures/latest-preview.svg)

Select **event 19**. The answer should expose three distinct things.

| What the reader sees | What supports it |
| --- | --- |
| **Observed** — The input of execution `e2` completed. Inner `e5` subscribed at event 16 and linked to `e2` at 17. Its end has yet to appear. | Recorded events 16, 17 and 19 and the retained history up to 19 |
| **Reconstructed** — The input is closed, B is the active inner and the output is open. The latest-inner rule waits for B. | Inspector’s [state reconstruction](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/analysis.ts) and the reviewed [switchMap contract](https://github.com/hansschenker/rxjs-rku/blob/4494e243bbf789bbc81b0a99f9bc440654816d3f/cards/switchMap.md) |
| **Unknown** — Whether B will succeed, fail or remain silent. Whether a remote server stopped working on A. | Future events are beyond the cursor. External resources have no instrumentation in this trace. |

Advance to event 24. B completed at 23 and the output then completed. Returning to 19 must remove this knowledge from the explanation. The same capture should support both views.

## Reuse decisions

| Component | Decision | Why |
| --- | --- | --- |
| RxFiddle graph and aligned marble lanes | Reuse the interaction design | One selection should highlight a subscription and reveal its values, lifetime and related operators. |
| RxFiddle method proxies and object tags | Keep in isolated experiments | Enumeration can miss hooks, object mutation changes the application, formatting can run a getter and the old source-link detector failed our example. |
| RxFiddle graph simplification | Adapt at display time | Group observer wrappers when useful. Preserve every underlying identity and relationship for inspection. |
| RxFiddle time grouping and path heuristics | Use only for browsing | A shared tick can narrow a search. A reason needs recorded links or an explicitly scoped model. |
| RxFiddle replay queues and transport | Defer | File import gives reproducible debugging with no remote capture. Event bounds and gap handling come first. |
| [Inspector recorder](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/recorder.ts) and [trace parser](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/trace.ts) | Reuse first | Actual RxJS operators, stable definition IDs, bounded history, captured values, ports, roles and recorded links already exist. |
| [Inspector viewer](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/viewer.ts) | Extend the existing reading workflow | It already imports recordings, selects a sequence number, draws subscription lifetimes and explains supported cases. |
| [Lift Debug recorder](https://github.com/hansschenker/rxjs-lift-debug/blob/3b86b6dc52f723e8398604517a61a753c235237e/src/lift-recorder.ts) | Keep as optional discovery and a test reference | Discover relationships among lifted Observables. Keep automatic discovery separate from a declared application name or a runtime connection. |
| [Replay recordings](https://github.com/hansschenker/rxjs-replay/blob/4312a4e4d3a4860fde0199460c9456eca1caf2ef/src/types.ts) | Write a separate reader later | They preserve information about per-channel disposal and recorded state that a direct type cast would lose. |
| [Reactive Knowledge Units](https://github.com/hansschenker/rxjs-rku/blob/4494e243bbf789bbc81b0a99f9bc440654816d3f/data/source.json) | Bind supported rules to an immutable revision | A record describes the expected behavior of an operator. A trace supplies the events of one particular execution. |

## Proposed architecture

```mermaid
flowchart TD
    A["Application with Inspector"] --> B["Inspector v2 trace"]
    B --> C["Parse and index"]
    D["Replay file"] -.-> E["Replay adapter"]
    E -.-> C
    C --> F["History at selected event"]
    G["UI actions"] --> F
    F --> H["Graphs and marble lanes"]
    F --> I["Supported policy model"]
    J["Pinned knowledge unit"] --> I
    I --> K["Explanation with event references"]
    H --> L["Linked inspection view"]
    K --> L
```

Dashed arrows represent a later import path. The reader can operate on a local trace alone. In a live session a recorder owns capture and each view reads a shared sequence of snapshots. Moving the cursor must never subscribe to a production source.

### Keep four identities separate

| Identity | Example in the fixture | Lifetime |
| --- | --- | --- |
| Application definition | `latest`, operator `switchMap`, domain function `loadPreview` | Stable across subscriptions, supplied by the application |
| Execution | `e2` for the operator, `e4` and `e5` for its inners | One activation of a recorded boundary |
| Event | Sequence 14, 15 or 16 at virtual time 2 ms | One observation, ordered inside one recording |
| Semantic rule | `operator.switchMap`, strategy `CON.Latest`, RxJS 7.8.2 | Reviewed knowledge at a pinned revision |

Use a recording ID outside the original trace as a namespace when opening multiple files. A node ID can recur across runs. An execution ID can recur across files. An event needs both recording ID and sequence number. The clock name and units travel with the recording. Sequence decides order at equal times. Clock errors limit timing conclusions.

### Three graphs answer different questions

- **Declared workflow.** Which definitions does the author connect? In this example the answer is `query → latest → view`. An optional `lift()` probe could suggest additional implementation steps, labelled as discovered.
- **Subscription graph.** Which executions connected by this point? At event 19 both inner links exist historically. The link from `e4` is closed and the link from `e5` is active. Use [getSubscriptionGraph](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/subscription-graph.ts) and retain its evidence status.
- **Event relationships.** During which recorded delivery did another event occur? `causeEventSeq` links the early close at 15 to input 14. It represents observed synchronous context. A delayed response requires separate correlation. Timestamp proximity and equal values are insufficient.

A relationship can be many-to-many. With two observers of a shared connection, the first observer can leave while the second continues receiving values. Record the connection and its consumer links independently. Never give the first consumer exclusive ownership of the source.

### Where lift helps

RxJS 7.8.2 [operate](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/util/lift.ts#L17-L32) creates an operator function that calls [lift](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/Observable.ts#L50-L65) on the supplied source. During [subscription](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/Observable.ts#L204-L230), RxJS invokes the stored operation. This creates two observation opportunities. Record an edge when constructing the result. Observe notifications and teardown on the actual application subscription.

- A single named composition can build several lifted stages. [take(0)](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/operators/take.ts#L47-L55) returns `EMPTY` without connecting its source. A custom `new Observable` can also bypass the hook.
- [Subject](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/Subject.ts#L46-L51) supplies its own implementation. The [existing eight-case suite](https://github.com/hansschenker/rxjs-lift-debug/blob/3b86b6dc52f723e8398604517a61a753c235237e/tests/verify.cjs) includes a case where patching only `Observable.prototype` observes nothing on the Subject path.
- The same anonymous wrapper text appeared for two distinct operations in [our experiment](verification.md#what-the-collector-saw). A stable application ID, operator name and optional domain name are more reliable than function text.
- Keep discovery optional and scoped to a known library instance. Restore only hooks installed by this recorder. Existing wrapped Observables can outlive restoration. Label unknown coverage explicitly.

### How an explanation earns its evidence

The [existing Inspector model](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/analysis.ts#L135-L171) already identifies replacement and supports a bounded reconstruction. Our proposed addition is a structured explanation containing its evidence, applicable knowledge revision and any missing observations. Retain the original trace unchanged.

For a standard, non-reentrant `switchMap(project)` execution, the reader would check the following conditions in order.

1. Resolve the node and execution. Require a matching RxJS baseline, the dedicated operator role, the supported projection form and a retained execution start.
2. Restrict observations to the selected sequence. Identify the active inner from its start, parent and recorded link. Check that there is at most one active inner within the supported model.
3. On an inner `unsubscribe`, look up its `causeEventSeq`. A replacement explanation needs an outer `next` on the input of the same parent. A consumer leaving can also close an inner. A missing cause leaves the reason unknown.
4. On input completion, show that admission has ended. Keep the current inner until it terminates or is cancelled. Wait for an observed output terminal event before marking the output completed or errored.
5. Preserve facts even if the model declines to explain them. If membership, timing or history is ambiguous, state exactly which observation is missing.

An example of a **proposed explanation record** at event 15 follows. This is computed separately from the stored Inspector trace.

```json
{
  "atSeq": 15,
  "executionId": "e2",
  "subjectExecutionId": "e4",
  "observed": { "kind": "unsubscribe", "eventSeq": 15, "during": 14 },
  "interpretation": {
    "provenance": "reconstructed",
    "rule": "operator.switchMap",
    "strategy": "CON.Latest",
    "rxjsVersion": "7.8.2",
    "knowledgeRevision": "e77815da4b61260789cc7cf0d3f53fc3a3bd49cd",
    "evidenceSeq": [2, 7, 8, 9, 14, 15],
    "text": "The new selection replaced the active inner subscription."
  },
  "unknown": ["transport abort", "whether the next projection will succeed"]
}
```

At 15, B has yet to subscribe. A throwing projection could prevent the next inner from starting. Evidence for the start becomes available at 16. This distinction follows the [7.8.2 switching order](https://github.com/ReactiveX/rxjs/blob/7.8.2/src/internal/operators/switchMap.ts#L90-L132). Rule metadata comes from the [pinned machine record](https://github.com/hansschenker/rxjs-rag/blob/e77815da4b61260789cc7cf0d3f53fc3a3bd49cd/knowledge/rkus.json#L278-L299). A reviewed card cannot establish that a particular adapter recorded every required event.

## Integration boundaries

### Inspector and Replay both have a version 2

Use a separate parser for each format. Keep the native recording for audit and build a read-only index over its events. See [Inspector Trace](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/types.ts), [Replay Recording](https://github.com/hansschenker/rxjs-replay/blob/4312a4e4d3a4860fde0199460c9456eca1caf2ef/src/types.ts) and [Replay operator inspection](https://github.com/hansschenker/rxjs-replay/blob/4312a4e4d3a4860fde0199460c9456eca1caf2ef/docs/OPERATOR_INSPECTION.md).

| Concern | Inspector | Replay | Reader rule |
| --- | --- | --- | --- |
| Time and definition | `time`, `nodeId` | `at`, `streamId` | Preserve the clock and original IDs. |
| Identity | `executionId`, `port`, `role` | Additional per-channel `subscriptionId` | Preserve both levels when present. |
| Ownership and context | `parentExecutionId`, `causeEventSeq` | `ownerExecutionId`, `parentSubscriptionId`, `causeSeq` | Keep inner ownership distinct from synchronous subscription nesting and notification context. |
| Relationships | `link` events for upstream, inner and shared connections | No equivalent general link event | Report missing links. Never infer shared ownership from declared inputs. |
| End of lifetime | Output terminal or early `unsubscribe` | Separate `unsubscribe` with cancel, complete or error reason | Keep terminal notification and disposal distinct. Do not invent an exact teardown time. |
| Retention | Ring keeps the newest events | Recording keeps the earliest events | Mark a missing beginning or a missing ending respectively. An unfinished recording cannot prove a leak. |

### Display and capture

- Reduce trace updates and user actions separately. Combine their latest models to derive the selected path, time range and explanation. A presentation refresh can be coalesced with the browser’s animation frame. Recording must preserve event order independently of rendering.
- Start with [Inspector’s snapshot logic](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/capture.ts). Apply a deliberate `captureValue` projection before storage. Prefer allow-listed primitives or opaque IDs and omit application payloads by default in the proposed debugger. Protect error messages, stack traces and function arguments too. Even reflective operations can invoke a Proxy trap. A zero-read guarantee needs an opaque capture mode.
- Give each recording a retention limit. Keep dropped-event counts and reject malformed input. Report unsupported cases and clock failures. Opening another trace resets selection, retained events and model state together.
- Domain functions run only at the point where RxJS calls them. Inspect their results through an approved capture boundary. Replaying the viewer must never repeat a projection, predicate, effect or network request.

## Implementation order and acceptance criteria

| Proposed step | Deliverable | Acceptance check |
| --- | --- | --- |
| 1. Evidence navigation | Extend the existing viewer with aligned input, inner and output lanes plus event references in explanations. | Select 14, 15 and 16 separately at 2 ms. At 19 the view waits. At 24 it has completed. Move backward without exposing later state. |
| 2. Rule binding | Link the supported `switchMap` execution to its reviewed RKU. | A generic output-only wrapper, an evicted start, an unsupported variant or reentrant overlap yields an explicit limitation. |
| 3. Sharing | Show a connection alongside all its consumers using the [existing share adapter](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/recorder.ts#L218-L268). | Two consumers, one connection. The first can leave without ending the second. Scope support to the adapter’s Subject and boolean reset options. |
| 4. Other policies | Add explicit projection and subscription observations for overlap, queue and ignore-while-busy. | Identical outputs can conceal different subscriptions. Assert both outputs and subscription intervals. An absent inner alone cannot distinguish a queued item from an ignored item. |
| 5. Time and comparison | Support timer schedule, cancel and fire events where observable. Compare expected marbles with recorded outcomes. | Explain a replaced debounce timer only with sufficient evidence. Distinguish completion flush, error and consumer cancellation. Preserve an unknown result if the required timer evidence is missing. |

For each step compare a plain execution against its instrumented counterpart. Check notification order, user function call counts, source starts, subscription intervals, teardown counts, error identity and sharing. Include synchronous `take(1)`, repeated connections, late subscribers and failures in the recorder itself. Treat any change in application behavior as a failed experiment.

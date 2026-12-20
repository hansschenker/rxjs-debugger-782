# How RxFiddle turns an execution into a diagram

[Overview](../README.md) · [Proposed design](design.md) · [Reproduce the findings](verification.md)

RxFiddle gives the reader two ways into the same execution. The graph answers “Which streams are connected?” A set of aligned marble timelines answers “What crossed each connection, and when?” Selecting part of the graph narrows the timeline to the path of interest. The strongest idea to keep is this connection between an overview and the evidence behind it.

## What we inspected

| Evidence | What it establishes |
| --- | --- |
| [ICSE 2018 paper, sections 5.1–5.3](https://gousios.org/pub/debugging-dataflows-in-reactive-programs.pdf#page=5) | Design rationale, simplification of the graph, grouping repeated subscriptions, interactive path selection and dynamic marbles. |
| [RxFiddle source at d4c79a3](https://github.com/hermanbanken/RxFiddle/tree/d4c79a332ab7ea30453a9298580d2124c273aaf0) | The JavaScript collector and the browser application. Source references below use this exact revision and the RxJS 5 instrumentation path. |
| [Published collector 1.1.1](https://www.npmjs.com/package/rxfiddle/v/1.1.1) | The actual package exercised in [the experiments](verification.md). The manifest in the [source tree](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/package.json) says `1.1.0-beta.2`. The two artifacts differ. |

The [project checklist](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/README.md#L5-L23) marks graph and marble visualization as available. Live editing of input streams and automatic test generation are unchecked. This study follows source code for the UI and executes the npm collector. It makes no claim that the historical web application works with current toolchains.

## 1. From a program to a picture

```mermaid
flowchart TD
    A["Application and RxJS"] --> B["Instrument method calls"]
    B --> C["Collect relationships and events"]
    C --> D["Emit small messages"]
    D --> E["Read and accumulate the graph"]
    E --> F["Select a path and clock"]
    G["User actions"] --> F
    F --> H["Dependency graph"]
    F --> I["Aligned marble timelines"]
```

The paper separates the **host** that observes execution from the **visualizer** that interprets the observations. This lets a reader inspect an existing trace without causing another application subscription. The code further separates instrumentation, collection, transport, graph reconstruction and rendering. The boundaries are useful even when all components run in one browser tab.

### Capture the call once

[Instrumentation setup](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/instrumentation.ts#L20-L44) targets Observable, Subscriber, Subject and scheduler objects. [Prototype setup](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/instrumentation.ts#L140-L182) enumerates function-valued keys and replaces them with proxies. This is how the tested bundles expose `lift()` to RxFiddle. It is one of several intercepted methods. Coverage depends on the runtime objects, property enumerability and which copy of RxJS the application uses.

The [call wrapper](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/instrumentation.ts#L73-L135) builds a nested call record, invokes the collector before the original call, invokes the original and hands its result to the collector. The parent stack describes synchronous nesting. A delayed callback can run after that stack has unwound. A parent call therefore cannot establish the origin of every asynchronous emission.

The wrapper keeps call stacks and object references. The shown path restores its flags and pops the stack on normal return. A throw can interrupt that cleanup. A replacement would isolate recorder failures, restore its bookkeeping in `finally` and let application exceptions retain their original behavior.

### Turn a method call into a recording

The [TreeCollector](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L69-L160) tags objects it encounters. The before phase can observe notifications and subscription starts. The after phase can inspect the returned Observable and attach links. This order matters. A synchronous source may finish before the original subscribe call returns.

The [object model](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/oct/oct.ts#L10-L44) distinguishes Observable definitions from observer activity. It names four kinds of relationships.

| RxFiddle edge | Question it helps answer | Interpretation for 7.8.2 |
| --- | --- | --- |
| `addSource` | Which Observable did this one derive from? | Definition dependency. Its presence alone says nothing about activation. |
| `setObserverSource` | Which Observable is this observer associated with? | A way to join an execution to its definition when the evidence exists. |
| `addObserverDestination` | Which observer receives forwarded notifications? | A delivery relationship. Shared ownership needs separate evidence. |
| `addObserverOuter` | Which outer observer is associated with an inner observer? | A clue to higher-order structure. Preserve the actual owner and the event that triggered the inner separately. |

[Tagging](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L170-L233) uses symbols and models the observer and Observable roles of a Subject separately. Preserve that distinction. The same code also changes an old `ScalarObservable` optimization flag. Changing application objects to improve coverage is a poor trade for a debugger. Prefer explicit registrations, weak object identities and clearly documented gaps.

An Observable emitted as a value can become an ID reference in the [event record](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L137-L160). That is essential for higher-order workflows. An inner may be received, queued, ignored or subscribed later. Recording its arrival cannot establish that it ran. The `getEventReason` method in this revision returns no reason.

### Separate sequence from time

The [event model](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/event.ts#L5-L74) distinguishes delivery, completion, failure, connection, subscription and disposal. Its implementation maps unsubscription to disposal. The [sequence ticker](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L26-L67) can advance on schedule calls or when [an observer has no recorded inflow](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L144-L160). A tick groups related work. Several events can share a tick.

[Timing records](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L252-L265) support a logical clock and an optional scheduler reading. The 5.x collector declares a current scheduler but we found no assignment to it in this file. Treat a tick as a logical coordinate. A time-based explanation needs the actual clock, time unit and evidence of schedule, cancellation or firing as applicable.

## 2. Between collector and visualizer

[Logger](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/logger.ts#L4-L25) emits small changes. A node has an ID and type, an edge has endpoints `v` and `w`, and metadata enriches an ID. A separate message can identify a scheduler. Reset has its own marker. Use the actual sender and [TreeReader](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/treeReader.ts#L10-L95) to interpret these records. The [declared message types](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/logger.ts#L85-L146) differ from some emitted shapes.

| Delivery path | Source behavior | Design consequence |
| --- | --- | --- |
| [Local observer](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/index.ts#L40-L51) | A supplied observer receives logger messages directly. | Start locally. A recording can have a reader without a server. |
| [Browser window](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/index.ts#L74-L120) | Buffers records until a readiness handshake, then sends them with `postMessage`. | If remote viewing is added, require an explicit destination, validate both endpoints, time out and bound the backlog. |
| [WebSocket](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/index.ts#L123-L164) | Serializes records, broadcasts them and keeps a history for late clients. | Preserve the late-reader use case through bounded snapshots and explicit gaps. An unbounded queue retains every recorded value. |

The [entry point](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/index.ts#L166-L174) in the inspected tree returns a bare teardown method. The tested npm bundle binds the method to its instance. This is one reason to distinguish source inspection from executing a specific release.

## 3. How the browser reconstructs the workflow

1. [Application setup](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/main.ts#L32-L145) chooses an input and connects the grapher to the visualizer.
2. [TreeReader](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/treeReader.ts#L10-L95) builds nodes, metadata, typed edges and timing information from the message stream. A reset takes effect on subsequent data. The shown reset path preserves the events array. Start each session with an independent history.
3. [Grapher](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/grapher.ts#L22-L62) calls `scan` before `debounceTime(10)`. Each incoming message updates a mutable reader. Graph refresh waits for quiet. The implementation derives a main graph and a subscription graph.
4. [Graph simplification](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/grapher.ts#L86-L142) removes selected wrapper nodes, contracts Subject structures and adjusts outer relationships. This is presentation logic tied to old implementation details. Retain a complete record behind any collapsed view.
5. [View state](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/index.ts#L154-L267) reduces selection, hover, clock and range actions with `scan`. It combines that state with graph updates, reuses layouts when inputs compare equal and shares the render input. [Layout](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/layout.ts#L38-L64) ranks and orders the graph. This is a practical example of the Model–Update–View pattern.
6. [Marble rendering](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/render.ts#L516-L535) aligns selected lanes. The [subscription span](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/marbles.ts#L228-L244) ends at the first observed completion, error or disposal. Keep the distinct event kinds available when inspecting the end of a span.

Two details matter for our own viewer. First, sustained activity can postpone a debounced refresh indefinitely. Capture every event within the retention policy and redraw on a bounded cadence. Second, [marble selection](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/index.ts#L281-L308) can prefer a matching tick and [path discovery](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/visualization/index.ts#L354-L414) can choose a neighboring branch. This is helpful navigation. It provides insufficient evidence for a causal explanation.

## 4. What the source review changed

| Tempting assumption | Finding | Design response |
| --- | --- | --- |
| Two intercepted operators imply two source edges. | The published collector reported two lifts and zero `addSource` records in our example. | Verify links independently and make missing links visible. |
| Rendering an object is passive. | Formatting one test object triggered its getter twice. | Project a safe snapshot before retaining or displaying values. |
| Equal operator text identifies equal behavior. | RxJS 7.8.2 rendered the same wrapper text for `map` and `filter`. | Register the operator and the application function separately. |
| One timestamp selects one transition. | Three distinct steps of replacement occur at 2 ms in the Inspector fixture. | Use an ordered event cursor within a clock. |

[See the controls and their limits](verification.md) or [continue to the architecture decision](design.md).

### Source provenance

The [root license](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/LICENSE) is MIT. The [collector manifest](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/rxfiddle-js-collector/package.json) and the published 1.1.1 package declare ISC. This study references the source and exercises the package as a development dependency. All implementation code from RxFiddle stays in the external package. Preserve the relevant revision, authorship and notices when evaluating direct code reuse.

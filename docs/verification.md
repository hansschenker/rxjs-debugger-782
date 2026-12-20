# What the experiments establish

[Overview](../README.md) · [RxFiddle source walkthrough](rxfiddle.md) · [Design decisions](design.md)

Use Node.js 24 and npm. Run the commands from the root of this repository. The collector experiment and the Inspector experiment are independent. The tests use synthetic data. The historical collector is a local research dependency only.

## What the collector saw

The experiment creates an on-demand synchronous source of 1, 2 and 3, doubles each value and admits results greater than 2. It takes a snapshot of the collector messages **before** subscribing, then connects one observer. There is no timer or sharing.

```sh
npm --prefix experiments ci --omit=optional --ignore-scripts
npm --prefix experiments test
```

[Five executable tests](../experiments/collector.test.cjs) use [pinned dependencies](../experiments/package-lock.json). They include two tests that deliberately check for surprising behavior in the historical release. A passing check confirms the observation.

| RxJS bundle | Captured lift calls before subscription | Rendered operator argument | Source edges recorded before / after | Value lanes |
| --- | --- | --- | --- | --- |
| 5.5.12 | 2 | `MapOperator`, `FilterOperator` | 0 / 0 | 1, 2, 3 → 2, 4, 6 → 4, 6 |
| 6.5.1 | 2 | `MapOperator`, `FilterOperator` | 0 / 0 | Same |
| 7.8.2 | 2 | Identical wrapper text | 0 / 0 | Same |

Each test uses a fresh JavaScript context for the unminified browser bundles. The harness provides the constructor references expected by RxFiddle and legacy scheduler aliases for RxJS 6 and 7. It checks that RxFiddle wrapped the original method. The harness itself never replaces `lift()`. This establishes that the collector can observe this workflow under these conditions. It leaves other builds, operators, live transports and the historical graphical interface untested.

### Two calls and zero edges

The result still points to the intermediate Observable and that intermediate points to the source. The collector records both calls. Its message stream nevertheless contains no `addSource` edges in this example. With 7.8.2, three `setObserverSource` and three `addObserverDestination` records appear after subscription. The definition graph and the execution graph have different evidence.

A specific argument mismatch explains the missing links. [linkSources](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/collector.ts#L267-L275) passes `isObservable` directly to array filtering. The [predicate](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/instrumentation/rxjs-5.x.x/instrumentation.ts#L248-L252) expects the Rx namespace first and a candidate second. Array filtering supplies the candidate first and a numeric index second. The predicate tests that number as the candidate and rejects it.

**Diagnostic control.** A separate 7.8.2 run changes one expression in memory to pass the namespace and candidate explicitly. The same pipeline then emits seven source-edge messages before subscription, representing just two distinct pairs, 1 → 2 and 2 → 3. The output remains 4, 6. The test leaves the installed files and upstream repository unchanged. This identifies the problem for this case. A general repair would also need tests for duplicate links, higher-order sources and sharing.

Deduplicate repeated declarations by stable identities and relation type. Repeated equal `next` values are real events and must remain separate.

### Does observation change the program?

The source emits an object whose enumerable `amount` getter increments a counter. The application only compares object identity. No user code requests the amount.

| Same object scenario on RxJS 7.8.2 | Getter reads | Consumer receives original object |
| --- | --- | --- |
| Plain source | 0 | Yes |
| Published RxFiddle collector | 2 | Yes |
| Inspector named boundary and serialized trace | 0 | Yes |

The first two cases run in the collector suite. The third runs in the Inspector check below. [RxFiddle formatting](https://github.com/hermanbanken/RxFiddle/blob/d4c79a332ab7ea30453a9298580d2124c273aaf0/app/src/collector/logger.ts#L27-L78) traverses properties and renders values, including functions. [Inspector capture](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/capture.ts) checks property descriptors and bounds snapshots. This one example demonstrates why correct consumer output alone cannot establish that a recorder is safe to use. It makes no general claim about all getters, Proxies or user-supplied capture functions.

## Inspect a recorded switch

Open [latest-preview.json](../fixtures/latest-preview.json) in the existing [Inspector viewer](https://github.com/hansschenker/rxjs-inspector/blob/533410819b7c69538afcf711a7c7bc85eb24b086/src/viewer.ts). The fixture is ordinary Inspector v2 JSON. The first command in this section assumes an unused sibling directory for the pinned checkout. An existing build of that revision can be supplied to the check directly.

```sh
git clone https://github.com/hansschenker/rxjs-inspector.git ../rxjs-inspector
git -C ../rxjs-inspector checkout --detach 533410819b7c69538afcf711a7c7bc85eb24b086
npm --prefix ../rxjs-inspector ci --ignore-scripts
npm --prefix ../rxjs-inspector run build
node experiments/check-inspector.mjs ../rxjs-inspector
npm --prefix ../rxjs-inspector run demo
```

Use the local URL printed by the demo, select **Open trace**, choose the file from this repository’s `fixtures` directory and select events 15, 19 and 24. The saved file contains every event used in this walkthrough. The final command runs the optional local viewer until stopped.

### Predict the outcome

An item selector starts work for A, then B. The source and both inner Observables are cold. No execution is shared. RxJS TestScheduler supplies the virtual clock. The standard `switchMap(project)` adds no delay.

| Source | Relative behavior | Subscription in the test |
| --- | --- | --- |
| Selections | A at 0, B at 2, complete at 3 | 0–3 ms |
| A | Preview `p` after 1 ms, result `a` after 5 ms, complete after 6 ms | 0–2 ms, cancelled |
| B | Result `b` after 3 ms, complete after 4 ms | 2–6 ms |
| Output | Preview `p` at 1, result `b` at 5, complete at 6 | 0–6 ms |

A’s planned result and B’s actual result fall at the same absolute time. Only B’s result reaches the view. The test source defines what A *would have done*. The recorded trace alone supplies no evidence of an unobserved future value.

![Timeline with early cancellation, the wait after outer completion and the two delivered values](../figures/latest-preview.svg)

### Inspect the evidence

The [Inspector check](../experiments/check-inspector.mjs) compares ordinary RxJS, a generic labelled operator and the dedicated adapter. It asserts both output and the subscription intervals of all three sources. It also checks that the domain projection runs once per input, compares the full serialized recording after parsing to the committed fixture, then inspects selected states and graph links.

| Sequence | Time | Observation | What the reader may conclude |
| --- | --- | --- | --- |
| 7–9 | 0 ms | A arrives at the operator. Inner `e4` subscribes and links to `e2`. | A became active. |
| 10–12 | 1 ms | The preview crosses the inner, operator and view boundaries. | Delivery preceded replacement. |
| 14 | 2 ms | B reaches the operator input. | A is still the recorded active inner at this cursor. |
| 15 | 2 ms | `e4` unsubscribes during 14. | The scoped switching model explains replacement. The next inner has yet to start. |
| 16–17 | 2 ms | `e5` subscribes, then its link appears. | B is active. |
| 19 | 3 ms | Input completes. | B remains active. Output is waiting. |
| 20–22 | 5 ms | B delivers its result through the operator to the view. | A value can arrive after outer completion. |
| 23–25 | 6 ms | Inner, operator output and view complete in sequence. | The observed workflow completed normally. |

**Negative controls.** The generic wrapper yields the same output with no inner events. A recording capped at 12 events loses the first 13, including the execution start. In both cases Inspector reports that reconstruction is unavailable. This protects the reader against treating a plausible story as a verified cause.

### Scope of verification

The tests ran with Node.js 24.24.0 on the three historical bundles and the pinned Inspector sources. In a local Chromium check the compiled Inspector viewer accepted all 25 events and displayed replacement, waiting and completion at 15, 19 and 24 respectively. No server request or actual transport abort occurs in the example. The results support a small feasibility study. Performance at high volume, arbitrary operator coverage and the proposed RKU integration remain open.

# RxJS 7.8.2 Semantic Debugger

**Which work stopped, what triggered the change, and what evidence supports the explanation?**

This repository studies [RxFiddle](https://github.com/hermanbanken/RxFiddle) as a starting point for an RxJS 7.8.2 debugger. The design combines a graph of the workflow, a timeline of actual subscriptions and an explanation tied to specific recorded events.

**Research direction and teaching goals** — [Hans Schenker](https://github.com/hansschenker)

**Architecture study, design recommendations, experiments and documentation** — [ChatGPT](https://chatgpt.com/) (OpenAI), main contributor to this analysis in collaboration with Hans Schenker.

**Status** — Architecture study with executable experiments and one portable trace. The proposed debugger UI and the connection to the knowledge base are design work.

## Start with a surprising result

You select item A. Its preview `p` appears. Then you select B. If the rule is *only latest*, why is `p` still in the history?

![Recorded switchMap example. A emitted p at 1 ms. At 2 ms input b arrived, A closed and B subscribed. The outer completed at 3 ms. B delivered b at 5 ms and the output completed at 6 ms.](figures/latest-preview.svg)

**Switching changes which work may deliver future results. It cannot retract a value already delivered.** In the [recording](fixtures/latest-preview.json), the view receives `p` at event 12. Input `b` reaches the operator at event 14. The first inner subscription ends at event 15, during the delivery of event 14. B starts at event 16. Events 14–16 all happen at the same virtual millisecond.

This is the job of a semantic debugger. Select a result, find the execution that produced it, then see the policy and the specific records supporting the explanation.

## What to reuse

| Design decision | Recommendation |
| --- | --- |
| How to explore a workflow | Adopt RxFiddle’s linked graph and marble timelines. Keep all executions independently selectable when grouping them by definition. |
| How to capture it | Start with [RxJS Inspector](https://github.com/hansschenker/rxjs-inspector) v2 traces. Use `lift()` as an optional aid for discovering connections. |
| How to explain it | Reuse Inspector’s existing `switchMap` reconstruction. Associate supported cases with a versioned [Reactive Knowledge Unit](https://github.com/hansschenker/rxjs-rku/blob/4494e243bbf789bbc81b0a99f9bc440654816d3f/cards/switchMap.md) and the relevant event numbers. |
| How to handle missing evidence | Show the known events and identify the missing observation. Leave the cause open. |

**Why keep the old collector in the experiments?** With RxJS 7.8.2 it detected two `lift()` calls but sent zero source edges for a two-step workflow. In another test the collector read a getter twice that the application never touched. Both findings affect the trustworthiness of a debugger.

## Reading guide

1. [How RxFiddle works](docs/rxfiddle.md) follows a notification from instrumentation through the collector, message protocol, graph and timeline.
2. [Design for RxJS 7.8.2](docs/design.md) identifies the existing code to reuse, the gaps to fill and the criteria for accepting an explanation.
3. [Experiments and verification](docs/verification.md) reproduces the collector findings and walks through a trace with reference cases and controls.

The [25-event fixture](fixtures/latest-preview.json) opens in the existing Inspector viewer. [Run the example locally](docs/verification.md#inspect-a-recorded-switch).

## Research origins

- Herman Banken, Erik Meijer and Georgios Gousios, [*Debugging Data Flows in Reactive Programs*](https://doi.org/10.1145/3180155.3180156), ICSE 2018. [Author-hosted paper](https://gousios.org/pub/debugging-dataflows-in-reactive-programs.pdf).
- Ben Lesh and Tracy Lee, [*How to Build Your Own RxJS Operators* at 17:58](https://www.youtube.com/watch?v=E6R_1QB8q4o&t=1078s), ng-conf 2019. The remarks on `lift()` prompted the investigation.
- Related experiments by Hans Schenker and ChatGPT in [RxJS Lift Debug](https://github.com/hansschenker/rxjs-lift-debug), [RxJS Replay](https://github.com/hansschenker/rxjs-replay) and [Marble-Driven Development](https://github.com/hansschenker/rxjs-mdd).

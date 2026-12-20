# Debugging Data Flows in Reactive Programs — ICSE 2018

Research note — 2026-12-20. Prepared with OpenAI ChatGPT (GPT-6.2).

## Historical reference

Herman Banken, Erik Meijer and Georgios Gousios presented *Debugging Data Flows in Reactive Programs* at ICSE 2018 in Gothenburg, Sweden, June 1, 2018, 09:00–09:20, room H1, Software Comprehension session.

The search was prompted by the quotation: “It's early, but not too early to learn about Debugging Data-Flows in Reactive Programs, room H1 9:00AM #ICSE2018”. The original social-media post and a recording were not located.

## Findings

RxFiddle addresses three complementary debugging needs:

- Structure visualization: how are Observables connected?
- Temporal visualization: what happened and when?
- Value tracing: where did a value originate?

The paper reports an evaluation involving 111 developers and evidence of faster debugging tasks. This is not a guarantee of improvement for every workflow.

## Proposed extension for the RxJS 7.8.2 Semantic Debugger

| Dimension | Question |
| --- | --- |
| Structure | How is the workflow constructed? |
| Time | When did something happen? |
| Values | What was emitted and where did it originate? |
| Lifetime | When and why was a subscription terminated? |
| State | What internal state did the operator maintain? |
| Semantics | Why did the operator make this particular decision? |

The last three dimensions are our proposed extensions, not claims about limitations proven by the original paper. Connect these dimensions to our Mealy-machine, ROB-SN, strategy and action-policy specifications.

**RxFiddle helps us see what happened in a reactive computation. A Semantic Debugger should additionally help us understand why it happened.**

## Architectural implications

Distinguish workflow description from individual subscription executions. Track activation, notifications, inner subscriptions, cancellation and teardown, and distinguish shared upstream execution from downstream consumers. Associate observed events with semantic rules and explicitly distinguish observed facts from inferred state or decisions. Instrumentation through lift() may help identify operator boundaries but does not by itself expose closure-local state, timer decisions or all cancellation causes. Additional instrumentation or validated semantic models may be required. These are design hypotheses for RxJS 7.8.2, not implemented or verified capabilities.

## References

- [Original paper (PDF)](https://gousios.org/pub/debugging-dataflows-in-reactive-programs.pdf)
- [ICSE 2018 conference program](https://conf.researchr.org/details/icse-2018/icse-2018-Technical-Papers/70/Debugging-Data-Flows-in-Reactive-Programs)
- [RxFiddle source](https://github.com/hermanbanken/RxFiddle)
- [RxFiddle demo](https://rxfiddle.net/)
- [Adrian Colyer — The Morning Paper analysis](https://blog.acolyer.org/2018/06/29/debugging-data-flows-in-reactive-programs/)

Links are retained from the preceding research discussion; current demo availability has not been independently verified.

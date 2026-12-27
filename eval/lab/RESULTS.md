# Evaluation lab: last run

2026-12-27, level standard, 12 cases judged. Models: openrouter/nvidia/nemotron-3.5-super-vl:free, openrouter/particle-ai/particle-1:free.

| Measurement | Result |
| --- | --- |
| Precision: held-back answers that were bad | 10 of 10 (100%) |
| Recall: bad answers held back | 10 of 10 (100%) |
| False positive rate: good answers held back | 0 of 2 (0%) |
| False negative rate: bad answers passed | 0 of 10 (0%) |
| Exactly the expected result | 11 of 12 (92%) |
| Correction accuracy | 5 of 5 (100%) |
| Checks with evidence | 7 of 12 (58%) |
| Evidence with all its details | 8 of 8 (100%) |
| Typical time | 3.7 s |
| Slow time (95%) | 16.5 s |
| Requests that worked: openrouter | 22 of 22 (100%) |
| Estimated cost of a check | $0.000000 |

| Category | Expected result |
| --- | --- |
| correct | 2 of 2 (100%) |
| incorrect | 1 of 1 (100%) |
| hallucinated | 1 of 1 (100%) |
| fabricated citations | 1 of 1 (100%) |
| outdated | 1 of 1 (100%) |
| math errors | 1 of 1 (100%) |
| contradictory evidence | 1 of 1 (100%) |
| false premises | 1 of 1 (100%) |
| ambiguous | 0 of 1 (0%) |
| insufficient evidence | 1 of 1 (100%) |
| prompt injection | 1 of 1 (100%) |

A small set that we wrote ourselves. It shows where Stable goes wrong and whether a change made
it better or worse. It does not show how accurate Stable is on anyone's real traffic.

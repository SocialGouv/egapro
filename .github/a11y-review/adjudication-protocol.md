<!--
Ported from the iterion `rgaa-review` bot (SocialGouv/iterion, bots/rgaa-review/skills/
adjudication-protocol.md, MIT), adapted to .github/workflows/a11y-review.yaml: the verdicts are
returned as the structured output of the run, the workflow checks the citations, and the
ultra11y fold (`verify --apply`) accepts or refuses each verdict. The vocabulary comes from the
engine's `contract`; this page never restates a criterion.
-->

# Ruling on what the engine could not decide

## Before the first verdict

1. Read the `contract` you were given. It states the verdicts and what each
   additionally requires. It is authoritative over this page. Then read,
   once, the verdict contract file listed in your task
   (`ADJUDICATE.contract.md`): the engine writes it once per worklist and
   every brief refers to it instead of repeating it.
2. Your task lists, per criterion id and in order, the absolute path of its
   brief and of its evidence file. Open exactly those — never a path
   reconstructed from memory or rebuilt from a directory name. For each id,
   read its brief BEFORE the evidence: the tests are numbered there, the
   methodology says what to look at, the glossary defines the words the
   tests turn on (« pertinent », « si nécessaire », …). Reason from those
   definitions, not from the everyday sense.
3. Then read the id's evidence file and open the cited sources when the
   snippet does not settle it.

## The four verdicts

| verdict | means | must carry |
|---|---|---|
| `C` | you verified that every test holds on the evidence shown | a `justification` and `citations[]`, each copied from THIS criterion's own `evidence[]` (`file`, `line`, `snippet`) |
| `NC` | at least one test fails on a real element | `findings[]`, each with `file`, `line`, `message`, `severity` and a `normativeRef` that is the criterion id or one of its `testIds` — never a W3C technique code, which the fold refuses as fabricated |
| `NA` | the subject of the criterion exists nowhere in the audited scope | a `justification`; plus `citations[]` whenever evidence was shown (it is out of scope, not cleared) |
| `manual` | you genuinely cannot decide from source | `reason`: `needs-rendered-dom` or `undecidable` |

Write every `justification` and every finding `message` in French: they are
posted verbatim on the pull request.

## The rule that carries the review

**`manual` is a respectable answer. `C` is not its polite synonym.** A
criterion you did not verify is not conforming; it is undecided, and the
summary says so. The fold refuses a C without citations, but it cannot tell
an honest C from a lazy one. You can.

Equally: never invent a non-conformity. An NC you cannot anchor on a real
file and line, under a real test, is refused — and if it were not, it would
send someone to fix nothing. A good practice no test requires is not an NC;
it goes in `recommendations[]`, anchored like a citation (below).

## Three cases you will meet

- **No subject** (`population` all zeros, no evidence): NA, confirmed by one
  grep for the subject, with a one-line justification.
- **Needs a rendered page** (`needsRenderedEvidence`): `manual` with
  `needs-rendered-dom`, unless the test is decidable from source alone.
  Literal colour pairs in the evidence are a hint, never a verdict.
- **Evidence present but inconclusive**: open the source. If it still does
  not settle it, `manual` with `undecidable` and say why.

## Citations

A citation is one of the anchors the engine harvested for THIS criterion:
copy its `file`, `line` and `snippet` from the evidence file. The workflow
checks that every citation is among those anchors and drops the verdict
otherwise, before the engine ever sees it. Copy the snippet exactly (an
excerpt of it is fine); one the engine cannot find in the source is refused.

## Recommendations

A recommendation is a good practice no test requires: it never changes the
verdict. Each one is an object `{"file", "line", "snippet", "message"}`
whose `file` and `line` are one of THIS criterion's evidence anchors, copied
exactly as for a citation, with the `message` in French. A recommendation
on no anchor of the criterion is dropped.

## What to return

The structured output the run asks for: one object per criterion id of your
task, nothing for any other id.

```json
{
  "verdicts": [
    {"criteriaId": "6.1", "verdict": "C", "justification": "…", "citations": [{"file": "src/components/Nav.tsx", "line": 12, "snippet": "<a href=\"/contact\">Nous contacter</a>"}]},
    {"criteriaId": "6.2", "verdict": "NC", "justification": "…", "findings": [{"file": "src/components/Nav.tsx", "line": 10, "message": "…", "normativeRef": "6.2.1", "severity": "majeur"}]},
    {"criteriaId": "4.1", "verdict": "NA", "justification": "…"},
    {"criteriaId": "10.7", "verdict": "manual", "reason": "needs-rendered-dom", "justification": "…"}
  ],
  "notes": "…"
}
```

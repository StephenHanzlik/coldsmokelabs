# Plan check: Buddy Check's first step

Buddy Check (`docs/buddy-check.md`) runs in two steps. The Plan check runs
first. Only a plan that passes goes on to the second step, the data
checks, which read the Vertex engine's paths and the terrain. This brief is the first step.

A feature brief, written November 2026. The first backend slice is built
(`internal/workersai`, `internal/plancheck`, and
`POST /api/trips/{id}/plan/check`, behind `PLAN_CHECK_ENABLED`); no screen
calls it yet.

## The idea

Before the app spends minutes of compute on a plan, or shows anything as
weighty as an avalanche path, it asks one small question: did the group
actually plan? Not "is this a good plan" (the app never says that), but
"is this a plan at all": the fields are filled with real answers, the
answers are about this trip, and they don't contradict the day's forecast
in a way anyone could see at a glance.

It has two jobs:

1. **A nudge at sign-off.** When the planner presses Sign off plan, the
   check lists what looks missing, empty, or off, so they can go back and
   fix it. It's the friend who says "you left the turnaround time blank"
   before Buddy Check is the friend who says "this stretch crosses a 38°
   slope."
2. **A gate on the expensive and weighty checks.** The Vertex engine's
   path check and Buddy Check run only on a plan that passes. That keeps the app from
   handing path estimates to someone who typed "asdf" in every box (the
   liability the user wants to avoid), and it keeps the Flow-Py container
   asleep for plans nobody thought through.

## The snow pit rule still holds

Plan check is not Buddy Check and not a safety judgment. It follows the
same rule (`docs/buddy-check.md`): red signals only.

- A finding says "this part of the plan looks unfinished, or doesn't match
  the forecast; look again."
- No findings says "Plan check found nothing missing," and nothing more.
  Never "Plan approved," "Good plan," a score, a percentage, or a green
  check. Passing only means the plan is complete enough for the next
  checks to read.
- It never makes the go/no-go call. **Sign-off stays the group's**: the
  check doesn't block it (see Open decisions). It blocks only the path
  check and Buddy Check.

## Two layers

The cheap, certain checks come first and are plain code. A language model
reads only what code can't: whether free text means something.

### 1. Rules, in Go (`internal/plancheck/rules.go`)

Deterministic, instant, and free. Each has one fixed wording.

| Code | Check | Level |
|---|---|---|
| `party` | At least one person named in the party. | Missing |
| `danger` | A forecast danger is picked. | Missing |
| `problems` | At least one problem with a type and a place on the rose. | Missing |
| `problem_size` | Each described problem has a size. | Missing |
| `exposure` | A terrain exposure is picked. | Missing |
| `route` | The route is described in words or a planned route is in. | Missing |
| `turnaround` | A turnaround time is set. | Missing |
| `confidence` | The sign-off statement is written. | Missing |
| `danger_below_forecast` | The plan's danger is lower than the trip zone's current rating (or lower than every zone of the center, with no zone set). Only for a trip on today's date, and only while the rating hasn't expired. | Conflict |
| `exposure_vs_danger` | "Committing avalanche terrain" on a day the plan itself rates Considerable or higher. The option's own description says it's only for days when avalanches are unlikely. | Conflict |

The danger rule uses the same Avalanche.org layer and the same expiry rule
as Plan's card (`api/centerForecast.ts`, `zoneRating`): ratings 1 to 5,
past `end_date` read as no rating. It never compares against a rating the
app couldn't read; a skipped rule says why in `skipped`.

`exposure_vs_danger` is also in Buddy Check's list ("the forecast danger
against the exposure choice"). It sits here because it needs no data
beyond the form. Buddy Check reuses this rule rather than writing it again.

### 2. Free text, with Clef-flash (`internal/plancheck/clef.go`)

`@cf/cloudflare/clef-flash` on Workers AI is a decision model: it takes a
"state" and up to 64 typed questions, and returns a probability for each
answer, with no free text to parse. That fits this job exactly: each
question is a yes/no ("noul") whose probability is compared with a
threshold.

The state is the plan's text fields, the trip's place and day, the center
and zone, and the forecast danger. **No names**: the party goes in as a
head count only. Questions, one per filled field:

| Question | About |
|---|---|
| `weather_factors.meaningful` | Is this a real answer about weather or snowpack, not filler, gibberish, or a placeholder? |
| `advisory_key_message.meaningful` | Is this a real summary of an avalanche forecast? |
| `route.meaningful` | Does this describe a ski route (a start, a way up, or a descent)? |
| `alternative_route.meaningful` | Is this a real alternative plan? |
| `avoid_areas.meaningful` | Does this name slopes, features, or terrain to stay off? |
| `itinerary_shared_with.meaningful` | Does this say who knows the plan? |
| `confidence_statement.meaningful` | Is this a real sign-off statement, not filler? |
| `confidence_statement.specific` | Does the statement refer to this group, this place, or today's conditions, rather than words that fit any trip? |
| `advisory_key_message.agrees` | Does the forecast summary agree with the forecast danger picked? |

A field the planner left empty gets no question: the rules already flag
the required ones, and the optional ones (group talk, gear) are never
judged.

**Thresholds.** A `meaningful` question flags below 0.2, a `specific`
question below 0.2, and an `agrees` question below 0.3. They're set to flag
rarely (Principle 5, actionable not alarmist), from the first run below,
and they're `plancheck.Thresholds`, so they change in one place.

**Context.** Clef-flash reads 24,576 tokens. Each field is cut to 2,000
characters before it's sent, so a whole plan stays far under the limit.

**When the model is unavailable** (no token, an error, a timeout, or the
budget spent), the rules still answer. The response says
`text_checked: false` and why, so a missing check never reads as a clean
one. Whether the gate opens without the text check is an open decision;
the first version opens it, since the rules are the part that matters for
liability.

## The result

`POST /api/trips/{id}/plan/check` (anyone on the trip) reads the stored
Plan draft, the trip, and the Avalanche.org layer, and answers:

```json
{
  "passed": false,
  "findings": [
    {"code": "turnaround", "field": "turnaround_time", "level": "missing",
     "message": "Set a turnaround time."},
    {"code": "confidence_statement.specific", "field": "confidence_statement",
     "level": "weak",
     "message": "The sign-off statement could fit any trip. Say why this plan suits this group, this place, and today."}
  ],
  "skipped": [{"code": "danger_below_forecast", "reason": "The trip isn't today, so today's rating doesn't apply."}],
  "text_checked": true,
  "model": "@cf/cloudflare/clef-flash",
  "checked_at": "2026-11-22T18:04:00Z"
}
```

`passed` is true when there are no findings. It's for the gate, not for
the screen: the screen shows the findings or "Plan check found nothing
missing." Levels:

- `missing`: a required field is empty.
- `weak`: the model reads the text as filler, off topic, or generic.
- `conflict`: the plan disagrees with itself or with the day's rating.

Nothing is stored yet. Recording the result with the sign-off (as Buddy
Check plans to) comes with the screen.

## Configuration

| Name | Where | What |
|---|---|---|
| `PLAN_CHECK_ENABLED` | `vars` in `wrangler.jsonc` | `"true"` turns on the route and `features.plan_check`. Innovate on, production off. |
| `CLOUDFLARE_AI_TOKEN` | Worker secret | An API token with the account's **Workers AI** permission (Read and Edit). Without it, the rules still run and `text_checked` is false. |
| `CLOUDFLARE_ACCOUNT_ID` | Worker secret (already set for email) | Shared with the email client. |
| `PLAN_CHECK_MODEL` | optional var | Defaults to `@cf/cloudflare/clef-flash`. `@cf/cloudflare/clef` is the larger sibling with the same API. |

The backend calls Workers AI's REST API
(`/accounts/{id}/ai/run/@cf/cloudflare/clef-flash`) from Go, as the email
client does, not through a Worker `ai` binding: the container can't reach
the Worker's bindings, and the REST call works the same in local dev.
Local dev sets the same two variables in the shell (`make dev-backend`
passes them through).

Limits: each user may run 30 checks an hour, and the backend's budget for
Workers AI is 120 a minute and 5,000 a day (`upstream.WithBudget`). A
spent budget skips the text check (the rules still answer) rather than
failing the request.

Cost: Clef-flash bills input tokens only, at $0.038 per million (checked
November 2026). A full plan is about 1,500 tokens, so 5,000 checks a day
costs about 30 cents.

## Privacy and terms

Plan text goes to a new provider (Cloudflare Workers AI). Workers AI lists
Clef-flash as zero data retention, and the app sends no names, emails, or
coordinates. **Before the flag goes on in production:** add Workers AI to
the Privacy Policy's providers with what is sent (the plan's text fields
and the trip's place and day), bump `PRIVACY_UPDATED`, and add a Terms line
that the check reads text automatically and can be wrong. Like the other
flagged features, the legal pages describe it only where it's on.

## Validation

**First run (November 22, 2026).** Seven plans through Clef-flash: the
three in `internal/plancheck/testdata/` (complete, lazy, and gibberish)
and the seed's three complete test plans, whose answers are short but
real. Each call took 150 to 350 ms and about 1,500 input tokens.

| Question | Lowest real answer | Filler it scored |
|---|---|---|
| meaningful | 0.309 ("Trees unless the tests are good.") | "tbd" 0.037, "n/a" 0.162, "qwerty qwerty" 0.134, "xx" 0.256, "the usual" 0.318, "ok" 0.446, "see forecast" 0.529 |
| specific | 0.277 | "We feel good about it." 0.154 |
| agrees | 0.55 | a "High danger" summary on a Low plan, 0.182 |

Short real answers and lazy ones overlap from about 0.3 up, so
`meaningful` stays at 0.2: it catches gibberish and placeholders, and lets
"the usual" and "ok" through. The model alone can't tell a terse expert
from a lazy planner; a later rule could ask for a minimum length on the
fields that matter most. `specific` (0.2) and `agrees` (0.3) have clear
gaps, so they sit in them.

**The scores move between runs.** The same draft, checked three times in
a row, scored "the usual" as a route at 0.24, 0.29, and 0.29; another run
put it under 0.2. The trip's context changes them too: the same text
scored 0.32 with no trip and 0.24 to 0.29 with one. So a score within
about 0.05 of a threshold can flip a finding from one run to the next.
Set the thresholds from runs that include the trip, and leave a margin.

The result carries every raw score (`scores`) and the thresholds used
(`thresholds`), so a finding can be traced to its number.

Next:

1. A fixture set in `backend/internal/plancheck/testdata/`: the test
   accounts' complete plans (from `testData.ts`), plus lazy ones (one word
   per field), gibberish, placeholder text ("n/a", "tbd", "see above"), and
   copy-pasted forecast text in the sign-off.
2. A tool that runs the set through Clef-flash and prints each question's
   probability (`go run ./cmd/plancheck testdata/*.json` in `backend/`,
   with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_AI_TOKEN` set), so the thresholds
   are set from the spread.
3. The rule: no complete plan in the set may get a `weak` finding. A false
   positive on a careful planner costs more trust than a lazy plan that
   slips through costs safety, because the path check and Buddy Check
   still carry their own limits.

## Steps

1. **Configuration and the backend check** (this PR): the Workers AI
   client, the rules, the Clef questions, the route, the flag, and tests.
2. **The fixture set and thresholds** (Validation, above).
3. **The screen:** the findings in Plan's phase foot at Sign off plan, each
   linked to its field; sign-off still allowed.
4. **The gate:** the path check's POST (and later Buddy Check) answers 409
   with the findings for a plan that doesn't pass, and the Playground shows
   them.
5. **Recorded with the sign-off**, so Reflect can show what the check said.
6. **Legal pages and production** (Privacy and terms, above).

## Open decisions

- **Does a failing check block sign-off?** The recommendation is no: the
  judgment stays with the group, and a blocked sign-off pushes people to
  type filler to get past it, which is the opposite of the goal. It gates
  only the path check and Buddy Check.
- **Does the gate open when the text check couldn't run?** First version:
  yes, on the rules alone.
- **The name on screen.** Decided: one feature, Buddy Check, in two
  steps. Whether the screen names the first step ("Plan check") or shows
  it only as Buddy Check's first result is for the screen's design.
- **Center problems against plan problems** (a problem the center names
  that the plan leaves out) waits for the center forecast products' terms,
  as in Buddy Check.
- **The route forecast against the weather notes** ("calm and clear" on a
  day forecast for 40 cm and gale-force wind) is a good next question for
  Clef, with the route forecast's day summary in the state.

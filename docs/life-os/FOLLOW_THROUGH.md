# Follow-through: the income action, promise memory and "I'm stuck"

The smallest working version of three ideas: one income action a day, one promise remembered across days, and a smaller
step when you cannot start. Pure rules (`src/lib/shared/lifeos/follow.ts`), no AI call, so a board refresh costs nothing extra.

Where it lives: the Earn card is on the Day page (`/os/day`, behind Menu on Rafa's home). Rafa's home and the board show
the promise through the same next-step choice (`chooseStep`): an open smaller step first, then the promise, then Rafa's
usual order (main goal first). A board "I'm stuck" also writes a `stuck` row (obstacle `too_big`) to Rafa's `action_log`,
so Rafa counts it with the stuck answers given on the website.

## The daily income action

You keep a short list of people you could earn from (the "People you could earn from" list on the Earn card), each at one
stage: Identified, Contacted, Interested, Demo prepared, Proposal sent, Accepted, Paid (or Closed). Rafa picks the one
closest to being paid (then the one you touched last) and gives the action that moves it on:

| Stage | Action | Small steps |
|---|---|---|
| nobody yet | Find one business to help | Identify one business, Name their problem, Add them on the Earn card |
| Identified | Write to them | Name their problem, Write two sentences to them, Send it yourself |
| Contacted | Follow up kindly | Check for a reply, Write one short follow-up |
| Interested | Build client demo | Build one working feature, Make it work end to end, Record a 2-minute demo |
| Demo prepared | Write the proposal | Write the opening paragraph, Write the scope and price, Send it yourself |
| Proposal sent | Follow up on the proposal | Write one short follow-up |
| Accepted | Deliver the first part | Build one working feature, Show it and ask for feedback |

- The app never contacts anyone. Every "send" step is yours.
- A stage is never money. "Paid" records nothing: add the payment in Money yourself. A proposal is not income.
- Names stay on the Earn card (`GET /api/os/earn`). They are not in today's record (which the agents read) and never reach the board.

## Promise memory

One promise at a time (`POST /api/os/promise`): what, why it matters, when (today or tomorrow, an optional time), how long
(5 to 180 minutes) and what counts as done. From its day on it is a task on the board, every day, until you finish it
(tick its task: on the board, the website or in the game) or let it go. Board restarts change nothing: it lives in the app.

- The small steps you finish are recorded; the next unfinished one is shown as the card's why ("Next: Make it work end to end").
- From 06:00 to 12:00 the board's morning lines remember a promise made on an earlier day: "You promised: Build client demo",
  "Done: Build one working feature", "Next: Make it work end to end".
- After it has moved two calendar days, the Earn card asks what is in the way (too difficult, too large, not enough time, low
  energy, worried it won't go well, next step unclear, no longer important). The answer only ever makes it smaller or shorter,
  or lets it go (its task for today is skipped, so it never counts against you). No guilt, no penalty.

## "I'm stuck"

On the website (the Earn card) or the board (hold both buttons for a second: the menu opens on "I'm stuck"; the right button
chooses it). It takes the task being timed, else the one the board has chosen, and makes a smaller step: the promise's next
unfinished step, or a smaller version of the task's words (Build an AI application: Build one working function; Find
clients: Identify one business; Write a proposal: Write the opening paragraph; Study: Do one practice problem; Go to the gym:
Get dressed and pack your bag; anything else: First 5 min of it).

The step is a one-off task of its own with a 5 minute timer, which starts at once. A running timer is stopped first; its
minutes count. After the 5 minutes the board asks "Done?": right = the step is done, left = not yet (tap right to give it 5
more minutes). Finishing a step never finishes the bigger task.

## Where it lives

- Tables (migration 0018): `opportunities`, `promises` (one open per player), `follow_tasks` (which board task is a promise's
  day or a step). Row-level security on, no public grants, deleted with the player.
- `syncFollow` (run by `getToday`, like the daily board itself) puts an open promise on today's board and closes a finished one.
- The board's `next` puts an open step first, then the promise, before the usual order; the board's list of 8 always has room
  for the task its buttons need.
- Tests: `tests/unit/follow.test.ts` (the rules) and `tests/integration/follow.test.ts` (the whole scenario through the real
  endpoints: two hours, a client demo, stuck, one feature, the next morning).

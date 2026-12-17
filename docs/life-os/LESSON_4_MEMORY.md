# Lesson 4: remembering only what you approve

## 1. The concept
**Layers of memory, each with an owner.** Profile (who you are, confirmed by you), working (today, never stored), episodic (what happened), semantic (what is generally true), procedural (how to help you). Anything the system *guesses* waits as a candidate until you approve it.

## 2. How hardware and software talk
Still only software. At night the day is turned into a `daily_reviews` row and one episodic line. Looking back over days can *suggest* a pattern ("most tasks finished before noon"); you press "That is true" or "Not true".

## 3. Picture

    day's facts ─► buildReview ─► daily_reviews (facts / interpretations kept apart)
                                       │ close the day
                                       ▼
                         episodic line: "2026-12-16: score 72, 3/4, 50 focus min"
    last 14 days ─► weekly skill ─► candidate pattern ─► YOU approve ─► semantic memory ─► agents (ranked by match + recency + trust)

## 4. Code to read, in this order
1. `buildReview` in `src/lib/shared/lifeos/review.ts`: note how facts and interpretations are separate lists.
2. `scoreMemory` in `src/lib/harness/retrieval.ts`: a short formula you can change.
3. `updateMemory` in `src/lib/server/services/memory.ts`: editing makes it yours.

## 5. Why it is built this way
One day is not proof, so patterns need at least three days and your approval. A memory you wrote beats one the system inferred. Secrets and card numbers are refused at the door. Deleting is real deletion.

## 6. Exercise
Make very recent memories count more.
1. Change `/ 30` in `scoreMemory` to `/ 7`.
2. Add a test in `tests/unit/harness.test.ts` or a new retrieval test where a week-old and a day-old memory both match, and the newer comes first.
3. Think about what you lose: old but important memories fade faster.

## 7. Three questions
1. Why are weekly patterns candidates instead of saved directly?
2. Which memory layer is never stored, and why?
3. What does "interpretation" mean on the review page, and why is it labelled?

# Lesson 2: seeing what happened without spying

## 1. The concept
**Classify, then forget.** The tracker sees "Chrome, reddit.com, 14:03". The app decides "distraction", stores only *minute 14:03, distraction, reddit.com, 55 seconds*, and throws the rest away. Like a receipt that lists totals but not what you whispered to the cashier.

## 2. How hardware and software talk
Your Mac runs **ActivityWatch**, a small program that notes which window is in front and whether you are away. It answers on `http://localhost:5600`, which only your own computer can reach. The Four Wins server (also on your Mac) asks it for the last few minutes.

## 3. Picture

    ActivityWatch ──events──► intersect with "not away" ──► merge browser tabs over browser windows
          │                                                       │
          └─ localhost only                       classify (your rules first, then defaults)
                                                                  │
                                       one row per minute ──► activity_minutes (no titles)
                                                                  │
                                         summarise ──► score part 4 · poodle · nudge decision

## 4. Code to read, in this order
1. `classify` and `DEFAULT_RULES` in `src/lib/shared/lifeos/activity.ts`.
2. `detectDistraction` in `src/lib/shared/lifeos/recovery.ts`: a list of reasons *not* to nudge, then one reason to.
3. `syncActivity` in `src/lib/server/services/activity.ts`: delete-and-reinsert makes it safe to run twice.

## 5. Why it is built this way
A tab is inside a window, so counting both would double the minutes: tabs are carved out of the window time. "Away" is not "distracted", so it is subtracted first. A nudge needs *many* conditions (focus running, fresh data, not on break, past threshold, not in cooldown) because a wrong nudge is worse than a missed one.

## 6. Exercise
Make "Figma" count as *building*.
1. Add `{ category: "building", app: "^Figma$" }` to `DEFAULT_RULES`, above the general rules.
2. Add a test in `tests/unit/activity.test.ts` calling `classify({ app: "Figma", title: "", domain: null })`.
3. Run `npx vitest run tests/unit/activity.test.ts`. Then try the same thing with a rule from the Activity page instead and notice which wins.

## 7. Three questions
1. Why does the database have no column for window titles, and what would a stolen backup reveal as a result?
2. You step away for lunch with a YouTube tab open. Why is that not a distraction?
3. Why does `syncActivity` delete and reinsert a range instead of adding rows?

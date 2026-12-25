# Four Wins: from habit tracker to RPG

This is an audit of the current app against the "make it feel like a game" review, and the order we're building the rest in. The rule throughout: **rewards come only from real recorded effort, and progress is never taken away.**

## 1. Audit: what's already built

| Review point | Status | Where it lives |
|---|---|---|
| Village evolves with real life | ✅ Built | Each pillar building has 6 stages, reached after 0, 3, 7, 14, 30 and 50 days won (`STAGE_THRESHOLDS`, `campaign.ts`). Every won day also adds decorations to that district (`world/growth.ts`). |
| Character progression | ✅ Built | Titles from Four Wins days (`EVOLUTION`). Outfits, headwear, auras, companions and home furniture unlock by pillar level (`unlocks.ts`). |
| Rooms you can walk around | ✅ Built | Five isometric interiors with keeper NPCs (`world/interiors.ts`, `IsoInteriorScene`). On a phone there's an overview of all rooms (`RoomsScene`). |
| Interactive room objects | ✅ **Built (phase 2)** | Stations do real work. The research desk (Mind Temple and home) runs a focus timer that ends with you marking a Mental mission done. The shrine has a prayer timer, sacred reading (Bhagavad Gita by default) saved as your reflection, and gratitude notes. Arena equipment opens the workout log, and the bank's teller counter opens money. Decorative objects still show a line of text. |
| Rooms that evolve | ✅ **Built (phase 3)** | Each pillar room gains three upgrades, after 3, 14 and 30 days won (`ROOM_UPGRADES`, `shared/rooms.ts`). Until then they stand as ghosts that say how many days are left. The Journey and the AI know what's built and what's next. |
| 75-day campaign | ✅ Built | Journey panel with a replay of every day, building stages and titles. |
| Story chapters | ✅ **Built now** | Five chapters (`CHAPTERS`, `chapterFor`), shown on Today, in the Journey and in the AI's context. |
| Daily mission board | ✅ **Built now** | "Daily Four Wins" on Today: one mission per pillar with its motto, XP, a one-tap tick, XP earned against XP on offer, and what a Four Wins day unlocks. |
| Rest without punishment | ✅ Built | Rest days and "skip — no penalty". Streaks bridge rest days. Earned XP and stages are never removed. |
| AI mentor | ✅ Built | A companion plus four pillar mentors (Iris, Rafa, Hana, Otto) in the rooms. Weekly report, memory you approve, and missions only after you approve them. Works without an AI key. Your own Claude connects through the MCP connector. |
| Mobile layout | ✅ Built | Calm Today app (Today / Progress / AI / World), a world that fits one screen, and the rooms overview. |
| Consistent pixel-art icons | ✅ **Built (phase 4)** | One set of 12×12 pixel icons (`components/PixelIcon.tsx`) for the four pillars, the streak, the menus and panel headers, used in the HUD, the Today screen and the panels. Emoji stay only in chat text and short text lines. |
| Weekly boss challenges | ✅ **Built (phase 5)** | Each Monday the boss is last week's weakest pillar (`shared/boss.ts`): *The Fog of Distraction*, *The Couch Golem*, *The Restless Shadow* or *The Impulse Imp*. Win that pillar on 4 of 7 days to beat it; rest days lower the bar. Shown on Today, in the weekly review, and in the village itself: the boss stands beside its pillar's building with a health bar, flinches when a win lands, and bursts away when beaten (it dozes off if it can no longer be beaten that week); beaten bosses fill a plaque above the bed at home. Worked out from recorded missions, so nothing new is stored. |
| Game feel: quest markers, map, combos | ✅ **Built** | A gold "!" floats over each building with missions left today (red where the weekly boss waits) and pops into a ✓ when the pillar is won. The map (Menu → Village map, or **M**) shows the whole village with enlarged signs and the same markers. Missions ticked within 5 minutes of each other build a "COMBO x3!" with a rising chime: it only counts real completions and awards nothing extra. Running (Shift) kicks up dust. |
| Four Wins Tower (rooms overview) | ✅ **Built** | The rooms are floors of one lit-up tower at night: Home on floor 5, the four pillar rooms below, and a lobby portal (G) out to the village, joined by a glass lift. Every room has neon LED strips in its own colour. Each floor's holographic sign shows today's record (missions left, the boss, a win). Each floor carries the name on its building outside. One button per room: one tap walks in, and **← Village** leads back out. Phones get one tall tower, wide screens three short ones. |
| A village you can see | ✅ **Built** | The world fills the phone screen and starts close up on your character, with pinch or the mouse wheel to zoom (`game/camera.ts`). Rooms are centred on desktop, and the phone's rooms overview shows one room per row and scrolls. |
| A simple village screen | ✅ **Built** | Only three things sit over the world: the next mission, one **Menu** button, and the walking controls (a button for the thing you stand at appears only when something is near). The side panel, minimap, zoom buttons, pillar levels, date and location cards, character bar, hotbar, room switcher, title screen and welcome-back pop-up are gone; every page they opened is in the Menu (`components/Menu.tsx`). |
| Currency and skill trees | ❌ Not planned yet | These risk rewarding screen taps instead of real effort. Revisit after the phases below. |

## 2. Architecture in one picture

```
Phone / browser
  ├─ React (src/components)  Today app, panels, HUD ──┐
  └─ Phaser (src/game)       village, rooms, art   ───┤ bridge.ts (events)
                                                      │
Next.js API routes (src/app/api)  ← session cookie, same-origin checks
  └─ services (src/lib/server/services)  quests, campaign, money, AI, connector
       └─ Postgres (db/migrations)  the only source of truth
Shared rules (src/lib/shared)  XP, stages, chapters, weekly review: used by both sides
AI (src/lib/server/ai)  prompt + <game_data> context → proposals that wait for approval
Claude connector (/api/mcp/<secret>)  read + suggest only
```

## 3. Phases

Each phase ships on its own, with tests, without losing data.

1. **Story and mission board.** ✅ Done in this change.
2. **Room objects that do real things.** ✅ Done. In the Mind Temple, the research desk starts a focus timer that completes your coding or study mission. In the Arena, the stations open the workout log. In the Sanctuary, the altar opens prayer, gratitude and reflection and logs your Spirit mission. At the Bank counter you record income and savings. Each object ties to a mission that already exists.
3. **Rooms that grow.** ✅ Done. Each pillar room gets upgrades at building stages 2–6, the same way home furniture works now. Example: the Mind Temple's AI lab appears after 30 Mental days won. Upgrades show as ghosts with the number of days still needed.
4. **One pixel-art look.** ✅ Done. Procedural pixel icons for the four pillars, navigation and rewards replace emoji in the HUD, the Today screen and the panels. Emoji stay only inside chat text.
5. **Weekly boss.** ✅ Done. Each week the boss is your weakest pillar from the weekly review (for example *The Fog of Distraction* for Mental). Win that pillar on 4 of 7 days to beat it. A beaten boss leaves a trophy in your home. Losing costs nothing.
6. **Polish.** ✅ Done. A building upgrade pans the camera to the building, which rises out of a puff of dust; upgrades earned while you were on the Today screen play the next time you open the village. Short vibrations for a ticked mission, a pillar won, a Four Wins day and a beaten boss, with an on/off switch per phone in Settings. The world's effects now follow the phone's own reduce-motion setting as well as the in-game one.
7. **Real reward.** ✅ Done. Name a real prize (a laptop, say) and a ladder of smaller treats (default 3, 5, 10 and 21 days). The run is counted from recorded days only: any completed mission or declared rest day keeps it going, one quiet day is forgiven, two in a row start a new run, and a treat already earned stays earned. Taking a treat is the player's own tick and awards no XP. The card sits on Today and under Menu → More → My reward, and the AI companion and Claude connector can see it.
8. **Prediction and phone data.** ✅ Done. Daily steps, screen time and sleep can be filled in for the last 30 days, or imported from a CSV file or pasted table (up to 400 days). The Today card shows the chance of a win today, one small action, patterns from the last 30 days and the savings finish date at the current pace. Every number comes with its day counts; patterns need 14 phone days, at least 5 days on each side and a 20-point difference. Nothing awards XP, and a blank is never read as zero. Not built: automatic daily sending from the phone.

**Design principle:** don't just track your life — build a world that grows as you grow.

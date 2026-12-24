# Story sheet examples

*Interactive Article Studio — "Write in a doc". Format and parser: `public/ias-storysheet.js`; tests: `node tools/storysheet-tests.js`; design basis: `docs/ARCHIEML-LESSONS-2026-11.md` (our own simple format, not ArchieML syntax).*

A **story sheet** is plain text made from a template's text parts. A reporter fills it in Word, Google Docs or Notepad. The studio reads it back with a parser that never fails, shows **What I understood**, then builds the template with those words (one undo step).

## The rules in one minute

| You write | The studio reads |
|---|---|
| `=== STORY SHEET · Place story ===` | Which template the sheet is for (picked automatically on import). |
| `--- Quote ---`, `--- Text: The crossing ---`, `## Quote` | A section header. Sections are matched by type and name, then by order. Misspelt headers are guessed ("3D captons" → 3D captions). A heading typed without dashes (`Quote` on its own line) also works. |
| `Who said it: Anna Brandt` | A label. It counts only if it is a field of *that* section, so prose such as `Note: the council met…` stays text. Labels ignore case, spaces, punctuation, bullets and curly quotes; small typos are guessed and shown with "?". |
| Lines under `Body:` | A value runs over several lines and paragraphs until the next label or header. A blank line starts a new paragraph. |
| `1. …`, `- …`, `• …` | List items (steps, gallery captions, pins, numbers, 3D captions). In 3D captions with headings, the first line is the heading and the lines under it are the text. |
| `58% — of trips by car` | A number (stats): the number with its unit, a dash, what it counts. |
| `Picture:`, `Alt text:`, `Caption:`, `Credit:` | A picture link (https://…) or a file in uploads/ (a bare `ferry.jpg` becomes `uploads/ferry.jpg`), its description for blind readers, caption and credit. A new picture without new alt text is flagged. |
| `// …`, `((…))`, everything after `=== END ===` | Help and notes. Shown in the preview, never published. |
| `[Brackets]`, an empty label, a missing line or section | The template's text stays. |
| `(none)` after an optional label | That field is left empty. |
| `\Heading: …` | A leading backslash: the line is plain text. |

## Example 1 — blank sheet: Place story (3D template)

Exported by **📝 Write it in a doc (story sheet)…** in the template gallery. The words after each label are the template's sample text; the reporter overwrites them.

```text
=== STORY SHEET · Place story ===
// Made by Interactive Article Studio for the “Place story” template.
// Write after each label (Headline:, Quote: …) or on the lines below it.
// A value ends at the next label or the next --- header ---.
// Lines starting with // are help; ((double brackets)) are notes.
// Neither is ever published. Keep the --- header --- lines.
// Leave a [bracket] or delete a line to keep the template's text.
// Bring it back: ✨ Draft article from text › From a story sheet.

--- Title card ---
// The headline is the big line at the top. The summary sits under it.
Small line above the headline: [Region] · Feature
Headline: The last hut before the pass
One-line summary: For [93] years, a wooden refuge at the edge of the forest has sheltered anyone who walked far enough to need it. We followed the trail up.
Byline: By [Reporter name] · Photographs by [Photographer] · [Month Year]

--- Text: A place you have to walk to ---
// About 83 words. Write the body under “Body:”. A blank line starts a new paragraph.
Heading: A place you have to walk to
Body:
There is no road to the [Larch Hut]. There is no phone signal for the final hour of the climb, and the only weather forecast is the one pinned to the inside of the door each morning by [Maria Keller], who has kept the hut for [eleven] summers.

Each year roughly [3,000] people sign the guest book. Some are on their way somewhere else. Some come back every August. A few, she says, arrive without quite knowing why.

Scroll to make the climb.

--- Heading: Arrival ---
Heading: Arrival

--- 3D captions: Arrival ---
// 5 captions, one per camera stop, in order. Keep each under about 22 words.
// First line after the number = the caption's heading; the lines under it = its text.
// You write the words; the camera and timing stay in the studio.
1. [1,840 metres]
   The hut sits where the forest gives out and the trail turns toward the pass. The nearest road ends [four hours] below.
2. From the air the valley reads like a map: the lake, the long meadow, the dark wall of spruce to the north.
3. The trail climbs [620 metres] in switchbacks. Most hikers reach this point in the early afternoon, legs burning.
4. The last stretch runs straight across the meadow. In June it is thick with gentian; by October it is frost.
5. The door is never locked
   It has been that way, the keeper says, since [1931].

--- Text: Four things that keep it alive ---
// About 50 words. Write the body under “Body:”. A blank line starts a new paragraph.
Heading: Four things that keep it alive
Body:
A mountain hut is less a building than a small system. Water, wood, a marked way in and a reason to stay: lose any one of them, the keeper says, and the place stops working.

“People think the hut is the walls,” [Keller] said. “The walls are the easy part.”

--- Heading: Around the hut ---
Heading: Around the hut

--- 3D captions: Around the hut ---
// 5 captions, one per camera stop, in order. Keep each under about 22 words.
// First line after the number = the caption's heading; the lines under it = its text.
// You write the words; the camera and timing stay in the studio.
1. Four things keep the hut alive. Scroll to visit each one.
2. 1 · The spring
   Snowmelt surfaces here at a steady [4 °C]. It has never run dry, even in the drought summer of [2022].
3. 2 · The signpost
   Red-and-white blazes mark the route. Three hours to the pass, two back to the valley — if the weather holds.
4. 3 · The woodpile
   Every guest carries up one log. The rule is older than anyone who keeps it.
5. 4 · The lookout
   A bench, a rock, and the whole valley. This is where the keeper drinks her coffee at dawn.

--- Hotspots: Look closer ---
// 6 pins on the picture or scene, in order. Keep each short.
Heading: Look closer
1. The stove burns about [six cubic metres] of wood a season — all of it carried or cut by hand.
2. Twelve mattresses under the roof. On stormy nights in [2019], twenty-three people slept here.
3. Unlocked year-round. In winter, a stocked emergency room is the only part left open.
4. The trees shelter the hut from the north wind. A [1999] storm took a third of them; the rest were replanted by volunteers.
5. The forest edge is also a boundary: beyond it, slopes are monitored from [December] to [April].
6. Layers of moraine left by the retreating glacier. The soil is thin; the meadow takes decades to heal from a trodden shortcut.

--- Text: Who comes here ---
// About 57 words. Write the body under “Body:”. A blank line starts a new paragraph.
Heading: Who comes here
Body:
On a single July weekend we met a retired surveyor from [city], two sisters scattering their father’s ashes, a trail runner who stopped for exactly four minutes, and a family carrying a three-year-old the last kilometre on their shoulders.

All of them signed the book. All of them, at some point, went to sit on the bench.

--- Heading: Leaving ---
Heading: Leaving

--- 3D captions: Leaving ---
// 2 captions, one per camera stop, in order. Keep each under about 22 words.
// You write the words; the camera and timing stay in the studio.
1. By evening the hikers are gone, and the hut is a small light at the edge of the trees.
2. From up here it is easy to forget anyone lives there at all.

--- Text: What remains ---
// About 95 words. Write the body under “Body:”. A blank line starts a new paragraph.
Heading: What remains
Body:
Places like this are measured badly by numbers. The hut has twelve beds, one stove and a spring that runs at four degrees. It is also the place where a few thousand people each year stop walking, look back at the valley, and see how far they have come.

[Keller] will close the shutters on [October 15]. The door, as always, will stay unlocked.

[Reporting by Reporter name. Additional reporting by Name. Edited by Name.]

3D models: hut, forest, rocks, mountains and figures from the studio's CC0 model library (Kenney, Quaternius, Poly Haven and others).

=== END ===
// Anything below this line is a note for you or your editor. It is never published.
```

## Example 2 — a reporter's filled sheet: Q&A interview

Pasted back from Google Docs, with a greeting, a typo, a note, Docs bullets and quote marks. Parts the reporter deleted keep the template's text.

```text
=== STORY SHEET · Q&A interview ===
Hi Sam, first pass below. Quotes are from my recording on Nov 18.

--- Title card ---
Small line above the headline: The interview
Hedline: “We count every tree so nobody gets forgotten”
One-line summary: Volunteer coordinator Rosa Lind has led Columbia’s street-tree count since 2019. We asked what 41,000 trees say about the city.
Byline: Interview by Sam Ortega · Edited for length and clarity · Nov. 21, 2026

--- Text ---
Heading: (none)
Body:
The count started with a clipboard and eight volunteers. Today about 300 people walk the city each spring with a phone app. ((check the 300 with Rosa))

We met at the parks office, where a wall map is covered in green pins.
Picture: uploads/rosa-lind.jpg
Alt text: Rosa Lind standing in front of a wall map covered in green pins
Caption: Rosa Lind at the Columbia parks office.
Credit: Sam Ortega/Tribune

--- Quote ---
• Quote: “The shade is not where the people are. Now we can prove it.”
• who said it: Rosa Lind
• Their role: Volunteer coordinator, Columbia Tree Count

--- Text: From map to policy ---
Heading: From map to policy
Body:
Did the city listen?

Lind: Yes. Note: the council changed its planting rules in 2023.

=== END ===
Ask Rosa for a second photo.
```

**What I understood** (summary of the preview for this sheet, checked with the parser):

- **Title card**: ? Headline "We count every tree so nobody gets forgotten" (I read "Hedline" as "Headline"); ✓ One-line summary; ✓ Byline.
- **Text** (opening): Heading “(none)”: stays empty (this part has no heading in the template either); ✓ Body (two paragraphs; the `((check the 300 with Rosa))` note is taken out of the text); ✓ Picture `uploads/rosa-lind.jpg`, ✓ Alt text, ✓ Caption, ✓ Credit (published as "Rosa Lind at the Columbia parks office. (Sam Ortega/Tribune)").
- **Quote**: ✓ Quote (the quote marks are removed; the page adds its own), ✓ Who said it (the label was lower-case with a bullet), ✓ Their role.
- **Text: From map to policy**: ✓ Body; "Note: the council…" stays in the text because "Note" is not a field of a Text section.
- Every other part: the template's text stays.
- **Notes kept (never published):** "Hi Sam, first pass below…", "check the 300 with Rosa", "Ask Rosa for a second photo."

## AI fills the sheet, not the page

In **✨ Draft article from text…** tick **Draft as a story sheet**, then **Write the draft**. The local model (Gemma 4) fills the same sheet; the reporter edits it in the dialog (or copies it to a doc and pastes it back) and applies it with the same importer. Sections that still contain AI words the reporter did not change are marked **needs review** in AI & review; rewritten parts count as the reporter's. Edits are detected by comparing text, so check the review labels.

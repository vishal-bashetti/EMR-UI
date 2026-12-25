# Design system

A clinic's screen is read in seconds, between two sentences to a patient. So the app looks like white paper on a grey desk: ink for the record, one blue for what you can press, and strong colour only where someone could be harmed.

Tokens and classes live in `src/index.css`, shared React parts in `src/components/ui.tsx`, date/name/money helpers in `src/utils/format.ts`, ranges and vitals in `src/utils/clinical.ts`.

## Colour always means something

| Token (Tailwind: `text-`, `bg-`, `border-`) | Use it for | Never for |
|---|---|---|
| `page`, `sheet`, `well`, `line`, `line-strong` | desk, paper, quiet inset, dividers, control borders | |
| `ink`, `mute`, `faint` | text; secondary text; placeholders and things that are over | `faint` for anything that must be read |
| `pen`, `pen-fill`, `pen-hover`, `pen-tint` | what you can press, what is selected, what was written today | headings, decoration |
| `alert-fill` (solid red) | **a recorded allergy, nothing else** | buttons, badges |
| `alert`, `alert-tint` | errors, delete/remove | abnormal results |
| `warn`, `warn-mark`, `warn-tint` | abnormal, overdue, missing, not checked | decoration |
| `ok`, `ok-tint` | a small tick for "done" | big green areas |

- Never use Tailwind's own palette (`slate`, `emerald`, `red`…), hex values, gradients or `dark:`. The tokens change by themselves in dark mode.
- Colour never carries meaning alone: add a word, an arrow or an icon.
- One `btn-primary` per view: the thing most people came to do. Everything else is `btn` or `btn-quiet`.

## Type

System fonts. Sizes: `text-xs` 12 (rare), `text-sm` 13, `text-base` 14, `text-md` 15 (body), `text-lg` 16, `text-xl` 20, `text-2xl` 24. Nothing smaller than 12px. Weights: normal, `font-medium`, `font-semibold`, `font-bold`; no `font-black`. `h1` once per page, `h2` for a sheet, `h3` inside it; they are already styled. Numbers that line up get `tabular-nums` (or `.num` in tables). No ALL CAPS, no letter-spacing, no monospace, no emoji, no small label above a heading.

## Page

```tsx
<div className="page">
  <PageHead title="Pharmacy" sub="12 prescriptions waiting">
    <button className="btn">…</button><button className="btn btn-primary">…</button>
  </PageHead>
  <Sheet title="Waiting" actions={<SearchBox … />}>
    <Tabs label="Show" items={…} value={…} onChange={…} />
    <table className="data-table is-cards">…</table>
  </Sheet>
</div>
```

- `Sheet` is the only container. Do not put boxes in boxes: divide inside a sheet with a `border-t border-line`, a heading or space. Text inside a sheet that is not a table goes in `.sheet-pad`.
- Gaps between sheets are `gap-4` / `mb-4`. Page side space comes from `.page`.
- Radius: sheet 10, dialog 12, controls 6–7. No shadow except on things that float (`shadow-lift`: menus, dialogs).
- Phone starts below 768px (`max-md:`), the menu becomes narrow below 1280px (`xl:`). Narrow or not, every menu item keeps its word.

## Parts (`src/components/ui.tsx`)

| Part | For |
|---|---|
| `PageHead`, `Sheet` | page title and paper |
| `Tabs` | `kind="filter"` filters a list (uses `aria-pressed`), `kind="view"` switches what is shown |
| `Segment` | two to four choices, exactly one on (Day / Week / Month) |
| `.pick` button with `aria-pressed` | quick choices such as "2 weeks", "Cash" |
| `SearchBox` | search field with its own name |
| `Field` | label + one control + hint + error; ties them together. Exactly one `<input>`, `<select>` or `<textarea className="input">` inside |
| `Modal` | every dialog. `placement="side"` for reading beside the page. `footer` holds the buttons, main one last. Traps focus, closes on Escape, becomes a bottom sheet on a phone. Pass `keepOpen` when a stray click would lose typing. To submit a form from the footer: `<form id="x">` and `<button form="x">` |
| `Loading`, `LoadError`, `Empty` | the three states that must never be mixed up |
| `Notice` | a message inside a page; `tone="warn"` or `"alert"` |
| `VisitStatus`, `Dose`, `AllergyTag`, `RangeFlag` | clinical signs: always these, so they look the same everywhere |
| `TrendChart` | a measurement over time against its normal range |
| `PatientStrip` | top of every patient screen |
| `Combo` | type to search, pick from a list. Pass `leftover` where only a picked item counts, so typed text that was never picked is pointed out |

Classes without a component: `.btn` (`-primary -quiet -danger -sm -icon`), `.link`, `.input`, `.check` (label round a checkbox), `.data-table`, `.tag`, `.chip`, `.menu`/`.menu-item`, `.status`, `.flag`, `.token`, `.x-btn`.

## Tables

`.data-table` with real `<th>`. Numbers right aligned with `.num`. At most one or two actions per row: small buttons (`btn btn-sm`), with an `aria-label` that names the row ("Collect payment from Asha Rao"). Row actions are always visible, never only on hover.

Add `.is-cards` when the table has more than three columns: on a phone each row becomes a card. `data-label="Doctor"` on a `td` shows the column name, `.card-hide` drops it, `.card-side` puts it on the right, and `.has-lead` (table) + `.card-lead` (td) keeps a first column on the left. Do not shrink a desktop table or make people scroll sideways.

## Loading, failed, empty

- Loading: `<Loading rows={5} shape="table" />` where the content will be, not a spinner over the page. Pick the shape that looks like what comes: `lines` for text, `table`, `list`, `split` for a list with something open beside it. `<PageLoading />` is for a whole page.
- **Nothing on the screen moves when data arrives.** Titles, tabs, buttons and column heads are drawn at once; only the content is a placeholder, in about the size of the real thing. If two parts load separately, the lower one waits for the upper one.
- Not known yet is not zero: a tab gets `count: null` while loading, `PageHead` gets `sub={' '}`.
- The first download shows placeholders. After that the old data stays on the screen while new data is fetched: put `.is-updating` on it when the person asked for something else (other dates, another search), and show nothing at all when the app refreshes by itself.
- Failed: `<LoadError what="invoices" onRetry={…} />`. **A failed request must never look like "nothing here" or "all fine".**
- Empty: `<Empty title="No invoices yet" sub="…what makes one appear…" action={…} />`.
- Missing facts are shown as missing: "Not recorded", "Allergies not checked yet". Never fill in a normal-looking value.

## Icons

Front desk staff, pharmacists, doctors and accountants use this app, some of them for the first time. An icon helps to find a button again. It does not explain one. So:

- **Main actions: icon and a short word.** Check in, Create bill, Collect, Start, Print.
- **Icon alone** only where everyone knows it and it comes back often: close, previous and next, print in a table row, refresh, more, light and dark. Always with `aria-label`, and `data-tip="Print"` for the little label (not `title`, which comes late and never for the keyboard).
- **Words alone** for Cancel, Close, Keep, tabs, filters, and links in a sentence.
- A status is always a sign and a word.
- One meaning per icon, everywhere:

| Icon | Means |
|---|---|
| `userCheck` | check in, the patient has arrived |
| `walkIn`, `calendarPlus`, `userPlus` | add a walk-in, book an appointment, register a new patient |
| `stethoscope` | start or resume a consultation |
| `clipboard` | open the chart |
| `billing`, `rupee` | create a bill, take the money |
| `print`, `send`, `copy`, `edit`, `trash` | what they say; `trash` removes for good |
| `ban` | cancel or switch off, the record stays |
| `undo` | put it back as it was |
| `check` | save, or done |
| `lock` | sign and lock |
| `clock` | earlier ones, or wait |
| `flask`, `pill`, `bag` | lab test, medicine, collected |
| `eye` | quick look, show the password |
| `plus` | add a line or an item |
| `grip` | drag this to another place |

## Words

Plain and short, sentence case. Buttons say what happens: "Save patient", "Book appointment", not "Submit" or "OK". The toast afterwards uses the same word ("Patient saved"). Errors say what went wrong and what to do. No "successfully", no "Please", no exclamation marks, no product talk ("workspace", "intelligence", "smart"). AI output is named as such: "AI draft, check before use".

- One name for one thing: the front desk **creates a bill** (never "add" or "make", never "create invoice"); the numbered paper is an invoice.
- Dates `24 Dec 2026` (`fmtDate`), times `10:30` (`fmtTime`), money `₹1,200` (`fmtMoney`), age and sex `54 F` (`ageSex`), staff `Dr. Meera Rao` (`personName`).
- Join facts with commas. No middle dots, no long dashes, no arrows in button text.
- Times written by the server (`encounter_date`, `ordered_date`, `created_at`…) are UTC without saying so: wrap them in `utc()` before formatting. A booked `appointment_time` is clinic time and must not be wrapped.
- Existing `t('…')` keys stay as they are, so Kannada keeps working.

## Access

Every control has a name (text, `aria-label` or a `Field`). Every icon-only button has `aria-label` and `data-tip`. Clickable things are `<button>` or `<a>`, never a `div`. Keyboard focus is always visible. Touch targets are 44px on a phone; the classes already do this. Text contrast is at least 4.5:1 in both themes.

Dragging (`src/hooks/useDragAndDrop.ts`) is a shortcut, never the only way: the same change has a button, for the keyboard and for phones. While dragging, the label says where it will go. Afterwards the toast says what changed and offers Undo.

## Keeping it fast

- `usePatients()` without a search downloads every patient of the clinic. Use it only where that list is on the screen. To find someone while typing use `usePatientSearch(text)`, which asks the server.
- A list that grows with the clinic is drawn in steps: `rows.slice(0, shown)` with `<ShowMore … />` under it.
- Two screens that need the same data use the same hook with the same arguments, so it is downloaded once.
- How long data counts as fresh is set in one place, `src/queryClient.ts`: a minute for most, ten minutes for lists that hardly change (doctors, statuses, catalogues). Do not set `staleTime` in a page.
- Show what is known already: `src/utils/queryCache.ts` takes a day out of a week that is loaded, or a patient out of a list, as `placeholderData`. Never save a form that was filled from such a copy; wait until `isPlaceholderData` is false.
- A press that nearly always works (check in, a pharmacy step) shows at once and goes back if the server refuses: `onMutate`, `onError`, `onSettled` as in `src/hooks/useAppointments.ts`.
- Nothing about a patient goes into the browser's storage. `src/utils/remember.ts` is for the menu only.
- A new page goes in `src/workspacePages.ts`, so its code is fetched ahead of time. No `lazy()` inside a page that is lazy already.
- Pictures: save them at about the size they are shown, twice that at most, four times for print.

## Two rules about saving

- Saving a lab result replaces the whole record on the server. Always build it with `finishedResult()` (`src/utils/labResults.ts`), or the visit, the price and the date are lost and the test can be billed twice.
- A request made with `quiet: true` shows no pop-up when it fails. Use it only where the screen itself says what went wrong.

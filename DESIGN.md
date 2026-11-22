---
name: ColdSmoke Labs
description: A backcountry trip companion laid out like a technical spec sheet with a Swiss map sheet's rigor.
colors:
  signal-lime: "#d6f25c"
  signal-lime-pressed: "#c8e646"
  graphite: "#1c1f22"
  graphite-hover: "#33383c"
  ink-secondary: "#454b50"
  ink-muted: "#5c6267"
  field-stroke: "#8c9295"
  hairline: "#d9dcdb"
  hairline-soft: "#e8eae9"
  cool-stone: "#f1f2f1"
  rail-stone: "#e7e9e8"
  rail-stone-hover: "#dfe2e1"
  well: "#f6f7f6"
  paper-white: "#ffffff"
  overview-ink: "#f4f4f1"
  overview-muted: "#a9afb3"
  overview-rule: "#363a3e"
  done-green: "#3d6a12"
  danger-rust: "#a3321b"
  danger-wash: "#fbeae5"
  problem-sky: "#5fb8e6"
  problem-sand: "#d9b37a"
  problem-rose: "#e59a9a"
  band-near: "#eceeee"
  band-below: "#d7dbdc"
  step-done: "#e8f5a8"
  step-done-ink: "#4b6000"
  step-done-link: "#b9c48c"
  step-ahead: "#b3b9bb"
  scrim: "rgba(28, 31, 34, 0.55)"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "clamp(42px, 5vw, 66px)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  page-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.3
  group-label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    letterSpacing: "0.07em"
  record-code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.93em"
    fontWeight: 600
    letterSpacing: "0"
rounded:
  hair: "2px"
  sm: "3px"
  md: "4px"
  lg: "6px"
  xl: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.paper-white}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.graphite-hover}"
  button-accent:
    backgroundColor: "{colors.signal-lime}"
    textColor: "{colors.graphite}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "36px"
  button-accent-hover:
    backgroundColor: "{colors.signal-lime-pressed}"
  button-quiet:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "36px"
  input:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.graphite}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
    height: "36px"
  card:
    backgroundColor: "{colors.paper-white}"
    rounded: "{rounded.md}"
    padding: "20px"
  overview-card:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.overview-ink}"
    rounded: "{rounded.lg}"
    padding: "20px 20px 16px"
    width: "344px"
  top-bar:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.paper-white}"
    height: "56px"
    padding: "0 24px"
  trip-rail:
    backgroundColor: "{colors.rail-stone}"
    textColor: "{colors.graphite}"
    width: "272px"
  picker-chip:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.hair}"
    size: "36px x 30px"
  picker-chip-pressed:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.paper-white}"
  source-link:
    textColor: "{colors.graphite}"
    typography: "{typography.label}"
  dialog:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.lg}"
    width: "min(880px, calc(100vw - 32px))"
  dialog-foot:
    backgroundColor: "{colors.well}"
    padding: "12px 20px"
  badge:
    backgroundColor: "{colors.well}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.hair}"
    padding: "0 7px"
    height: "22px"
---

# Design System: ColdSmoke Labs

## Overview

**Creative North Star: "The Trip Spec Sheet"**

Every trip reads like a technical spec sheet drawn with a Swiss topographic sheet's rigor. The ground is cool stone, the work happens in self-contained white cards with hairline borders, and one graphite overview card summarizes the trip in the margin the way a sheet's legend does. The chrome (top bar, overview card, landing close) is graphite; the paper is white; a single signal lime marks what is done, current, or ready to start.

Density is that of a working document, not a dashboard: 14px body, tabular figures everywhere, numbered sections (01 to 05), record codes (OBS-01, TEST-01, PIT-01, NOTE-01) and sheet numbers set in monospace. The map-sheet vocabulary arrives through the aspect-elevation rose (which is also the picker), the 3x3 compass picker for snow-test aspect, and the section numbering, not through decoration. The system rejects the generic SaaS sidebar-and-cards look and the endless scrolling form: work is broken into cards you open one at a time while the overview fills in.

**Key Characteristics:**
- Cool stone ground, white hairline cards, graphite chrome, one lime accent.
- System UI sans for everything; monospace only for record codes and measurements.
- Tabular numerals globally.
- Flat surfaces; shadow appears only on the open section card, the graphite overview card, and a modal dialog.
- A trip's phase is three linked steps (Plan, Tour, and Reflect), each with its own icon; done steps are pale lime. The trip rail shows only the current phase, as one ringed badge that turns lime once the trip is reflected.
- The aspect-elevation rose is the signature graphic. In Plan it is the picker itself, and the overview copy redraws live from it.
- The snow profile plot follows the same idea in Tour: the figure is the editor.

## Colors

A near-monochrome cool-grey sheet with one acid-lime signal and a separate four-colour palette reserved for avalanche problems.

### Primary
- **Signal Lime** (`signal-lime`): the only accent. It has exactly five roles: done segments of the overview progress bar; the count chip on the open, in-progress section card; done steps of the phase steps, as a pale tint, and the reflected phase badge in the trip rail (see Phase steps below); the primary call to action (accent button, including "Start a trip" and "Open trips"); the active top-bar underline and the wordmark dot. Pressed/hover state uses `signal-lime-pressed`. Two system affordances also use it and are not roles: the focus outline on graphite surfaces (where a graphite outline would vanish) and text selection.

### Neutral
- **Graphite** (`graphite`): primary text, the top bar, the overview card, the landing close band, the primary ink button, pressed picker chips, the selected segment of the Plan / Tour / Reflect control, and the ink rule that heads grouped rows.
- **Ink Secondary / Ink Muted** (`ink-secondary`, `ink-muted`): supporting text, meta lines, help text, section numbers, and record codes at rest.
- **Field Stroke** (`field-stroke`): borders of inputs, quiet buttons, picker chips, and dashed add buttons. Darker than hairlines so controls read as controls.
- **Hairline / Hairline Soft** (`hairline`, `hairline-soft`): card borders and in-card row dividers respectively.
- **Cool Stone** (`cool-stone`): the page ground. **Rail Stone** (`rail-stone`) is the trip rail, a half step darker. **Well** (`well`): inset fills for section rules, callouts, guidance and "why it matters" notes. **Paper White** (`paper-white`): cards and fields.
- **Overview Ink / Muted / Rule** (`overview-ink`, `overview-muted`, `overview-rule`): text, secondary text, and row rules on graphite surfaces.
- **Scrim** (`scrim`): the backdrop behind a modal dialog, graphite at 55%.

### Semantic
- **Done Green** (`done-green`): "Done" counts and saved confirmations.
- **Danger Rust** (`danger-rust`, `danger-wash`): errors and invalid fields.

### Phase steps
- **Step Done** (`step-done`, `step-done-ink`, `step-done-link`): a pale lime fill with an olive icon for finished steps, and the hairline between them. A tint of Signal Lime, used for nothing else.
- **Step Ahead** (`step-ahead`): the faint icon of a step not reached yet.

### Avalanche problem palette
- Problems fill in order: Signal Lime, **Problem Sky** (`problem-sky`), **Problem Sand** (`problem-sand`), **Problem Rose** (`problem-rose`), mirrored by `--problem-1..4` in CSS and `PROBLEM_COLORS` in the rose component.
- Unselected rose rings are tinted by elevation band from the centre out: Paper White (above treeline), **Band Near** (`band-near`), **Band Below** (`band-below`).

### Named Rules
**The Five Roles Rule.** Lime appears only in the five roles listed under Primary. A new surface that wants lime must be one of those five things.

**The Separate Palettes Rule.** Phase steps stay outside the avalanche-problem palette: done is a pale lime tint, current is graphite, and ahead is grey, never sky, sand, or rose.

## Typography

**Body Font:** the system UI sans stack (-apple-system, Segoe UI, system-ui, Helvetica Neue, Arial)
**Label/Mono Font:** ui-monospace, SFMono-Regular, Menlo, Consolas

**Character:** an engineering-document voice: the platform sans set tight and bold for headings, with monospace reserved for the codes a field book would print.

### Hierarchy
- **Display** (800, clamp 42-66px, 1.02, -0.03em): the landing hero headline only, white over the photo's sky, capped at 11ch.
- **Headline** (800, 40px, 1.08, -0.025em): landing section headings (34px for phase bands, 44px for the graphite close; 30-32px on narrow screens).
- **Page title** (700, 28px, 1.15, -0.02em): the trip name in the workspace header.
- **Title** (700, 15-18px): card titles (16px), section card titles (15px closed, 17px open), entry titles (15px), overview and dialog titles (18px).
- **Body** (400, 14px, 1.45, tabular): all app copy; prose is held to 62-75ch. Landing body runs at 16-19px.
- **Label** (700, 13px): field labels and buttons.
- **Group label** (700, 12px, 0.07em, uppercase): headings for groups of rows inside a card, the rail groups ("In progress", "Submitted") and overview sub-lists. They head content; they never sit above a headline.
- **Record code** (mono, 600, 0.93em): sheet numbers, OBS-01 / TEST-01 / PIT-01 / NOTE-01, section numbers 01-05, trip numbers in the rail, step numbers.

### Named Rules
**The Mono Means Measured Rule.** Monospace marks codes and an instrument's readings: record and sheet codes, section numbers, the codes on map labels, axis ticks, chart totals, and the elevations on chips. A summary's figures (a route's distance, climb, and high point; the overview card's values) are the system sans, bold and tabular, like the rest of the copy. Never set prose, labels, or headings in mono.

**The Tabular Rule.** Figures are tabular everywhere (`font-variant-numeric: tabular-nums` on the root), including date and time inputs.

## Layout

The app shell is a 56px sticky graphite top bar over a two-column page: a 272px sticky trip rail and the content. The Trips list pages are the exception: they drop the rail and give one table the full width (see Trips home and trip reports). Inside, the workspace is a grid with named areas: the trip header (title, mono sheet and meta, Plan / Tour / Reflect segmented control) and the work column on the left, and a 344px sticky overview card on the right, 28px gutter, max width 1320px.

The work column is a stack of cards with a 10px gap. Section cards indent their body to a 72px left edge so content aligns past the section number.

The Tour tab's stack opens with the folded Field reminders card, then the field record form and entries. The form's entry type is a small segmented control (Observation, Snow test, Snow profile, Field note) that sits two by two below 560px. In the Snow profile form the plot and the selected layer's fields sit side by side (plot, then a 272px panel, 24px gap) and stack when the card's content is narrower than 620px; this follows the card's width through a container query, not the window's. The reminders body is two columns (departure check, then the Stay aware loop at 1 : 1.3, 28px gap) and is the same body the sign-off dialog shows.

Responsive behaviour: below 1180px the overview card moves above the work (roses reflow to an auto-fill grid); below 900px the rail is hidden, the overview drops below the work, gutters go to 16px, and multi-column rows stack, including the reminders body; below 560px the segmented control goes full width and two-up field grids collapse.

The landing runs a full-bleed photo hero (viewport height minus the bar, 620-880px) with the copy left and an example overview card floating at the bottom right, then a 1240px wrap with a five-step flow strip, alternating phase bands (4:7 text to figure), and a graphite close band. The hero's example card is a compact cut of the in-app one: title and meta, the progress bar, the problem roses, and three rows (Party, Terrain exposure, Turnaround) at 6px row padding, with no closing note. Keep it about the size of a two-row card over the photo; add a row only by taking one away.

Spacing rhythm is 4/8/12/16/20/28 with in-between steps (6, 10, 14, 18, 22) used for optical tuning inside components; card padding is 20px (16px narrow).

## Elevation & Depth

Flat by default. Depth comes from tone (stone ground, white cards, graphite chrome) and hairlines, not shadow. Four shadows exist and each has a single job.

### Shadow Vocabulary
- **Open section** (`0 10px 28px -18px rgba(28,31,34,0.45)`): the one open section card, paired with an ink border.
- **Overview** (`0 18px 40px -28px rgba(0,0,0,0.6)`): the graphite overview card; on the landing hero it deepens to `0 30px 60px -30px rgba(0,0,0,0.6), 0 2px 6px rgba(0,0,0,0.2)`.
- **Dialog** (`0 30px 70px -30px rgba(0,0,0,0.55)`): a modal dialog, over the scrim, paired with an ink border.
- **Figure** (`0 40px 80px -48px rgba(28,31,34,0.5)`): landing screenshot and example panels only.

### Named Rules
**The Lift Means Focus Rule.** Only the open section, the overview card, and a modal dialog lift off the page in the app. Closed cards, inputs, and rows stay flat.

## Shapes

Small, square-ish corners throughout: 2px for picker chips, badges, and tags; 3px for buttons, inputs, callouts, and the segmented control; 4px for cards; 6px for the overview card, the dialog, and the landing flow strip; 8px for landing figures. The overview card carries a small punched hole (an 11px stone-coloured circle at its top right), like a sheet ready for a ring binder.

A trip's phase is shown as **phase steps**: three 20px circles for Plan, Tour, and Reflect, each with its icon (a folded map, a slope with a skin track, and a field notebook), joined by 5px hairlines. Done steps are Step Done with an olive icon and no ring; the current step is white with a 1.25px graphite ring and a graphite icon; steps ahead are only a faint Step Ahead icon. A reflected trip has all three done. The trip rail, where three steps crowd the title, shows a **phase badge** instead: only the current phase's icon in a 22px disc with a 1px graphite ring, white for Plan and Tour and Signal Lime once reflected, with the icon in graphite either way. The phase name sits beside it in 13px ink-secondary where there's room, and screen readers get the name alone. Colour keys (a problem's colour beside its row, rose, or caption) are plain squares, 10px (12px beside a Plan problem row) with a 2px radius and a faint 16% black inset edge (none on the graphite card). The forecast danger in Plan's Conditions section is one segmented scale, not five chips: Low to Extreme in a single 34px control with a field-stroke border, 3px radius, and hairline dividers, each level's standard colour drawn only as a 4px band along its foot, so the five read as one ramp and stay clear of the lime and sky problem keys. The picked level fills graphite with white text and its band thickens to 6px; clicking it again clears it. Everywhere else (the overview card, trip reports, and the Community table) the danger is its name alone, with no colour. They never carry a number: the colour and the name do the work. Rows inside a card are divided by hairlines under a 1px graphite rule, never boxed.

## Components

### Buttons
Compact, bold, and square-cornered.
- **Shape:** 3px radius, 36px tall (32px small, 46px large), 13px bold label, 6px icon gap.
- **Primary (ink):** graphite fill, white text; hover lightens to graphite-hover. The default action button ("New trip", saves).
- **Accent:** lime fill, graphite text, a faint 12% graphite border. Reserved for the primary CTA.
- **Quiet:** white fill, field-stroke border, border goes graphite on hover.
- **Dashed:** transparent with a dashed field-stroke border for "add another" actions; turns solid white on hover.
- **Ghost on photo:** translucent navy fill with a 75% white border and white text, used only over the hero photo.
- **Disabled:** 45% opacity. **Focus:** 2px graphite outline, 2px offset (lime outline on graphite surfaces).

### Links
One link grammar: graphite text with a 1px field-stroke underline at a 3px offset that darkens to graphite on hover (150ms). Text-button links (Clear, map toggles) are 600; source links are 700 and end in an 11px external icon in ink-muted. Row actions (a field record entry's Edit and Delete, a route file's Replace and Remove, Show all zones) are the same link at 12px; a destructive one turns danger red on hover.
- **Inline source links:** a section rule can carry a `{links}` marker where its source links read inline in the sentence, joined with commas and a final ", or" ("Start with today’s avalanche forecast at CAIC.", naming the trip's avalanche center, or avalanche.org when it has none). They open in a new tab. Links read as part of the prose, never as a separate list or button row.

### Inputs / Fields
- **Style:** white fill, 1px field-stroke border, 3px radius, 36px min height, 14px text; labels above in 13px bold with inline muted help.
- **Hover / Focus:** border darkens on hover; focus becomes a graphite border plus 1px graphite ring, no glow.
- **Error:** danger-rust border.
- **Date, time, and select:** native controls re-skinned with the same stroked 16px calendar, clock, and chevron glyphs in graphite.

### Cards / Containers
- **Card:** white, 1px hairline border, 4px radius; head and foot bands at 14px x 20px separated by soft hairlines; body 20px.
- **Section card (Plan):** a disclosure whose header row is mono section number, title, one-line summary, status count, and chevron. Closed: plain card. Open: graphite border, the open-section shadow, larger title, lime count chip while incomplete, a well-filled rule line under the header, and a body indented to the title edge. Completed sections show a green "Done" check.
- **Grouped rows:** avalanche problems, decision-point reflections, and checklists sit inside a card as rows under a graphite top rule with hairline dividers between them.
- **Phase foot:** every phase (Plan, Tour, and Reflect) ends on the same card, 14px under the work, with a 1px graphite top edge: a 15px bold title, one 13px ink-secondary line on what moving on does, a 12px muted status, and the actions at the right. Until the phase is done, the title names what comes next ("Next: Tour", "Next: Reflect", "Last step: submit") and the action is the lime primary CTA (Sign off plan, Go to Reflect, Submit). Once it's done, the title says so after a done-green check and the action turns ink (Go to Tour, Go to Reflect, Save changes). Moving between phases starts the page at the top.
- **Folded card:** a `<details>` card (Field reminders) whose summary row is the card head with a chevron; open, a soft hairline separates it from the body.

### Dialog
A native modal `<dialog>`: white, 1px graphite border, 6px radius, up to 880px wide, over the scrim, with the dialog shadow and a 220ms rise (10px up, fading in). The head (18px x 20px, soft hairline below) holds an 18px title led by a done-green check, a muted help line, and an icon close button. The body scrolls inside the dialog. The foot is well-filled under a soft hairline, with muted help on the left and the actions on the right (quiet Close, then the ink primary action). A click on the backdrop closes it. The sign-off dialog shows the shared reminders body.

### Overview card (signature)
The graphite summary that sits beside the work and is never editable: white title, muted meta with mono sheet number, the punched hole, a segmented progress bar (6px segments, 3px gaps: lime done, off-white current, rule-grey ahead), then label/value rows divided by graphite rules with muted empty values. Under the hazard section it shows one aspect-elevation rose per avalanche problem with a coloured key square, and closes with a small note. There's no elevation-band legend under the roses: the Plan picker beside it already names the bands.

### Aspect-elevation rose and pickers (signature)
The rose draws eight aspects around and three elevation bands from the centre outward (above treeline in the middle, below treeline outside), cells stroked in graphite, unselected cells tinted by band, selected cells filled with that problem's colour; cell fills transition over 180ms. A problem's location is a set of individual cells (`NE:ALP`, `NE:NTL`), never an aspect list crossed with a band list, so a problem can sit on N and NE above treeline but only NE near treeline.

In Plan the rose is the picker, drawn 212px wide with graphite 13px aspect letters. Every cell is a focusable checkbox (click, Enter, or Space toggles it, hover darkens it, focus thickens its stroke), the eight aspect letters toggle a whole wedge (hover or focus shades the letter's hit area rail-stone), and a Clear link sits under it (disabled at 40% when empty). There are no band chips and no text summary under the rose: the rose itself is the record of the selection, and each cell names its aspect and band to screen readers. The overview card shows the same rose read-only with N, E, S, W only. Snow tests in Tour still pick a single aspect from a 3x3 compass of 36x30 chips laid out as on a map, with a graphite hub dot at the centre. Chips are white with a field-stroke border and turn graphite with white text when pressed.

### Navigation
- **Top bar:** graphite, 56px, mountain mark plus "ColdSmoke Labs." wordmark with a lime dot; links (Trips, then Conditions and Route planner once signed in) muted grey turning white on hover, the current page white with a 3px lime underline. Below 520px the app's pages (not the landing) show the mark without the name and pull the links in so all three fit beside the account; below 360px the links drop to 13px.
- **Trip rail:** rail-stone column with a search field, uppercase group labels, and trip rows of mono trip number, bold title, muted date and phase, and the phase badge at the right. Rows darken to rail-stone-hover on hover; the current trip is a white row.
- **Phase control:** a graphite-outlined segmented control; the selected phase fills graphite with white text.

### Badges, callouts, and field records
- **Badge:** 22px, 2px radius, well fill with an inset hairline, 12px bold. A red flag uses the same badge as any other observation type; no badge is coloured.
- **Callout:** well fill, hairline border, 3px radius, 13px with a leading icon; ok and error variants tint green and rust.
- **Field record entry:** a 96px time column (mono code above bold time) beside the body (badge, title, place with a pin icon, text, a well-filled "why it matters" note, and fact pairs of muted term over bold value). Entries are hairline-divided rows.
- **Linked-entry pick:** a selectable row of mono code, title, and time; pressed state takes a graphite border and graphite code.

### Snow profile plot (signature)
A second figure that is also the control, drawn flat in graphite on white. Height above the ground runs up the left scale (0 at the bottom, the snow surface at the top) and hand hardness runs across the foot (I K P 1F 4F F, softest at the right). Each layer is a bar anchored to the right-hand axis that grows left as the snow gets harder: band-below fill with a 1px graphite stroke, hairline-soft grid behind, a 1px graphite frame, and a 2px graphite line for the ground when a snow depth is known. Tick labels, hardness codes, grain codes, and sizes are mono 11px; column heads are 11px bold sans.

- **Margin columns:** to the right of the plot, each layer's grain form symbol (one authored 12px stroked glyph per grain class), its code and its size in mm, joined to the layer by a field-stroke leader. Labels are nudged at least 15px apart where layers are thin.
- **Selected layer:** fills graphite with a white code, the same language as a pressed picker chip. It shows 9px square handles (white fill, 1.5px graphite stroke) on its left edge and its top and bottom lines. A hardness code that does not fit beside the handles sits just left of the bar on a paper halo.
- **Layer of concern:** hatched (graphite diagonal lines on band-near), one per profile, with an 11px hatched key square and its range under the plot. Hatch is used for nothing else.
- **Editing:** the scale reads as height above the ground, so a new profile starts at a 150 cm snow depth so layers can go on at once; cleared, the field says "measure this first", the empty plot says "Enter the snow depth to start placing layers", and no layers go on until it has one; the ground never moves under a layer already drawn. Then click the open plot to place the next layer (a dashed ghost previews it), drag a left edge for hardness or a line for depth. A pointer within 6px of the ground snaps onto it. Layers are focusable buttons and handles are keyboard sliders; a focused handle becomes a graphite square in a white ring. While an edge moves, a small graphite readout with white mono text marks its value on the axis.
- **Selected layer panel:** unboxed fields under a group label and a 1px graphite rule that lines up with the plot's top edge.
- **Read-only:** the same plot, smaller and without handles, sits in a field record entry beside its layers as hairline-divided rows under a graphite rule. The landing's Tour example uses a compact cut: a fixed 190px plot (the `plotHeight` prop) in a 236px column, set beside the entry's facts and its "why it matters" note in place of the layer rows, stacking below 560px.

### Maps
Every map is the same instrument: the Winter sheet (snow-white ground, pale blue-grey forest, ice-blue water, quiet grey roads, blue-grey hillshade, contours in feet with labelled index lines, named peaks and saddles with heights, and town names in spaced capitals), north-up (no rotate or tilt until 3D is on). A route or trip map sits in a well-filled box with a 1px graphite border and 3px radius, 8:5 and at most 420px tall (16:10 in a trip report). Only the Conditions page's map lab offers more: a Topo base (OpenTopoMap), layer switches, and sliders. Top left, a 28px **Slope angle** toggle (white with a graphite border and a small four-colour strip of the shading; graphite with white text when pressed). When on, slope-angle shading lays over the terrain at 55%, and the key sits under the toggle on translucent white, on the Route planner and in full screen only (embedded maps are too small for it): 11px mono labels, each after a 10px swatch, in the avalanche-map bands 27–29° yellow, 30–31° light orange, 32–34° orange, 35–45° red, 46–50° purple, 51–59° blue, and 60°+ black. These bands keep their conventional colours and are used for nothing else. Zoomed out past where the slope can be measured honestly, every map shows "Zoom in to see slope angles" in the key's place. Beside it, a **3D** toggle in the same chip style with a stroked mountain glyph: it raises the terrain at true scale (no exaggeration, so relief never looks steeper than its shading says), tilts to 60° (zooming in to at least z11 first), and lets the map turn and tilt, with a "Right-drag or Ctrl-drag to turn and tilt" hint under the toggles and a compass that only appears in 3D. Distant ground fades into a pale fog. 3D belongs to the map it was turned on for and isn't remembered. Then **Satellite**, with a stroked photograph glyph: it lays the USGS National Map's aerial photography (mostly summer, so tree cover, open slopes, and old avalanche paths show) over the sheet's fills, under the slope shading, the contours (white over the photo), the roads, and the names, and like 3D it belongs to its map. The Conditions map leaves out Slope angle, 3D, and Satellite. The last chip, **Full screen** (a four-corner glyph), takes the map with its toggles and key over the whole screen and reads "Exit full screen" there; Escape leaves too. Route maps drop Ctrl/⌘ + scroll while full screen, since there's no page to scroll past. Top right, 28px zoom buttons in a graphite-bordered group; bottom right, an imperial scale over a compact attribution. Route maps take Ctrl/⌘ + scroll to zoom so the page scrolls past them, and fit the route clear of all of that.

The Conditions map adds two station-layer chips to that row, after 3D and Avalanche forecast: **SNOTEL** (a small stroked snowflake) and **Road weather** (a square that fills when pressed). Under the slope key, one translucent-white key (248px, 11px text, hairline-divided rows) names what each layer shows or why it's empty ("Zoom in to see…", "Loading…", or the error). SNOTEL stations are 18px deep snow-blue dots with a 2px white ring and a small white six-armed snowflake inside (the key shows the same mark), and road stations 14px slate rounded squares with a white edge, so neither reads as a record pin. Each has its value to the right in 11px bold on a white halo from z8 (snow depth and the day's change; air temperature and gusts from 15 mph). Readings over three hours old fade to 45% with a muted label. A station opens a popup on click (white, 1px graphite edge, no shadow): the network and elevation in muted 11px, the name in 13px bold, the figures as label and mono value rows, when it reported, and a source link where the network has a station page. Clicking anywhere else opens that point's forecast in a popup above the pick pin, in the same card style, 440px wide: the **forecast card** (see below), anchored on now. The weather glyphs are the stroked icon set's own (24 grid, 1.75 stroke), graphite except snow and rain-and-snow, which take the snow blue (#2f6aa3, a step brighter than the SNOTEL dots).

### Forecast card (signature)
The Route planner's weather on the route and the Conditions map's point popup are one card, so the forecast reads the same wherever it appears. (It once sat under Plan's route map; Plan now records the weather and links to the planner for it.) Up top, a 34px weather glyph beside a muted 11.5px line saying what it is ("Weather on the route", "Forecast at this point"), a 16px bold mono title (the trip day and the route's elevation range, or the point's elevation and the temperature now, the second half in ink-secondary), and one 13px sentence of fact (the snow before and after, and on a route the summit's gusts); never a judgment. The route's card alone adds a row of 28px elevation chips (Summit, Mid-route, Trailhead, each with its mono elevation and the profile's mark: a 9px dot, solid, half, or hollow; pressed goes graphite), and the profile draws the picked point larger. Then the **forecast chart**, another figure in the snow profile plot's language: 144 hours left to right in six 24-hour columns headed like a table (day names and dates for a route, hours ago and ahead on the map), the anchor's column ("Trip day", "Next 24 h") on the well with a dashed ink-muted rule where it starts and hairline-soft day lines, both stopping above the gust row so no line runs through a figure. In a day column under 64px the day's name heads it and "Trip day" goes small beneath, and a dry trip day reads 0″ rather than "No snow". Three bands share the time axis: snow every three hours as snow-blue bars (rain stacked in grey at ten times its depth) with mono totals for the 72 hours before, the anchor's 24, and the 48 after; temperature as a 1.75px graphite line against a dashed snow-blue 32° rule; and along the foot a small arrow pointing where the wind blows with the top gust in mono, bold from 40 mph, one every 6, 12, or 24 hours, as often as each gets about 30px to itself. Hovering draws a graphite cursor and the same graphite readout as the route profile. A key under it names the four marks. Past the end of the forecast the chart says so rather than drawing zeros. The foot is the same muted line in both places, and the least Open-Meteo's licence asks for: "Temperatures are adjusted to each elevation, and totals are summed from forecasts, not measured.", then "Weather data by Open-Meteo.com" and "CC BY 4.0" as source links. Nothing else sits under the card.

### Trip map and record pins (signature)
One trip has one map, and each phase adds a layer to it: the planned route, the recorded track over it, and the trip's own entries as pins. The lines are the route files exactly as imported; entries are drawn over them, never written into them.

- **Lines:** the main line is solid graphite at 3.5px over a 7px white casing so it reads over any terrain or shading. It's the recorded track once there is one, otherwise the planned route. Under a track, the plan is a 3px dashed field-stroke line on a 6px white casing.
- **Record pins:** a 14px white dot with a 3px graphite ring, round for an observation and square (2px radius) for a snow test or snow profile, so the kind reads by shape, as the phase steps do by icon. Each carries a label to its right: a white box with a 1px graphite border and 2px radius, the mono 10.5px bold code (OBS-01, TEST-01) and the 11px headline, capped at 160px with an ellipsis. A hovered pin rises above its neighbours. Maps with pins fit with 180px extra room on the right for the labels.
- **Pick pin:** the point being placed for the entry in progress is the one filled graphite pin among the white ones.
- **The plan's marks:** slopes to avoid are red areas with a dashed edge (AREA-01 · name); the turnaround is the one solid graphite pin with a white edge, labelled time first (TURN · 13:00 · Second bench), since its label is the one most likely to be cut; a check-in, a spot to stop and look again, is a white diamond with a 3px graphite ring (CHK-01 · name). Plan and the Route planner draw them; Reflect shows them under its Plan toggle.
- **Legend:** a 12px ink-secondary row under the map, keys first: a 22px line key (solid graphite for the track, dashed field-stroke for the plan beneath it) and 11px pin keys in the pin's own shape. It names only what the map shows; the plan's marks have keys in their own shapes, a red dashed square, a solid dot, and a small diamond.
- **Route file row:** each route file sits in one 12px muted line under the map: the kind in 600 ink-secondary, the file name (held to 32ch with an ellipsis), and Replace and Remove as 12px text-button links.
- **Route prompt:** when a phase expects a route the trip lacks, a boxed invite sits above the map: well fill, 1px graphite border, 3px radius, 14px x 16px, an 18px graphite mark icon beside a 14px bold title, 13px ink-secondary body, and small buttons (the first ink primary, a second quiet) with muted file-type help. It asks only for the missing routes and is gone once they are in.
- **Where field (Tour):** the trip map opens under the field when there's something to draw. On a trip with no routes and no placed entries it stays folded behind a "Place this entry on a map" text link, so no empty map appears by default.

### Route planner
The `#/route-planner` page gives one route the Conditions page's frame. Under the page title, one graphite-bordered frame holds a white **tool strip** over the map: the small segmented control used as radios (Route, Slopes to avoid, Check-in, and Turnaround: what a click on the map does), a 13px ink-secondary hint saying exactly that ("Tap" on touch screens, with no right-click), and the tool's own text-button links at the right, Undo first whenever a change to the map can be taken back. Touch screens, with no right-click, also get Remove a point: after it, a tap on one of the route's points takes it out (a route keeps two), and Done ends it. After one area or pin the strip goes back to Route. There's one route: Draw a new route replaces it once the new one is finished, and Delete route removes it. Below 560px the four tools sit two by two, as Tour's entry types do. The map fills the window down to the route sheet's head band (420–820px on a laptop, less on a phone so the band still shows), zooms with Ctrl or ⌘ and scroll as Plan's maps do, and shows the slope key whenever shading is on.

Under it, the **route sheet**: a white hairline card. Its head band (soft hairline below) carries the route's figures on one line (distance, climb, and high point, without their rules) and, at the right, Download GPX (quiet) and Start a trip (the lime primary CTA). Its body runs in two columns from 1100px (5:7, 32px gap): the route's profile with the forecast points marked, then the map's items as lists under group labels (Slopes to avoid, Waypoints); and the Day field over the forecast card. Below 1100px they stack. A well-filled foot says the work is kept in this browser until a trip starts, with Clear the map at the right. Opened on a trip (`#/route-planner/<tripId>`, from Plan, in the same tab), it's where that trip's map is drawn: the same tool strip, the trip's name and day in the head band, no Day field (the forecast is the trip day's), changes saved to the trip as they're made, and Back to the plan (ink) in place of Start a trip. Plan itself shows the trip map and its lists read-only, with one quiet link to draw in the planner.

**Map-item lists** (slopes to avoid, the turnaround, and check-ins, here and in Plan) share one row grid, so codes, names, and Remove line up down the list: the 12px key, the mono code in a 56px column, the name (up to 300px), a 112px column for a size or a time, then Remove. Below 640px, Remove stays on the code's line and the size or time drops under the name.

### Trips home and trip reports
The Trips list pages (Your trips and Community) are one full-width table each, up to 1440px, with no trip rail and no overview card beside them: the rail would list the same trips twice. The rail returns once a trip or the new-trip form is open.

- **Title tabs:** the tab names are the page title. Your trips and Community sit at 22px bold on a hairline; the current one is graphite with a 2px graphite underline, the other ink-muted. The lime New trip button sits at the right on Your trips. No counts in the tabs.
- **Toolbar:** one row at the head of the card: a 280px search field, the filters, and at the right a muted "N of M" while a filter is on and an **Expand all / Collapse all** text button. Your trips filters by phase with **filter chips** (32px, 2px radius, white with a field-stroke border, pressed graphite; All, Plan, Tour, Reflect, and Submitted, each with its count in regular weight). Community filters with a state select and an avalanche-problem select. This is the only place a trip count appears.
- **Table:** sortable column headers (a 13px chevron marks the sorted column and its direction; `aria-sort` on the header), cells aligned to the top edge. Your trips: Sheet (mono), Trip, State, Dates (one line, so collapsed rows keep an even height), Phase (phase steps and label), Problems, and Field record. Community: Trip (with zone and state beneath), Date, Forecast danger, Problems, Field record, and Shared by. Problems are always named in text; problem colours are ordinal, so a bare colour square says nothing across trips. A trip's name opens the trip (Your trips); the rest of the row, or its chevron, opens the report in place on a well-filled band closed by a graphite rule.
- **Report:** two columns. Left, the route map (recorded track solid graphite over the dashed planned route) with a 132px column beside it of read-only problem roses on white, each with its key caption, and one fact under a graphite rule (forecast danger for shared trips, terrain exposure for yours), like a map sheet's legend in the margin. Right, the route figures (distance, climb, high point, and time, with "of N planned" when the track falls short), one white note (lesson learned, reflection summary, or planned route), and the **field records**: a group label with a muted count ("1 snow profile · 1 test · 2 obs") over a graphite rule, then field-record entries with snow profiles at a compact 190px plot. The right column takes the map's height and the records scroll inside it, so every open row is about the same size however much was written down; the scroll region is focusable. Your trips' reports end with a quiet button named for the next step (Continue plan, Write up the day, or Open trip). Reports load and draw their maps only as they near the viewport.
- **Narrower:** below 1100px the State, Field record, and Shared by columns drop and the report becomes one column, its records scrolling in at most 420px. Below 900px the roses move under the map. Below 760px each table row stacks as the trip over a line of details, and a sort select in the toolbar stands in for the column headers.
- **Community footnote:** one muted line under the card says shared trips are their authors' records, not a forecast.

### Icons
One stroked set on a 24-unit grid at 1.75 stroke, 16px default (11-18px in use), inheriting text colour. It includes an external-link glyph for links that leave the app, and the three phase glyphs (`phase-plan`, `phase-tour`, `phase-reflect`), drawn at 2 stroke inside the phase steps and the rail's phase badge.

## Do's and Don'ts

### Do:
- **Do** keep lime to its five roles: progress done segments, the open in-progress section's count chip, done phase steps (as a pale tint) and the rail's reflected badge, the primary CTA, and the active top-bar underline and wordmark dot.
- **Do** set codes and instrument readings in mono (sheet numbers, OBS-01 / TEST-01 / PIT-01 / NOTE-01 / AREA-01 / CHK-01, section numbers 01-05, chart axes and totals) and everything else, summary figures included, in the system sans.
- **Do** group items inside a card as hairline-divided rows under a 1px graphite rule.
- **Do** show a trip's phase as the three linked phase steps in the Your trips table, with its name beside them, and as the one phase badge in the trip rail.
- **Do** keep the overview card graphite, read-only, and beside the work, filling in as sections complete.
- **Do** keep figures tabular.
- **Do** mark a snow profile's layer of concern with hatch, and show selection in the plot with a graphite fill.
- **Do** put source links inline in the sentence that needs them, in the one link grammar, with the external icon.
- **Do** draw a trip's entries on its map as white, graphite-ringed record pins (round for observations, square for snow tests and profiles) with their code and headline beside them, keeping graphite fill for the pin being placed; the plan's own marks are red dashed areas, the solid TURN pin, and white CHK diamonds.

### Don't:
- **Don't** use coloured side stripes on cards, rows, callouts, or entries.
- **Don't** nest bordered cards inside cards.
- **Don't** give phase marks a colour from the avalanche-problem palette (sky, sand, rose).
- **Don't** add shadows to closed cards, rows, or inputs; lift is reserved for the open section, the overview card, and a modal dialog.
- **Don't** use monospace for prose, labels, or headings.

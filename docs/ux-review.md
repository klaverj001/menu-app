# Hello Klaver: UX/UI review

Date: 2026-12-06. Scope: source review at 390 px (React 19 + Vite PWA) plus the live login screen at 390x844.
The app is getting translated to Dutch: every copy suggestion below is the final Dutch text (informal je/jullie).

## Summary

1. The bones are good: one-button login, bottom tabs, photo thumbnails, a step-by-step wizard. It works, but it looks like a tidy admin tool, not a food app.
2. Three iPhone bugs to fix first: the status bar clock is white on cream (invisible), inputs inside labels are 12.8 to 14.4 px so iOS zooms in on focus, and the password field has no styling (visible live).
3. "Claude" shows up in 8 user-facing places and raw server errors reach users. Change all of them to "de planner", or leave the planner out.
4. Laura's first run is confusing: the confirmation link opens Safari instead of the app, she gets no welcome, and she lands on an empty menu that tells her to fill in a profile that is already done.
5. Visual direction: change to clover green on white, with photo-led cards: a 16:10 dinner hero per day, a 2-column taste picker with clear Lekker / Liever niet buttons, a pill-style active tab, and 20 px rounded cards. The full spec is at the end.

Priority: **P1** must fix, **P2** should fix, **P3** nice to have.

---

## 1. Usability

| # | Where | Problem | Fix | P |
|---|---|---|---|---|
| U1 | `index.html:10` | `black-translucent` status bar makes the iOS clock and battery **white on the cream background**, so they can't be read in the home-screen app. | Use `content="default"` (dark text) with a light top. Set `theme-color` to `#FFFFFF`. | P1 |
| U2 | `index.css:24,88,191` | `font: inherit` makes inputs take the label size (0.9 rem = 14.4 px, `.mini` 0.8 rem = 12.8 px). Below 16 px, iOS Safari **zooms in on focus** (Notes dates, Onboarding, the wizard's age/height/weight, the planner-question fields). | Add `input, textarea, select { font-size: 16px; }` after the inherit rule. | P1 |
| U3 | `index.css:79` | `input[type='password']` is missing from the input selector, so the password field shows up as a square, unstyled browser box (seen live, under the rounded email field). | Add `input[type='password']` to the selector, or style all `input:not([type=checkbox])`. | P1 |
| U4 | `index.css:76,179` | Tap targets below 44 px: `.btn.small` is 34 px (Niet thuis?, Sluiten, Terug, Verwijderen, Intrekken, Aanpassen), `.chip` is about 32 px, and the shop checkbox is 22 px. | `.btn.small` min-height 44 px (keep the small text). `.chip` min-height 44 px, padding 10/16. Checkbox 28 px, and keep the whole row tappable (it already is a label). | P1 |
| U5 | `Menu.tsx:30-33` | "Not home?" uses `window.confirm` (in a standalone PWA it shows the site address), has no error handling, gives no success feedback and has no undo. Afterwards the day says "Not home" but breakfast and lunch still show. | Use a bottom sheet (see copy in 2). After saving, show a toast "Genoteerd" with **Ongedaan maken**. Change the badge to "Niet thuis eten" and dim the dinner row ("Geen avondeten") instead of hiding it. | P1 |
| U6 | `Notes.tsx:27`, `ProfileCard.tsx:24`, `Household.tsx:77` | Withdraw, Send answers and Remove fail silently on error. Withdraw has no confirm and no undo. | Show an inline error on failure, and a toast with undo for Withdraw. | P2 |
| U7 | `Household.tsx:74`, `ProfileWizard.tsx:292` | Where share isn't available, the text goes to the clipboard **with no feedback**. | Toast: "Gekopieerd, plak het in WhatsApp of je mail". | P2 |
| U8 | `Login.tsx:57-60`, `ProfileWizard.tsx:109,114,208,211,242` | Placeholder-only fields: the label disappears while you type, and screen readers get no name. | Put a visible label above every field (style in the spec). Add `aria-label` at least. | P2 |
| U9 | `ProfileWizard.tsx:277`, `index.css:180` | Chips show their state by colour only, with no `aria-pressed` / `aria-checked`. Taste marks are emoji only. | Add `aria-pressed` (multi) or `role="radio" aria-checked` (single). Add a check icon on selected chips. | P2 |
| U10 | `index.css` (global) | No `:focus-visible` style anywhere. Buttons have `border:0`. | `:focus-visible { outline: 3px solid var(--green-300); outline-offset: 2px; }` | P2 |
| U11 | `index.css:108` | Past days at `opacity .55` push the text below 4.5:1 contrast. | Keep full opacity. Grey the photo (`filter: grayscale(.6)`) and add a "Geweest" label. | P2 |
| U12 | `App.tsx:71-76`, `index.css:171` | The active tab is shown by colour only, and the links have no `aria-current`. | Put a tinted pill behind the active icon and add `aria-current="page"` (spec below). | P2 |
| U13 | `RecipeSheet.tsx` | Small text "Close" button, no drag handle, no swipe-down, no focus trap. `body overflow:hidden` doesn't stop background scroll on iOS. | Round 44 px X button over the photo, a grab handle, swipe down to close, `overscroll-behavior: contain` on `.sheet`. | P2 |
| U14 | `App.tsx:50,53,56`, `ProfileWizard.tsx:44` | Four bare "Loading…" texts. In the taste step the grid is just empty while photos load. | Skeleton cards (grey 16:10 blocks). Taste grid: 6 skeleton tiles. | P2 |
| U15 | `App.tsx:55`, many `setError(error.message)` | Raw server/English error text reaches users. | Map every error to one friendly line (see 3). Log the raw text to the console. | P1 |
| U16 | `ProfileWizard.tsx:266`, `index.css:192` | The fixed bottom "Next" bar sits above the iOS keyboard and covers the textarea being typed in (steps 4, 5, 7). | Hide `.wizard-bottom` while an input has focus (`:has(:focus)` on `.wizard`, or a focus state), or use `position: sticky` at the end of the content. | P2 |
| U17 | `Login.tsx:64-65` | Error and info messages are not announced. | `role="alert"` on errors, `aria-live="polite"` on info. | P3 |
| U18 | `InstallHint.tsx:21` | Non-iOS phones and desktop see a Chrome tip on the login screen. That is noise for this audience. | Show the hint only on iOS Safari, or when `beforeinstallprompt` fired. Show it **after** login, once, and let people close it. | P3 |
| U19 | `Login.tsx:77-99` | NewPassword has no busy state, so a double tap saves twice. | `disabled={busy}`, label "Opslaan…". | P3 |

## 2. Text length (with the Dutch replacement)

Rule: one idea per sentence, at most about 15 words of helper text, no brackets.

| Where | Current | Replacement (NL) |
|---|---|---|
| `Login.tsx:55` | Your weekly menu and groceries, sorted automatically. | Jullie weekmenu en boodschappen, vanzelf geregeld. |
| `Login.tsx:59` | Password (8+ characters) | Label "Wachtwoord", hint below it "Minstens 8 tekens" |
| `Login.tsx:24` | If {addr} has an account, we sent a link to choose a new password. | Check je mail: daar staat een link voor een nieuw wachtwoord. |
| `Login.tsx:44` | Almost there: open the link we emailed to {addr}, then tap Continue again. | Bijna klaar! Open de link in je mail en tik daarna hier weer op **Verder**. |
| `Menu.tsx:47` | Claude plans your menu once your profile is filled in (Home tab). New menus arrive around the 15th of the month. | Owner, profile not filled: "Vul eerst jullie profiel in, dan maakt de planner jullie menu." + button **Profiel invullen**. Otherwise: "Jullie menu komt eraan. Nieuwe menu's verschijnen rond de 15e." |
| `Notes.tsx:37` | Anything about meals or groceries: "no fish this week", … Claude picks it up within the hour. | Bijvoorbeeld "deze week geen vis" of "zaterdag eten er 2 extra mee". De planner leest het binnen een uur. |
| `Household.tsx:19` | Linked to Picnic: Claude fills your Picnic cart; you choose the slot and tap order in the Picnic app. | De planner vult jullie Picnic-mandje. Jij kiest een bezorgmoment en bestelt in de Picnic-app. |
| `Household.tsx:50` | When to order, new menus, and replies to your notes. Each phone turns this on once. | Een seintje als je moet bestellen, bij een nieuw menu en bij een antwoord. |
| `Household.tsx:100` | Family with their own kitchen? They start their own household… | Remove (it's an edge case and confuses the "invite" choice). |
| `ProfileWizard.tsx:105` | Everyone who eats from this kitchen. Add an email and they get an invite to the app. | Iedereen die hier mee-eet. Met een e-mailadres krijgen ze een uitnodiging. |
| `ProfileWizard.tsx:177` | Tap once for 👍, twice for 👎, three times to clear. Skip any you don't know. | Tik **Lekker** of **Liever niet**. Twijfel je? Sla hem over. (and new card buttons, see 5) |
| `ProfileWizard.tsx:221` | The cart gets filled for you; you only pick a slot and tap order. Linking your Picnic account is done once with Jimmy. | Wij vullen je mandje. Jij kiest alleen een bezorgmoment en bestelt. |
| `ProfileWizard.tsx:261` | After saving, the planner reads this within the hour and tells you under Home what it understood, with questions if anything is unclear. | De planner leest dit binnen een uur. Onder **Huishouden** zie je wat hij ervan begreep. |
| `ProfileWizard.tsx:303` | These people can now create their account with their email, and land in your household straight away. Send them the link: | Stuur ze de link, dan kunnen ze meteen inloggen: |
| `ProfileWizard.tsx:290` (share text) | Hi {name}! Join our household in Hello Klaver … tap Continue with {email} and a password of your choice. | Hoi {naam}! Doe je mee met ons weekmenu? Open {link}, zet Hello Klaver op je beginscherm en log in met {email} en een zelfgekozen wachtwoord. |
| `InstallHint.tsx:20` | On iPhone: tap the Share button in Safari, then Add to Home Screen. Open Hello Klaver from there, so notifications work. | Tik in Safari op **Deel** en dan **Zet op beginscherm**. Open de app daarna vanaf je beginscherm. |
| `ProfileCard.tsx:39` | Not set up yet. It takes about 2 minutes, and your first menu is made from it. | Nog niet ingevuld. Duurt 2 minuten, daarna komt jullie eerste menu. |
| `Onboarding.tsx:55` | Next, a short setup: who eats, what you like, how much you want to cook. Your first menu is made from that. | Daarna een paar korte vragen. Daar maakt de planner jullie eerste menu van. |

## 3. Tone of voice

| # | Where | Problem | Fix | P |
|---|---|---|---|---|
| T1 | `Menu.tsx:31,47`, `Shopping.tsx:22`, `Notes.tsx:36,37,57,63`, `Household.tsx:19`, `vite.config.ts:23` | "Claude" appears 8 times (the manifest description is shown when the app is installed). | Use **de planner**, or leave it out. `vite.config.ts:23` description: "Jullie weekmenu, recepten en boodschappen, vanzelf geregeld." | P1 |
| T2 | `App.tsx:49` | "This build has no server settings (VITE_SUPABASE_URL)." | "Er ging iets mis met deze versie van de app. Probeer het later nog eens." | P2 |
| T3 | `App.tsx:55`, all `error.message` | Raw technical errors. | One generic line: "Dat lukte even niet. Check je internet en probeer het opnieuw." Button **Opnieuw proberen**. | P1 |
| T4 | `Household.tsx:88` | "· owner" is jargon. | Leave it out. Show only "(jij)". | P2 |
| T5 | `Login.tsx:41` | "Ask Jimmy to add it." is hard-coded. | "Dit e-mailadres is nog niet uitgenodigd. Vraag om een uitnodiging." | P2 |
| T6 | `InstallHint.tsx:16` | "Add **Menu** to your home screen" uses the wrong app name. | "Zet Hello Klaver op je beginscherm" | P2 |
| T7 | `Shopping.tsx:11` | "Picnic busy, retrying" reads like system status. | Pill "Even geduld". Sub-line "Picnic is druk, we proberen het zo opnieuw." | P2 |
| T8 | `ProfileCard.tsx:59` | "What the planner understood" shows raw markdown in a `<pre>`, so it looks technical. | Render it as a short bullet list, or as plain paragraphs. | P2 |
| T9 | `index.html:2`, `dates.ts:25-28`, `Notes.tsx:56` | `lang="en"` and `en-GB` dates. | `lang="nl"`, and `Intl` with `'nl-NL'` everywhere ("di 9 dec."). Format money with `Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'})` → "€ 12,50". | P1 (with the translation) |
| T10 | Engine / DB content | Status headlines (`StatusBanner`), planner replies and questions, week names/themes, **recipe titles and steps** come from the planner, not the app. | The planner must write Dutch too. Otherwise the app ends up half-translated. Flag this to the engine side. | P1 |

### Dutch tone of voice

- **Je** for the person, **jullie** for the household ("jullie menu", "je wachtwoord"). Never "u".
- Short, warm, practical, like a friend who cooks. Use verbs: "Kies", "Tik", "Bestel vóór 18:00".
- Name what happens, not how it works: "Wij vullen je mandje", not "Het systeem synchroniseert".
- Light exclamation marks only for success ("Opgeslagen!"). At most one emoji (🍀) on the success screen.
- Days: "Vandaag", "Morgen", then "wo 10 dec.". Times: "18:00". Money: "€ 12,50".

**Glossary (use these words everywhere)**

| Concept | NL term | Not |
|---|---|---|
| the planner / AI | **de planner** (hij) | Claude, AI, systeem, bot |
| menu | **het menu**, **weekmenu** | planning, schema |
| groceries (tab) | **Boodschappen** | Winkelen, Groceries |
| shopping list | **boodschappenlijst** | lijst items |
| delivery | **bezorging** | levering |
| delivery slot | **bezorgmoment** | slot, tijdvak |
| Picnic cart | **je Picnic-mandje** | cart, winkelwagen |
| order (verb) | **bestellen** | afrekenen |
| household | **huishouden** | household, groep |
| owner | (don't show it) | eigenaar, admin |
| profile | **jullie profiel** | instellingen, account |
| notes tab | **Wensen** | Notities, Notes |
| note to planner | **wens** / "Laat het de planner weten" | ticket, bericht |
| not home | **niet thuis (eten)** | afwezig, away |
| breakfast / lunch / dinner | **ontbijt / lunch / avondeten** | diner |
| leftovers | **restje** ("Restje, even opwarmen") | leftovers |
| ingredients / steps | **Wat je nodig hebt / Zo maak je het** | Ingrediënten-lijst / Instructies |
| like / dislike | **Lekker / Liever niet** | duim omhoog/omlaag |
| invite | **uitnodigen / uitnodiging** | invite |
| continue / log in | **Verder / Inloggen** | Doorgaan, Submit |
| log out | **Uitloggen** | Afmelden |
| home screen | **beginscherm** | homescreen |
| notifications | **meldingen** | notificaties, push |

**Core string set (NL)**: tabs `Menu · Boodschappen · Wensen · Huishouden`. Buttons `Verder`, `Volgende`, `Terug`, `Sluiten`, `Opslaan`, `Klaar`, `Versturen`, `Intrekken`, `Verwijderen`, `Opnieuw proberen`, `Wachtwoord vergeten?`, `Stuur me een link`, `Niet thuis?`, `Open Picnic`, `Wat zit erin?`, `Iemand uitnodigen`, `Uitnodiging delen`, `Meldingen aanzetten`. Status pills: `Gepland`, `In je Picnic-mandje`, `Klaar om te bestellen`, `Besteld`, `Even geduld`, `Overgeslagen`. Notes badges: `Planner kijkt ernaar` / `Geregeld`. Not-home sheet: title "Niet thuis eten op {dinsdag 9 dec.}?", body "Dan gaat het avondeten van die dag van de lijst.", buttons **Ja, niet thuis** / **Toch wel**. Toast "Genoteerd" + **Ongedaan maken**. Wizard steps: `Wie eet mee · Doelen · Koken · Maaltijden · Smaak · Vermijden · Boodschappen · Klaar`. Option lists (`profile.ts:45-57`): ACTIVITY "Vooral zittend / Veel op de been / 1–2× per week sporten / 3–5× per week sporten / Heel actief". GOALS "Gewicht houden / Afvallen / Spieren opbouwen / Gezonder eten". APPLIANCES "Oven / Magnetron / Koekenpan / Kookplaat / Airfryer / Slowcooker". CUTTING "Zo min mogelijk / Een beetje is prima / We koken graag". BREAKFAST "Kwark of yoghurt / Muesli of granola / Havermout / Brood / Eieren / Fruit / Smoothie / Geen ontbijt". LUNCH "Iets meenemen naar werk / Kant-en-klare salade / Broodjes / Soep / Restjes / Warme lunch thuis / Wraps". DINNER "Ovenschotels / Curry's / Pasta / Rijst / Soep & stoof / Salades / Kant-en-klaar mag / Hollandse pot / Mexicaans / Aziatisch / Italiaans / Mediterraans / Vegetarisch". AVOID "Gluten / Lactose / Noten / Pinda's / Vis / Schaaldieren / Ei / Varkensvlees / Rundvlees / Pittig / Champignons". DIET "Meer eiwit / Minder koolhydraten / Afvallen / Vegetarisch / Veganistisch / Halal / Weinig zout / Geen voorkeur". DAYS "ma di wo do vr za zo". WINDOWS "Vroeg in de ochtend / Eind van de ochtend / Middag / Avond". **Store the internal values in English** (or as keys) and translate only the labels, so the planner keeps parsing them. Today the label *is* the stored value (`profile.ts`, `ProfileWizard.tsx:219`).

**Where Dutch gets longer (layout risks)**
- Nav label "Boodschappen" (12 chars) in an 80 px column at 320 px wide: use 11 px, `white-space: nowrap`, and test at 320 px. Never "Boodschappenlijst".
- Delivery card header "Bezorging za 12 dec." plus the pill "In je Picnic-mandje" will not fit on one line at 390 px: let the header wrap (`flex-wrap: wrap`) and put the pill **under** the title.
- Notifications button "Uitzetten op deze telefoon": replace it with a switch row ("Meldingen op deze telefoon" [switch]).
- `.mini` inputs "Lengte (cm)", "Gewicht (kg)": at `min-width: 90px` the labels wrap. Use a 3-column grid with units **inside** the field (suffix "cm" / "kg").
- Wizard header "6 van 8 · Vermijden & dieet" next to the Back button: drop the step name from the header (the h1 already says it).
- Chips like "Iets meenemen naar werk", "Kant-en-klare salade": chips already wrap, fine. Check that no chip is wider than 100 %.
- Two buttons side by side in the status banner ("Open Picnic" + "Wat zit erin?"): fits at 390 px. Stack them below 360 px.

## 4. Function and flows

**First run for Laura (invited by email), as it works today**
1. She gets the share text, opens the link in Safari and sees the login screen with an install hint. OK.
2. She types her email and a new password and taps Continue. The sign-in fails, so the app signs her up. If email confirmation is on: "Almost there: open the link…". **The link opens Safari, not the home-screen app** (the code comment at `Login.tsx:5-7` already names this problem). She ends up logged in in Safari, and the home-screen app still shows the login screen.
3. After logging in (the trigger puts her in the household) she lands on **Menu**, with no welcome, no "Jimmy heeft je toegevoegd", and possibly an empty state that tells her to fill in a profile that Jimmy already filled in.
4. Her own tastes are never asked: `tastes` is one map for the whole household (`profile.ts:26`).

| # | Where | Problem | Fix | P |
|---|---|---|---|---|
| F1 | Supabase auth / `Login.tsx:36-45` | The email-confirm step breaks the PWA flow on iPhone. | Signup is already invite-only (allowlist), so **turn off email confirmation** (or auto-confirm allowlisted emails). Then Continue logs her in straight away. | P1 |
| F2 | `App.tsx:54-63` (new) | No first-run moment for invited members. | First-login welcome screen: photo collage, "Welkom {naam}! {Jimmy} heeft je toegevoegd aan {huishouden}.", button **Kies wat je lekker vindt** (taste step only), and a link "Later". | P2 |
| F3 | `profile.ts:26`, wizard step 4 | Tastes are per household, so Laura's picks overwrite or mix with Jimmy's. | Store `tastes` per person (`people[i].tastes`), or as `tastes[userId][slug]`. In the picker, show "Jouw smaak". | P2 |
| F4 | `Onboarding.tsx:8` | If the trigger didn't match (wrong email, invite expired), an invited user sees "Start a household" pre-selected and creates a **second household**. | Default to explaining: "We vinden geen uitnodiging voor {email}. Vraag om een nieuwe, of start een eigen huishouden." Put "start eigen huishouden" second. | P2 |
| F5 | `Household.tsx:59-103` vs wizard step 0 | Two invite systems (12-character code + email invite), and the code text even says "valid 14 days" while email invites last 60. | Keep **email invite only**. In Huishouden → Wie eet mee: a row "Iemand uitnodigen" opens a sheet with Naam + E-mail and then the Share step. Remove the code UI. | P2 |
| F6 | `Menu.tsx:44-49` | The empty-state text is the same for owner and member, and for "profile missing" and "menu coming". | Split it by state (see copy in 2). Add a CTA when there is something to do. | P2 |
| F7 | `Menu.tsx:55-83` | A whole month of days in one long scroll, with no way to jump to a day. | A sticky **day strip** under the header (see spec), which auto-scrolls to today. | P2 |
| F8 | `Menu.tsx:64-65` | Once a day is marked away, it can only be undone from Notes (Withdraw). | Turn the "Niet thuis" badge into a button: "Niet thuis · Ongedaan maken" (while the note is open). | P2 |
| F9 | `ProfileWizard.tsx:116-120` | Age/height/weight for everyone feels heavy and isn't marked optional. | Header "Optioneel: voor de juiste porties". Collapse it under "Porties afstemmen" for people who aren't "me". | P3 |
| F10 | `Shopping.tsx:35` | Alphabetical list, ticks only on this phone, no progress. | Group by aisle if the data allows (Groente & fruit, Zuivel…). Show progress "8 van 23". Add "Alles afvinken wissen". | P3 |
| F11 | Menu / RecipeSheet | No way to rate a dish after eating it (a cheap, valuable signal for the planner). | In the recipe sheet: "Hoe was het?" with **Lekker** / **Liever niet** buttons, stored per person. | P3 |
| F12 | `StatusBanner.tsx:23` | "Open Picnic" opens picnic.app/nl in Safari. | Test that the universal link opens the Picnic app on iPhone. If it doesn't, keep the button but change the label to "Naar Picnic". | P3 |

## 5. Visuals: what changes and why

The current look: cream background `#f6f2ea`, near-black green `#1f3a2e`, orange accent, thin 1 px borders, 64 px square thumbnails, a 3-column 1:1 taste grid with 11.5 px labels, emoji marks, and a periwinkle hint box `#eef0fb` that doesn't belong to the palette. It reads as calm but dull, and the food is hardly visible: dinner photos are 64 px.

| # | Area | Change | P |
|---|---|---|---|
| V1 | Palette | Change cream + dark forest to **white cards on a pale green-grey page with a clear clover green primary** (tokens below). Drop periwinkle. Use orange only for "act now" (bestellen). | P1 |
| V2 | Menu photos | Replace the 64 px thumbnails with a **full-width 16:10 dinner hero** (358×224 at 390 px) per day. Breakfast and lunch as two half-width 4:3 cards side by side. | P1 |
| V3 | Taste picker | Go from 3 columns 1:1 with a tri-state tap cycle to **2 columns, 4:3 photo, title 15 px, two explicit buttons** (♥ Lekker / ✕ Liever niet). Selected state: green ring + badge. | P1 |
| V4 | Cards | No border. 20 px radius, soft shadow, photo flush to the top edge (`overflow:hidden`). | P2 |
| V5 | Buttons | Primary: green, 52 px tall, 14 px radius (friendlier than full pill for wide buttons), 17 px semibold. Small buttons keep a 44 px hit area. | P2 |
| V6 | Nav bar | White, 64 px + safe area, 24 px **outline icons that turn filled** when active, plus a 56×32 tinted pill behind the active icon. New icons: plate+cutlery (Menu), bag (Boodschappen), chat bubble (Wensen), two people (Huishouden). | P2 |
| V7 | Typography | Headings in `ui-rounded` (SF Pro Rounded on iPhone, free and friendly), body in the system font. Bigger titles (28 px page, 20 px dish). | P2 |
| V8 | Wizard chips | For Dinner styles (and breakfast), use **photo tiles** (2-col, 4:3) instead of text chips. Text chips stay for short options. | P3 |
| V9 | Login | Green header band with logo and 3 overlapping round dish photos, then a white sheet with the form. | P3 |
| V10 | Icons | Keep the 2 px stroke line set (consistent), but add the filled active variants. Replace the emoji 👍/👎/⏱ with SVG icons (heart, x, clock) so they render the same everywhere and take the colour tokens. | P2 |

---

## Visual redesign spec

### Palette tokens (all text pairs ≥ 4.5:1 on their background)

```css
:root {
  /* brand */
  --green-700: #1E7A3A;  /* primary: buttons, active tab, links. White text 5.4:1 */
  --green-800: #17622E;  /* pressed / hover */
  --green-900: #0F3D22;  /* headings on tint, dark header band */
  --green-300: #8CCB94;  /* focus ring, decorative leaf */
  --green-100: #E8F5EA;  /* tint: selected chip bg, active tab pill, planner bubble */
  --green-50:  #F3FAF4;  /* subtle section bg */
  --leaf:      #5DBB63;  /* clover logo / illustrations only, never text */

  /* neutrals */
  --bg:     #F4F7F3;     /* page */
  --card:   #FFFFFF;
  --ink:    #14231A;     /* body text, 15:1 on white */
  --muted:  #5B6B60;     /* secondary text, 5.6:1 on white, 5.2:1 on --bg */
  --line:   #E2E9E3;     /* dividers only */
  --skeleton: #E9EFEA;

  /* signals */
  --order:      #B85016; /* "act now" button (Bestellen), white text 5.0:1 */
  --order-soft: #FFF1E3; /* banner bg; text on it: #8A3A0C */
  --danger:     #C0392B; /* dislike, delete, errors, 5.4:1 on white */
  --danger-soft:#FDECEA;

  --radius-card: 20px;  --radius-photo: 16px;  --radius-btn: 14px;  --radius-pill: 999px;
  --shadow-card: 0 1px 2px rgba(20,35,26,.06), 0 6px 20px rgba(20,35,26,.07);
  --shadow-float: 0 8px 28px rgba(20,35,26,.16);
  --tab-h: 64px;
}
```
`index.html`: `theme-color` `#FFFFFF`, `apple-mobile-web-app-status-bar-style` `default`. Manifest `theme_color` `#1E7A3A`, `background_color` `#F4F7F3`. Repaint the icon background from `#16301e` to `--green-700` with a white plate and a `--leaf` clover.

### Type scale

`--font-display: ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;` for h1/h2 and dish titles. `--font-body: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;`

| Token | Size / line | Weight | Use |
|---|---|---|---|
| display | 28/34 | 800 | page title (Menu, Boodschappen…), wizard h1 |
| title | 22/28 | 700 | sheet title, day name "Vandaag" |
| dish | 18/24 | 700 | dinner card title |
| heading | 17/22 | 700 | card/section heading |
| body | 16/22 | 400 | text, inputs (never below 16 px in inputs) |
| label | 15/20 | 600 | field labels, button text small, dish title on half cards |
| small | 14/20 | 400 | meta, helper text (`--muted`) |
| caption | 12/16 | 600, +0.02em | "AVONDETEN" kind label, tab labels (11–12 px) |

### Spacing

4 pt scale: 4, 8, 12, 16, 20, 24, 32, 40. Page side padding 16. Gap between cards 12, between sections 24. Card padding 16 (text area below a photo: 12 16 16). Top: `calc(env(safe-area-inset-top) + 12px)`. Bottom: `calc(var(--tab-h) + env(safe-area-inset-bottom) + 24px)`.

### Components

- **Card**: `background: var(--card); border-radius: var(--radius-card); box-shadow: var(--shadow-card); overflow: hidden;` no border.
- **Photo**: `object-fit: cover; background: var(--skeleton);` Fade in on load (`opacity 0→1, 200ms`). If there's no photo: `--green-100` block with a centred 32 px plate icon in `--green-700`, never an empty grey square.
- **Button primary** `.btn`: height 52, radius 14, `--green-700`, white 17/600, full width in forms. Pressed `--green-800` + `scale(.98)`. **Secondary**: `--green-100` bg, `--green-900` text. **Ghost / text**: no border, `--green-700` text, min 44×44. **Order**: `--order` bg. **Small**: 15 px text, padding 8/14, min-height 44 (use a transparent outer hit area if it must look smaller).
- **Chip**: min-height 44, padding 10/16, radius pill, white bg, 1.5 px `--line` border, 15/600 text. On: `--green-100` bg, `--green-700` 1.5 px border, `--green-900` text, leading 16 px check icon.
- **Input**: height 52, radius 14, 1.5 px `#CCD6CE` border, white, 16 px. Focus: border `--green-700` + 3 px `--green-100` ring. Label above: 15/600 `--ink`, 6 px gap. Helper below: 14 `--muted`. Error: 14 `--danger` with icon.
- **Pill / badge**: 13/600, padding 4/10, radius pill. Green: `--green-100`/`--green-900`. Order: `--order-soft`/`#8A3A0C`. Neutral: `#EEF1EE`/`--muted`.
- **Toast**: fixed above the tab bar (bottom = tab-h + safe area + 12), `--green-900` bg, white 15 px, radius 14, an optional "Ongedaan maken" text button in `--green-300`, auto-hides after 4 s.
- **Bottom sheet**: radius 24 top, a 36×5 grab handle (`#D5DDD7`) 8 px from the top, `--shadow-float`, backdrop `rgba(20,35,26,.45)`, slides up 250 ms ease-out, swipe down to close.
- **Tab bar**: white, top hairline `--line`, height 64 + safe area, 4 equal columns. Each item: icon 24 inside a 56×32 pill (active pill `--green-100`, icon `--green-700` filled), label 11/600 below, nowrap. Inactive `--muted`. `aria-current="page"` on active.
- **Skeleton**: `--skeleton` blocks with a 1.2 s shimmer, same shapes as the real cards.

### Photo sizes and aspect ratios (at 390 px; content width 358)

| Place | Ratio | Size | Notes |
|---|---|---|---|
| Dinner hero on Menu | 16:10 | 358×224 | top of the day card, radius via card |
| Breakfast / lunch half cards | 4:3 | 173×130 | 2-column grid, gap 12 |
| Recipe sheet hero | 4:3 | 390×293 | full bleed, under a rounded sheet top |
| Taste picker tile | 4:3 | 173×130 | 2 columns |
| Wizard photo chips (Dinner styles) | 4:3 | 173×130 | title overlaid on a bottom gradient |
| Login collage | 1:1 round | 96, 112, 96 | overlapping by 24, white 4 px ring |
| Notes avatar (planner) | 1:1 round | 32 | clover on `--green-100` |

Request photos at 2× (≈ 720 px wide for heroes). Use `loading="lazy"` except for today's dinner (`fetchpriority="high"`).

### Per-screen layout

**Login**
Top 40 % is a `--green-700` band (it extends under the status bar, so the status bar style is `default` on the white part, or `black-translucent` **only** on this screen if the band starts at 0). Inside: the 72 px white-ring logo, "Hello Klaver" display 28 white, the subline "Jullie weekmenu en boodschappen, vanzelf geregeld." 16 in `#E8F5EA`, and the 3 round dish photos overlapping the band's bottom edge. Below: a white sheet (radius 24 top, overlapping the band by 24) with label+input "E-mailadres", label+input "Wachtwoord" (with a show/hide eye button 44×44 inside the field), primary **Verder**, then the text button "Wachtwoord vergeten?" centred. No install hint here.

**Menu**
1. Header row: "Menu" display 28 left, period label "december" as a small pill right.
2. Status banner (only when there's something to do): a white card with a 4 px left stripe (`--order` or `--green-700`), headline 17/700, detail 14, buttons in a row (**Open Picnic** order button + text button "Wat zit erin?").
3. **Day strip**, sticky under the safe area: a horizontal scroll of 52×64 day pills ("wo" 12/600 over "10" 20/700), 8 px gap. Today: `--green-700` bg, white text. Selected: `--green-100`. Away days: a small dot in `--order`. Tapping one scrolls to that day.
4. Per day, a section header "Vandaag" / "Morgen" / "vr 12 dec." (title 22) with "Niet thuis?" as a text button on the right (44 px tall).
   - **Dinner card**: 16:10 photo; top-left pill on the photo "AVONDETEN" (white bg 90 %, caption). Below the photo: dish title 18/700 (2 lines max), a meta row with clock icon "25 min" · "540 kcal" (14 `--muted`). Leftovers: a green-100 pill "Restje, even opwarmen" instead of the time.
   - Below it, a **2-column row**: Ontbijt card and Lunch card, each a 4:3 photo + caption kind + title 15/600 (2 lines).
   - Not home: the dinner card turns into a 72 px `--order-soft` strip "Niet thuis eten · Ongedaan maken"; breakfast/lunch stay.
   - Past days are hidden by default. Below the list, a text button "Eerdere dagen tonen".
5. Week dividers: week name 17/700 + theme in `--muted`, 24 px above.

**Recipe sheet** (bottom sheet, 92 dvh)
Full-bleed 4:3 hero with the grab handle on top of it, a 44 px round white close button (X icon) top-right on the photo. Body padding 20: title 22, the original meal name under it if different, a row of meta pills (clock "25 min", people "2 personen", "540 kcal", "32 g eiwit"). Section "Wat je nodig hebt": a checklist with 24 px round checkboxes, 44 px rows. Section "Zo maak je het": numbered steps with 28 px `--green-100` circles holding `--green-900` numbers, 16/24 text, 16 gap. Optional footer: "Hoe was het?" ♥ Lekker / ✕ Liever niet.

**Boodschappen**
Header "Boodschappen". Per delivery, one card: a top band `--green-50` with title "Bezorging za 12 dec." (17/700) and the status pill **on its own line under it**, then the meta line "Voor ma 7 – zo 13 dec. · 23 producten · € 64,20" and, if not ordered, an order-coloured line "Bestel vóór vr 18:00". Then a progress bar (6 px, `--green-700` on `--green-100`) with "8 van 23" right. Item rows: 52 px, 28 px round checkbox left, name 16, count "2×" right in `--muted`. Checked: line-through, `--muted`, row moves to a collapsed "In je mandje (8)" group at the bottom. Optional group headers by aisle (caption style).

**Wensen**
Header "Wensen". A composer card at the top: heading "Laat het de planner weten", helper (14), a textarea (3 rows), primary **Versturen** right-aligned (auto width). A second, collapsed card "Een paar dagen weg?" that expands to Van / Tot en met (2 columns) + secondary button **We zijn weg**. Below: a chat-style history, newest first. A user's own wish is a right-aligned bubble (`--card`, radius 18 / 18 / 4 / 18), author + date in caption above it, status pill "Planner kijkt ernaar" (order-soft) or "Geregeld" (green-100), and an "Intrekken" text button. Planner reply: a left-aligned bubble in `--green-100` with a 32 px clover avatar and the caption "De planner". Empty: a 120 px illustration (clover + note) and the line "Nog geen wensen. Schrijf hierboven wat je wilt."

**Huishouden**
Header "Huishouden" + household name in `--muted`. Grouped list cards (iOS-settings style, 56 px rows, chevrons):
- **Wie eet mee**: avatar circles (40 px, initials, `--green-100`/`--green-900`), name, "(jij)". Owner sees "Verwijderen" through swipe or a row menu, and a last row "+ Iemand uitnodigen" in `--green-700`.
- **Ons profiel**: a summary line, row "Profiel aanpassen", and a highlighted block "De planner vraagt" with inputs + **Antwoorden versturen** when there are questions. "Wat de planner begreep" as a disclosure with bullets.
- **Meldingen**: one row "Meldingen op deze telefoon" with an iOS-style switch (51×31, on = `--green-700`). Help text under the card when blocked or install is needed.
- **Boodschappen**: one row, Picnic logo-less text "Picnic gekoppeld" / "Eigen boodschappen".
- **Uitloggen**: a separate card with a centred text button in `--danger`.

**Profile wizard**
Top: a 44 px back chevron left, "3 van 8" caption right. A 6 px progress bar (`--green-700` on `--green-100`, radius pill). h1 display 28, sub 16 `--muted`, 24 px gap before the content. A sticky bottom bar: white with a top shadow, primary **Volgende** full width (last step **Opslaan**), plus a text button "Overslaan" above it on optional steps. Hide it while the keyboard is open.
- Step "Wie eet mee": one card per person with an avatar, a Naam field, E-mail (others), and a 3-column row Leeftijd / Lengte [cm] / Gewicht [kg] with units inside the field.
- Steps Doelen / Koken / Vermijden: chip groups with the 15/700 heading above, 12 px gap.
- Step Maaltijden: breakfast and dinner as **photo tiles** (2-col 4:3 with the title on a gradient, check badge top-right when on). Lunch stays as chips.
- Step **Smaak** (taste picker): sub "Tik Lekker of Liever niet. Twijfel je? Sla hem over." 2-column grid, gap 12. Tile = white card: 4:3 photo, title 15/600 (2 lines, 8/12 padding), then a footer row of two 44 px buttons split 50/50 with a hairline between them: ♥ "Lekker" and ✕ "Liever niet" (icon 20 + caption 13). States: **Lekker** = 3 px `--green-700` ring, a 32 px green circle with a white heart top-right on the photo, the Lekker button filled `--green-100`. **Liever niet** = photo `grayscale(1) opacity(.6)`, a red circle with a white X top-right, the button filled `--danger-soft`. Tapping the active button again clears it. A sticky counter pill above the bottom bar: "8 lekker · 3 liever niet". Show 24 tiles, then a "Meer gerechten" button. The text fields "Favoriete gerechten" / "Echt niet lekker" go below the grid.
- Step Klaar: summary as a list card with 48 px rows (label `--muted` left, value right, a pencil link that jumps to that step).
- Done screen: a large clover illustration, "Opgeslagen!" display, one line of text, the invite card with a **Stuur link** button per person, primary **Klaar**.

**Onboarding (owner only, after F4/F5)**
"Welkom!" display, sub "Hoe heet je, en hoe noemen we jullie huishouden?", two labelled fields, primary **Huishouden maken**. Below that, the muted line "Uitgenodigd? Log dan in met het e-mailadres waarop je de uitnodiging kreeg."

**Loading / error (App.tsx)**
Loading: header skeleton + 2 skeleton day cards (16:10 block + 2 half blocks). Error: centred card with a 48 px icon, "Dat lukte even niet", "Check je internet en probeer het opnieuw.", primary **Opnieuw proberen**.

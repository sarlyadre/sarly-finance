# 3D dashboard on finance.sarly.com

Status: waiting for Sarly's approval.

## Why
The current dashboard is too boring to open. The 3D version should be the first thing seen after login, on phone and computer, with live figures.

## Goals
- `/` shows the 3D dashboard, full screen, behind the existing login.
- Figures come from the database each time it opens.
- Totals are right: salary, LAM fees and claims count as money in; foreign amounts are converted to ringgit.
- Only the two household logins can read the data.

## Not included
Talking to it, hand control, VR, 3D versions of the entry forms.

## What would make this a failure
Any figure visible without login; any flat menu or sheet on the 3D screen; a phone that shows a blank page.

## Approaches
1. **3D becomes the home page; the old one stays as a simple view (recommended).** Seen every time; forms stay easy to type in; easy fallback.
2. 3D on its own page, old home unchanged. Safest, but easy to forget about.
3. Everything in 3D, forms included. Much bigger job and worse for typing and pasting.

## Design
1. **Lock sign-up first.** Sign-up is open and the table rules allow any logged-in user. Change the rules to an allowlist of the two existing logins, remove "create account" from the login page, and turn sign-up off in Supabase.
2. **Data.** One server module reads through the logged-in session (never the admin key) and builds what `.preview/export.mts` builds today. Nothing is written to a file or a public URL. Responses are not cached.
3. **3D screen.** `.preview/src/space.js` and `sound.js` move into the app as a client-only component. It must clean up fully when leaving the page.
4. **Getting around.** A menu puck opens a floating 3D menu: Transactions, Claims, Commitments, Monthly, Loans, Accounts, Services, Statements, Simple view, Sign out. Those pages do not change.
5. **Dates.** Everything fixed to 2026 becomes calculated: opening month, months used for the estimate, the 24 months ahead, "balances are from" and "not loaded yet" notes.
6. **Fallback.** No WebGL, or a failed start: go to the simple view. Reduced motion is respected.
7. **Labels.** Change 16 saved entries (June to October 2026) from Transfer to Income, saving the old values first. Fix the rule so future imports are right.
8. **Currency.** Convert foreign amounts in the simple view and its chart as well.

## Checks before it goes live
- Tests on the calculations; totals must match the preview to the sen.
- Production build; desktop and phone size; real touch input; no console errors.
- A stranger's login reads nothing; a logged-out visitor gets the login page.
- GPT check of the code.
- After release: both checks repeated on the live address. Undo is one step back to the previous version.

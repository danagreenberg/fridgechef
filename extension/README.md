# FridgeChef — Chrome extension (stage 6)

Fills your **Shufersal Online** cart from the FridgeChef shopping list, inside your own browser.

Why an extension: the spike (`spikes/shufersal/`) showed supermarket sites block servers (geo-block / 403),
but work normally from the shopper's own browser. So the cart agent runs here, not on Netlify.

## Install (developer mode)
1. Download the repo (Code → Download ZIP) and unzip, or `git clone`.
2. Chrome → `chrome://extensions` → turn on **Developer mode** (top right).
3. **Load unpacked** → choose the `extension` folder.

## Use
1. FridgeChef → build the cart → approve substitutions → **מילוי העגלה בשופרסל (תוסף כרום)**.
2. Shufersal opens. **Log in to your Shufersal account yourself.**
3. The FridgeChef panel (bottom-left) → **מציאת המוצרים**: searches each item, picks the same product
   (cheapest incl. N-for-X promos); unclear cases go to the FridgeChef AI agent (`/api/match`).
4. Review every choice (change or skip) → **הוספת N מוצרים לעגלה**.
5. Open Shufersal's cart, check it, and pay yourself.

## What it never does
No payment, no checkout, no passwords, no login on your behalf (PRD iron rules 1–2).
It sends FridgeChef only item names and store search results (product names/codes/prices) for AI matching.

## Files
| file | role |
|---|---|
| `bridge.js` | on FridgeChef: receives the approved list |
| `shufersal.js` + `lib/match.js` | on Shufersal: search, matching, review panel |
| `page-cart.js` | calls the site's own add-to-cart function (same as its "+" button) |
| `background.js` | calls the FridgeChef AI matching agent |

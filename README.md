# FlexiMed: patient web app and admin console

A working demo of the FlexiMed medical and wellness travel platform, built for WHX Dubai (25–28 January 2027).

- **Patient app** (`index.html`): installable web app for phones. Pick a region and language, compare partner hospitals across countries, request a plan and quote, book a video consultation, chat with a care coordinator, see financing options and carry a Health Card home.
- **Admin console** (`admin.html`): case pipeline that updates live, plan and quote builder, guideline checklist with a **doctors' panel sign-off before any plan reaches the patient**, patient chat, tele-consult list, region packs (white-label), partner referral links, state tourism collaboration view, analytics.

Hospitals and doctors (126 hospitals, about 3,400 doctors in India, the UAE, Turkey and Georgia) come from the FlexiMed partner listings on thefleximed.com. Treatment prices are indicative ranges; payments, loans and visa letters run in test mode.

## Regions in the demo

| Region | Languages | Currency | Payment methods | Destinations |
|---|---|---|---|---|
| GCC | Arabic (right to left), English | AED | Card, Apple Pay, bank transfer | India, Turkey, Georgia |
| Kenya | English, Swahili | KES | M-Pesa, Airtel Money, card | India, Turkey, UAE |
| Nigeria | English, French | NGN | Card, bank transfer, USSD | India, Turkey, UAE |
| Indonesia | Bahasa Indonesia, English | IDR | GoPay, OVO, bank transfer, card | India, UAE, Turkey |

Region settings, partner branding and colours can be changed live from **Admin → Region packs**.

## One-time setup (Supabase)

1. **SQL Editor** → paste `supabase/schema.sql` → **Run**.
2. **Authentication → Sign In / Providers** → turn on **Allow anonymous sign-ins** (visitors use the app without creating an account).
3. **Authentication → Users → Add user** → create your own admin email and password.
4. In the SQL Editor, run the two lines at the end of `schema.sql` with your email, to make that user an admin.

## Hosting

GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**. The app is then at
`https://ashrit1priya-sudo.github.io/fleximed-app/` and the console at `…/admin.html`.

## Two-minute demo

1. Open the app, choose **Kenya** (or switch to **GCC** to show Arabic, right to left).
2. Search **knee replacement**; compare India, Turkey and the UAE in Kenyan shillings, with the reasons behind each match.
3. Open a hospital, then **Request plan & quote**. The request appears instantly in the admin pipeline.
4. In the console, build the plan, run through the guideline checklist, **sign off as the reviewing doctor**, then **Send plan to patient**.
5. Back on the phone: the plan arrives with the doctor's sign-off. Show financing in local currency and the Health Card QR code.
6. Close with **Region packs**: rename the brand for a partner, change the colour, generate their referral QR code.

## Notes

- Works offline after the first visit (partner data and app files are cached); requests made offline are sent when the connection returns.
- Video consultations use Jitsi Meet; the first person to join a room may be asked to sign in, so the coordinator should join first.
- Translations (Arabic, French, Swahili, Bahasa Indonesia) should be checked by native speakers.
- No secret keys are stored in this repository. The Supabase publishable key is public by design; access is controlled by the row-level security rules in `schema.sql`.

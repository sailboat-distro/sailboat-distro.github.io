# Distribution providers for sailboat

This note lists free and white-label music distribution options. It focuses on
two things:

1. Low or zero upfront cost for artists.
2. The YouTube Music credit line: **“Provided to YouTube by …”**.

Prices and terms change. Check each provider site before you sign up.

## How the YouTube credit works

YouTube Music shows “Provided to YouTube by <label>” on label-supplied
“Art Tracks”. The label name and the P-line (℗) you send to the distributor
become the credit. It is separate from YouTube Content ID.

So the credit is only as good as what your distributor passes on:

- The distributor must let you set a custom label name (or your own label).
- The distributor must deliver the label, P-line and C-line metadata to YouTube.
- Ask the provider to confirm the credit with a test release.

In sailboat, the release page shows the YouTube credit, P-line and C-line for
each release, based on the plan label name and the release metadata. The Free
and Basic plans use the fixed label name `sailboat`, which gives
`Provided to YouTube by sailboat`. Paid plans with a custom label name use that
label.

## Options compared

| Provider | Free start | Custom label / credit | White-label / API | Notes |
| --- | --- | --- | --- | --- |
| **RouteNote** | Yes, no upfront fee, keeps 15% of royalties | Label-name field; ask them to confirm the YouTube credit | No white-label API on the free tier | Best free first step. Good for testing the credit without a monthly bill. |
| **Jahin Music** | Ask for a quote | Advertises custom P/C lines and “Provided to YouTube by” credit | Advertises API and sub-label | Price not verified. Ask for a written quote and a test release. |
| **LabelGrid** | No | Yes, your own label | Real white-label REST API | API plan was about $139/mo with a yearly or 2-year commitment. Check current pricing. |
| **Revelator** | No | Yes | Enterprise API | About $1,250–$5,000/mo. Too costly for a start. |
| **Too Lost** | Low monthly fee (about $5.99/mo) | Label options on paid tiers | No white-label API | Check the tier that gives a custom label name. |
| **DistroKid / Ditto / Amuse** | Paid monthly or yearly | Limited label options | No white-label API | Not a white-label fit. |

## Recommendation

1. **Start with RouteNote (free).** It has no upfront cost and a label-name
   field. Use it to send one test release and check that YouTube Music shows
   “Provided to YouTube by sailboat” (or your custom label name).
2. **Get quotes from Jahin Music and LabelGrid** if you need a true white-label
   service with your own brand and an API. Jahin Music advertises the exact
   credit line and sub-labels. LabelGrid has a public white-label API, but it
   is paid and needs a commitment.
3. **Move to a white-label API only when volume pays for it.** Until then,
   RouteNote is the cheapest way to test delivery, metadata and the credit.

## Questions to ask every provider

- Does the free plan send the label name, P-line and C-line to YouTube Music?
- Will YouTube Music show “Provided to YouTube by <label>” with my label name?
- Can I use my own label name on the plan I am buying?
- Do you deliver to Spotify, Apple Music, YouTube Music, Amazon Music, Deezer
  and TikTok?
- Do you provide an API or webhook for release status and delivery reports?
- What is the revenue share and are there yearly or per-release fees?
- Do you keep my UPC and ISRC across stores?
- Can I take my catalog to another distributor later?

## How sailboat connects

- **Payments** (plan upgrades) are wired in `assets/js/config.js` under
  `payments`. Paste a payment link per paid plan from Stripe Payment Links,
  Lemon Squeezy, Paddle or any provider that gives hosted links. With no link
  set, the artist sends a plan request and the sailboat team confirms the
  payment by hand. In both cases staff activate the plan in `/admin/plans/`.
- **Distribution** (sending releases to stores) is done by hand at this stage.
  The sailboat team delivers each approved release in the store dashboard and
  marks store delivery on the release page in `/admin/`. To connect a
  distributor API (for example SpaceMedia), replace the manual delivery step
  with calls to that API and use the release metadata that sailboat already
  stores: label line, copyright line, UPC, ISRC, stores and release date.
- **Credits** on the release page show the YouTube credit, P-line, C-line,
  UPC and ISRC for each release.

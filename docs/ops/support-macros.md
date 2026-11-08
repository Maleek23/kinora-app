# Support macros

Ready-made replies for the support inbox. Change the bracketed parts, keep the tone plain and friendly, and link the help-centre entry so the answer is also there next time. Tag every ticket: **bug**, **how-to**, **request** or **billing**.

First-reply targets: paid plans 1 business day, Free 2 business days, billing or locked accounts the same business day, security reports 24 hours. Agents draft replies; the founder sends them.

Help-centre links use `https://kinorafilm.com/help#<id>`.

---

### Resolve: Simple or Color managed (how-to)

> Hi [name],
>
> Thanks for writing. The LUT you need depends on your Resolve project. In Resolve, open Project Settings → Color Management and check Color science:
>
> - **DaVinci YRGB**: in Kinora choose Export → LUT for DaVinci Resolve → **Simple project**, pick your camera under Footage, and use a Rec.709 Gamma 2.4 timeline.
> - **DaVinci YRGB Color Managed** with a DaVinci WG/Intermediate timeline: choose **Color managed (DWG)** and set Input and Output DRT to None.
>
> A Simple-project LUT in a Color managed project gets converted twice, which is the usual cause of a washed-out or over-contrasty result. More here: https://kinorafilm.com/help#resolve-simple
>
> [signature]

### DJI D-Log M (how-to)

> Hi [name],
>
> DJI doesn't publish the maths for D-Log M, so Kinora works after DJI's own LUT. Put DJI's "D-Log M to Rec.709" LUT on the first node, then Kinora's LUT exported for **Rec.709 camera video (DJI, GoPro, phones)** on the next node. In a Color managed project, set those clips' Input Color Space to DaVinci WG/Intermediate. Step by step: https://kinorafilm.com/help#dji-dlogm
>
> [signature]

### iPhone Apple Log (how-to)

> Hi [name],
>
> In Kinora choose Export → LUT for DaVinci Resolve → Footage **Apple Log (iPhone)** for a Simple project. In a Color managed project, leave the clip's input as Apple Log and use the Color managed (DWG) LUT. Normal iPhone video (not Apple Log) takes the regular Cube LUT. Details: https://kinorafilm.com/help#apple-log
>
> [signature]

### "My LUT has no grain" (how-to)

> Hi [name],
>
> That's expected, and we should say it more clearly. A LUT file can only change colour, the same way for every pixel. Grain, halation and light leaks depend on where a pixel is in the frame, so no LUT can carry them. For the full look, export the finished photo or video from Develop; in your editor, add grain and halation after the LUT. More: https://kinorafilm.com/help#texture-not-in-lut
>
> [signature]

### Export didn't download (bug or how-to)

> Hi [name],
>
> Sorry about that. Could you check your browser's downloads list first (some browsers save without asking)? On iPhone, exports go to Files → Downloads. Large photos can take a minute on phones, so keep the tab open. If it still doesn't work, please tell us your device, browser and what you exported, and we'll look into it.
>
> [signature]

### Looks disappeared (how-to)

> Hi [name],
>
> Looks saved to My looks live in the browser on the device where you saved them, so they don't appear in another browser, and clearing site data deletes them. If you exported them as .kinora files, open those in Kinora to get them back. To keep looks safe in future, use Export → .kinora. Sorry we can't recover them from our side: we never see them. https://kinorafilm.com/help#where-saved
>
> [signature]

### Refund (billing)

> Hi [name],
>
> [Within policy:] I've refunded [amount] to the card you paid with. It usually shows within 5 to 10 business days. Your plan [stays active until (date) / has moved back to Free].
>
> [Outside policy:] Our policy refunds new subscriptions within 14 days of the first payment and yearly renewals within 7 days, so I can't refund this one in full. I have [cancelled the renewal so you won't be charged again / offered (alternative)]. Full policy: https://kinorafilm.com/refunds
>
> Bought in the iPhone app? Apple handles those refunds at reportaproblem.apple.com.
>
> [signature]

### Cancel or change plan (billing)

> Hi [name],
>
> Done: your [Plus/Pro] plan [is cancelled and stays active until (date) / now switches to (plan) from (date)]. You won't be charged again [unless you choose a plan later]. Your saved looks stay on your device either way.
>
> [signature]

### Payment problem resolved (billing)

> Hi [name],
>
> Sorry: between [time] and [time] a problem on our side meant [payments failed / your plan didn't update after paying]. It's fixed, and your account now shows [plan]. [You weren't charged twice. / We've refunded the duplicate charge of (amount).] Thanks for your patience.
>
> [signature]

### Student or creator discount (billing)

> Hi [name],
>
> Happy to help. Students and creator-programme members get 40% off yearly plans. Please reply with [proof of enrolment / a link to your work], and I'll send you a code.
>
> [signature]

### Delete my account / my data (privacy)

> Hi [name],
>
> We'll delete your Kinora account and everything stored with it (email, plan, saved LUTs) within 30 days, and confirm when it's done. [If you have an active plan: we'll cancel it first; you keep access until (date).] Your photos were never stored by us. If you'd like a copy of your data first, just say so.
>
> [signature]

### Bug report received (bug)

> Hi [name],
>
> Thanks for the detailed report. I can [reproduce it / not reproduce it yet]. [We're fixing it and I'll let you know when it's live. / Could you send your device, browser version, and a screenshot or screen recording?]
>
> [signature]

### Feature request (request)

> Hi [name],
>
> Thanks, that's a good idea and I've added it to our list with your note. I can't promise when, but I'll write when it ships.
>
> [signature]

### Shipped (close the loop)

> Hi [name],
>
> You asked for [feature] back in [month]. It's live now: [one line on how to use it, link]. Thanks for the push.
>
> [signature]

### Security report received (security)

> Hi [name],
>
> Thank you for reporting this. We've received it and are looking at it now; we'll update you within [24 hours / 3 days]. Please don't share details publicly until it's fixed. We'll credit you if you'd like.
>
> [signature]

# Questions

Answered by the owner on 30 December 2026, with what the code does now. What still needs somebody outside is in the second part.

## Answered

| Question | Answer | In the code |
| --- | --- | --- |
| Payment company | Razorpay for now | The adapter is built. It waits for test keys |
| Email and phone of customer care | Placeholders for now | A developer's copy shows a sample address and number. The real site shows none until `CARE_EMAIL` and `CARE_PHONE` are set |
| Google Maps | Second choice, because it costs money. Never the main one | Mappls is the main map. Google, and its search for unknown places, are switched off |
| Official list of places | The client provides data for it later. Until then the assembly seats stand in | `apps/server/places/chhattisgarh-seats.csv`: 19 districts and 72 towns, loaded on a developer's copy, ready for the import on a real one |
| Language model for chat | Yes, for chat only | Built and switched off. It needs a key |
| WhatsApp, SMS and email | The client arranges them | All three are built |
| PG for women or for men | Yes | The filter is on |
| PG run by an operator with a lease | Yes | A lease that allows a PG is enough |
| Checks of land | A visit is costly, so none as a rule | Every plot needs a live video call. A visit follows only when a reviewer asks for one |
| GST | Always | It is added as soon as the tax number is set. Payments cannot be switched on without that number, because tax may not be charged without registration |
| Administrators | Yash first, Swastik second | Sample names on a developer's copy. On a real server each is made with `manage admin` and an approval |
| Grievance officer | Placeholder for now | A sample name on a developer's copy. The real site does not start without a real one |

## Where the owner asked for the recommended way

These follow the careful choice until a lawyer answers. Reasons and sources are in [legal-lessons](legal-lessons.md), section 5.

| Question | Choice |
| --- | --- |
| Is a RERA number needed from brokers for ordinary resale? | Yes, from every broker |
| Must the business register as an agent under RERA? | It registers with CG-RERA before the first project is shown for a fee |
| Is a signed letter enough when an owner has no phone? | Yes, for six months, after a reviewer compared the letter, the identity card and the ownership paper |

## Still open

| What | Who | Until then |
| --- | --- | --- |
| Name of the site | Owner | "Naksha", which is also the name of a government survey |
| Keys for Razorpay (test), Mappls, WhatsApp, SMS and email | Client | Each part is off, and codes show on the page in development only |
| Key and monthly limit for the language model. The reported price is about $75 for a million messages | Client | Fixed rules alone |
| In whose name the accounts are opened and paid. The client's business is advised | Client | Nothing is opened |
| Real name of the grievance officer, a person living in India | Client | The real site does not start |
| The choices above, the PG filter, the terms and the privacy text | Lawyer | The careful choice |
| Rate of GST and the day of registration | Accountant | 18% |

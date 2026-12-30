# 28. Interface for partners

For the own programs of an office of brokers or builders.

## Keys

The owner or a manager makes a key on the page "Own programs" of the account, after a new sign-in check. It is shown once. It has a name, rights, an end date of at most a year, and belongs to one office. Send it as `Authorization: Bearer pk_...`. It acts as the person who made it: it stops when that person no longer leads the office, when it is ended, or when the office is closed. A key may make 1,000 requests an hour, and one internet address 600 a minute, whatever keys it uses. Beyond either the answer is 429 with `Retry-After`, the seconds to wait. New listings also count towards the daily limit of that person.

## Listings and enquiries

A listing sent in is a draft with the same checks, matching and consent as on the site. It can then be changed, given photos, sent for publication, confirmed as still available and closed. Proof of the right to sell is given on the site. `publicPlace` is the version of the consent text for showing the exact place, as the site asks it. `reference` is your own name for the listing: sending the same one again changes nothing and answers with the listing that is there, with `created` false and the fields that differ in `differs`.

A photo is started with `POST .../photos`, which answers with its `upload` address. `GET` that address says how many bytes arrived, and `direct` there names where to send the next part when it goes to the file store itself. Otherwise send the bytes with `PATCH`, the header `upload-offset` and the content type `application/octet-stream`. Then `POST` the address with `/complete`.

When the answer is `POSSIBLE_MATCH`, look at the candidates and send again with `propertyId` or with `different` true. Errors have a `code` and a `message`; `KEY_ENDED` means the key does not exist or has ended.

Enquiries carry names and states only, never phone numbers, email addresses or messages.

## Events

An address is https on port 443 with a name, reachable from the public internet. When it is added we send `{"type":"address.check","challenge":"..."}` and it has to answer 200 with that text. Redirects are not followed and answers are cut at 4 KB.

Each event is `{"id","type","createdAt","data"}` with ids only: `lead.created` has `leadId`, `listingId`, `reference`; `listing.changed` has `listingId`, `reference`, `status`. Ask for the rest with a key.

Check `x-partner-signature`: `v1=` and the HMAC-SHA256, in hex, of the value of `x-partner-timestamp`, a dot and the body, with the secret shown when the address was added. Refuse old times, and use `id` to ignore an event you already have. Any answer from 200 to 299 counts as received. Otherwise we try again for more than a day, then mark the event as failed and show it to the office.

## Sign-in through the office's own system

OpenID Connect with a code, PKCE, state and nonce. The owner enters the issuer, client id and secret, and the domain of the team's email addresses, registers the redirect address shown there, and proves the domain with a DNS TXT record. Only an existing account whose email is of that domain and that belongs to the office, or holds an open invitation of it, is signed in. No account is made, and staff of the marketplace cannot sign in this way. The issuer must say `email_verified`, and sign with RS256 or ES256.

## Requests

<!-- generated from apps/server/src/modules/partners/interface.ts; do not edit by hand -->

### POST /v1/partner/listings

The key needs the right `listings.write`.

`publicPlace` is `"1"`. By sending it the seller agrees to these words: "Yes, show the exact place to everybody while the offer is public. Flat numbers stay private."

Send:

- `reference` (required): string
- `intent` (required): "sale" or "rent"
- `sellerRole` (required): "broker" or "builder"
- `property`: object
  - `type` (required): "home" or "flat" or "building" or "commercial_unit" or "plot" or "farmland" or "project" or "pg"
  - `localityId` (required): string
  - `typedAddress` (required): string
  - `pinCode` (required): string
  - `district`: string
  - `projectName`: string
  - `areaName`: string
  - `longitude` (required): number
  - `latitude` (required): number
  - `locationFrom` (required): "map" or "device"
  - `area` (required): object
    - `value` (required): number
    - `unit` (required): "sqft" or "sqm" or "sqyd" or "decimal" or "acre" or "hectare"
  - `bedrooms`: integer
  - `boundary`: list of list of any
  - `details`: object
    - `landUse`: "residential" or "commercial" or "industrial" or "agricultural"
    - `diverted`: boolean
    - `partOfKhasra`: boolean
    - `roadWidthFt`: number
    - `facing`: "n" or "ne" or "e" or "se" or "s" or "sw" or "w" or "nw"
    - `water`: "municipal" or "borewell" or "both" or "none"
    - `electricity`: boolean
    - `bathrooms`: integer
    - `floor`: integer
    - `totalFloors`: integer
    - `furnishing`: "none" or "part" or "full"
    - `builtYear`: integer
    - `parking`: integer
    - `readyBy`: string
    - `totalUnits`: integer
    - `noReraReason`: string
    - `areaKind`: "carpet" or "built_up" or "super_built_up"
    - `carpetSqft`: number
    - `builtUpSqft`: number
    - `floorPlateSqft`: number
    - `powerKw`: number
    - `lifts`: integer
    - `fireApproval`: boolean
    - `fitOut`: "bare_shell" or "warm_shell" or "fitted"
    - `meals`: "none" or "breakfast" or "two" or "three"
    - `laundry`: boolean
    - `cleaning`: boolean
    - `internet`: boolean
    - `closesAt`: string
    - `forWhom`: "women" or "men" or "everyone"
    - `formerUse`: "shop" or "office" or "food" or "clinic" or "school" or "storage" or "workshop" or "never_used"
  - `identity` (required): object
    - `ulpin`: string
    - `khasra`: string
    - `plot`: string
    - `building`: string
    - `tower`: string
    - `floor`: string
    - `unit`: string
    - `municipalNumber`: string
    - `ward`: string
    - `street`: string
    - `house`: string
    - `reraNumber`: string
  - `projectId`: string
- `propertyId`: string
- `different`: boolean
- `terms`: object
  - `pricePaise`: integer or null
  - `depositPaise`: integer or null
  - `maintenancePaise`: integer or null
  - `brokeragePaise`: integer or null
  - `availableFrom`: string or null
  - `noticePeriodDays`: integer or null
  - `lockInMonths`: integer or null
  - `yearlyIncreasePercent`: number or null
  - `description`: string
  - `tribalLand`: "no" or "yes" or "unknown" or null
  - `ownership`: object or null
    - `allAgree` (required): "no" or "yes" or "unknown"
    - `ownerDied` (required): "no" or "yes" or "unknown"
    - `loan` (required): "no" or "yes" or "unknown"
    - `courtCase` (required): "no" or "yes" or "unknown"
- `publicPlace` (required): string

Answer:

- `created` (required): boolean
- `listing` (required): object
  - `id` (required): string
  - `reference` (required): string or null
  - `propertyId` (required): string
  - `intent` (required): string
  - `status` (required): string
  - `pricePaise` (required): integer or null
  - `type` (required): string
  - `typedAddress` (required): string
  - `updatedAt` (required): string
- `differs`: list of string

### PATCH /v1/partner/listings/{id}

The key needs the right `listings.write`.

Send:

- `terms`: object
  - `pricePaise`: integer or null
  - `depositPaise`: integer or null
  - `maintenancePaise`: integer or null
  - `brokeragePaise`: integer or null
  - `availableFrom`: string or null
  - `noticePeriodDays`: integer or null
  - `lockInMonths`: integer or null
  - `yearlyIncreasePercent`: number or null
  - `description`: string
  - `tribalLand`: "no" or "yes" or "unknown" or null
  - `ownership`: object or null
    - `allAgree` (required): "no" or "yes" or "unknown"
    - `ownerDied` (required): "no" or "yes" or "unknown"
    - `loan` (required): "no" or "yes" or "unknown"
    - `courtCase` (required): "no" or "yes" or "unknown"
- `property`: object
  - `typedAddress`: string
  - `pinCode`: string
  - `district`: string
  - `latitude`: number
  - `longitude`: number
  - `locationFrom`: "map" or "device"
  - `area`: any
  - `bedrooms`: any
  - `boundary`: any
  - `different`: boolean

Answer:

- `id` (required): string
- `reference` (required): string or null
- `propertyId` (required): string
- `intent` (required): string
- `status` (required): string
- `pricePaise` (required): integer or null
- `type` (required): string
- `typedAddress` (required): string
- `updatedAt` (required): string

### POST /v1/partner/listings/{id}/submit

The key needs the right `listings.write`.

Answer:

- `id` (required): string
- `reference` (required): string or null
- `propertyId` (required): string
- `intent` (required): string
- `status` (required): string
- `pricePaise` (required): integer or null
- `type` (required): string
- `typedAddress` (required): string
- `updatedAt` (required): string

### POST /v1/partner/listings/{id}/confirm

The key needs the right `listings.write`.

Answer:

- `id` (required): string
- `reference` (required): string or null
- `propertyId` (required): string
- `intent` (required): string
- `status` (required): string
- `pricePaise` (required): integer or null
- `type` (required): string
- `typedAddress` (required): string
- `updatedAt` (required): string

### POST /v1/partner/listings/{id}/close

The key needs the right `listings.write`.

Send:

- `reason` (required): "sold" or "let" or "withdrawn"

Answer:

- `id` (required): string
- `reference` (required): string or null
- `propertyId` (required): string
- `intent` (required): string
- `status` (required): string
- `pricePaise` (required): integer or null
- `type` (required): string
- `typedAddress` (required): string
- `updatedAt` (required): string

### POST /v1/partner/listings/{id}/photos

The key needs the right `listings.write`.

Send:

- `kind` (required): "photo" or "video" or "photo_360" or "video_360" or "model_3d" or "scan_3d" or "floor_plan" or "hosted_tour"
- `bytes`: integer
- `altered`: boolean
- `label`: string
- `link`: string

Answer:

- `id` (required): string
- `state` (required): string
- `offset` (required): integer
- `upload` (required): string

### GET /v1/partner/listings

The key needs the right `listings.read`.

Send:

- `limit`: integer
- `after`: string

Answer:

- `items` (required): list of object
  - `id` (required): string
  - `reference` (required): string or null
  - `propertyId` (required): string
  - `intent` (required): string
  - `status` (required): string
  - `pricePaise` (required): integer or null
  - `type` (required): string
  - `typedAddress` (required): string
  - `updatedAt` (required): string
- `next` (required): string or null

### GET /v1/partner/listings/{reference}

The key needs the right `listings.read`.

Answer:

- `id` (required): string
- `reference` (required): string or null
- `propertyId` (required): string
- `intent` (required): string
- `status` (required): string
- `pricePaise` (required): integer or null
- `type` (required): string
- `typedAddress` (required): string
- `updatedAt` (required): string

### GET /v1/partner/leads

The key needs the right `leads.read`.

Send:

- `limit`: integer
- `after`: string

Answer:

- `items` (required): list of object
  - `id` (required): string
  - `listingId` (required): string
  - `reference` (required): string or null
  - `state` (required): string
  - `closedReason` (required): string or null
  - `waits` (required): boolean
  - `buyerName` (required): string
  - `responsibleName` (required): string
  - `firstAt` (required): string
  - `lastMessageAt` (required): string or null
- `next` (required): string or null

### Events

Kinds: `lead.created`, `listing.changed`.
Seconds of pause after each failed try: 60, 300, 1800, 7200, 18000, 36000, 43200.

<!-- end of generated -->

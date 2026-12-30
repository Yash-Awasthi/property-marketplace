# The file for many listings at once

One CSV file in UTF-8, with or without the byte order mark, separated by commas or semicolons. A value with a separator, a quote or a line break stands in quotes. The first row holds the headings; the template at `/v1/imports/template?lang=en` or `?lang=hi` has them, and both languages are read. Columns may be left out or moved, an unknown heading refuses the file. At most 500 rows (2 MB), one listing in each.

| Heading | Value |
|---|---|
| Sale or rent | `sale`, `rent`, बिक्री or किराया |
| Your role | `owner`, `representative`, `broker`, `builder` |
| Property type | `home`, `flat`, `building`, `commercial_unit`, `plot`, `farmland`, `project` |
| Locality or village, District | Name or official code of the place; the district tells places of one name apart |
| Address, PIN code | As on the listing form, without the flat number |
| Latitude, Longitude | Decimal degrees |
| Area, Area unit | A number; the unit as the listing form names it, `sqft` when empty |
| Bedrooms, Project name | As on the form |
| Project of the flat | The RERA number or the name of a project on the site, for a flat or shop |
| ULPIN, Khasra number, Plot number, Building, Tower, Floor of the unit, Flat or unit number, Municipal number, Ward, Street, House number, RERA number | The details that identify the place |
| Boundary | Corners as `longitude latitude`, with a bar between |
| Land use, Land use changed, Part of the khasra, Road width in feet, Facing, Water, Electricity, Bathrooms, Floor, Floors in the building, Furnishing, Year built, Parking places, Ready by, Total units, Why no RERA number | Choices as the form's codes; `yes`, `no`, हाँ or नहीं |
| Price, Deposit, Maintenance, Brokerage in rupees | Rupees; thousands separators are allowed |
| Available from, Notice period in days | A date as `2027-01-15` or `15-01-2027`; a number |
| Description | Up to 5,000 characters |
| Tribal land | `no`, `yes`, `unknown` |
| All owners agree, An owner has died, Loan on the property, Court case or dispute | `no`, `yes`, `unknown`. For a sale, all four or none. A listing cannot be sent for checks without them |
| Pictures | Names of files in the ZIP archive, with a bar or semicolon between |

## What happens

The test run stores the file and names every problem of every row. Rows without problems run after the seller agrees to the public exact place. Each becomes a draft through the same steps as a listing typed in. It is sent for checks by the seller, after the paper that proves the right to offer it is added, so no listing skips a check. Two files run at a time, one of each office. A possible match waits for the seller's answer.

The archive holds pictures only, up to 1 GB, 5,000 files and 25 MB each, without folders that lead outside, links, passwords or other archives. Pictures count for the storage of the account like any other.

A new seller brings in 50 listings a day, one whose earlier listings passed their checks 500. A larger file goes on the next day. The same file is refused until the earlier run is taken back.

Taking a file back deletes its drafts that were never public and closes the rest as withdrawn. Chats stay.

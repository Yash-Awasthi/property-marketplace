# Switching on suppliers of data

Each is off in `settings.ts`, and there is no contract with any supplier. An adapter is added where the file named below builds its `supplierSlot`, and is named in the environment variable. Production refuses the stand-in and an unknown name. With the switch on and no adapter named, the feature is off.

## Land records

`landRecords`, `LAND_RECORD_SUPPLIER`, `land-record-supplier.ts`. Needed: permission or a licence for the records of each state (X-13), a contract with the place of processing (X-06), and an adapter for `LandRecordSupplier`. Names of owners are dropped on reading and are not kept. A reviewer asks from the land record form; a record that differs from the listing, is one of several, or is dated more than a year ago becomes a case. The way back is `landRecords=off`: only records typed by staff are shown.

## Registered prices

`registeredPrices`, `REGISTERED_PRICE_SOURCE`, `registered-prices.ts`. Needed: a licence for sums of registered sales (X-13) and an adapter for `PriceSource`, which gives sums by village or locality code, never single sales. They are read once a day. Fewer than ten sales give no figure; a period that overlaps one already kept is not taken; a correction that changes the number of sales by fewer than ten ends the figure of that period. The way back is `registeredPrices=off`.

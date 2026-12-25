# Switching on the identity supplier and the state registers

Both are off (`identitySupplier` and `registers` in `settings.ts`). Off, every check is decided by a person on the card.

## Identity supplier

Needed before `SWITCHES="identitySupplier=on"`:

1. A contract with a licensed supplier, with the place of processing (X-06).
2. An adapter for it: the `IdentitySupplier` interface of `identity-supplier.ts`, registered in `ADAPTERS` and named in `IDENTITY_SUPPLIER`. It verifies that a callback is from the supplier. Its keys go with the other secrets.
3. A reference in its answer that is the same for the same person and is not an identity number. Without it, several accounts of one person are not seen.
4. The consent text from a lawyer, in English and Hindi, in place of the placeholder, with a new version and `placeholder: false`. The lawyer also checks the explanation on the account page, which names what is sent and kept.
5. The address `/v1/identity-supplier/callback` given to the supplier.
6. A way for reviewers to look up a sampled pass at the supplier by its reference. The site keeps no name, number or picture from it.

The program does not start in production with the stand-in, with an unknown adapter, or with the switch on while the consent is a placeholder. With the switch on and no adapter named, everything goes to people.

Watch after switching on: the share of checks that need no reviewer (aim: 70 of 100), wrong passes among the sampled ones (aim: none), and the lines `identity supplier: down`, `slow` or `wrong` in the log. The way back is `identitySupplier=off`. Risky cases that are already open still need two reviewers.

## State registers

Needed before `SWITCHES="registers=on"`: permission for each register (X-13), an adapter (`StateRegister` in `rera-register.ts`, added with `useRegister`), and `registerLook: true` in the rules of that state. No state has it now. What was seen is kept two years and shown to the reviewer. It decides nothing by itself. Nothing reads a website.

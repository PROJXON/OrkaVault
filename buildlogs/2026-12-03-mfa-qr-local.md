# Draw the MFA setup QR locally
Date: 2026-12-03

## Why
Profile → Security → Set up MFA drew its QR code with
`https://api.qrserver.com/v1/create-qr-code/?data=<otpauth URI>`. The
otpauth URI contains the user's TOTP secret, so every MFA setup since
2026-07-22 sent that secret to a third party (their logs, and any proxy on
the way). Backlog item `plan/backlog/mfa-qr-local.md`, raised as the first
fix of the post-redesign security audit.

## What changed
- `frontend/src/lib/qr.js` (new): self-contained QR encoder, no npm package
  (ISO/IEC 18004: byte mode, UTF-8, ECC level M, versions 1-40,
  Reed-Solomon over GF(256), all 8 masks scored with the N1-N4 penalty
  rules). `qrSvgDataUrl(text)` returns a `data:image/svg+xml` URL with a
  4-module quiet zone.
- `frontend/src/pages/Profile.jsx`: the `<img className="ov-qr-img">` now
  uses `qrSvgDataUrl(mfaSetupData.otpauth)`. No other behavior changed
  (same `/auth/mfa/setup` response, same manual key).
- `ARCHITECTURE.md`: `src/lib/qr.js` row.
- `plan/`: backlog item moved to `plan/completed/mfa-qr-local.md`; Phase 14
  notes that any future QR import must also decode locally.

## Verification
A throwaway Node script encoded 67 inputs (random strings up to 2300 chars,
QR versions 1-40, a UTF-8 string, a realistic otpauth URI), rasterised the
matrix and decoded it with the backend's `jsQR`: 0 failures. Script deleted.
CSP `img-src` (firebase.json) already allows `data:`.

## Notes / gotchas
- Uploaded account QR codes (Workspace TOTP) were never sent anywhere: they
  are decoded server-side with `jsQR` + `Jimp` in `services/totp.ts`.
- Secrets issued before this fix went to api.qrserver.com. Users who set up
  MFA before 2026-12-03 should be asked to reset MFA, which gives them a new
  secret. That has not been done yet.
- The QR SVG uses literal `#fff`/`#000` on purpose: scanners need black on
  white, whatever the theme. It's image content, not UI styling.

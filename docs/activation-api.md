# KunciPDF Online Activation API Contract

KunciPDF operates 100% offline with zero telemetry. The **only** outbound network request the application ever makes is when the user explicitly clicks **"Aktifkan Sekarang"** with a production activation server URL configured.

## Endpoint

`POST /v1/activations`

### Request (`application/json`)

No filenames, PDF metadata, passwords, or user identifiers are ever sent.

```json
{
  "licenseKey": "KPDF-PRO-XXXX-XXXX",
  "hwidDisplay": "KPDF-A1B2-C3D4-E5F6",
  "hwidComponents": [
    "<32-hex SHA-256(salt + SMBIOS)>",
    "<32-hex SHA-256(salt + CPUID)>",
    "<32-hex SHA-256(salt + DiskSerial)>"
  ],
  "appVersion": "1.0.0"
}
```

### Response (`200 OK`, `application/json`)

Returns an Ed25519-signed `.lic` token identical to the offline activation format:

```json
{
  "licenseToken": "<base64url(payload_json)>.<base64url(ed25519_sig)>"
}
```

Where `payload_json` has the schema:

```json
{
  "licenseId": "KPDF-PRO-XXXX-XXXX",
  "customer": "PT Contoh Sejahtera",
  "tier": "pro",
  "hwidComponents": ["...", "...", "..."],
  "issuedAt": "2026-12-29T03:00:00Z",
  "expiresAt": null,
  "seats": 1
}
```

KunciPDF verifies the Ed25519 signature, checks that at least 2 of 3 `hwidComponents` match the local machine, encrypts the token with Windows DPAPI (`CryptProtectData`), and stores it in `license.bin`.

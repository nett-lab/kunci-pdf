# KunciPDF: Implementation Plan

| Item | Value |
| --- | --- |
| Document | IMPLEMENTATION_PLAN.md v0.1 (Phase 1, awaiting approval) |
| Companion | `ARCHITECTURE.md` |
| Rule | Each milestone ends with a verification gate. No milestone starts until the previous gate passes. No mock logic for encryption, Excel I/O, or file I/O |

---

## Environment check (done on 2026-12-29)

| Tool | Status |
| --- | --- |
| Node.js / npm | v26.15.0 / 11.0.0 ✓ |
| Rust (`rustc`, `cargo`) | **Not installed** |
| Visual Studio | 2019 folder present; C++ workload and Windows SDK not yet confirmed |
| qpdf | Not needed system-wide (statically vendored) |

M0 cannot start until Rust and the MSVC C++ toolchain are available (see Open Decisions).

---

## Milestone overview

```mermaid
flowchart LR
  M0["M0 Scaffolding"] --> M1["M1 Core PDF Engine + Batch Runner"]
  M1 --> M2["M2 Excel Integration"]
  M2 --> M3["M3 Simulation Engine"]
  M3 --> M4["M4 UI/UX"]
  M4 --> M5["M5 Audit Log & Licensing"]
  M5 --> M6["M6 Windows .exe Build & Hardening"]
```

| Milestone | Scope summary | Estimate |
| --- | --- | --- |
| M0 | Toolchain, Tauri v2 + React scaffold, storage foundation, CI scripts | 1-2 days |
| M1 | qpdf build spike, PdfEngine, encrypt/decrypt/verify, batch runner with pause/cancel/progress | 4-5 days |
| M2 | Excel/CSV reader, coercion, header detection, template generator, encrypted vault | 3-4 days |
| M3 | Scan, matching, naming/conflicts, plan, dry-run validation matrix | 3 days |
| M4 | Design system, shell, 4-step workspace, Buka Kunci, Preset, Pengaturan | 6-8 days |
| M5 | Audit log + export, HWID, Ed25519 licensing, DPAPI, online/offline activation, trial cap | 4-5 days |
| M6 | Release build, NSIS/MSI/portable, signing hook, perf + memory validation, click-through QA | 2-3 days |

Estimates are working days for this agent-driven build, not calendar commitments.

---

## M0: Environment and Scaffolding

**Tasks**
1. Install Rust stable (rustup, `x86_64-pc-windows-msvc`) and confirm VS Build Tools C++ workload + Windows SDK.
2. Scaffold with `npm create tauri-app@latest` (React + TS + Vite), then restructure to the layout in ARCHITECTURE §10.
3. Add Tailwind, `lucide-react`, `zustand`, `@tanstack/react-virtual`, `vitest`.
4. Configure `tauri.conf.json`: identifier `id.kuncipdf.app` (to confirm), min window 1024×640, default 1366×768, strict CSP, devtools off in release.
5. Capabilities: `dialog`, `opener` (folder open only), `window-state`. No `fs`, no `shell`.
6. Rust skeleton: `error.rs` (`AppError` with code + `pesan` + `solusi`), `state.rs`, module stubs that compile.
7. Storage foundation: `rusqlite` bundled, migration runner, `paths.rs` (installed vs portable).
8. `ts-rs` export wired into `cargo test` so bindings regenerate deterministically.
9. Scripts: `npm run dev`, `npm run check` (tsc + eslint + vitest), `cargo clippy -D warnings`, `cargo test`.

**Gate**
- `npm run tauri dev` opens a window with the empty shell, light and dark themes switch.
- `cargo clippy --all-targets -- -D warnings` and `cargo test` pass; SQLite file created in the right folder for both modes.

---

## M1: Core PDF Engine and Batch Runner

**Tasks**
1. **Build spike (first, time-boxed to half a day):** compile `qpdf` crate with `vendored` on MSVC, encrypt one fixture with R6, open the output in Edge and Adobe Reader. If it fails, switch to `lopdf` behind the same trait and record the decision in ARCHITECTURE.md.
2. `PdfEngine` trait + `QpdfEngine`: `inspect`, `encrypt` (R6 default, R4/AES-128 optional), `decrypt`, `verify`.
3. Permission mapping (ARCHITECTURE §3.3), owner-password generation rule.
4. `secret.rs`: `SessionVault` with `SecretString`, zeroize on drop, explicit `clear()`.
5. `commit.rs`: read-only source open, `.kuncipdf-tmp/*.part`, `sync_all`, atomic `MoveFileExW`, startup sweep of stale temp dirs.
6. `batch/runner.rs`: dedicated rayon pool, `control.rs` (pause/resume/cancel with Condvar), `progress.rs` (aggregator, 100 ms throttle, EWMA speed, ETA), Tauri `Channel<ProgressEvent>`.
7. Auto-Verify before commit.
8. Unlock path (decrypt with single password).
9. Fixture generator (`fixtures/gen`): valid PDF 1.4/1.7/2.0, object-stream PDF, linearized, truncated (corrupt), RC4-encrypted, AES-encrypted, owner-only restricted, non-PDF renamed `.pdf`, 50 MB file.

**Tests (all real, no mocks)**
- Round-trip: encrypt → open with correct password succeeds, empty/wrong password fails, `/V 5 /R 6 /AESV3` present, permissions read back match the request.
- Corrupt and already-encrypted fixtures produce the right error codes.
- Cancel mid-batch (200 files): no `*.part` left, committed files valid.
- Pause holds dispatch; resume completes; counts are consistent.
- Output-equals-source guard rejects.
- Micro-benchmark: 1,000 × 300 KB fixtures, record time and peak RSS.

**Gate:** all tests green; benchmark under 30 s and under 500 MB on this machine (or documented with numbers if hardware is below the PRD reference).

---

## M2: Excel Integration

**Tasks**
1. `reader.rs`: `calamine` for xlsx/xls/ods, `csv` with delimiter sniffing (`,`/`;`), BOM strip, Windows-1252 fallback.
2. `headers.rs`: alias-based detection + manual column mapping API.
3. `coerce.rs`: numeric/date/bool/string cell rules with warnings (`NUMERIC_CELL`, `DATE_CELL`, `WHITESPACE_TRIMMED`).
4. `template.rs`: generate template from scanned files (Text-formatted password columns, frozen header, autofilter, fitted widths).
5. `password/generator.rs`: OsRng, configurable length and charset (default 10, no look-alike characters `0 O 1 l I`).
6. `vault.rs` + `agile.rs`: Master Password workbook encrypted with ECMA-376 Agile Encryption.
7. Passwords from Excel go straight into `SessionVault`; the command returns only row metadata and flags.

**Tests**
- Parse fixtures: xlsx with numeric NIK, leading zeros, dates, blanks, whitespace, duplicates, `;`-CSV from Indonesian locale, UTF-8 BOM CSV, ANSI CSV.
- Template written then re-read: headers and file names round-trip.
- Vault: decrypt our own output with an independent implementation (`msoffcrypto-tool` in a one-off Python check, dev-only) and open in Excel manually once.

**Gate:** tests green; template and vault open correctly in Microsoft Excel (manual check, screenshot recorded).

---

## M3: Simulation Engine

**Tasks**
1. `scan.rs`: files and folders, recursive toggle, `%PDF-` magic check, auto-exclude output folder, dedupe by canonical path, total size.
2. `matching.rs`: Exact (NFC, case-insensitive, optional `.pdf`, `Folder_Asal`-aware), Prefix, Keyword with token boundaries, ambiguity and duplicate detection, unmatched rows.
3. `naming.rs`: prefix/suffix, preserve structure, Windows reserved names and illegal characters, long-path handling, conflict policies with deterministic Auto-Rename (`Nama (2).pdf`).
4. `plan.rs`: serial plan building with claimed-name set.
5. `simulate.rs`: parallel `inspect` + password validation → full status matrix (ARCHITECTURE §4.3), summary counts, export of simulation result to xlsx.
6. Trial cap reflected in simulation summary ("Mode Trial: 20 file pertama akan diproses" or block, per decision).

**Tests**
- Table-driven unit tests for every matching mode and every status code.
- Property test (`proptest`) for naming: never produces a path equal to any source, never duplicates within a plan.
- Simulation writes zero bytes to disk (asserted via temp-dir snapshot).

**Gate:** all codes reachable from fixtures; simulation of 5,000 entries completes in under 10 s.

---

## M4: UI/UX

**Tasks**
1. Design tokens (CSS variables for both themes), typography scale on Segoe UI Variable, spacing, radius, elevation rules. Contrast checked to WCAG AA in both themes.
2. Components (ARCHITECTURE §9.3) with focus rings, keyboard support, Escape-to-close dialogs.
3. Shell: sidebar with responsive icon rail, license badge, theme follows Windows with override.
4. Kunci PDF Steps 1-4 wired to real commands: drag-and-drop (Tauri drag-drop event), pickers, Excel import + column mapping dialog, template button, generator + vault export, permissions, output settings with live file-name preview, simulation table with filters/search, execution panel with pause/resume/cancel, completion summary with "Buka Folder Output".
5. Buka Kunci module (single password + Excel), reusing steps.
6. Preset module: save from current config, load, rename, delete.
7. Pengaturan: CPU threads slider, theme, data folder info.
8. Empty/loading/error states for every view; Indonesian copy reviewed for plain language, each error with a fix.

**Verification**
- Manual click-through of every control in light and dark, at 1366×768, 1920×1080, and 3440×1440, recorded element by element.
- 5,000-row simulation table scrolls smoothly; UI stays responsive during a running batch (no frame stalls from IPC).

**Gate:** click-through log complete with no dead controls and no console errors.

---

## M5: Audit Log and Licensing

**Tasks**
1. Audit writer: session row at start, file rows batched in transactions, finalize on complete/cancel; Windows user via `GetUserNameW`.
2. Riwayat module: search, date filter, session detail drawer, export `.xlsx` and `.csv` (summary + per-file). Passwords never present.
3. `license/hwid.rs` (SMBIOS, CPUID, disk serial, 2-of-3 matching), `dpapi.rs`, `format.rs`, `verify.rs` (Ed25519).
4. Online activation client (`ureq` + rustls) + mock client for dev; `docs/activation-api.md` contract.
5. Offline activation: export `.req`, import `.lic`.
6. `tools/license-signer`: keygen, sign `.req` → `.lic`.
7. Entitlements enforcement in `start_batch` and module commands; trial badge and upgrade prompts in UI.

**Tests**
- Tampered payload, wrong key, wrong HWID, expired license all rejected; 2-of-3 HWID tolerance accepted.
- DPAPI blob unreadable when copied to another user profile (manual check).
- Audit DB inspected after a batch: zero password material (grep test over the DB file for every test password).

**Gate:** tests green; full activation flow demonstrated online (mock) and offline (signer tool).

---

## M6: Windows Build and Hardening

**Tasks**
1. Release profile, `+crt-static`, icons, version info resource, file description.
2. `npm run tauri build` → NSIS `.exe`, `.msi`; portable zip script.
3. Signing hook (`signCommand`) ready for your certificate; unsigned build for testing.
4. Clean-VM test: fresh Windows 10 22H2 and Windows 11, standard (non-admin) user, no internet.
5. Final performance run: 1,000 and 5,000 file batches, peak RSS, timings recorded in `docs/perf.md`.
6. Network audit: run a full batch with outbound traffic monitored; confirm zero connections.
7. `README.md` (user-facing, Indonesian) and `docs/build.md` (developer).

**Gate:** installer under 15 MB, runs on clean VMs offline, perf targets met or documented, zero network traffic outside explicit online activation.

---

## Definition of Done (whole project)

- Every PRD section 3 and 4 feature in scope works end to end against real files.
- No placeholder logic in encryption, Excel, file I/O, or licensing verification.
- `cargo clippy -D warnings`, `cargo test`, `tsc --noEmit`, `vitest` all pass.
- Both themes pass AA contrast; every control keyboard operable.
- Out of scope for this build (PRD later phases): Watch Folder, regex password patterns, English UI, mail-merge export. The architecture leaves room for each.

---

## Open Decisions (need your answer before M0)

1. **Toolchain install.** Rust is missing. May I install it via `winget install Rustlang.Rustup` and add the VS Build Tools C++ workload if the 2019 install lacks it? (Requires your approval; may prompt for admin.)
2. **Trial and tier gating.** Your brief says "full feature access capped at 20 files per batch". PRD section 9 additionally gates Presets, Batch Unlock, and Offline Activation by tier. Which one applies? (Entitlements are data-driven either way.)
3. **Trial cap behavior.** When a trial batch has more than 20 files: block the batch, or process the first 20 and list the rest as "Dilewati (batas trial)"?
4. **Master Password vault format.** Excel open-password (Agile Encryption, recommended, opens natively in Excel) or AES-256 encrypted ZIP?
5. **Brand assets.** App icon/logo and accent color. Until provided, I will use the text wordmark "KunciPDF" and mark the icon as `[LOGO]` placeholder.
6. **Icon set.** You asked for Lucide. My design checklist flags a single thin-stroke library as a generic look. Keep Lucide (fine, I will use icons only where they carry meaning), or prefer Fluent UI System Icons (`@fluentui/react-icons`), which match the Windows 11 direction more closely?
7. **App identifier and publisher name** for the installer and signing (e.g. `id.kuncipdf.app`, "PT ...").
8. **Activation API base URL.** Mock for now; give the production URL when available.

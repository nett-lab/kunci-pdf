use kuncipdf_lib::core::batch::{run_batch_sync, BatchControl, BatchPhase};
use kuncipdf_lib::core::excel::{generate_template_xlsx, parse_mapping_file};
use kuncipdf_lib::core::matching::MatchMode;
use kuncipdf_lib::core::naming::{ConflictPolicy, OutputConfig};
use kuncipdf_lib::core::pdf::{
    create_sample_pdf_bytes, EncryptionAlgorithm, LopdfEngine, PdfEngine, PdfPermissionsConfig,
    PrintRestriction,
};
use kuncipdf_lib::core::scan::scan_paths;
use kuncipdf_lib::core::secret::{SecretText, SessionVault};
use kuncipdf_lib::core::simulate::{
    simulate_lock, simulate_unlock, LockBatchConfig, PasswordMode, UnlockBatchConfig,
};
use kuncipdf_lib::license::{Entitlements, LicenseTier};
use kuncipdf_lib::storage::db::Storage;
use kuncipdf_lib::storage::paths::AppPaths;
use parking_lot::Mutex;
use std::fs;
use std::sync::Arc;
use tempfile::tempdir;

#[test]
fn end_to_end_lock_verify_audit_zero_password_and_unlock() {
    let tmp = tempdir().unwrap();
    let in_dir = tmp.path().join("input");
    let out_lock = tmp.path().join("locked");
    let out_unlock = tmp.path().join("unlocked");
    let data_dir = tmp.path().join("data");
    fs::create_dir_all(&in_dir).unwrap();
    fs::create_dir_all(&out_lock).unwrap();
    fs::create_dir_all(&out_unlock).unwrap();
    fs::create_dir_all(&data_dir).unwrap();

    // Generate 15 valid PDFs + 1 corrupt PDF
    for i in 1..=15 {
        let bytes = create_sample_pdf_bytes(&format!("Slip Gaji Karyawan {i}"), 1);
        fs::write(in_dir.join(format!("Slip_{i:03}.pdf")), bytes).unwrap();
    }
    fs::write(in_dir.join("Corrupt_999.pdf"), b"NOT_A_PDF_DATA").unwrap();

    // Scan
    let scanned = scan_paths(&[in_dir.to_string_lossy().to_string()], true, None).unwrap();
    assert_eq!(scanned.files.len(), 16);

    // Setup storage + vault with distinct sentinel password
    let sentinel_user_pw = "SuperSecret#KunciPDF_9911";
    let sentinel_owner_pw = "OwnerSecret#Master_8822";

    let storage = Arc::new(
        Storage::open(AppPaths {
            db_path: data_dir.join("kuncipdf.db"),
            license_path: data_dir.join("license.bin"),
            data_dir: data_dir.clone(),
            is_portable: true,
        })
        .unwrap(),
    );
    let vault = Arc::new(Mutex::new(SessionVault::default()));
    vault
        .lock()
        .set_global(sentinel_user_pw.to_string(), Some(sentinel_owner_pw.to_string()));

    let config = LockBatchConfig {
        files: scanned.files.clone(),
        password_mode: PasswordMode::Global,
        match_mode: MatchMode::Exact,
        algorithm: EncryptionAlgorithm::Aes256,
        permissions: PdfPermissionsConfig {
            print: PrintRestriction::Block,
            block_copy: true,
            block_edit: true,
        },
        output: OutputConfig {
            output_dir: out_lock.to_string_lossy().to_string(),
            preserve_subfolders: true,
            prefix: String::new(),
            suffix: "_LOCKED".to_string(),
            conflict_policy: ConflictPolicy::AutoRename,
        },
        auto_verify: true,
        excel_source_name: None,
    };

    let entitlements = Entitlements::for_tier(LicenseTier::Pro);
    let plan = simulate_lock(&config, &vault.lock(), &entitlements, 4).unwrap();
    assert_eq!(plan.report.processable_count, 15);
    assert_eq!(plan.report.error_count, 1);

    // Execute lock batch
    let ctrl = Arc::new(BatchControl::new());
    let mut events = Vec::new();
    let final_ev = run_batch_sync(
        "sess-lock-001".into(),
        plan,
        ctrl,
        Arc::clone(&storage),
        Arc::clone(&vault),
        4,
        |ev| events.push(ev),
    )
    .unwrap();

    assert_eq!(final_ev.phase, BatchPhase::Completed);
    assert_eq!(final_ev.success, 15);
    assert_eq!(final_ev.failed, 1); // corrupt file from pre-flight

    // Memory hygiene check: SessionVault must be cleared after completion
    assert!(vault.lock().global_user.is_none());
    assert!(vault.lock().global_owner.is_none());

    // Temp dir must be cleaned up
    assert!(!out_lock.join(".kuncipdf-tmp").exists());

    // Security audit check: raw passwords must NEVER exist anywhere in SQLite database file
    let db_bytes = fs::read(data_dir.join("kuncipdf.db")).unwrap();
    let db_lossy = String::from_utf8_lossy(&db_bytes);
    assert!(!db_lossy.contains(sentinel_user_pw));
    assert!(!db_lossy.contains(sentinel_owner_pw));

    // Verify encrypted output files are genuinely AES-256 encrypted
    let locked_sample = fs::read(out_lock.join("Slip_001_LOCKED.pdf")).unwrap();
    let engine = LopdfEngine::new();
    engine
        .verify_encrypted(
            &locked_sample,
            &SecretText::new(sentinel_user_pw),
            1,
            EncryptionAlgorithm::Aes256,
        )
        .expect("output must be valid AES-256");

    // Batch Unlock all 15 locked files
    let locked_scan = scan_paths(&[out_lock.to_string_lossy().to_string()], false, None).unwrap();
    assert_eq!(locked_scan.files.len(), 15);

    vault
        .lock()
        .set_global(sentinel_user_pw.to_string(), None);

    let unlock_cfg = UnlockBatchConfig {
        files: locked_scan.files,
        password_mode: PasswordMode::Global,
        match_mode: MatchMode::Exact,
        output: OutputConfig {
            output_dir: out_unlock.to_string_lossy().to_string(),
            preserve_subfolders: false,
            prefix: String::new(),
            suffix: "_OPEN".to_string(),
            conflict_policy: ConflictPolicy::Overwrite,
        },
        excel_source_name: None,
    };

    let unlock_plan = simulate_unlock(&unlock_cfg, &vault.lock(), &entitlements, 4).unwrap();
    assert_eq!(unlock_plan.report.processable_count, 15);

    let unlock_ev = run_batch_sync(
        "sess-unlock-001".into(),
        unlock_plan,
        Arc::new(BatchControl::new()),
        Arc::clone(&storage),
        Arc::clone(&vault),
        4,
        |_| {},
    )
    .unwrap();
    assert_eq!(unlock_ev.phase, BatchPhase::Completed);
    assert_eq!(unlock_ev.success, 15);

    // Check unlocked file is no longer encrypted
    let unlocked_bytes = fs::read(out_unlock.join("Slip_001_LOCKED_OPEN.pdf")).unwrap();
    let dec_info = engine.inspect(&unlocked_bytes).unwrap();
    assert!(!dec_info.is_encrypted);
    assert_eq!(dec_info.page_count, 1);

    // Audit history contains both sessions
    let sessions = storage.list_sessions(None, None).unwrap();
    assert_eq!(sessions.len(), 2);

    // Template generation & round-trip test
    let tpl_path = tmp.path().join("template.xlsx");
    let count = generate_template_xlsx(&scanned.files, &tpl_path).unwrap();
    assert_eq!(count, 16);
    let parsed = parse_mapping_file(&tpl_path, None, None).unwrap();
    assert_eq!(parsed.preview.row_count, 16);
}

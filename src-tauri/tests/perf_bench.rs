use kuncipdf_lib::core::batch::{run_batch_sync, BatchControl, BatchPhase};
use kuncipdf_lib::core::matching::MatchMode;
use kuncipdf_lib::core::naming::{ConflictPolicy, OutputConfig};
use kuncipdf_lib::core::pdf::{
    create_sample_pdf_bytes, EncryptionAlgorithm, PdfPermissionsConfig, PrintRestriction,
};
use kuncipdf_lib::core::scan::scan_paths;
use kuncipdf_lib::core::secret::SessionVault;
use kuncipdf_lib::core::simulate::{simulate_lock, LockBatchConfig, PasswordMode};
use kuncipdf_lib::license::{Entitlements, LicenseTier};
use kuncipdf_lib::storage::db::Storage;
use kuncipdf_lib::storage::paths::AppPaths;
use parking_lot::Mutex;
use std::fs;
use std::sync::Arc;
use std::time::Instant;
use tempfile::tempdir;

#[test]
#[ignore]
fn benchmark_1000_pdfs_aes256() {
    let tmp = tempdir().unwrap();
    let in_dir = tmp.path().join("in");
    let out_dir = tmp.path().join("out");
    let data_dir = tmp.path().join("data");
    fs::create_dir_all(&in_dir).unwrap();
    fs::create_dir_all(&out_dir).unwrap();
    fs::create_dir_all(&data_dir).unwrap();

    // Create 1,000 realistic multi-page PDFs
    let sample = create_sample_pdf_bytes("Dokumen Slip Gaji Bulanan PT Contoh", 2);
    for i in 1..=1000 {
        fs::write(in_dir.join(format!("Slip_{i:04}.pdf")), &sample).unwrap();
    }

    let scanned = scan_paths(&[in_dir.to_string_lossy().to_string()], false, None).unwrap();
    assert_eq!(scanned.files.len(), 1000);

    let storage = Arc::new(
        Storage::open(AppPaths {
            db_path: data_dir.join("kuncipdf.db"),
            license_path: data_dir.join("license.bin"),
            data_dir,
            is_portable: true,
        })
        .unwrap(),
    );
    let vault = Arc::new(Mutex::new(SessionVault::default()));
    vault
        .lock()
        .set_global("BenchPass#2026".to_string(), Some("BenchOwner#2026".to_string()));

    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);

    let config = LockBatchConfig {
        files: scanned.files,
        password_mode: PasswordMode::Global,
        match_mode: MatchMode::Exact,
        algorithm: EncryptionAlgorithm::Aes256,
        permissions: PdfPermissionsConfig {
            print: PrintRestriction::Block,
            block_copy: true,
            block_edit: true,
        },
        output: OutputConfig {
            output_dir: out_dir.to_string_lossy().to_string(),
            preserve_subfolders: false,
            prefix: String::new(),
            suffix: "_LOCKED".to_string(),
            conflict_policy: ConflictPolicy::Overwrite,
        },
        auto_verify: true,
        excel_source_name: None,
    };

    let t_sim = Instant::now();
    let plan = simulate_lock(
        &config,
        &vault.lock(),
        &Entitlements::for_tier(LicenseTier::Pro),
        threads,
    )
    .unwrap();
    let sim_ms = t_sim.elapsed().as_millis();

    let t_run = Instant::now();
    let res = run_batch_sync(
        "bench-1000".into(),
        plan,
        Arc::new(BatchControl::new()),
        storage,
        vault,
        threads,
        |_| {},
    )
    .unwrap();
    let run_ms = t_run.elapsed().as_millis();

    println!(
        "BENCHMARK 1,000 PDFs (AES-256 + Auto-Verify, {} threads): simulate={} ms, encrypt+verify={} ms ({:.1} files/sec)",
        threads,
        sim_ms,
        run_ms,
        1000.0 / (run_ms as f64 / 1000.0)
    );
    assert_eq!(res.phase, BatchPhase::Completed);
    assert_eq!(res.success, 1000);
}

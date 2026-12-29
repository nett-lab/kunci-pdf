pub mod commands;
pub mod core;
pub mod error;
pub mod license;
pub mod state;
pub mod storage;
pub mod updater;

use crate::state::AppState;
use crate::storage::db::Storage;
use crate::storage::paths::AppPaths;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let paths = AppPaths::resolve().expect("Gagal menentukan folder data KunciPDF");
    let storage = Storage::open(paths).expect("Gagal membuka database lokal KunciPDF");
    let app_state = AppState::new(storage);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            commands::scan_paths,
            commands::evaluate_password_strength,
            commands::set_global_passwords,
            commands::clear_session_secrets,
            commands::import_excel_mapping,
            commands::generate_excel_template,
            commands::generate_random_passwords,
            commands::simulate_lock_batch,
            commands::simulate_unlock_batch,
            commands::export_simulation_report,
            commands::start_lock_batch,
            commands::start_unlock_batch,
            commands::pause_batch,
            commands::resume_batch,
            commands::cancel_batch,
            commands::list_audit_sessions,
            commands::get_audit_session_detail,
            commands::export_audit_session,
            commands::export_all_audit_summary,
            commands::list_presets,
            commands::save_preset,
            commands::delete_preset,
            commands::get_settings,
            commands::update_settings,
            commands::update_updater_settings,
            commands::skip_update_version,
            commands::check_for_updates,
            commands::download_and_install_update,
            commands::cancel_update_download,
            commands::get_license_status,
            commands::export_license_request,
            commands::import_license_file,
            commands::activate_license_online,
            commands::deactivate_license,
            commands::open_folder_in_explorer,
        ])
        .run(tauri::generate_context!())
        .expect("Gagal menjalankan aplikasi KunciPDF");
}

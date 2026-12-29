use crate::core::batch::BatchControl;
use crate::core::secret::SessionVault;
use crate::core::simulate::PreparedBatchPlan;
use crate::storage::db::Storage;
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub struct AppState {
    pub storage: Arc<Storage>,
    pub vault: Arc<Mutex<SessionVault>>,
    pub prepared_plans: Mutex<HashMap<String, PreparedBatchPlan>>,
    pub active_batches: Arc<Mutex<HashMap<String, Arc<BatchControl>>>>,
    pub update_cancel: Arc<AtomicBool>,
}

impl AppState {
    pub fn new(storage: Storage) -> Self {
        Self {
            storage: Arc::new(storage),
            vault: Arc::new(Mutex::new(SessionVault::default())),
            prepared_plans: Mutex::new(HashMap::new()),
            active_batches: Arc::new(Mutex::new(HashMap::new())),
            update_cancel: Arc::new(AtomicBool::new(false)),
        }
    }
}

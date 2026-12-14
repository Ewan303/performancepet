use std::{sync::Mutex, time::Instant};

use serde::Serialize;
use sysinfo::{Disks, Networks, System};

struct SystemUsageCollector {
    system: System,
    disks: Disks,
    networks: Networks,
    last_network_sample: Instant,
}

impl SystemUsageCollector {
    fn new() -> Result<Self, String> {
        let mut system = System::new()
            .map_err(|error| format!("Failed to initialize system metrics: {error}"))?;
        system.refresh_cpu_all();

        let disks = Disks::new_with_refreshed_list()
            .map_err(|error| format!("Failed to initialize disk metrics: {error}"))?;
        let networks = Networks::new_with_refreshed_list()
            .map_err(|error| format!("Failed to initialize network metrics: {error}"))?;

        Ok(Self {
            system,
            disks,
            networks,
            last_network_sample: Instant::now(),
        })
    }

    fn sample(&mut self) -> Result<SystemUsage, String> {
        self.system.refresh_cpu_all();
        self.system.refresh_memory();
        self.disks.refresh(true);
        self.networks.refresh(true);

        let total_memory = self.system.total_memory();
        if total_memory == 0 {
            return Err("System memory information is unavailable.".to_string());
        }

        let (used_disk, total_disk) =
            self.disks
                .iter()
                .fold((0_u128, 0_u128), |(used, total), disk| {
                    let disk_total = u128::from(disk.total_space());
                    let disk_available = u128::from(disk.available_space());
                    (
                        used + disk_total.saturating_sub(disk_available),
                        total + disk_total,
                    )
                });
        if total_disk == 0 {
            return Err("Disk space information is unavailable.".to_string());
        }

        let (received_bytes, transmitted_bytes) =
            self.networks
                .iter()
                .fold((0_u128, 0_u128), |(received, transmitted), (_, network)| {
                    (
                        received + u128::from(network.received()),
                        transmitted + u128::from(network.transmitted()),
                    )
                });
        let elapsed_seconds = self.last_network_sample.elapsed().as_secs_f64();
        self.last_network_sample = Instant::now();
        let elapsed_seconds = elapsed_seconds.max(f64::EPSILON);

        Ok(SystemUsage {
            cpu_percent: self.system.global_cpu_usage(),
            ram_percent: (self.system.used_memory() as f64 / total_memory as f64 * 100.0) as f32,
            disk_percent: (used_disk as f64 / total_disk as f64 * 100.0) as f32,
            download_kbps: received_bytes as f64 / 1024.0 / elapsed_seconds,
            upload_kbps: transmitted_bytes as f64 / 1024.0 / elapsed_seconds,
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemUsage {
    cpu_percent: f32,
    ram_percent: f32,
    disk_percent: f32,
    download_kbps: f64,
    upload_kbps: f64,
}

#[tauri::command]
fn get_system_usage(
    collector: tauri::State<'_, Mutex<SystemUsageCollector>>,
) -> Result<SystemUsage, String> {
    collector
        .lock()
        .map_err(|error| format!("Failed to access system metrics: {error}"))?
        .sample()
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let system_usage =
        SystemUsageCollector::new().expect("Failed to initialize the system usage collector");

    tauri::Builder::default()
        .manage(Mutex::new(system_usage))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![greet, get_system_usage])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

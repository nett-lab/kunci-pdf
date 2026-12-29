use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ed25519_dalek::{Signer, SigningKey};
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::Path;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LicenseRequestFile {
    hwid_display: String,
    hwid_components: [String; 3],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LicensePayload {
    license_id: String,
    customer: String,
    tier: String,
    hwid_components: Vec<String>,
    issued_at: String,
    expires_at: Option<String>,
    seats: u32,
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

fn hex_decode_32(input: &str) -> Result<[u8; 32], String> {
    let clean: String = input
        .trim()
        .trim_start_matches('\u{feff}')
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    if clean.len() != 64 {
        return Err(format!(
            "Kunci privat harus 64 karakter hex (32 byte), ditemukan {} karakter.",
            clean.len()
        ));
    }
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = u8::from_str_radix(&clean[i * 2..i * 2 + 2], 16)
            .map_err(|_| "Kunci privat mengandung karakter non-hex.".to_string())?;
    }
    Ok(out)
}

fn print_usage() {
    eprintln!("KunciPDF Vendor License Signer (Ed25519)");
    eprintln!();
    eprintln!("PERINTAH:");
    eprintln!("  1) Buat keypair vendor baru (simpan vendor-private.key secara offline!):");
    eprintln!("     license-signer keygen <folder-output>");
    eprintln!();
    eprintln!("  2) Tanda tangani file .req pelanggan menjadi .lic:");
    eprintln!("     license-signer sign <vendor-private.key> <input.req> <output.lic> <nama-pelanggan> <pro|business> [license-id] [expires-iso]");
    eprintln!();
    eprintln!("Contoh:");
    eprintln!("  license-signer keygen ./signing-keys");
    eprintln!("  license-signer sign ./signing-keys/vendor-private.key ./client.req ./client.lic \"PT Maju Jaya\" pro KPDF-PRO-2026-001");
}

fn cmd_keygen(out_dir: &str) {
    let dir = Path::new(out_dir);
    fs::create_dir_all(dir).expect("Gagal membuat folder output");

    let sk = SigningKey::generate(&mut OsRng);
    let vk = sk.verifying_key();

    let priv_path = dir.join("vendor-private.key");
    let pub_path = dir.join("vendor-public.hex");

    if priv_path.exists() {
        eprintln!(
            "ERROR: {} sudah ada! Hapus atau pilih folder lain agar kunci lama tidak tertimpa.",
            priv_path.display()
        );
        std::process::exit(1);
    }

    fs::write(&priv_path, format!("{}\n", hex_encode(&sk.to_bytes())))
        .expect("Gagal menulis vendor-private.key");
    fs::write(&pub_path, format!("{}\n", hex_encode(&vk.to_bytes())))
        .expect("Gagal menulis vendor-public.hex");

    let pub_bytes = vk.to_bytes();
    println!("Keypair Ed25519 berhasil dibuat!");
    println!("  Kunci Privat (RAHASIA, JANGAN PUSH KE GITHUB): {}", priv_path.display());
    println!("  Kunci Publik (Hex):                            {}", pub_path.display());
    println!();
    println!("Salin blok berikut ke `EMBEDDED_PUBLIC_KEY` di `src-tauri/src/license/mod.rs`:");
    println!("pub const EMBEDDED_PUBLIC_KEY: [u8; 32] = [");
    for row in pub_bytes.chunks(8) {
        print!("   ");
        for b in row {
            print!(" 0x{:02X},", b);
        }
        println!();
    }
    println!("];");
}

fn cmd_sign(args: &[String]) {
    if args.len() < 7 {
        print_usage();
        std::process::exit(1);
    }

    let key_path = &args[2];
    let req_path = &args[3];
    let out_path = &args[4];
    let customer = &args[5];
    let tier = &args[6];
    let license_id = args
        .get(7)
        .cloned()
        .unwrap_or_else(|| format!("KPDF-{}-OFFLINE", tier.to_uppercase()));
    let expires_at = args.get(8).cloned();

    let key_hex = fs::read_to_string(key_path).unwrap_or_else(|e| {
        eprintln!("Gagal membaca file kunci privat '{}': {}", key_path, e);
        std::process::exit(1);
    });
    let seed = hex_decode_32(&key_hex).unwrap_or_else(|e| {
        eprintln!("Kunci privat tidak valid: {}", e);
        std::process::exit(1);
    });

    let raw = fs::read_to_string(req_path).unwrap_or_else(|e| {
        eprintln!("Gagal membaca file .req '{}': {}", req_path, e);
        std::process::exit(1);
    });
    let req: LicenseRequestFile = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .unwrap_or_else(|e| {
            eprintln!("Format JSON file .req tidak valid: {}", e);
            std::process::exit(1);
        });

    let normalized_tier = match tier.to_lowercase().as_str() {
        "pro" => "pro",
        "business" => "business",
        other => {
            eprintln!("Tier '{}' tidak valid. Gunakan 'pro' atau 'business'.", other);
            std::process::exit(1);
        }
    };

    let payload = LicensePayload {
        license_id: license_id.clone(),
        customer: customer.clone(),
        tier: normalized_tier.to_string(),
        hwid_components: req.hwid_components.to_vec(),
        issued_at: OffsetDateTime::now_utc()
            .format(&Rfc3339)
            .unwrap_or_else(|_| "2026-01-01T00:00:00Z".to_string()),
        expires_at,
        seats: if normalized_tier == "business" { 5 } else { 1 },
    };

    let json = serde_json::to_vec(&payload).expect("Gagal serialisasi payload lisensi");
    let signing_key = SigningKey::from_bytes(&seed);
    let sig = signing_key.sign(&json);

    let token = format!(
        "{}.{}",
        URL_SAFE_NO_PAD.encode(&json),
        URL_SAFE_NO_PAD.encode(sig.to_bytes())
    );

    fs::write(out_path, token).expect("Gagal menyimpan file .lic");
    println!(
        "Lisensi '{}' ({}) berhasil ditandatangani untuk {} -> {}",
        license_id, req.hwid_display, customer, out_path
    );
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        print_usage();
        std::process::exit(1);
    }

    match args[1].as_str() {
        "keygen" => cmd_keygen(&args[2]),
        "sign" => cmd_sign(&args),
        _ => {
            print_usage();
            std::process::exit(1);
        }
    }
}

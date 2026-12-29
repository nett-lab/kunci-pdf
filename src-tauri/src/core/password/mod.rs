use rand::rngs::OsRng;
use rand::Rng;
use serde::{Deserialize, Serialize};
use zxcvbn::zxcvbn;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordStrengthResult {
    pub score: u8,
    pub label: String,
    pub warning: Option<String>,
    pub suggestions: Vec<String>,
}

pub fn evaluate_strength(password: &str) -> PasswordStrengthResult {
    if password.is_empty() {
        return PasswordStrengthResult {
            score: 0,
            label: "Belum diisi".to_string(),
            warning: None,
            suggestions: vec!["Masukkan minimal 8 karakter untuk perlindungan dasar.".to_string()],
        };
    }

    let estimate = zxcvbn(password, &[]);
    let score: u8 = estimate.score().into();

    let label = match score {
        0 => "Sangat Lemah",
        1 => "Lemah",
        2 => "Cukup",
        3 => "Kuat",
        _ => "Sangat Kuat",
    }
    .to_string();

    let mut suggestions = Vec::new();
    if password.len() < 8 {
        suggestions.push("Gunakan minimal 8 hingga 12 karakter.".to_string());
    }
    if !password.chars().any(|c| c.is_ascii_uppercase()) {
        suggestions.push("Tambahkan huruf kapital agar lebih sulit ditebak.".to_string());
    }
    if !password.chars().any(|c| c.is_ascii_digit()) {
        suggestions.push("Tambahkan kombinasi angka.".to_string());
    }
    if score <= 1 && suggestions.is_empty() {
        suggestions.push("Hindari pola berurutan, tanggal umum, atau kata yang mudah ditebak.".to_string());
    }

    let warning = if score <= 1 {
        Some("Password ini mudah ditebak. Pertimbangkan untuk menambah panjang atau variasi karakter.".to_string())
    } else if password.len() > 127 {
        Some("Password melebihi batas standar PDF (127 byte).".to_string())
    } else {
        None
    };

    PasswordStrengthResult {
        score,
        label,
        warning,
        suggestions,
    }
}

/// Unambiguous character sets (omits 0/O and 1/l/I to prevent misreading when typed manually).
const UPPER: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER: &[u8] = b"abcdefghijkmnopqrstuvwxyz";
const DIGITS: &[u8] = b"23456789";
const SYMBOLS: &[u8] = b"!@#$%&*-_";

pub fn generate_strong_password(length: usize, include_symbols: bool) -> String {
    let target_len = length.clamp(6, 64);
    let mut rng = OsRng;

    let mut pool = Vec::with_capacity(UPPER.len() + LOWER.len() + DIGITS.len() + SYMBOLS.len());
    pool.extend_from_slice(UPPER);
    pool.extend_from_slice(LOWER);
    pool.extend_from_slice(DIGITS);
    if include_symbols {
        pool.extend_from_slice(SYMBOLS);
    }

    // Guarantee at least one character from each active class
    let mut chars: Vec<char> = Vec::with_capacity(target_len);
    chars.push(UPPER[rng.gen_range(0..UPPER.len())] as char);
    chars.push(LOWER[rng.gen_range(0..LOWER.len())] as char);
    chars.push(DIGITS[rng.gen_range(0..DIGITS.len())] as char);
    if include_symbols {
        chars.push(SYMBOLS[rng.gen_range(0..SYMBOLS.len())] as char);
    }

    while chars.len() < target_len {
        chars.push(pool[rng.gen_range(0..pool.len())] as char);
    }

    // Fisher-Yates shuffle with OsRng
    for i in (1..chars.len()).rev() {
        let j = rng.gen_range(0..=i);
        chars.swap(i, j);
    }

    chars.into_iter().collect()
}

/// Generate a high-entropy 32-character owner password when restrictions are set
/// without a user-supplied owner password.
pub fn generate_random_owner_password() -> String {
    generate_strong_password(32, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_requested_length_without_lookalikes() {
        let pw = generate_strong_password(12, false);
        assert_eq!(pw.len(), 12);
        assert!(!pw.contains('0'));
        assert!(!pw.contains('O'));
        assert!(!pw.contains('1'));
        assert!(!pw.contains('l'));
        assert!(!pw.contains('I'));
    }

    #[test]
    fn evaluates_weak_and_strong() {
        let weak = evaluate_strength("123456");
        assert!(weak.score <= 1);
        let strong = evaluate_strength("Kunci#Pdf2026!Aman99");
        assert!(strong.score >= 3);
    }
}

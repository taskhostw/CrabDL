use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use hkdf::Hkdf;
use p256::ecdh::EphemeralSecret;
use p256::elliptic_curve::rand_core::{OsRng, RngCore};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::PublicKey;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

/// Sunucu tarafındaki P-256 gizli anahtarına karşılık gelen açık anahtar (65 bayt SEC1 sıkıştırılmamış).
/// Yalnızca şifreleme için kullanılır; çözme anahtarı sunucu gizli deposunda tutulur.
pub const REPORT_ENC_PUBLIC_KEY_B64: &str =
    "BGsoX2iWniwsQu9Yf76e5NlPBrtpCNys0LwfyScC07yxYo4XZk77ZaKQHJVeOZK4EpT8ZLBYMP/PsGF7DZ1qr+0=";

pub const REPORT_ENC_INFO: &[u8] = b"crabdl-report-v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedReportEnvelope {
    pub v: u8,
    pub k: String,
    pub s: String,
    pub n: String,
    pub c: String,
}

/// Rapor JSON baytlarını ECDH (P-256) + HKDF-SHA256 + AES-256-GCM ile uçtan uca şifreler.
pub fn encrypt_report_payload_with_pubkey(
    plaintext: &[u8],
    server_pub_b64: &str,
) -> Result<EncryptedReportEnvelope, String> {
    let server_pub_bytes = BASE64
        .decode(server_pub_b64.trim())
        .map_err(|e| format!("Açık anahtar çözümlenemedi: {}", e))?;
    let server_pub = PublicKey::from_sec1_bytes(&server_pub_bytes)
        .map_err(|e| format!("Geçersiz açık anahtar: {}", e))?;

    let eph_secret = EphemeralSecret::random(&mut OsRng);
    let eph_pub_point = eph_secret.public_key().to_encoded_point(false);
    let eph_pub_bytes = eph_pub_point.as_bytes();
    if eph_pub_bytes.len() != 65 {
        return Err("Geçici açık anahtar üretilemedi.".to_string());
    }

    let shared = eph_secret.diffie_hellman(&server_pub);

    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce_bytes);

    let hk = Hkdf::<Sha256>::new(Some(&salt), shared.raw_secret_bytes().as_slice());
    let mut aes_key = [0u8; 32];
    hk.expand(REPORT_ENC_INFO, &mut aes_key)
        .map_err(|_| "Anahtar türetme hatası.".to_string())?;

    let cipher =
        Aes256Gcm::new_from_slice(&aes_key).map_err(|_| "Şifreleme başlatılamadı.".to_string())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext,
                aad: REPORT_ENC_INFO,
            },
        )
        .map_err(|_| "Rapor şifrelenemedi.".to_string())?;

    Ok(EncryptedReportEnvelope {
        v: 1,
        k: BASE64.encode(eph_pub_bytes),
        s: BASE64.encode(salt),
        n: BASE64.encode(nonce_bytes),
        c: BASE64.encode(ciphertext),
    })
}

pub fn encrypt_report_payload(plaintext: &[u8]) -> Result<EncryptedReportEnvelope, String> {
    encrypt_report_payload_with_pubkey(plaintext, REPORT_ENC_PUBLIC_KEY_B64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::ecdh::diffie_hellman;
    use p256::SecretKey;

    fn decrypt_for_test(env: &EncryptedReportEnvelope, server_sk: &SecretKey) -> Result<Vec<u8>, String> {
        assert_eq!(env.v, 1);
        let eph_bytes = BASE64.decode(&env.k).map_err(|e| e.to_string())?;
        let salt = BASE64.decode(&env.s).map_err(|e| e.to_string())?;
        let nonce = BASE64.decode(&env.n).map_err(|e| e.to_string())?;
        let ct = BASE64.decode(&env.c).map_err(|e| e.to_string())?;

        let eph_pub = PublicKey::from_sec1_bytes(&eph_bytes).map_err(|e| e.to_string())?;
        let shared = diffie_hellman(server_sk.to_nonzero_scalar(), eph_pub.as_affine());

        let hk = Hkdf::<Sha256>::new(Some(&salt), shared.raw_secret_bytes().as_slice());
        let mut aes_key = [0u8; 32];
        hk.expand(REPORT_ENC_INFO, &mut aes_key)
            .map_err(|_| "hkdf".to_string())?;

        let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| "cipher".to_string())?;
        cipher
            .decrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: &ct,
                    aad: REPORT_ENC_INFO,
                },
            )
            .map_err(|_| "decrypt_failed".to_string())
    }

    #[test]
    fn roundtrips_and_rejects_tampered_ciphertext() {
        let server_sk = SecretKey::random(&mut OsRng);
        let server_pub_b64 = BASE64.encode(server_sk.public_key().to_encoded_point(false).as_bytes());

        let sample = br#"{"report_id":"CRABDL-1","title":"Test","description":"Encrypted payload check"}"#;
        let envelope = encrypt_report_payload_with_pubkey(sample, &server_pub_b64).unwrap();
        assert_eq!(envelope.v, 1);

        let decrypted = decrypt_for_test(&envelope, &server_sk).unwrap();
        assert_eq!(decrypted, sample);

        // Bozulmuş şifreli metin AEAD doğrulamasından geçmemeli
        let mut tampered = envelope.clone();
        let mut ct = BASE64.decode(&tampered.c).unwrap();
        ct[0] ^= 0xFF;
        tampered.c = BASE64.encode(ct);
        assert!(decrypt_for_test(&tampered, &server_sk).is_err());
    }

    #[test]
    fn embedded_public_key_is_valid_sec1_p256() {
        let env = encrypt_report_payload(br#"{"ok":true}"#).unwrap();
        assert_eq!(env.v, 1);
        assert_eq!(BASE64.decode(&env.k).unwrap().len(), 65);
        assert_eq!(BASE64.decode(&env.s).unwrap().len(), 16);
        assert_eq!(BASE64.decode(&env.n).unwrap().len(), 12);
    }
}

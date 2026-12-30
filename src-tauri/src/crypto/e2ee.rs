use crate::auth::keyring;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hkdf::Hkdf;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use x25519_dalek::{PublicKey, StaticSecret};

const E2EE_KEYRING_ACCOUNT: &str = "ytec_e2ee_x25519_privkey";
const HKDF_INFO: &[u8] = b"ytec-ai-relic-dm-v1";
const HKDF_CHANNEL_WRAP_INFO: &[u8] = b"ytec-ai-relic-channel-wrap-v1";
pub const KEY_BACKUP_KDF_ALGO: &str = "pbkdf2-hmac-sha256";
pub const KEY_BACKUP_DEFAULT_ITERATIONS: u32 = 600_000;
const KEY_BACKUP_MIN_ITERATIONS: u32 = 100_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedKeyBackupEnvelope {
    pub version: i64,
    pub kdf_algo: String,
    pub kdf_iterations: u32,
    pub salt_b64: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
    pub pubkey_b64: String,
    pub fingerprint: String,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct E2eeKeyBackupStatus {
    pub has_remote_backup: bool,
    pub remote_pubkey_b64: Option<String>,
    pub remote_fingerprint: Option<String>,
    pub local_pubkey_b64: String,
    pub local_fingerprint: String,
    pub matches_local: bool,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WrappedChannelKeyEnvelope {
    pub epoch: i64,
    pub wrapped_key_b64: String,
    pub nonce_b64: String,
    pub sender_pubkey_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedChannelEnvelope {
    pub epoch: i64,
    pub ciphertext_b64: String,
    pub nonce_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct E2eeIdentityInfo {
    pub public_key_b64: String,
    pub fingerprint: String,
    pub stored_in_keyring: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedDmEnvelope {
    pub ciphertext_b64: String,
    pub nonce_b64: String,
    pub sender_pubkey_b64: String,
    pub recipient_pubkey_b64: String,
}

/// Formats the first 8 bytes of SHA-256(pubkey) as `XXXX-XXXX-XXXX-XXXX` for human verification.
pub fn compute_fingerprint(pubkey_bytes: &[u8]) -> String {
    let digest = Sha256::digest(pubkey_bytes);
    format!(
        "{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}",
        digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7]
    )
}

pub fn fingerprint_from_b64(pubkey_b64: &str) -> Result<String, String> {
    let bytes = decode_32_b64(pubkey_b64)?;
    Ok(compute_fingerprint(&bytes))
}

/// Order-independent pairwise Safety Number so both CMDRs see the exact same verification code.
pub fn compute_pair_safety_number_b64(pub_a_b64: &str, pub_b_b64: &str) -> Result<String, String> {
    let a = decode_32_b64(pub_a_b64)?;
    let b = decode_32_b64(pub_b_b64)?;
    let (first, second) = if a <= b { (a, b) } else { (b, a) };
    let mut hasher = Sha256::new();
    hasher.update(b"ytec-safety-v1");
    hasher.update(first);
    hasher.update(second);
    let d = hasher.finalize();
    Ok(format!(
        "{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}",
        d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8], d[9]
    ))
}

/// Deterministic room identifier shared by both participants of a Direct Message thread.
pub fn canonical_dm_room(uid_a: &str, uid_b: &str) -> String {
    if uid_a <= uid_b {
        format!("dm:{uid_a}__{uid_b}")
    } else {
        format!("dm:{uid_b}__{uid_a}")
    }
}

fn decode_32_b64(raw: &str) -> Result<[u8; 32], String> {
    let bytes = B64
        .decode(raw.trim())
        .map_err(|e| format!("invalid base64 key: {e}"))?;
    if bytes.len() != 32 {
        return Err(format!("expected 32-byte X25519 key, got {}", bytes.len()));
    }
    let mut arr = [0u8; 32];
    arr.copy_from_slice(&bytes);
    Ok(arr)
}

fn generate_secret_bytes() -> [u8; 32] {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

fn e2ee_keyring_account_for_user(user_id: &str) -> String {
    let trimmed = user_id.trim();
    if trimmed.is_empty() || trimmed == "local:default" {
        E2EE_KEYRING_ACCOUNT.to_string()
    } else {
        format!("{E2EE_KEYRING_ACCOUNT}:{trimmed}")
    }
}

fn secret_to_identity(raw: [u8; 32]) -> (StaticSecret, E2eeIdentityInfo) {
    let secret = StaticSecret::from(raw);
    let pub_bytes = PublicKey::from(&secret).to_bytes();
    (
        secret,
        E2eeIdentityInfo {
            public_key_b64: B64.encode(pub_bytes),
            fingerprint: compute_fingerprint(&pub_bytes),
            stored_in_keyring: true,
        },
    )
}

/// Loads the commander's persistent X25519 static secret scoped to `user_id` in Windows
/// Credential Manager, preventing key bleed when switching accounts on the same machine.
/// Seamlessly migrates the legacy unscoped keyring entry only when `expected_pubkey_b64`
/// already matches that legacy key (or for `"local:default"`).
pub fn load_or_create_identity_for_user(
    user_id: &str,
    expected_pubkey_b64: Option<&str>,
) -> Result<(StaticSecret, E2eeIdentityInfo), String> {
    let account = e2ee_keyring_account_for_user(user_id);
    if let Some(encoded) = keyring::load_secret(&account) {
        if let Ok(raw) = decode_32_b64(&encoded) {
            return Ok(secret_to_identity(raw));
        }
    }

    if account != E2EE_KEYRING_ACCOUNT {
        if let Some(legacy_encoded) = keyring::load_secret(E2EE_KEYRING_ACCOUNT) {
            if let Ok(raw) = decode_32_b64(&legacy_encoded) {
                let (secret, info) = secret_to_identity(raw);
                let matches_existing = expected_pubkey_b64
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|exp| exp == info.public_key_b64)
                    .unwrap_or(false);
                if matches_existing {
                    let _ = keyring::store_secret(&account, &legacy_encoded);
                    return Ok((secret, info));
                }
            }
        }
    }

    let raw = generate_secret_bytes();
    let encoded = B64.encode(raw);
    keyring::store_secret(&account, &encoded)?;
    Ok(secret_to_identity(raw))
}

/// Loads the legacy/default X25519 static secret from Windows Credential Manager.
pub fn load_or_create_identity() -> Result<(StaticSecret, E2eeIdentityInfo), String> {
    load_or_create_identity_for_user("local:default", None)
}

/// Rotates a specific user's local X25519 identity keypair in Windows Credential Manager.
pub fn rotate_identity_for_user(user_id: &str) -> Result<(StaticSecret, E2eeIdentityInfo), String> {
    let account = e2ee_keyring_account_for_user(user_id);
    let raw = generate_secret_bytes();
    let encoded = B64.encode(raw);
    keyring::store_secret(&account, &encoded)?;
    Ok(secret_to_identity(raw))
}

/// Rotates the default local X25519 identity keypair in Windows Credential Manager.
pub fn rotate_identity() -> Result<(StaticSecret, E2eeIdentityInfo), String> {
    rotate_identity_for_user("local:default")
}

/// Installs an existing 32-byte X25519 static secret (e.g. decrypted from the zero-knowledge
/// cloud key backup vault) into Windows Credential Manager scoped to `user_id`.
pub fn import_identity_for_user(
    user_id: &str,
    raw_secret: [u8; 32],
) -> Result<(StaticSecret, E2eeIdentityInfo), String> {
    let account = e2ee_keyring_account_for_user(user_id);
    let encoded = B64.encode(raw_secret);
    keyring::store_secret(&account, &encoded)?;
    Ok(secret_to_identity(raw_secret))
}

/// RFC 2104 HMAC-SHA256 over arbitrary key and message bytes.
fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = Sha256::digest(key);
        key_block[..32].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    let out = outer.finalize();
    let mut arr = [0u8; 32];
    arr.copy_from_slice(&out);
    arr
}

/// RFC 2898 PBKDF2-HMAC-SHA256 deriving a 32-byte (256-bit) key (single block, dkLen = 32).
pub fn pbkdf2_hmac_sha256_32(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut salt_block = Vec::with_capacity(salt.len() + 4);
    salt_block.extend_from_slice(salt);
    salt_block.extend_from_slice(&1u32.to_be_bytes());

    let mut u = hmac_sha256(password, &salt_block);
    let mut t = u;
    for _ in 1..iterations {
        u = hmac_sha256(password, &u);
        for j in 0..32 {
            t[j] ^= u[j];
        }
    }
    t
}

/// Encrypts a commander's 32-byte X25519 secret with a user-chosen recovery passphrase using
/// PBKDF2-HMAC-SHA256 + AES-256-GCM so Desktop and Laptop can share one E2EE identity safely.
pub fn seal_identity_backup(
    user_id: &str,
    secret: &StaticSecret,
    passphrase: &str,
    iterations: u32,
) -> Result<EncryptedKeyBackupEnvelope, String> {
    if passphrase.chars().count() < 8 {
        return Err("Recovery passphrase must be at least 8 characters.".to_string());
    }
    if iterations < KEY_BACKUP_MIN_ITERATIONS {
        return Err(format!(
            "KDF iteration count too low (minimum {KEY_BACKUP_MIN_ITERATIONS})."
        ));
    }

    let pub_bytes = PublicKey::from(secret).to_bytes();
    let pubkey_b64 = B64.encode(pub_bytes);
    let fingerprint = compute_fingerprint(&pub_bytes);

    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);

    let kek = pbkdf2_hmac_sha256_32(passphrase.as_bytes(), &salt, iterations);
    let cipher = Aes256Gcm::new_from_slice(&kek).map_err(|_| "AES-256-GCM init failed")?;
    let aad = format!("ytec-e2ee-key-backup:v1:{user_id}:{pubkey_b64}");

    let ct = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: secret.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Failed to encrypt E2EE key backup".to_string())?;

    Ok(EncryptedKeyBackupEnvelope {
        version: 1,
        kdf_algo: KEY_BACKUP_KDF_ALGO.to_string(),
        kdf_iterations: iterations,
        salt_b64: B64.encode(salt),
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ct),
        pubkey_b64,
        fingerprint,
        updated_at: None,
    })
}

/// Decrypts a zero-knowledge key backup envelope with the commander's recovery passphrase and
/// verifies that the recovered X25519 secret derives the exact public key in the envelope.
pub fn open_identity_backup(
    user_id: &str,
    envelope: &EncryptedKeyBackupEnvelope,
    passphrase: &str,
) -> Result<([u8; 32], E2eeIdentityInfo), String> {
    if envelope.kdf_algo != KEY_BACKUP_KDF_ALGO {
        return Err(format!("Unsupported backup KDF algorithm '{}'.", envelope.kdf_algo));
    }
    if envelope.kdf_iterations < KEY_BACKUP_MIN_ITERATIONS || envelope.kdf_iterations > 5_000_000 {
        return Err("Backup KDF iteration count is out of safe bounds.".to_string());
    }
    let salt = B64
        .decode(envelope.salt_b64.trim())
        .map_err(|e| format!("invalid backup salt: {e}"))?;
    let nonce_vec = B64
        .decode(envelope.nonce_b64.trim())
        .map_err(|e| format!("invalid backup nonce: {e}"))?;
    if nonce_vec.len() != 12 {
        return Err("invalid backup AES-GCM nonce length".to_string());
    }
    let ct = B64
        .decode(envelope.ciphertext_b64.trim())
        .map_err(|e| format!("invalid backup ciphertext: {e}"))?;

    let kek = pbkdf2_hmac_sha256_32(passphrase.as_bytes(), &salt, envelope.kdf_iterations);
    let cipher = Aes256Gcm::new_from_slice(&kek).map_err(|_| "AES-256-GCM init failed")?;
    let aad = format!("ytec-e2ee-key-backup:v1:{user_id}:{}", envelope.pubkey_b64.trim());

    let pt = cipher
        .decrypt(
            Nonce::from_slice(&nonce_vec),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Incorrect recovery passphrase or corrupted key backup.".to_string())?;
    if pt.len() != 32 {
        return Err("Decrypted backup secret was not 32 bytes.".to_string());
    }
    let mut raw = [0u8; 32];
    raw.copy_from_slice(&pt);
    let (_, info) = secret_to_identity(raw);
    if info.public_key_b64 != envelope.pubkey_b64.trim() {
        return Err("Recovered private key does not match backup public key.".to_string());
    }
    Ok((raw, info))
}

fn derive_aes_key(
    my_secret: &StaticSecret,
    other_pubkey_b64: &str,
    sender_id: &str,
    recipient_id: &str,
) -> Result<[u8; 32], String> {
    let other_bytes = decode_32_b64(other_pubkey_b64)?;
    let other_pub = PublicKey::from(other_bytes);
    let shared = my_secret.diffie_hellman(&other_pub);
    if shared.as_bytes().iter().all(|&b| b == 0) {
        return Err("Rejected low-order X25519 public key (all-zero shared secret).".to_string());
    }

    let salt = canonical_dm_room(sender_id, recipient_id);
    let hk = Hkdf::<Sha256>::new(Some(salt.as_bytes()), shared.as_bytes());
    let mut key = [0u8; 32];
    hk.expand(HKDF_INFO, &mut key)
        .map_err(|_| "HKDF key expansion failed".to_string())?;
    Ok(key)
}

/// Encrypts a DM plaintext client-side using X25519 + HKDF-SHA256 + AES-256-GCM with sender/recipient AAD.
pub fn encrypt_dm(
    my_secret: &StaticSecret,
    recipient_pubkey_b64: &str,
    sender_id: &str,
    recipient_id: &str,
    plaintext: &str,
) -> Result<EncryptedDmEnvelope, String> {
    let key = derive_aes_key(my_secret, recipient_pubkey_b64, sender_id, recipient_id)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES-256-GCM init failed")?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let aad = format!("dm:{sender_id}:{recipient_id}");

    let ct = cipher
        .encrypt(
            nonce,
            Payload {
                msg: plaintext.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "AES-256-GCM encryption failed".to_string())?;

    let my_pub_b64 = B64.encode(PublicKey::from(my_secret).to_bytes());
    Ok(EncryptedDmEnvelope {
        ciphertext_b64: B64.encode(ct),
        nonce_b64: B64.encode(nonce_bytes),
        sender_pubkey_b64: my_pub_b64,
        recipient_pubkey_b64: recipient_pubkey_b64.trim().to_string(),
    })
}

/// Decrypts a DM ciphertext using the local X25519 secret and the counterparty's public key.
/// Works symmetrically for both sender (decrypting own sent history) and recipient.
#[allow(clippy::too_many_arguments)]
pub fn decrypt_dm(
    my_secret: &StaticSecret,
    my_user_id: &str,
    sender_id: &str,
    recipient_id: &str,
    sender_pubkey_b64: &str,
    recipient_pubkey_b64: &str,
    ciphertext_b64: &str,
    nonce_b64: &str,
) -> Result<String, String> {
    let other_pubkey_b64 = if my_user_id == sender_id {
        recipient_pubkey_b64
    } else if my_user_id == recipient_id {
        sender_pubkey_b64
    } else {
        return Err("Not a participant in this encrypted DM.".to_string());
    };

    let key = derive_aes_key(my_secret, other_pubkey_b64, sender_id, recipient_id)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES-256-GCM init failed")?;

    let nonce_vec = B64
        .decode(nonce_b64.trim())
        .map_err(|e| format!("invalid nonce base64: {e}"))?;
    if nonce_vec.len() != 12 {
        return Err("invalid AES-GCM nonce length".to_string());
    }
    let ct = B64
        .decode(ciphertext_b64.trim())
        .map_err(|e| format!("invalid ciphertext base64: {e}"))?;

    let aad = format!("dm:{sender_id}:{recipient_id}");
    let pt = cipher
        .decrypt(
            Nonce::from_slice(&nonce_vec),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Decryption failed (wrong key or tampered ciphertext).".to_string())?;

    String::from_utf8(pt).map_err(|_| "Decrypted message was not valid UTF-8".to_string())
}

/// Generates a fresh 256-bit Squadron Channel Key for universal channel & depot E2EE.
pub fn generate_channel_key_bytes() -> [u8; 32] {
    generate_secret_bytes()
}

/// Computes a short verification fingerprint (`XXXX-XXXX-XXXX-XXXX`) for a Squadron Channel Key.
pub fn channel_key_fingerprint(channel_key: &[u8; 32]) -> String {
    compute_fingerprint(channel_key)
}

fn derive_channel_wrap_key(
    my_secret: &StaticSecret,
    other_pubkey_b64: &str,
    epoch: i64,
) -> Result<[u8; 32], String> {
    let other_bytes = decode_32_b64(other_pubkey_b64)?;
    let other_pub = PublicKey::from(other_bytes);
    let shared = my_secret.diffie_hellman(&other_pub);
    if shared.as_bytes().iter().all(|&b| b == 0) {
        return Err("Rejected low-order X25519 public key (all-zero shared secret).".to_string());
    }
    let salt = format!("ytec-channel-epoch:{epoch}");
    let hk = Hkdf::<Sha256>::new(Some(salt.as_bytes()), shared.as_bytes());
    let mut key = [0u8; 32];
    hk.expand(HKDF_CHANNEL_WRAP_INFO, &mut key)
        .map_err(|_| "HKDF channel wrap expansion failed".to_string())?;
    Ok(key)
}

/// Wraps a 32-byte Squadron Channel Key for a specific approved member using their X25519 pubkey.
pub fn wrap_channel_key(
    my_secret: &StaticSecret,
    recipient_pubkey_b64: &str,
    epoch: i64,
    channel_key: &[u8; 32],
) -> Result<WrappedChannelKeyEnvelope, String> {
    let wrap_key = derive_channel_wrap_key(my_secret, recipient_pubkey_b64, epoch)?;
    let cipher = Aes256Gcm::new_from_slice(&wrap_key).map_err(|_| "AES-256-GCM init failed")?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let aad = format!("ytec-channel-key-wrap:v1:{epoch}");
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: channel_key,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Failed to wrap Squadron Channel Key".to_string())?;

    Ok(WrappedChannelKeyEnvelope {
        epoch,
        wrapped_key_b64: B64.encode(ct),
        nonce_b64: B64.encode(nonce_bytes),
        sender_pubkey_b64: B64.encode(PublicKey::from(my_secret).to_bytes()),
    })
}

/// Unwraps a Squadron Channel Key envelope using the local commander's X25519 secret.
pub fn unwrap_channel_key(
    my_secret: &StaticSecret,
    sender_pubkey_b64: &str,
    epoch: i64,
    wrapped_key_b64: &str,
    nonce_b64: &str,
) -> Result<[u8; 32], String> {
    let wrap_key = derive_channel_wrap_key(my_secret, sender_pubkey_b64, epoch)?;
    let cipher = Aes256Gcm::new_from_slice(&wrap_key).map_err(|_| "AES-256-GCM init failed")?;

    let nonce_vec = B64
        .decode(nonce_b64.trim())
        .map_err(|e| format!("invalid wrap nonce base64: {e}"))?;
    if nonce_vec.len() != 12 {
        return Err("invalid channel wrap nonce length".to_string());
    }
    let ct = B64
        .decode(wrapped_key_b64.trim())
        .map_err(|e| format!("invalid wrapped key base64: {e}"))?;
    let aad = format!("ytec-channel-key-wrap:v1:{epoch}");
    let pt = cipher
        .decrypt(
            Nonce::from_slice(&nonce_vec),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Failed to unwrap Squadron Channel Key".to_string())?;

    if pt.len() != 32 {
        return Err("Unwrapped channel key was not 32 bytes".to_string());
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&pt);
    Ok(out)
}

/// Encrypts a squadron channel or depot thread message with the active Squadron Channel Key.
pub fn encrypt_channel_message(
    channel_key: &[u8; 32],
    epoch: i64,
    room_id: &str,
    sender_id: &str,
    plaintext: &str,
) -> Result<EncryptedChannelEnvelope, String> {
    let cipher = Aes256Gcm::new_from_slice(channel_key).map_err(|_| "AES-256-GCM init failed")?;
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let aad = format!("channel:{epoch}:{room_id}:{sender_id}");
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Channel AES-256-GCM encryption failed".to_string())?;

    Ok(EncryptedChannelEnvelope {
        epoch,
        ciphertext_b64: B64.encode(ct),
        nonce_b64: B64.encode(nonce_bytes),
    })
}

/// Decrypts an encrypted squadron channel or depot thread message.
pub fn decrypt_channel_message(
    channel_key: &[u8; 32],
    epoch: i64,
    room_id: &str,
    sender_id: &str,
    ciphertext_b64: &str,
    nonce_b64: &str,
) -> Result<String, String> {
    let cipher = Aes256Gcm::new_from_slice(channel_key).map_err(|_| "AES-256-GCM init failed")?;
    let nonce_vec = B64
        .decode(nonce_b64.trim())
        .map_err(|e| format!("invalid channel nonce base64: {e}"))?;
    if nonce_vec.len() != 12 {
        return Err("invalid channel AES-GCM nonce length".to_string());
    }
    let ct = B64
        .decode(ciphertext_b64.trim())
        .map_err(|e| format!("invalid channel ciphertext base64: {e}"))?;
    let aad = format!("channel:{epoch}:{room_id}:{sender_id}");
    let pt = cipher
        .decrypt(
            Nonce::from_slice(&nonce_vec),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "Channel decryption failed (wrong epoch key or tampered ciphertext).".to_string())?;
    String::from_utf8(pt).map_err(|_| "Decrypted channel message was not valid UTF-8".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn x25519_hkdf_aes_gcm_roundtrip_for_both_sender_and_recipient() {
        let alice = StaticSecret::from(generate_secret_bytes());
        let bob = StaticSecret::from(generate_secret_bytes());
        let alice_pub = B64.encode(PublicKey::from(&alice).to_bytes());
        let bob_pub = B64.encode(PublicKey::from(&bob).to_bytes());

        // Pairwise safety number must be identical regardless of argument order
        let sn_ab = compute_pair_safety_number_b64(&alice_pub, &bob_pub).unwrap();
        let sn_ba = compute_pair_safety_number_b64(&bob_pub, &alice_pub).unwrap();
        assert_eq!(sn_ab, sn_ba);

        let msg = "Staging 18,400t CMM Composite aboard YTEC around HIP 88323 B 3.";
        let env = encrypt_dm(&alice, &bob_pub, "uid-alice", "uid-bob", msg).unwrap();
        assert_ne!(env.ciphertext_b64, msg);

        // Bob decrypts
        let bob_plain = decrypt_dm(
            &bob,
            "uid-bob",
            "uid-alice",
            "uid-bob",
            &env.sender_pubkey_b64,
            &env.recipient_pubkey_b64,
            &env.ciphertext_b64,
            &env.nonce_b64,
        )
        .unwrap();
        assert_eq!(bob_plain, msg);

        // Alice can also decrypt her own sent message from history
        let alice_plain = decrypt_dm(
            &alice,
            "uid-alice",
            "uid-alice",
            "uid-bob",
            &env.sender_pubkey_b64,
            &env.recipient_pubkey_b64,
            &env.ciphertext_b64,
            &env.nonce_b64,
        )
        .unwrap();
        assert_eq!(alice_plain, msg);
    }

    #[test]
    fn rejects_wrong_key_tampered_ciphertext_and_swapped_aad() {
        let alice = StaticSecret::from(generate_secret_bytes());
        let bob = StaticSecret::from(generate_secret_bytes());
        let eve = StaticSecret::from(generate_secret_bytes());
        let bob_pub = B64.encode(PublicKey::from(&bob).to_bytes());

        let env = encrypt_dm(&alice, &bob_pub, "uid-alice", "uid-bob", "Classified route").unwrap();

        // Eve cannot decrypt even if she spoofs user_id
        assert!(decrypt_dm(
            &eve,
            "uid-bob",
            "uid-alice",
            "uid-bob",
            &env.sender_pubkey_b64,
            &env.recipient_pubkey_b64,
            &env.ciphertext_b64,
            &env.nonce_b64,
        )
        .is_err());

        // Swapped sender/recipient AAD must fail authentication
        assert!(decrypt_dm(
            &bob,
            "uid-bob",
            "uid-eve",
            "uid-bob",
            &env.sender_pubkey_b64,
            &env.recipient_pubkey_b64,
            &env.ciphertext_b64,
            &env.nonce_b64,
        )
        .is_err());

        // Flipped bit in ciphertext must fail authentication
        let mut ct = B64.decode(&env.ciphertext_b64).unwrap();
        ct[0] ^= 0x01;
        assert!(decrypt_dm(
            &bob,
            "uid-bob",
            "uid-alice",
            "uid-bob",
            &env.sender_pubkey_b64,
            &env.recipient_pubkey_b64,
            &B64.encode(ct),
            &env.nonce_b64,
        )
        .is_err());
    }

    #[test]
    fn wraps_unwraps_channel_key_and_enforces_epoch_forward_secrecy() {
        let architect = StaticSecret::from(generate_secret_bytes());
        let hauler = StaticSecret::from(generate_secret_bytes());
        let removed_member = StaticSecret::from(generate_secret_bytes());

        let hauler_pub = B64.encode(PublicKey::from(&hauler).to_bytes());
        let removed_pub = B64.encode(PublicKey::from(&removed_member).to_bytes());

        // Epoch 1: Architect distributes Squadron Channel Key to both hauler and removed_member
        let key_e1 = generate_channel_key_bytes();
        let wrap_hauler_e1 = wrap_channel_key(&architect, &hauler_pub, 1, &key_e1).unwrap();
        let wrap_removed_e1 = wrap_channel_key(&architect, &removed_pub, 1, &key_e1).unwrap();

        let unwrapped_hauler = unwrap_channel_key(
            &hauler,
            &wrap_hauler_e1.sender_pubkey_b64,
            1,
            &wrap_hauler_e1.wrapped_key_b64,
            &wrap_hauler_e1.nonce_b64,
        )
        .unwrap();
        assert_eq!(unwrapped_hauler, key_e1);
        assert_eq!(
            channel_key_fingerprint(&unwrapped_hauler),
            channel_key_fingerprint(&key_e1)
        );

        let unwrapped_removed = unwrap_channel_key(
            &removed_member,
            &wrap_removed_e1.sender_pubkey_b64,
            1,
            &wrap_removed_e1.wrapped_key_b64,
            &wrap_removed_e1.nonce_b64,
        )
        .unwrap();
        assert_eq!(unwrapped_removed, key_e1);

        let msg1 = encrypt_channel_message(
            &key_e1,
            1,
            "channel:colony-ops",
            "uid-arch",
            "Stage 12,000t Steel at HIP 88323 B 3.",
        )
        .unwrap();
        let dec1 = decrypt_channel_message(
            &unwrapped_hauler,
            1,
            "channel:colony-ops",
            "uid-arch",
            &msg1.ciphertext_b64,
            &msg1.nonce_b64,
        )
        .unwrap();
        assert_eq!(dec1, "Stage 12,000t Steel at HIP 88323 B 3.");

        // Swapped room AAD must fail
        assert!(decrypt_channel_message(
            &unwrapped_hauler,
            1,
            "channel:carrier-traffic",
            "uid-arch",
            &msg1.ciphertext_b64,
            &msg1.nonce_b64,
        )
        .is_err());

        // Epoch 2: Rotate key after removing removed_member (only wrapped for hauler)
        let key_e2 = generate_channel_key_bytes();
        let wrap_hauler_e2 = wrap_channel_key(&architect, &hauler_pub, 2, &key_e2).unwrap();
        let msg2 = encrypt_channel_message(
            &key_e2,
            2,
            "channel:colony-ops",
            "uid-arch",
            "New HIP 88536 depot priority.",
        )
        .unwrap();

        // Removed member cannot unwrap hauler's Epoch 2 envelope or decrypt Epoch 2 message with Epoch 1 key
        assert!(unwrap_channel_key(
            &removed_member,
            &wrap_hauler_e2.sender_pubkey_b64,
            2,
            &wrap_hauler_e2.wrapped_key_b64,
            &wrap_hauler_e2.nonce_b64,
        )
        .is_err());
        assert!(decrypt_channel_message(
            &unwrapped_removed,
            2,
            "channel:colony-ops",
            "uid-arch",
            &msg2.ciphertext_b64,
            &msg2.nonce_b64,
        )
        .is_err());
    }

    #[test]
    fn e2ee_keyring_account_scopes_per_user_and_preserves_local_default() {
        assert_eq!(e2ee_keyring_account_for_user("local:default"), E2EE_KEYRING_ACCOUNT);
        assert_eq!(e2ee_keyring_account_for_user(""), E2EE_KEYRING_ACCOUNT);
        assert_eq!(
            e2ee_keyring_account_for_user("3102323f-3246-474a-a44c-a0c45e704f80"),
            "ytec_e2ee_x25519_privkey:3102323f-3246-474a-a44c-a0c45e704f80"
        );
        assert_ne!(
            e2ee_keyring_account_for_user("uid-dylan"),
            e2ee_keyring_account_for_user("uid-test")
        );
    }

    #[test]
    fn pbkdf2_hmac_sha256_matches_rfc6070_vectors() {
        // RFC 6070 / standard PBKDF2-HMAC-SHA256 test vector: password="password", salt="salt", c=1
        let dk1 = pbkdf2_hmac_sha256_32(b"password", b"salt", 1);
        let hex1: String = dk1.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex1,
            "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
        );

        // c=2
        let dk2 = pbkdf2_hmac_sha256_32(b"password", b"salt", 2);
        let hex2: String = dk2.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex2,
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
    }

    #[test]
    fn key_backup_seals_and_recovers_identical_identity_and_rejects_wrong_passphrase() {
        let original = StaticSecret::from(generate_secret_bytes());
        let expected_pub = B64.encode(PublicKey::from(&original).to_bytes());
        let uid = "3102323f-3246-474a-a44c-a0c45e704f80";

        // Use min allowed iterations in unit test for speed while testing real AES-GCM + PBKDF2 path
        let env = seal_identity_backup(uid, &original, "correct-horse-battery", 100_000).unwrap();
        assert_eq!(env.pubkey_b64, expected_pub);
        assert_ne!(env.ciphertext_b64, B64.encode(original.as_bytes()));

        let (recovered_raw, info) =
            open_identity_backup(uid, &env, "correct-horse-battery").unwrap();
        assert_eq!(recovered_raw, *original.as_bytes());
        assert_eq!(info.public_key_b64, expected_pub);

        // Wrong passphrase must fail cleanly
        assert!(open_identity_backup(uid, &env, "wrong-passphrase-123").is_err());
        // Different user_id AAD must fail cleanly
        assert!(open_identity_backup("other-user-id", &env, "correct-horse-battery").is_err());
    }
}

const SERVICE_NAME: &str = "YTEC.YKE-Network";
const LEGACY_SERVICE_NAME: &str = "YTEC.AI-Relic";
/// Windows Credential Manager enforces a strict UTF-16 credential blob limit
/// (2560 bytes / 1280 UTF-16 code units in keyring-rs). Keeping each chunk
/// well below that ceiling lets large Supabase/Frontier OAuth JWT payloads
/// store cleanly in Windows Credential Manager without ever hitting the cap.
const MAX_CHUNK_CHARS: usize = 800;
const CHUNK_MANIFEST_PREFIX: &str = "__CHUNKED__:";

fn chunk_account_name(account: &str, idx: usize) -> String {
    format!("{account}__chunk_{idx}")
}

fn split_utf8_chunks(secret: &str, max_chars: usize) -> Vec<String> {
    if secret.is_empty() {
        return vec![String::new()];
    }
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut count = 0usize;
    for ch in secret.chars() {
        current.push(ch);
        count += 1;
        if count >= max_chars {
            chunks.push(std::mem::take(&mut current));
            count = 0;
        }
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

fn parse_chunk_count(raw: &str) -> Option<usize> {
    raw.strip_prefix(CHUNK_MANIFEST_PREFIX)?.parse::<usize>().ok()
}

fn delete_single_for(service: &str, account: &str) -> Result<(), String> {
    let entry =
        keyring::Entry::new(service, account).map_err(|e| format!("keyring entry: {e}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("keyring delete {account}: {e}")),
    }
}

fn delete_single(account: &str) -> Result<(), String> {
    delete_single_for(SERVICE_NAME, account)
}

fn load_secret_from_service(service: &str, account: &str) -> Option<String> {
    let entry = keyring::Entry::new(service, account).ok()?;
    let raw = entry.get_password().ok()?;
    if let Some(count) = parse_chunk_count(&raw) {
        let mut combined = String::with_capacity(count * MAX_CHUNK_CHARS);
        for idx in 0..count {
            let chunk_acc = chunk_account_name(account, idx);
            let chunk_entry = keyring::Entry::new(service, &chunk_acc).ok()?;
            let part = chunk_entry.get_password().ok()?;
            combined.push_str(&part);
        }
        Some(combined)
    } else {
        Some(raw)
    }
}

fn resolve_with_legacy_promotion<FPrimary, FLegacy, FPromote>(
    read_primary: FPrimary,
    read_legacy: FLegacy,
    mut promote: FPromote,
) -> Option<String>
where
    FPrimary: FnOnce() -> Option<String>,
    FLegacy: FnOnce() -> Option<String>,
    FPromote: FnMut(&str),
{
    if let Some(val) = read_primary() {
        return Some(val);
    }
    let legacy = read_legacy()?;
    promote(&legacy);
    Some(legacy)
}

pub fn store_secret(account: &str, secret: &str) -> Result<(), String> {
    // Clean up any previous chunk slots before rewriting.
    let prev_chunks = keyring::Entry::new(SERVICE_NAME, account)
        .ok()
        .and_then(|e| e.get_password().ok())
        .and_then(|raw| parse_chunk_count(&raw))
        .unwrap_or(0);

    let char_count = secret.chars().count();
    if char_count <= MAX_CHUNK_CHARS {
        let entry = keyring::Entry::new(SERVICE_NAME, account)
            .map_err(|e| format!("keyring entry: {e}"))?;
        entry
            .set_password(secret)
            .map_err(|e| format!("keyring store {account}: {e}"))?;
        for idx in 0..prev_chunks {
            let _ = delete_single(&chunk_account_name(account, idx));
        }
        return Ok(());
    }

    let chunks = split_utf8_chunks(secret, MAX_CHUNK_CHARS);
    for (idx, chunk) in chunks.iter().enumerate() {
        let chunk_acc = chunk_account_name(account, idx);
        let entry = keyring::Entry::new(SERVICE_NAME, &chunk_acc)
            .map_err(|e| format!("keyring entry: {e}"))?;
        entry
            .set_password(chunk)
            .map_err(|e| format!("keyring store {chunk_acc}: {e}"))?;
    }
    // Remove leftover chunks if the new payload shrank.
    for idx in chunks.len()..prev_chunks {
        let _ = delete_single(&chunk_account_name(account, idx));
    }

    let manifest = format!("{CHUNK_MANIFEST_PREFIX}{}", chunks.len());
    let entry =
        keyring::Entry::new(SERVICE_NAME, account).map_err(|e| format!("keyring entry: {e}"))?;
    entry
        .set_password(&manifest)
        .map_err(|e| format!("keyring store {account}: {e}"))
}

pub fn load_secret(account: &str) -> Option<String> {
    resolve_with_legacy_promotion(
        || load_secret_from_service(SERVICE_NAME, account),
        || load_secret_from_service(LEGACY_SERVICE_NAME, account),
        |legacy| {
            let _ = store_secret(account, legacy);
        },
    )
}

fn delete_secret_from_service(service: &str, account: &str) -> Result<(), String> {
    let prev_chunks = keyring::Entry::new(service, account)
        .ok()
        .and_then(|e| e.get_password().ok())
        .and_then(|raw| parse_chunk_count(&raw))
        .unwrap_or(0);
    for idx in 0..prev_chunks {
        delete_single_for(service, &chunk_account_name(account, idx))?;
    }
    delete_single_for(service, account)
}

pub fn delete_secret(account: &str) -> Result<(), String> {
    let primary_res = delete_secret_from_service(SERVICE_NAME, account);
    let _ = delete_secret_from_service(LEGACY_SERVICE_NAME, account);
    primary_res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_and_reassembles_large_utf8_oauth_payloads_within_windows_limit() {
        let sample = "jwt_part_🚀_".repeat(400); // > 4800 chars, multibyte UTF-8
        let chunks = split_utf8_chunks(&sample, MAX_CHUNK_CHARS);
        assert!(chunks.len() >= 6);
        for c in &chunks {
            assert!(c.chars().count() <= MAX_CHUNK_CHARS);
            // UTF-16 encoded byte length must remain strictly below 2560
            assert!(c.encode_utf16().count() * 2 < 2560);
        }
        let reassembled: String = chunks.concat();
        assert_eq!(reassembled, sample);
        assert_eq!(parse_chunk_count("__CHUNKED__:7"), Some(7));
        assert_eq!(parse_chunk_count("plain_secret"), None);
    }

    #[test]
    fn promotes_legacy_secret_into_primary_service_when_missing() {
        let mut promoted: Option<String> = None;
        let resolved = resolve_with_legacy_promotion(
            || None,
            || Some("legacy_e2ee_key".to_string()),
            |val| promoted = Some(val.to_string()),
        );
        assert_eq!(resolved.as_deref(), Some("legacy_e2ee_key"));
        assert_eq!(promoted.as_deref(), Some("legacy_e2ee_key"));

        // When primary already exists, legacy is not promoted over it.
        let mut promoted2: Option<String> = None;
        let resolved2 = resolve_with_legacy_promotion(
            || Some("primary_key".to_string()),
            || Some("stale_legacy_key".to_string()),
            |val| promoted2 = Some(val.to_string()),
        );
        assert_eq!(resolved2.as_deref(), Some("primary_key"));
        assert!(promoted2.is_none());
    }
}

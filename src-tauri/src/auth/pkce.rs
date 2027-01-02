use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Duration;
use url::Url;

#[derive(Debug, Clone)]
pub struct PkcePair {
    pub verifier: String,
    pub challenge: String,
    pub state: String,
}

/// Generates an RFC 7636 PKCE verifier, S256 challenge, and CSRF state token.
pub fn generate_pkce_pair() -> PkcePair {
    let mut verifier_bytes = [0u8; 32];
    let mut state_bytes = [0u8; 16];
    let mut rng = rand::thread_rng();
    rng.fill_bytes(&mut verifier_bytes);
    rng.fill_bytes(&mut state_bytes);

    let verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(digest);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);

    PkcePair {
        verifier,
        challenge,
        state,
    }
}

pub fn generate_random_bearer_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

#[derive(Debug, Clone)]
pub struct OAuthCallbackResult {
    pub code: String,
    pub state: Option<String>,
}

/// Binds an ephemeral loopback listener on 127.0.0.1:0 for OAuth2 PKCE redirect capture.
pub fn bind_loopback_listener() -> Result<(TcpListener, String), String> {
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bind loopback callback: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("loopback addr: {e}"))?
        .port();
    Ok((listener, format!("http://127.0.0.1:{port}/callback")))
}

/// Binds a fixed loopback port (e.g. 47325) for providers like Frontier cAPI that require
/// an exact pre-registered Redirect URI (`http://127.0.0.1:47325/callback`).
pub fn bind_fixed_loopback_listener(port: u16) -> Result<(TcpListener, String), String> {
    let listener = TcpListener::bind(("127.0.0.1", port))
        .map_err(|e| format!("bind fixed loopback callback on 127.0.0.1:{port}: {e}"))?;
    Ok((listener, format!("http://127.0.0.1:{port}/callback")))
}

/// Waits up to `timeout_secs` for the browser OAuth redirect and extracts `code` + `state`.
pub fn wait_for_oauth_callback(
    listener: TcpListener,
    expected_state: Option<&str>,
    timeout_secs: u64,
) -> Result<OAuthCallbackResult, String> {
    listener
        .set_nonblocking(false)
        .map_err(|e| format!("set blocking: {e}"))?;

    let deadline = std::time::Instant::now() + Duration::from_secs(timeout_secs);
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("set nonblocking: {e}"))?;

    let mut stream = loop {
        match listener.accept() {
            Ok((s, _)) => break s,
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if std::time::Instant::now() >= deadline {
                    return Err("OAuth sign-in timed out waiting for browser callback.".to_string());
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(e) => return Err(format!("loopback accept failed: {e}")),
        }
    };

    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut req_buf = [0u8; 4096];
    let n = stream
        .read(&mut req_buf)
        .map_err(|e| format!("read callback request: {e}"))?;
    let req_str = String::from_utf8_lossy(&req_buf[..n]);
    let first_line = req_str.lines().next().unwrap_or("");
    let path_part = first_line.split_whitespace().nth(1).unwrap_or("/");

    let parsed = Url::parse(&format!("http://127.0.0.1{path_part}"))
        .map_err(|e| format!("parse callback url: {e}"))?;

    let mut code = None;
    let mut state = None;
    let mut oauth_err = None;
    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error_description" | "error" => oauth_err = Some(v.into_owned()),
            _ => {}
        }
    }

    let html = if oauth_err.is_none() && code.is_some() {
        "<html><body style='background:#090A0D;color:#E6E8EE;font-family:monospace;padding:40px'><h3>YKE TECHNOLOGIES // YKE NETWORK</h3><p style='color:#3B9EFF'>Authentication link established. You may close this tab and return to YKE Network.</p></body></html>"
    } else {
        "<html><body style='background:#090A0D;color:#E6E8EE;font-family:monospace;padding:40px'><h3>YKE TECHNOLOGIES // YKE NETWORK</h3><p style='color:#D93848'>Authentication did not complete. Return to YKE Network for details.</p></body></html>"
    };
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();

    if let Some(err) = oauth_err {
        return Err(format!("OAuth provider returned error: {err}"));
    }
    if let Some(exp) = expected_state {
        if state.as_deref() != Some(exp) {
            return Err("OAuth CSRF state mismatch; aborting authentication.".to_string());
        }
    }
    let code = code.ok_or_else(|| "Missing authorization code in callback.".to_string())?;
    Ok(OAuthCallbackResult { code, state })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_s256() {
        let pair = generate_pkce_pair();
        assert!(pair.verifier.len() >= 43);
        let expected = URL_SAFE_NO_PAD.encode(Sha256::digest(pair.verifier.as_bytes()));
        assert_eq!(pair.challenge, expected);
        assert_ne!(pair.verifier, pair.challenge);
    }
}

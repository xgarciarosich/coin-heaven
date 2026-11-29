//! Saving a picture the UI drew, such as the year's summary card.
//!
//! The webview has no file access of its own. It draws the picture, the person
//! chooses where it goes in the system save dialog, and this writes it there.
//! Only a PNG goes through, only to a `.png` path, and only up to a size no
//! summary card comes near.

use crate::error::{AppError, AppResult};
use base64::Engine as _;
use std::path::PathBuf;

const MAX_BYTES: usize = 20 * 1024 * 1024;
const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";

fn check(path: &str, data_b64: &str) -> AppResult<(PathBuf, Vec<u8>)> {
    let p = PathBuf::from(path);
    let is_png = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("png"));
    if !is_png {
        return Err(AppError::Invalid(
            "the picture must be saved as a .png file".into(),
        ));
    }
    if !p.parent().is_some_and(|d| d.is_dir()) {
        return Err(AppError::Invalid(
            "the folder for the picture does not exist".into(),
        ));
    }
    if data_b64.len() > MAX_BYTES * 4 / 3 + 4 {
        return Err(AppError::Invalid("the picture is too large".into()));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_b64)
        .map_err(|_| AppError::Invalid("the picture could not be read".into()))?;
    if !bytes.starts_with(PNG_MAGIC) {
        return Err(AppError::Invalid("the picture could not be read".into()));
    }
    Ok((p, bytes))
}

#[tauri::command]
pub fn picture_save_png(path: String, data_b64: String) -> AppResult<()> {
    let (p, bytes) = check(&path, &data_b64)?;
    std::fs::write(&p, bytes)
        .map_err(|e| AppError::Other(format!("cannot write {}: {e}", p.display())))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b64(b: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(b)
    }

    #[test]
    fn only_a_png_to_a_png_path_gets_through() {
        let dir = std::env::temp_dir();
        let png = [PNG_MAGIC, b"rest"].concat();
        let ok = dir.join("card.png");
        assert!(check(ok.to_str().unwrap(), &b64(&png)).is_ok());
        assert!(check(dir.join("card.exe").to_str().unwrap(), &b64(&png)).is_err());
        assert!(check(ok.to_str().unwrap(), &b64(b"not a picture")).is_err());
        assert!(check(ok.to_str().unwrap(), "%%%").is_err());
        assert!(check("/no/such/folder/card.png", &b64(&png)).is_err());
    }
}

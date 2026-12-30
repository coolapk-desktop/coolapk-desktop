include!("core_modules.rs");

pub mod android_notifications;
pub mod commands;
#[cfg(desktop)]
mod image_fallback;
#[cfg(windows)]
mod equipment_cookie_windows;
pub mod desktop_update;

#![cfg(feature = "native")]

pub mod agent_bridge;
pub mod coolapk;
pub mod diagnostics;
mod performance_diagnostics;
pub mod download_manager;
mod windows_tile;
mod system_theme;
#[cfg(desktop)]
mod web;
#[cfg(desktop)]
#[path = "coolapk/web_commands.rs"]
mod web_commands;

use coolapk::client::CoolapkClient;
use coolapk::commands::{get_user_plugins, save_user_plugins, claim_user_plugin};
use coolapk::commands::{
    AppState, add_config_compare, add_goods_to_goods_list, add_to_black_list, set_user_blocked,
    bind_feed_to_goods_list, change_product_follow_status, change_product_wish_status, change_rating_status, create_product_rating, check_login_info,
    check_login_status, clean_expired_cache, clear_app_cache, clear_user_cookie,
    get_account_privacy, update_account_privacy, get_home_blocked_nodes, set_home_blocked_node, get_cloud_blocked_keywords, set_cloud_blocked_keyword,
    change_second_hand_price, close_second_hand_listing, get_second_hand_categories, get_second_hand_location, second_hand_agreement,
    close_login_window, create_answer, create_export_directory, create_feed, create_forward, create_goods_list, create_product_album,
    set_feed_visibility, set_feed_reply_control, set_feed_reply_top, set_feed_reply_hidden,
    clear_view_history, delete_view_history, set_user_feed_top, delete_feed, delete_goods_list_items, delete_reply, download_update, start_apk_download,
    pause_apk_download, cancel_apk_download, delete_apk_download_file, open_apk_download_directory, install_apk_download,
    edit_goods_list,
    edit_goods_list_item, export_json_file, favorite_apk, favorite_feed, fetch_external_page, set_apk_follow,
    follow_collection, follow_dyh, follow_live, follow_tag, follow_user, get_album_detail, get_album_list,
    create_album, edit_album, add_album_apk, delete_album_apk,
    get_album_replies, get_apk_discoverers, get_apk_feeds, get_apk_gift_list, get_apk_qr,
    get_apk_rating_user_list, get_apk_recommend_list, get_apk_url, get_apk_related_apps,
    get_app_detail, get_apk_categories, get_apk_category_items, get_apk_comments, get_app_list, get_black_list, get_board_feeds, get_cache_info,
    get_collection_detail, get_collection_item_list, get_collection_list, create_collection,
    update_collection, delete_collection, remove_collection_item, clear_collection_invalid_items,
    cleanup_update_packages, is_update_package_available, take_update_install_error,
    get_feed_collection_status, get_apk_collection_status, get_cool_picture_rank, get_download_directory,
    get_device_feed_list, get_device_info, get_digest_feeds, get_download_version_list,
    get_discovery_config, get_discovery_page_data, get_live_detail,
    get_dyh_detail, get_dyh_feeds, get_dyh_list, get_dyh_follow_list, get_dyh_subscribe_list,
    get_feed_share_dyh_list, share_feed_to_dyh, get_dyh_editor_list, get_editor_choice_feeds, get_event_detail, get_event_list, get_fans_user_list,
    get_favorite_list, get_feed_change_history, get_feed_detail, get_public_feed_detail, get_editable_feed, update_feed, get_feed_forward_list,
    get_feed_like_list, get_feed_replies, get_follow_user_list, get_following_feeds, get_game_list,
    get_goods_detail, get_goods_list, get_goods_list_types, get_goods_search_hot_words,
    edit_goods_store, get_goods_store_items, get_headline_feeds, get_hit_history, get_hot_feeds, get_hot_replies,
    get_spam_feed_list, get_hidden_replies, get_followed_topics,
    get_hot_topics,
    get_blocked_users, get_image_data_url, get_index_v8_entities_paged, get_index_v8_feeds, get_index_v8_feeds_paged, get_latest_feeds, get_limit_list, get_live_photo_video_header,
    get_goods_list_items, get_home_tab_config, get_load_config, get_my_goods_feeds,
    get_my_product_list, get_node_feeds, get_notification_count, get_emoji_pictures, clear_notification_count, delete_all_notifications, get_notifications, get_picture_list,
    get_product_albums, get_product_brand_list, get_product_category_list, get_product_config,
    get_product_detail, get_product_detail_by_name, get_product_feeds, get_product_list, get_product_brand_products, get_secondhand_brand_list, get_secondhand_product_list,
    get_product_media_list, get_product_rating_chart, get_product_rating_list, get_product_subtab_feeds, get_question_answers, get_related_questions,
    follow_question, unfollow_question, invite_question_answer,
    get_user_product_albums,
    get_hot_searches, get_rank_feeds, get_recent_history, get_reply_detail, get_search_suggestions,
    resolve_live_photo_video, resolve_video_url,
    get_search_suggestions_app, get_secondhand_feeds, get_sub_replies, get_tab_config,
    update_home_tab_config, update_user_profile, update_user_cover, change_avatar,
    create_topic, search_rating_targets, get_topic_detail, get_topic_detail_v7, get_topic_feeds, get_topic_tab_data, get_topic_hub_data, get_topic_rating_list, get_topic_rating_chart, get_update_list,
    get_user_cookie, get_user_feeds, get_user_follow_nodes, get_user_forum_follow_list, get_user_like_list, get_user_album_list, get_user_profile, get_user_rating_list,
    get_user_qr_image, get_user_space, get_public_user_space, get_public_user_profile, get_user_tab_data, get_user_remark_list, get_vote_comments, get_vote_option_users, create_user_vote, get_update_distribution, install_update, like_collection, like_feed, like_reply, list_accounts,
    list_chat_history, delete_message_chat, set_message_chat_top, list_messages, get_recent_chat_users, login_as, login_by_account, login_by_mobile,
    open_cache_directory, open_image_in_system_viewer, open_login_webview, open_url, persist_current_account, quit_app, sync_login_webview,
    read_message, remove_account, remove_from_black_list, reply_feed,
    comment_apk,
    cancel_follower, special_follow_user, update_user_remark,
    save_account, save_cookie_securely, save_file, save_image, save_image_data_url, search_albums, search_all, search_apks, search_by_type,
    search_apks_by_developer, search_apks_by_tag, search_feed_topics, search_feeds, search_games,
    search_goods, search_tags, search_users, send_private_feed_card, send_private_image, send_private_message, send_sms_vcode,
    remove_config_compare, get_product_wish_list, get_product_buy_list,
    unfavorite_apk, unfavorite_feed, unfollow_collection, unfollow_dyh, unfollow_live, unfollow_tag,
    update_collection_item,
    unfollow_user, unlike_collection, unlike_feed, unlike_reply, update_device_profile, upload_image,
    vote_goods_list_item,
};
use download_manager::{DownloadManager, apk_download_partial_exists};
use diagnostics::{get_diagnostic_logs, get_diagnostic_logs_tail, clear_diagnostic_logs, get_diagnostic_verbose, set_diagnostic_verbose};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri::Manager;
#[cfg(desktop)]
use tauri::WindowEvent;

const PORTABLE_UPDATE_HELPER_ARG: &str = "--coolapk-apply-portable-update";

/// 单文件版更新时，新版本可执行文件先作为极小的更新助手启动。
/// 它在旧进程退出、目标文件解除锁定后替换原文件并重新启动应用。
pub fn try_run_portable_update_helper() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(PORTABLE_UPDATE_HELPER_ARG)) {
        return false;
    }

    #[cfg(target_os = "windows")]
    if let (Some(parent_pid), Some(target)) = (args.next(), args.next()) {
        let parent_pid = parent_pid.to_string_lossy().parse::<u32>();
        if let Ok(parent_pid) = parent_pid {
            let target = std::path::PathBuf::from(target);
            if let Err(error) = apply_portable_update(parent_pid, target.clone()) {
                let log_path = std::env::temp_dir().join("coolapk-desktop-portable-update.log");
                let _ = std::fs::write(log_path, error);
                let _ = std::process::Command::new(target).spawn();
            }
        }
    }
    true
}

#[cfg(target_os = "windows")]
fn apply_portable_update(parent_pid: u32, target: std::path::PathBuf) -> Result<(), String> {
    use std::time::Duration;
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};

    let staged = std::env::current_exe()
        .and_then(std::fs::canonicalize)
        .map_err(|error| format!("无法定位便携版更新文件：{error}"))?;
    let update_dir = std::env::temp_dir().join("coolapk-desktop-update");
    let update_dir = update_dir
        .canonicalize()
        .map_err(|error| format!("更新目录不存在：{error}"))?;
    if !staged.starts_with(&update_dir) {
        return Err("拒绝从应用更新目录外执行便携版替换".to_string());
    }

    let target = target
        .canonicalize()
        .map_err(|error| format!("无法定位待更新程序：{error}"))?;
    if target == staged
        || !target
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|value| value.eq_ignore_ascii_case("exe"))
    {
        return Err("便携版更新目标无效".to_string());
    }

    let file_name = target
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "便携版更新目标文件名无效".to_string())?;
    let nonce = std::process::id();
    let replacement = target.with_file_name(format!(".{file_name}.update-{nonce}"));
    let backup = target.with_file_name(format!(".{file_name}.backup-{nonce}"));
    std::fs::copy(&staged, &replacement)
        .map_err(|error| format!("准备便携版更新失败：{error}"))?;

    // 等待旧进程彻底退出，避免重启后的新进程被旧版单实例插件拦截。
    unsafe {
        if let Ok(process) = OpenProcess(PROCESS_SYNCHRONIZE, false, parent_pid) {
            let wait_result = WaitForSingleObject(process, 120_000);
            let _ = CloseHandle(process);
            if wait_result != WAIT_OBJECT_0 {
                let _ = std::fs::remove_file(&replacement);
                return Err("等待旧版退出超时".to_string());
            }
        }
    }

    let mut last_error = None;
    for _ in 0..40 {
        match std::fs::rename(&target, &backup) {
            Ok(()) => {
                if let Err(error) = std::fs::rename(&replacement, &target) {
                    let _ = std::fs::rename(&backup, &target);
                    let _ = std::fs::remove_file(&replacement);
                    return Err(format!("替换便携版失败：{error}"));
                }
                if let Err(error) = std::process::Command::new(&target).spawn() {
                    let _ = std::fs::remove_file(&target);
                    let _ = std::fs::rename(&backup, &target);
                    return Err(format!("重新启动新版失败，已回滚：{error}"));
                }
                let _ = std::fs::remove_file(&backup);
                return Ok(());
            }
            Err(error) => last_error = Some(error),
        }
        std::thread::sleep(Duration::from_millis(250));
    }

    let _ = std::fs::remove_file(&replacement);
    Err(format!(
        "等待旧版退出超时：{}",
        last_error
            .map(|error| error.to_string())
            .unwrap_or_else(|| "目标文件仍被占用".to_string())
    ))
}

static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(false);
static START_MINIMIZED: AtomicBool = AtomicBool::new(false);
static REMEMBER_WINDOW_STATE: AtomicBool = AtomicBool::new(true);
static ALWAYS_ON_TOP: AtomicBool = AtomicBool::new(false);

/// 恢复主窗口，供托盘、单实例和 macOS Dock 重新打开事件共用。
#[cfg(desktop)]
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct WindowState {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg(desktop)]
struct ScreenRect {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

static WINDOW_STATE: Mutex<Option<WindowState>> = Mutex::new(None);
// 最大化状态独立保存，WINDOW_STATE 始终保留可还原的普通窗口几何信息。
static WINDOW_MAXIMIZED: AtomicBool = AtomicBool::new(false);
// 拖动窗口会连续触发 Moved/Resized；用修订号合并事件，在最后一次变化后再落盘。
#[cfg(desktop)]
static WINDOW_STATE_REVISION: AtomicU64 = AtomicU64::new(0);
#[cfg(desktop)]
static WINDOW_STATE_SAVE_SCHEDULED: AtomicBool = AtomicBool::new(false);
static STARTUP_STATE_LOCK: Mutex<()> = Mutex::new(());
static STARTUP_STATE_TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

const STARTUP_STATE_FILE: &str = "startup_state.json";
const MIN_WINDOW_W: u32 = 800;
const MIN_WINDOW_H: u32 = 600;

fn startup_state_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    Some(dir.join(STARTUP_STATE_FILE))
}

fn update_startup_state_file<F>(
    path: &std::path::Path,
    fallback: serde_json::Value,
    update: F,
) -> Result<(), String>
where
    F: FnOnce(&mut serde_json::Value),
{
    let _lock = STARTUP_STATE_LOCK
        .lock()
        .map_err(|_| "启动状态锁已损坏".to_string())?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    let mut state: serde_json::Value = std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or(fallback);
    if !state.is_object() {
        state = serde_json::json!({});
    }
    update(&mut state);
    let raw = serde_json::to_string_pretty(&state).map_err(|error| error.to_string())?;
    atomic_write_startup_state(path, raw.as_bytes())
}

fn atomic_write_startup_state(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;

    let file_name = path
        .file_name()
        .ok_or_else(|| "启动状态文件路径无效".to_string())?;
    let sequence = STARTUP_STATE_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let mut temp_name = file_name.to_os_string();
    temp_name.push(format!(".{}-{nonce}-{sequence}.tmp", std::process::id()));
    let temp_path = path.with_file_name(temp_name);
    let mut temp_file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .map_err(|error| format!("创建启动状态临时文件失败：{error}"))?;
    if let Err(error) = temp_file
        .write_all(bytes)
        .and_then(|_| temp_file.flush())
        .and_then(|_| temp_file.sync_all())
    {
        drop(temp_file);
        let _ = std::fs::remove_file(&temp_path);
        return Err(format!("写入启动状态临时文件失败：{error}"));
    }
    drop(temp_file);

    if let Err(error) = replace_startup_state_file(&temp_path, path) {
        let _ = std::fs::remove_file(&temp_path);
        return Err(error);
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn replace_startup_state_file(temp_path: &std::path::Path, path: &std::path::Path) -> Result<(), String> {
    std::fs::rename(temp_path, path).map_err(|error| format!("替换启动状态文件失败：{error}"))
}

#[cfg(target_os = "windows")]
fn replace_startup_state_file(temp_path: &std::path::Path, path: &std::path::Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Storage::FileSystem::{
        MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH, MoveFileExW,
    };
    use windows::core::PCWSTR;

    let source: Vec<u16> = temp_path.as_os_str().encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        MoveFileExW(
            PCWSTR(source.as_ptr()),
            PCWSTR(target.as_ptr()),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    }
    .map_err(|error| format!("替换启动状态文件失败：{error}"))
}

/// 合并写入窗口几何信息，保留已有的启动参数（静默启动/记忆窗口/置顶）
fn persist_window_geometry(app: &tauri::AppHandle, state: WindowState) {
    let path = match startup_state_path(app) {
        Some(p) => p,
        None => return,
    };
    let fallback = serde_json::json!({
        "start_minimized": START_MINIMIZED.load(Ordering::SeqCst),
        "remember_window_state": REMEMBER_WINDOW_STATE.load(Ordering::SeqCst),
        "always_on_top": ALWAYS_ON_TOP.load(Ordering::SeqCst)
    });
    if let Err(error) = update_startup_state_file(&path, fallback, |flags| {
        write_saved_window_state(flags, state, WINDOW_MAXIMIZED.load(Ordering::SeqCst))
    }) {
        log::warn!("保存窗口状态失败：{error}");
    }
}

// 最大化标记与普通窗口几何信息一起写入，保留同一文件里的其他启动设置。
fn write_saved_window_state(flags: &mut serde_json::Value, state: WindowState, maximized: bool) {
    flags["x"] = serde_json::json!(state.x);
    flags["y"] = serde_json::json!(state.y);
    flags["w"] = serde_json::json!(state.w);
    flags["h"] = serde_json::json!(state.h);
    flags["maximized"] = serde_json::json!(maximized);
}

fn cached_window_state() -> Option<WindowState> {
    WINDOW_STATE
        .lock()
        .ok()
        .and_then(|guard| *guard)
        .filter(|state| state.w >= MIN_WINDOW_W && state.h >= MIN_WINDOW_H)
}

#[cfg(desktop)]
fn parse_saved_window_state(flags: &serde_json::Value) -> Option<WindowState> {
    let x: i32 = flags.get("x")?.as_i64()?.try_into().ok()?;
    let y: i32 = flags.get("y")?.as_i64()?.try_into().ok()?;
    let w: u32 = flags.get("w")?.as_u64()?.try_into().ok()?;
    let h: u32 = flags.get("h")?.as_u64()?.try_into().ok()?;
    if w < MIN_WINDOW_W || h < MIN_WINDOW_H {
        return None;
    }
    Some(WindowState { x, y, w, h })
}

#[cfg(desktop)]
fn intersection_size(window: WindowState, screen: ScreenRect) -> (u32, u32) {
    let left = i64::from(window.x).max(i64::from(screen.x));
    let top = i64::from(window.y).max(i64::from(screen.y));
    let right = (i64::from(window.x) + i64::from(window.w))
        .min(i64::from(screen.x) + i64::from(screen.w));
    let bottom = (i64::from(window.y) + i64::from(window.h))
        .min(i64::from(screen.y) + i64::from(screen.h));
    (
        right.saturating_sub(left).max(0) as u32,
        bottom.saturating_sub(top).max(0) as u32,
    )
}

#[cfg(desktop)]
fn restore_window_rect(
    saved: WindowState,
    screens: &[ScreenRect],
    primary: Option<ScreenRect>,
) -> WindowState {
    const MIN_VISIBLE: u32 = 64;
    if screens.is_empty() {
        return saved;
    }

    let visible_screen = screens
        .iter()
        .copied()
        .filter_map(|screen| {
            let (visible_w, visible_h) = intersection_size(saved, screen);
            (visible_w >= MIN_VISIBLE && visible_h >= MIN_VISIBLE)
                .then_some((u64::from(visible_w) * u64::from(visible_h), screen))
        })
        .max_by_key(|(area, _)| *area)
        .map(|(_, screen)| screen);
    let screen = visible_screen.or(primary).unwrap_or(screens[0]);
    let width = saved.w.clamp(MIN_WINDOW_W, screen.w.max(MIN_WINDOW_W));
    let height = saved.h.clamp(MIN_WINDOW_H, screen.h.max(MIN_WINDOW_H));

    let (x, y) = if visible_screen.is_some() {
        let min_x = i64::from(screen.x) - i64::from(width) + i64::from(MIN_VISIBLE);
        let max_x = i64::from(screen.x) + i64::from(screen.w) - i64::from(MIN_VISIBLE);
        let min_y = i64::from(screen.y) - i64::from(height) + i64::from(MIN_VISIBLE);
        let max_y = i64::from(screen.y) + i64::from(screen.h) - i64::from(MIN_VISIBLE);
        (
            i64::from(saved.x).clamp(min_x, max_x) as i32,
            i64::from(saved.y).clamp(min_y, max_y) as i32,
        )
    } else {
        (
            (i64::from(screen.x) + (i64::from(screen.w) - i64::from(width)) / 2) as i32,
            (i64::from(screen.y) + (i64::from(screen.h) - i64::from(height)) / 2) as i32,
        )
    };

    WindowState {
        x,
        y,
        w: width,
        h: height,
    }
}

pub(crate) fn persist_current_window_geometry(app: &tauri::AppHandle) {
    if !REMEMBER_WINDOW_STATE.load(Ordering::SeqCst) {
        return;
    }
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    // 最小化到任务栏时保留此前状态，避免将最小化尺寸或最大化尺寸写入普通窗口记录。
    let minimized = window.is_minimized().unwrap_or(false);
    if !minimized {
        if let Ok(maximized) = window.is_maximized() { WINDOW_MAXIMIZED.store(maximized, Ordering::SeqCst); }
    }
    let state = if minimized || WINDOW_MAXIMIZED.load(Ordering::SeqCst) {
        cached_window_state()
    } else { match (window.outer_position(), window.inner_size()) {
        (Ok(pos), Ok(size)) if size.width >= MIN_WINDOW_W && size.height >= MIN_WINDOW_H => {
            Some(WindowState {
                x: pos.x,
                y: pos.y,
                w: size.width,
                h: size.height,
            })
        }
        _ => cached_window_state(),
    } };
    if let Some(state) = state {
        persist_window_geometry(app, state);
    }
}

#[cfg(desktop)]
fn schedule_window_state_persistence(app: tauri::AppHandle) {
    if !REMEMBER_WINDOW_STATE.load(Ordering::SeqCst) {
        return;
    }

    WINDOW_STATE_REVISION.fetch_add(1, Ordering::SeqCst);
    if WINDOW_STATE_SAVE_SCHEDULED
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    tauri::async_runtime::spawn(async move {
        loop {
            let revision = WINDOW_STATE_REVISION.load(Ordering::SeqCst);
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            if WINDOW_STATE_REVISION.load(Ordering::SeqCst) != revision {
                continue;
            }

            // 先解除排队标记，避免保存期间恰好到来的最后一次事件丢失。
            WINDOW_STATE_SAVE_SCHEDULED.store(false, Ordering::SeqCst);
            persist_current_window_geometry(&app);

            if WINDOW_STATE_REVISION.load(Ordering::SeqCst) == revision {
                return;
            }
            if WINDOW_STATE_SAVE_SCHEDULED
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
            {
                return;
            }
        }
    });
}

#[cfg(test)]
mod window_state_tests {
    use super::{
        MIN_WINDOW_H, MIN_WINDOW_W, ScreenRect, WindowState, parse_saved_window_state,
        restore_window_rect, update_startup_state_file, write_saved_window_state,
    };

    #[test]
    fn saves_maximized_state_without_losing_normal_geometry_or_preferences() {
        let normal = WindowState { x: 120, y: 80, w: 1200, h: 700 };
        let mut flags = serde_json::json!({"remember_window_state": true, "start_minimized": true});
        write_saved_window_state(&mut flags, normal, true);
        let mut restored: serde_json::Value = serde_json::from_str(&flags.to_string()).unwrap();
        assert_eq!(restored["maximized"], true);
        assert_eq!(parse_saved_window_state(&restored), Some(normal));
        assert_eq!(restored["start_minimized"], true);
        write_saved_window_state(&mut restored, normal, false);
        assert_eq!(restored["maximized"], false);
        assert_eq!(parse_saved_window_state(&restored), Some(normal));
    }

    #[test]
    fn parses_valid_window_geometry() {
        let value = serde_json::json!({"x": -120, "y": 45, "w": 1200, "h": 700});
        assert_eq!(parse_saved_window_state(&value), Some(WindowState { x: -120, y: 45, w: 1200, h: 700 }));
    }

    #[test]
    fn rejects_invalid_or_too_small_window_geometry() {
        let too_small = serde_json::json!({"x": 0, "y": 0, "w": MIN_WINDOW_W - 1, "h": MIN_WINDOW_H});
        let wrong_type = serde_json::json!({"x": 0.5, "y": 0, "w": MIN_WINDOW_W, "h": MIN_WINDOW_H});
        assert!(parse_saved_window_state(&too_small).is_none());
        assert!(parse_saved_window_state(&wrong_type).is_none());
    }

    #[test]
    fn preserves_visible_window_geometry() {
        let screen = ScreenRect { x: 0, y: 0, w: 1920, h: 1080 };
        let saved = WindowState { x: 120, y: 80, w: 1200, h: 700 };
        assert_eq!(restore_window_rect(saved, &[screen], Some(screen)), saved);
    }

    #[test]
    fn recenters_window_that_is_completely_off_screen() {
        let screen = ScreenRect { x: 0, y: 0, w: 1920, h: 1080 };
        let saved = WindowState { x: 3000, y: 200, w: 1200, h: 700 };
        assert_eq!(
            restore_window_rect(saved, &[screen], Some(screen)),
            WindowState { x: 360, y: 190, w: 1200, h: 700 }
        );
    }

    #[test]
    fn startup_state_updates_preserve_geometry_and_flags() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-startup-state-{unique}"));
        let path = root.join("startup_state.json");

        update_startup_state_file(&path, serde_json::json!({}), |state| {
            state["x"] = serde_json::json!(100);
            state["y"] = serde_json::json!(80);
            state["w"] = serde_json::json!(1200);
            state["h"] = serde_json::json!(700);
        })
        .unwrap();
        update_startup_state_file(&path, serde_json::json!({}), |state| {
            state["start_minimized"] = serde_json::json!(true);
            state["remember_window_state"] = serde_json::json!(true);
            state["always_on_top"] = serde_json::json!(false);
        })
        .unwrap();

        let state: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(state["x"], 100);
        assert_eq!(state["w"], 1200);
        assert_eq!(state["start_minimized"], true);
        assert_eq!(state["remember_window_state"], true);
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn normalizes_haptic_feedback_styles() {
        assert_eq!(super::normalize_haptic_style(None), "medium");
        assert_eq!(super::normalize_haptic_style(Some("medium")), "medium");
        assert_eq!(super::normalize_haptic_style(Some(" light ")), "light");
        assert_eq!(super::normalize_haptic_style(Some("selection")), "selection");
        assert_eq!(super::normalize_haptic_style(Some("unknown")), "medium");
    }
}

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::SeqCst);
}

#[tauri::command]
fn set_window_theme(app: tauri::AppHandle, theme: Option<String>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        let tauri_theme = match theme.as_deref() {
            Some("dark") => Some(tauri::Theme::Dark),
            Some("light") => Some(tauri::Theme::Light),
            _ => None,
        };
        w.set_theme(tauri_theme).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_window_background_color(app: tauri::AppHandle, rgb: [u8; 3]) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    if let Some(window) = app.get_webview_window("main") {
        // 同时给 Win32 窗口和 WebView2 设置底色，避免拖大窗口时露出黑色边缘。
        let [red, green, blue] = rgb;
        window.set_background_color(Some(tauri::window::Color(red, green, blue, 255))).map_err(|error| error.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (app, rgb);
    Ok(())
}

fn normalize_haptic_style(style: Option<&str>) -> &'static str {
    match style.map(str::trim) {
        Some("light") => "light",
        Some("selection") => "selection",
        _ => "medium",
    }
}

#[cfg(target_os = "ios")]
fn trigger_ios_haptic_feedback(style: &'static str) {
    use objc2::msg_send;
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject};

    unsafe {
        if style == "selection" {
            let Some(cls) = AnyClass::get(c"UISelectionFeedbackGenerator") else {
                return;
            };
            let allocated: Allocated<AnyObject> = msg_send![cls, alloc];
            let generator: Option<Retained<AnyObject>> = msg_send![allocated, init];
            if let Some(generator) = generator {
                let _: () = msg_send![&generator, prepare];
                let _: () = msg_send![&generator, selectionChanged];
            }
        } else {
            // UIImpactFeedbackStyle: 0 = Light, 1 = Medium
            let impact_style: isize = if style == "light" { 0 } else { 1 };
            let Some(cls) = AnyClass::get(c"UIImpactFeedbackGenerator") else {
                return;
            };
            let allocated: Allocated<AnyObject> = msg_send![cls, alloc];
            let generator: Option<Retained<AnyObject>> =
                msg_send![allocated, initWithStyle: impact_style];
            if let Some(generator) = generator {
                let _: () = msg_send![&generator, prepare];
                let _: () = msg_send![&generator, impactOccurred];
            }
        }
    }
}

#[tauri::command]
async fn trigger_haptic_feedback(
    app: tauri::AppHandle,
    style: Option<String>,
) -> Result<(), String> {
    let style = normalize_haptic_style(style.as_deref());
    #[cfg(target_os = "android")]
    {
        coolapk::commands::call_android_update_method(
            &app,
            "triggerHapticFeedback",
            style.to_string(),
        )
        .await?;
    }
    #[cfg(target_os = "ios")]
    {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.run_on_main_thread(move || {
                trigger_ios_haptic_feedback(style);
            });
        }
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let _ = (app, style);
    Ok(())
}

#[tauri::command]
async fn set_android_system_bar_theme(app: tauri::AppHandle, dark: bool, profile: Option<bool>, dimmed: Option<bool>, image_viewer: Option<bool>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let theme = match (dark, profile.unwrap_or(false)) { (true, true) => "dark-profile", (false, true) => "light-profile", (true, false) => "dark", (false, false) => "light" };
        // 看图层覆盖页面及弹层，优先使用黑色系统栏。
        let theme = if image_viewer.unwrap_or(false) { "image-viewer".to_string() } else if dimmed.unwrap_or(false) { format!("{theme}-dimmed") } else { theme.to_string() };
        coolapk::commands::call_android_update_method(&app, "setSystemBarTheme", theme).await?;
    }
    #[cfg(not(target_os = "android"))]
    let _ = (app, dark, profile, dimmed, image_viewer);
    Ok(())
}

#[tauri::command]
async fn get_android_safe_area(app: tauri::AppHandle) -> Result<[u32; 4], String> {
    #[cfg(target_os = "android")]
    {
        // 返回物理像素，由网页按 WebView 的像素比例换算，避免字号或显示缩放造成偏移。
        let raw = coolapk::commands::call_android_update_method(&app, "getSafeArea", String::new()).await?;
        serde_json::from_str(&raw).map_err(|_| "Android 安全区格式错误".to_string())
    }
    #[cfg(not(target_os = "android"))]
    { let _ = app; Ok([0; 4]) }
}

#[tauri::command]
async fn log_android_runtime_info(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let raw = coolapk::commands::call_android_update_method(&app, "getRuntimeInfo", String::new()).await?;
        let info: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Android 环境信息格式错误")?;
        let field = |key: &str| info.get(key).and_then(serde_json::Value::as_str).unwrap_or("unavailable");
        tracing::info!("runtime.android android_release={} android_sdk={} manufacturer={} model={} webview_package={} webview_version={}",
            field("android_release"), info.get("android_sdk").and_then(serde_json::Value::as_u64).unwrap_or(0),
            field("manufacturer"), field("model"), field("webview_package"), field("webview_version"));
    }
    #[cfg(not(target_os = "android"))]
    let _ = app;
    Ok(())
}

#[cfg(windows)]
fn choose_windows_font_family(
    owner: windows::Win32::Foundation::HWND,
    current_font: Option<&str>,
) -> Result<Option<String>, String> {
    use std::mem::size_of;
    use windows::Win32::Graphics::Gdi::LOGFONTW;
    use windows::Win32::UI::Controls::Dialogs::{
        CF_INITTOLOGFONTSTRUCT, CF_SCREENFONTS, CHOOSEFONTW, ChooseFontW,
    };

    let mut log_font = LOGFONTW::default();
    let mut flags = CF_SCREENFONTS;
    if let Some(font) = current_font.map(str::trim).filter(|font| !font.is_empty()) {
        let encoded: Vec<u16> = font
            .encode_utf16()
            .take(log_font.lfFaceName.len().saturating_sub(1))
            .collect();
        log_font.lfFaceName[..encoded.len()].copy_from_slice(&encoded);
        flags = flags | CF_INITTOLOGFONTSTRUCT;
    }

    let mut choose_font = CHOOSEFONTW {
        lStructSize: size_of::<CHOOSEFONTW>() as u32,
        hwndOwner: owner,
        lpLogFont: &mut log_font,
        Flags: flags,
        ..Default::default()
    };

    if !unsafe { ChooseFontW(&mut choose_font).as_bool() } {
        // 取消选择器不是错误，前端保留当前字体。
        return Ok(None);
    }

    let length = log_font
        .lfFaceName
        .iter()
        .position(|character| *character == 0)
        .unwrap_or(log_font.lfFaceName.len());
    let font = String::from_utf16(&log_font.lfFaceName[..length])
        .map_err(|error| format!("读取系统字体名称失败：{error}"))?;
    let font = font.trim().to_string();
    if font.is_empty() {
        return Err("系统字体选择器没有返回字体名称".to_string());
    }
    Ok(Some(font))
}

#[tauri::command]
async fn pick_font_family(
    window: tauri::WebviewWindow,
    current_font: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let owner = window
            .hwnd()
            .map_err(|error| format!("获取主窗口句柄失败：{error}"))?
            .0 as isize;
        let (sender, receiver) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                let owner = windows::Win32::Foundation::HWND(owner as *mut std::ffi::c_void);
                let result = choose_windows_font_family(owner, current_font.as_deref());
                let _ = sender.send(result);
            })
            .map_err(|error| format!("调度系统字体选择器失败：{error}"))?;
        receiver
            .await
            .map_err(|_| "系统字体选择器未返回结果".to_string())?
    }

    #[cfg(not(windows))]
    {
        let _ = (window, current_font);
        Err("系统字体选择器目前仅支持 Windows".to_string())
    }
}

#[tauri::command]
async fn set_live_tile_enabled(
    app: tauri::AppHandle,
    enabled: bool,
    source: Option<String>,
) -> Result<(), String> {
    crate::windows_tile::set_live_tile_enabled_flag(enabled);
    if !enabled {
        // 先停止周期任务，再清空队列并让在途刷新失效。
        crate::windows_tile::stop_tile_refresh_task()?;
        return crate::windows_tile::clear_tile();
    }
    if !crate::windows_tile::supports_live_tile() {
        return Ok(());
    }
    // 定时器仅在用户启用时存在；开关切换的立即刷新仍直接使用 UI 传入的数据源。
    crate::windows_tile::start_tile_refresh_task(app.clone(), false)?;
    let override_source = source
        .as_deref()
        .map(|raw| crate::windows_tile::LiveTileSource::from_setting(Some(raw)));
    crate::windows_tile::refresh_tile(&app, override_source).await
}

#[tauri::command]
async fn update_desktop_tile(
    app: tauri::AppHandle,
    source: Option<String>,
) -> Result<(), String> {
    if !crate::windows_tile::is_live_tile_enabled() {
        return Ok(());
    }
    let override_source = source
        .as_deref()
        .map(|raw| crate::windows_tile::LiveTileSource::from_setting(Some(raw)));
    crate::windows_tile::refresh_tile(&app, override_source).await
}

#[tauri::command]
fn get_platform_info() -> serde_json::Value {
    // 只查一次系统，避免两个字段各查一遍。
    let tile_status = crate::windows_tile::live_tile_status();
    serde_json::json!({
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        // 是否为 Windows 10（内部版本号 < 22000），前端据此在设置中显示动态磁贴开关与说明。
        "isWindows10": crate::windows_tile::is_windows_10(),
        // 本机当前进程是否具备动态磁贴运行条件（Windows && Windows 10 && 有包标识）。
        "supportsLiveTile": tile_status == crate::windows_tile::LiveTileStatus::Ready,
        // 同一判定的**带原因**形式，供诊断使用。前端目前不消费它 ——
        // 保留 `supportsLiveTile` 是为了不破坏既有契约。
        // 用户报「没有磁贴」时，这两项能一句话定位是版本、身份还是平台问题。
        "liveTileStatus": tile_status.as_str(),
        "liveTileStatusReason": tile_status.reason(),
    })
}

#[cfg(windows)]
fn windows_notification_icon_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let directory = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let path = directory.join("coolapk-notification-icon.png");
    let icon = include_bytes!("../icons/icon.png");
    if std::fs::read(&path).ok().as_deref() != Some(icon.as_slice()) {
        std::fs::write(&path, icon).map_err(|error| error.to_string())?;
    }
    Ok(path)
}

#[cfg(windows)]
fn register_windows_notification_identity(app: &tauri::AppHandle) -> Result<(), String> {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let identifier = &app.config().identifier;
    let display_name = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| "酷安".to_string());
    let icon_path = windows_notification_icon_path(app)?;
    let registry = RegKey::predef(HKEY_CURRENT_USER);
    let path = format!("Software\\Classes\\AppUserModelId\\{identifier}");
    let (key, _) = registry
        .create_subkey(path)
        .map_err(|error| error.to_string())?;
    key.set_value("DisplayName", &display_name)
        .map_err(|error| error.to_string())?;
    key.set_value("IconUri", &icon_path.to_string_lossy().to_string())
        .map_err(|error| error.to_string())?;
    key.set_value("IconBackgroundColor", &"00B578")
        .map_err(|error| error.to_string())?;
    key.set_value("ShowInSettings", &1_u32)
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(any(windows, test))]
pub(crate) fn escape_notification_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[tauri::command]
async fn send_desktop_notification(
    app: tauri::AppHandle,
    title: String,
    body: Option<String>,
    android: Option<serde_json::Value>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let mut payload = android.unwrap_or_else(|| serde_json::json!({}));
        payload["title"] = serde_json::json!(title);
        payload["body"] = serde_json::json!(body.unwrap_or_default());
        let result = coolapk::commands::call_android_update_method(&app, "showCoolNotification", payload.to_string()).await?;
        return if let Some(error) = result.strip_prefix("error:") { Err(error.into()) } else { Ok(()) };
    }
    #[cfg(not(target_os = "android"))]
    let _ = android;
    #[cfg(target_os = "ios")]
    {
        use tauri_plugin_notification::NotificationExt;

        let mut notification = app.notification().builder().title(&title);
        if let Some(body) = body.as_deref().filter(|value| !value.trim().is_empty()) {
            notification = notification.body(body);
        }
        return notification.show().map_err(|error| error.to_string());
    }

    #[cfg(desktop)]
    {
    // AUMID 必须与当前形态匹配：有包标识时用 `<PackageFamilyName>!<ApplicationId>`，
    // 未打包时用注册在 HKCU 的 BareId。混用会让通知挂到一个清单里不存在的身份上。
    #[cfg(windows)]
    let identifier = crate::windows_tile::notification_aumid(&app.config().identifier);
    #[cfg(windows)]
    let icon_path = windows_notification_icon_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use windows::Data::Xml::Dom::XmlDocument;
            use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
            use windows::core::HSTRING;

            let title = escape_notification_xml(&title);
            let body = escape_notification_xml(body.as_deref().unwrap_or_default());
            let icon_uri = format!(
                "file:///{}",
                icon_path.to_string_lossy().replace('\\', "/")
            );
            let xml = format!(
                r#"<toast duration="short"><visual><binding template="ToastGeneric"><image placement="appLogoOverride" hint-crop="circle" src="{icon_uri}" alt="酷安"/><text>{title}</text><text>{body}</text></binding></visual></toast>"#
            );
            let document = XmlDocument::new().map_err(|error| error.to_string())?;
            document
                .LoadXml(&HSTRING::from(xml))
                .map_err(|error| error.to_string())?;
            let toast = ToastNotification::CreateToastNotification(&document)
                .map_err(|error| error.to_string())?;
            let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(
                identifier,
            ))
            .map_err(|error| error.to_string())?;
            notifier.Show(&toast).map_err(|error| error.to_string())?;
            std::thread::sleep(std::time::Duration::from_secs(3));
            notifier.Hide(&toast).map_err(|error| error.to_string())?;
            return Ok(());
        }

        #[cfg(not(windows))]
        {
            let mut notification = notify_rust::Notification::new();
            notification.summary(&title).auto_icon();
            if let Some(body) = body.filter(|value| !value.trim().is_empty()) {
                notification.body(&body);
            }
            notification
                .show()
                .map(|_| ())
                .map_err(|error| error.to_string())
        }
    })
    .await
    .map_err(|error| error.to_string())?
    }
}

/// 前端保存启动参数（静默启动 / 记忆窗口状态 / 置顶），重启后由 setup 读取生效
#[tauri::command]
fn set_startup_flags(
    app: tauri::AppHandle,
    start_minimized: bool,
    remember_window_state: bool,
    always_on_top: bool,
) -> Result<(), String> {
    START_MINIMIZED.store(start_minimized, Ordering::SeqCst);
    REMEMBER_WINDOW_STATE.store(remember_window_state, Ordering::SeqCst);
    ALWAYS_ON_TOP.store(always_on_top, Ordering::SeqCst);

    let path = startup_state_path(&app).ok_or("无法获取应用数据目录")?;
    update_startup_state_file(&path, serde_json::json!({}), |flags| {
        flags["start_minimized"] = serde_json::json!(start_minimized);
        flags["remember_window_state"] = serde_json::json!(remember_window_state);
        flags["always_on_top"] = serde_json::json!(always_on_top);
    })
}

/// 主窗口导航白名单：只允许应用自身源（dev 固定端口 / 打包后 tauri 自定义协议源）。
/// 主窗口一旦导航到外部域名，外部页面会接管整个窗口（钓鱼/UI 混淆风险），
/// 且登录回跳等依赖主窗口 URL 的逻辑会失去正确来源。
/// 外部链接一律由页面级 handleAnchorClick 在新窗口打开，这里仅作兜底防线。
fn is_main_window_navigation_allowed(url: &tauri::Url) -> bool {
    let scheme = url.scheme().to_ascii_lowercase();
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    match scheme.as_str() {
        "http" | "https" => {
            host == "tauri.localhost" || (host == "127.0.0.1" && url.port() == Some(17520))
        }
        "tauri" => host == "localhost",
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(desktop)]
    let context = {
        let mut context = context;
        // 桌面主窗口先隐藏，恢复记忆尺寸和位置后再显示，避免默认尺寸闪现。
        if let Some(window) = context.config_mut().app.windows.iter_mut().find(|window| window.label == "main") {
            window.visible = false;
        }
        context
    };
    diagnostics::install_panic_hook();
    let client = CoolapkClient::new();
    let state = AppState {
        client: std::sync::Arc::new(client),
        downloads: DownloadManager::new(),
        login_session: std::sync::Mutex::new(None),
    };

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::new()
            .format(|out, message, record| {
                out.finish(format_args!("[{}][{}][{}] {}", chrono::Utc::now().to_rfc3339(), record.level(), record.target(), message))
            })
            .clear_targets()
            .target(tauri_plugin_log::Target::new(
                tauri_plugin_log::TargetKind::LogDir { file_name: Some("coolapk-diagnostics".to_string()) },
            ))
            .target(tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout))
            .level(log::LevelFilter::Debug)
            .filter(|metadata| {
                (metadata.target().starts_with("coolapk_desktop_lib") || metadata.target().starts_with("webview") || metadata.target() == "android.foreground")
                    && (metadata.level() <= log::Level::Info || diagnostics::verbose_enabled())
            })
            .max_file_size(2_000_000)
            .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(4))
            .build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::default().build());

    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_geolocation::init());

    #[cfg(desktop)]
    let builder = builder
        // 单实例插件必须先注册，才能把外部 deep link 转发到已运行的实例。
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 重复启动时聚焦已有实例的主窗口；深链事件由插件转发给前端。
            show_main_window(app);
        }))
        // 解锁 WKWebView 对 rAF 的半刷新率钳制（144Hz 屏 72→144），失败时仅告警降级
        .plugin(tauri_plugin_macos_fps::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));

    builder
        .register_asynchronous_uri_scheme_protocol("coolapk-video", |ctx, request, responder| {
            let target_url = reqwest::Url::parse(&request.uri().to_string())
                .ok()
                .and_then(|url| {
                    url.query_pairs()
                        .find(|(key, _)| key == "url")
                        .map(|(_, value)| value.into_owned())
                });
            let range = request
                .headers()
                .get("range")
                .and_then(|value| value.to_str().ok())
                .map(str::to_string);
            let app_handle = ctx.app_handle().clone();

            tauri::async_runtime::spawn(async move {
                let Some(target_url) = target_url else {
                    responder.respond(
                        tauri::http::Response::builder()
                            .status(400)
                            .header("Content-Type", "text/plain; charset=utf-8")
                            .body(b"missing video url".to_vec())
                            .unwrap(),
                    );
                    return;
                };

                let result = app_handle
                    .state::<AppState>()
                    .client
                    .proxy_weibo_video(&target_url, range.as_deref())
                    .await;
                match result {
                    Ok(video) => {
                        let mut builder = tauri::http::Response::builder()
                            .status(video.status)
                            .header("Content-Type", video.content_type)
                            .header("Accept-Ranges", "bytes")
                            .header("Access-Control-Allow-Origin", "*");
                        if let Some(content_length) = video.content_length {
                            builder = builder.header("Content-Length", content_length.to_string());
                        }
                        if let Some(content_range) = video.content_range {
                            builder = builder.header("Content-Range", content_range);
                        }
                        responder.respond(builder.body(video.body).unwrap());
                    }
                    Err(error) => {
                        responder.respond(
                            tauri::http::Response::builder()
                                .status(502)
                                .header("Content-Type", "text/plain; charset=utf-8")
                                .body(error.into_bytes())
                                .unwrap(),
                        );
                    }
                }
            });
        })
        .register_asynchronous_uri_scheme_protocol("coolapk-image", |ctx, request, responder| {
            let parsed_uri = reqwest::Url::parse(&request.uri().to_string()).ok();
            let target_url = parsed_uri.as_ref().and_then(|url| {
                url.query_pairs()
                    .find(|(key, _)| key == "url")
                    .map(|(_, value)| value.into_owned())
            });
            let ttl_days = parsed_uri
                .as_ref()
                .and_then(|url| {
                    url.query_pairs()
                        .find(|(key, _)| key == "ttl")
                        .and_then(|(_, value)| value.parse::<u64>().ok())
                })
                .unwrap_or(7);
            let app_handle = ctx.app_handle().clone();

            tauri::async_runtime::spawn(async move {
                let Some(target_url) = target_url else {
                    responder.respond(
                        tauri::http::Response::builder()
                            .status(400)
                            .header("Content-Type", "text/plain; charset=utf-8")
                            .body(b"missing image url".to_vec())
                            .unwrap(),
                    );
                    return;
                };

                match coolapk::commands::load_image_protocol_bytes(&app_handle, &target_url, ttl_days).await {
                    Ok((content_type, bytes)) => {
                        responder.respond(
                            tauri::http::Response::builder()
                                .status(200)
                                .header("Content-Type", content_type)
                                .header("Content-Length", bytes.len().to_string())
                                .header("Cache-Control", "public, max-age=31536000, immutable")
                                .header("Access-Control-Allow-Origin", "*")
                                .body(bytes)
                                .unwrap(),
                        );
                    }
                    Err(error) => {
                        let status = if error.contains("HTTP 404") { 404 } else { 502 };
                        responder.respond(
                            tauri::http::Response::builder()
                                .status(status)
                                .header("Content-Type", "text/plain; charset=utf-8")
                                .body(error.into_bytes())
                                .unwrap(),
                        );
                    }
                }
            });
        })
        // 兜底防线：主窗口若被导航到本地源以外的页面（如某个 v-html 遗漏的裸链接），
        // 加载完成后立即返回上一页，避免外部页面驻留在主窗口。
        // 点击路径已由前端全局 <a> 拦截 + 页面级 handleAnchorClick 处理。
        .on_page_load(|window, payload| {
            if window.label() == "main" && !is_main_window_navigation_allowed(payload.url()) {
                let _ = window.eval("history.go(-1)");
            }
        })
        .manage(state)
        .manage(crate::coolapk::commands::DesktopWebAccess::default())
        .manage(agent_bridge::AgentBridgeRuntime::default())
        .setup(|app| {
            diagnostics::begin_session(app.handle());
            #[cfg(target_os = "android")]
            coolapk::android_notifications::initialize_inline_replies(app.state::<AppState>().client.clone());
            #[cfg(target_os = "linux")]
            system_theme::monitor(app.handle().clone());
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                // 启动时同步当前程序的协议注册，确保正式程序和本地桌面版本都能被冷启动唤起。
                app.deep_link().register_all()?;
            }

            let handle = app.handle().clone();
            let runtime = app.state::<agent_bridge::AgentBridgeRuntime>().inner().clone();
            tauri::async_runtime::spawn(async move {
                // 仅调试构建允许用环境变量覆盖保存的偏好，便于本地联调。
                #[cfg(debug_assertions)]
                if std::env::var("COOLAPK_AGENT_BRIDGE_AUTOSTART").is_ok() {
                    // 调试联调开关：SCOPES 逗号分隔、WRITE 取 disabled/dry-run/confirm/auto。
                    let scopes = std::env::var("COOLAPK_AGENT_BRIDGE_SCOPES")
                        .map(|raw| {
                            let list: Vec<String> = raw
                                .split(',')
                                .map(str::trim)
                                .filter(|item| !item.is_empty())
                                .map(str::to_string)
                                .collect();
                            if list.is_empty() { vec!["read".to_string()] } else { list }
                        })
                        .unwrap_or_else(|_| vec!["read".to_string()]);
                    let options = agent_bridge::StartOptions {
                        scopes,
                        transport: Some("tcp".to_string()),
                        write_mode: std::env::var("COOLAPK_AGENT_BRIDGE_WRITE").ok(),
                        allowed_accounts: Vec::new(),
                        // 调试构建默认同时开启 MCP；设 COOLAPK_AGENT_BRIDGE_MCP=0 可关闭。
                        mcp: std::env::var("COOLAPK_AGENT_BRIDGE_MCP").map(|value| value != "0").unwrap_or(true),
                        token: None,
                    };
                    match agent_bridge::start(handle.clone(), &runtime, options).await {
                        Ok(value) => log::info!("agent_bridge.autostart endpoint={}", value["data"]["endpoint"].as_str().unwrap_or_default()),
                        Err(error) => log::error!("agent_bridge.autostart_failed {error}"),
                    }
                    return;
                }
                match agent_bridge::restore_preferences(handle.clone(), &runtime).await {
                    Ok(Some(value)) => log::info!("agent_bridge.restored endpoint={}", value["data"]["endpoint"].as_str().unwrap_or_default()),
                    Ok(None) => {},
                    Err(error) => log::error!("agent_bridge.restore_failed {error}"),
                }
            });

            #[cfg(windows)]
            if let Err(error) = register_windows_notification_identity(app.app_handle()) {
                eprintln!("注册酷安通知身份失败：{error}");
            }

            // macOS：预先把通知投递方绑定为本应用的 Bundle ID。
            // notify-rust 走 mac-notification-sys 时，首次发送通知会调用
            // ensure_application_set()，它用硬编码字符串 "use_default" 去查 Bundle ID；
            // 系统找不到同名 App 就会弹出 “Choose Application / Where is use_default?” 选择器。
            // 这里提前 set_application 后，Once 已被占用，ensure_application_set() 直接返回，
            // 不会再触发系统弹窗，通知也不会回退到 com.apple.Finder。
            #[cfg(target_os = "macos")]
            {
                let bundle_id = app.config().identifier.clone();
                if let Err(error) = notify_rust::set_application(&bundle_id) {
                    eprintln!("设置 macOS 通知身份失败：{error}");
                }
            }

            #[cfg(desktop)]
            {
            let mut restore_maximized = false;
            // 读取启动参数并应用：窗口置顶 / 记忆上次窗口大小位置 / 静默启动到托盘
            if let Some(path) = startup_state_path(app.app_handle()) {
                if let Ok(raw) = std::fs::read_to_string(&path) {
                    if let Ok(flags) = serde_json::from_str::<serde_json::Value>(&raw) {
                        let w = app.get_webview_window("main");
                        if let Some(w) = w {
                            if flags["always_on_top"].as_bool().unwrap_or(false) {
                                ALWAYS_ON_TOP.store(true, Ordering::SeqCst);
                                let _ = w.set_always_on_top(true);
                            }
                            let remember_window_state =
                                flags["remember_window_state"].as_bool().unwrap_or(true);
                            REMEMBER_WINDOW_STATE.store(remember_window_state, Ordering::SeqCst);
                            if remember_window_state {
                                // 旧版记录不含此字段时继续按普通窗口恢复。
                                restore_maximized = flags["maximized"].as_bool().unwrap_or(false);
                                if let Some(saved_state) = parse_saved_window_state(&flags) {
                                    let screens: Vec<ScreenRect> = w
                                        .available_monitors()
                                        .unwrap_or_default()
                                        .into_iter()
                                        .map(|monitor| ScreenRect {
                                            x: monitor.position().x,
                                            y: monitor.position().y,
                                            w: monitor.size().width,
                                            h: monitor.size().height,
                                        })
                                        .collect();
                                    let primary = w.primary_monitor().ok().flatten().map(|monitor| {
                                        ScreenRect {
                                            x: monitor.position().x,
                                            y: monitor.position().y,
                                            w: monitor.size().width,
                                            h: monitor.size().height,
                                        }
                                    });
                                    let state = restore_window_rect(saved_state, &screens, primary);
                                    // set_size 使用内容区尺寸，因此保存时也必须读取 inner_size。
                                    let _ = w.set_size(tauri::PhysicalSize::new(state.w, state.h));
                                    // 先调整尺寸再恢复位置，避免窗口管理器按旧尺寸裁剪坐标。
                                    let _ = w.set_position(tauri::PhysicalPosition::new(state.x, state.y));
                                    if let Ok(mut guard) = WINDOW_STATE.lock() {
                                        *guard = Some(state);
                                    }
                                }
                            }
                            if flags["start_minimized"].as_bool().unwrap_or(false) {
                                START_MINIMIZED.store(true, Ordering::SeqCst);
                            }
                        }
                    }
                }
            }

            // 即使启动时没有发生移动/缩放事件，也缓存一次真实几何信息，
            // 供关闭或 app.exit() 时的持久化兜底使用。
            if let Some(w) = app.get_webview_window("main") {
                if let (Ok(pos), Ok(size)) = (w.outer_position(), w.inner_size()) {
                    if size.width >= MIN_WINDOW_W && size.height >= MIN_WINDOW_H {
                        if let Ok(mut guard) = WINDOW_STATE.lock() {
                            *guard = Some(WindowState {
                                x: pos.x,
                                y: pos.y,
                                w: size.width,
                                h: size.height,
                            });
                        }
                    }
                }
                // 先保存普通窗口尺寸，再在首次显示前最大化，确保点击还原能恢复普通尺寸。
                WINDOW_MAXIMIZED.store(restore_maximized, Ordering::SeqCst);
                if restore_maximized { w.maximize()?; }
                // 完成窗口状态恢复后才首次显示；静默启动时继续隐藏到托盘。
                if !START_MINIMIZED.load(Ordering::SeqCst) { w.show()?; }
            }

            }

            // 将登录凭据持久化到应用数据目录，重启后自动恢复登录态
            if let Ok(dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&dir);
                let state = app.state::<AppState>();
                state
                    .client
                    .persist_cookie_to(dir.join("session_cookie.txt"));
            }

            #[cfg(desktop)]
            tauri::async_runtime::spawn(crate::coolapk::commands::restore_desktop_web_access(app.handle().clone()));

            #[cfg(desktop)]
            {
            // 系统托盘图标：常驻后台、快捷恢复窗口与退出
            // Linux 托盘库由运行环境动态加载；缺失时仍要让主窗口正常启动。
            #[cfg(target_os = "linux")]
            let tray_available = ["libayatana-appindicator3.so.1", "libappindicator3.so.1", "libayatana-appindicator3.so", "libappindicator3.so"].iter().any(|name| unsafe { libloading::Library::new(*name).is_ok() });
            #[cfg(not(target_os = "linux"))]
            let tray_available = true;
            if !tray_available { log::warn!("runtime.tray_unavailable: 未找到可加载的 AppIndicator 库，跳过托盘初始化"); }
            if let Some(icon) = app.default_window_icon().cloned().filter(|_| tray_available) {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::TrayIconBuilder;

                let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
                let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show, &quit])?;

                let tray_builder = TrayIconBuilder::with_id("main-tray")
                    .icon(icon)
                    .menu(&menu)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => {
                            show_main_window(app);
                        }
                        "quit" => {
                            // 退出前持久化窗口几何信息（托盘退出不触发 CloseRequested）
                            persist_current_window_geometry(app);
                            app.exit(0)
                        }
                        _ => {}
                    });

                #[cfg(any(target_os = "windows", target_os = "macos"))]
                let tray_builder = tray_builder
                    .show_menu_on_left_click(false)
                    .on_tray_icon_event(|tray, event| {
                        use tauri::tray::{MouseButton, MouseButtonState};
                        if let tauri::tray::TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app = tray.app_handle();
                            show_main_window(&app);
                        }
                    });

                // Linux 保留托盘实现的默认左键菜单行为，避免菜单弹出与窗口恢复同时触发。
                let _tray = tray_builder.build(app)?;
            }
            }

            // 默认关闭：不创建磁贴刷新任务或定时器。普通 NSIS/便携版没有
            // 包标识，即使用户打开设置开关也不会启动磁贴后台任务。
            let initial_tile_enabled = crate::windows_tile::read_live_tile_enabled(app.handle());
            crate::windows_tile::set_live_tile_enabled_flag(initial_tile_enabled);

            // 排查用：一条日志同时记下「能力状态」与「用户开关」。
            // 两者是**正交**的 —— 磁贴不显示可能是能力不具备（版本 / 身份包），
            // 也可能是用户自己关了开关；只有合起来看才能定位是哪一种。
            // 用 debug 而非 info：绝大多数用户属于 `IdentityMissing`
            // （正常安装、没跑启用脚本），记 info 就是噪音。
            let tile_status = crate::windows_tile::live_tile_status();
            log::debug!(
                "动态磁贴：{}（{}），用户开关={}",
                tile_status.as_str(),
                tile_status.reason(),
                initial_tile_enabled
            );

            if initial_tile_enabled {
                // 首次刷新异步执行，避免网络请求阻塞应用启动。
                if let Err(e) =
                    crate::windows_tile::start_tile_refresh_task(app.handle().clone(), true)
                {
                    log::warn!("启动动态磁贴刷新任务失败: {e}");
                }
            } else if crate::windows_tile::supports_live_tile() {
                // 已注册身份包时清理可能残留的旧磁贴；不开启周期任务。
                if let Err(e) = crate::windows_tile::clear_tile() {
                    log::warn!("清空动态磁贴队列失败: {e}");
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(mobile)]
            let _ = (window, event);

            #[cfg(desktop)]
            {
            if window.label() != "main" {
                return;
            }
            // 移动和缩放事件同时更新状态，但最大化或最小化期间不覆盖普通窗口尺寸。
            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                if window.is_minimized().unwrap_or(false) { return; }
                if let Ok(maximized) = window.is_maximized() {
                    WINDOW_MAXIMIZED.store(maximized, Ordering::SeqCst);
                    if maximized { return; }
                } else { return; }
            }
            match event {
                WindowEvent::Moved(pos) => {
                    if let Ok(mut guard) = WINDOW_STATE.lock() {
                        let prev = guard.get_or_insert(WindowState {
                            x: 0,
                            y: 0,
                            w: 1440,
                            h: 900,
                        });
                        prev.x = pos.x;
                        prev.y = pos.y;
                    }
                    schedule_window_state_persistence(window.app_handle().clone());
                }
                WindowEvent::Resized(size) => {
                    if let Ok(mut guard) = WINDOW_STATE.lock() {
                        let prev = guard.get_or_insert(WindowState {
                            x: 0,
                            y: 0,
                            w: 1440,
                            h: 900,
                        });
                        prev.w = size.width;
                        prev.h = size.height;
                    }
                    schedule_window_state_persistence(window.app_handle().clone());
                }
                WindowEvent::CloseRequested { api, .. } => {
                    log::info!(
                        "runtime.main_window_close_requested to_tray={}",
                        CLOSE_TO_TRAY.load(Ordering::SeqCst)
                    );
                    // 记忆窗口状态：先在隐藏/关闭前读取真实几何信息，避免托盘模式下查询失败。
                    persist_current_window_geometry(&window.app_handle());
                    // 关闭到托盘：仅主窗口点击关闭时隐藏而非退出，其余窗口（如外部链接窗口）正常关闭
                    if CLOSE_TO_TRAY.load(Ordering::SeqCst) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                WindowEvent::Destroyed => {
                    log::info!("runtime.main_window_destroyed");
                    // 兼容其他 app.exit() 调用：窗口已销毁后只能使用最近一次缓存。
                    if REMEMBER_WINDOW_STATE.load(Ordering::SeqCst) {
                        if let Some(state) = cached_window_state() {
                            persist_window_geometry(&window.app_handle(), state);
                        }
                    }
                }
                _ => {}
            }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_index_v8_feeds,
            get_index_v8_feeds_paged,
            get_index_v8_entities_paged,
            get_hot_feeds,
            get_rank_feeds,
            get_latest_feeds,
            get_digest_feeds,
            get_cool_picture_rank,
            get_board_feeds,
            get_secondhand_feeds,
            get_game_list,
            get_app_list,
            get_apk_categories,
            get_apk_category_items,
            search_apks,
            search_games,
            get_tab_config,
            update_home_tab_config,
            get_discovery_config,
            get_discovery_page_data,
            get_live_detail,
            get_search_suggestions,
            get_hot_searches,
            get_topic_detail_v7,
            get_product_detail,
            get_product_feeds,
            get_product_config,
            add_config_compare,
            remove_config_compare,
            get_product_brand_list,
            get_product_category_list,
            get_product_list,
            get_product_brand_products,
            get_second_hand_categories,
            coolapk::commands::get_second_hand_configs,
            coolapk::commands::get_second_hand_recovery_price,
            get_second_hand_location,
            second_hand_agreement,
            change_second_hand_price,
            close_second_hand_listing,
            get_secondhand_brand_list,
            get_secondhand_product_list,
            get_product_media_list,
            change_product_follow_status,
            change_product_wish_status,
            get_product_wish_list,
            get_product_buy_list,
            get_my_product_list,
            get_product_rating_chart,
            get_product_subtab_feeds,
            create_product_rating,
            get_product_rating_list,
            get_apk_rating_user_list,
            change_rating_status,
            get_dyh_detail,
            get_dyh_list,
            get_dyh_feeds,
            get_dyh_follow_list,
            get_dyh_subscribe_list,
            get_dyh_editor_list,
            get_feed_share_dyh_list,
            share_feed_to_dyh,
            get_event_list,
            get_event_detail,
            get_user_product_albums,
            get_goods_list_items,
            create_product_album,
            get_node_feeds,
            get_apk_feeds,
            check_login_info,
            get_feed_detail,
            get_public_feed_detail,
            get_editable_feed,
            resolve_live_photo_video,
            get_live_photo_video_header,
            resolve_video_url,
            get_reply_detail,
            get_hot_replies,
            search_all,
            search_by_type,
            search_feeds,
            get_feed_replies,
            get_sub_replies,
            get_user_space,
            get_public_user_space,
            get_user_qr_image,
            get_user_tab_data,
            get_user_profile,
            get_user_plugins,
            save_user_plugins,
            claim_user_plugin,
            coolapk::commands::get_my_profile,
            get_public_user_profile,
            get_user_remark_list,
            update_user_profile,
            change_avatar,
            update_user_cover,
            coolapk::commands::get_user_cover_library,
            coolapk::commands::get_username_change_status,
            coolapk::commands::change_username,
            get_user_follow_nodes,
            get_user_forum_follow_list,
            get_user_feeds,
            get_user_like_list,
            get_topic_detail,
            create_topic,
            search_rating_targets,
            get_topic_rating_list,
            get_topic_rating_chart,
            get_topic_feeds,
            get_topic_tab_data,
            get_topic_hub_data,
            get_app_detail,
            set_apk_follow,
            get_apk_comments,
            get_notification_count,
            get_emoji_pictures,
            coolapk::commands::get_emoji_picture_groups,
            coolapk::commands::get_emoji_picture_group_items,
            coolapk::commands::add_emoji_picture,
            coolapk::commands::edit_emoji_pictures,
            clear_notification_count,
            delete_all_notifications,
            coolapk::commands::delete_notification,
            coolapk::commands::set_notification_mute,
            coolapk::commands::report_notification_click,
            coolapk::commands::read_notification,
            get_notifications,
            coolapk::commands::get_received_replies,
            coolapk::commands::get_my_apk_comments,
            list_messages,
            get_recent_chat_users,
            list_chat_history,
            delete_message_chat,
            coolapk::commands::delete_message_chats,
            coolapk::commands::delete_chat_message,
            coolapk::commands::read_all_message_chats,
            set_message_chat_top,
            send_private_message,
            send_private_feed_card,
            like_feed,
            unlike_feed,
            like_reply,
            unlike_reply,
            reply_feed,
            comment_apk,
            follow_user,
            unfollow_user,
            special_follow_user,
            cancel_follower,
            update_user_remark,
            create_answer,
            coolapk::commands::check_article_to_feed,
            create_feed,
            update_feed,
            save_cookie_securely,
            check_login_status,
            update_device_profile,
            coolapk::commands::set_network_proxy,
            coolapk::commands::test_network_proxy,
            get_device_info,
            coolapk::commands::initialize_device_identity,
            coolapk::commands::generate_device_identity,
            coolapk::commands::use_saved_device_identity,
            coolapk::commands::desktop_web_access,
            list_accounts,
            login_as,
            save_account,
            persist_current_account,
            remove_account,
            clear_user_cookie,
            get_user_cookie,
            login_by_account,
            send_sms_vcode,
            login_by_mobile,
            get_image_data_url,
            #[cfg(desktop)]
            coolapk::image_fallback::get_image_fallback_stats,
            save_image,
            save_file,
            save_image_data_url,
            open_image_in_system_viewer,
            coolapk::commands::set_hdr_image_viewer,
            open_url,
            coolapk::commands::select_equipment_product,
            fetch_external_page,
            coolapk::commands::submit_feed_report,
            open_login_webview,
            sync_login_webview,
            close_login_window,
            get_following_feeds,
            get_follow_user_list,
            get_fans_user_list,
            get_platform_info,
            set_close_to_tray,
            set_window_theme,
            set_window_background_color,
            system_theme::get_linux_system_theme,
            set_android_system_bar_theme,
            trigger_haptic_feedback,
            get_android_safe_area,
            log_android_runtime_info,
            pick_font_family,
            set_live_tile_enabled,
            update_desktop_tile,
            set_startup_flags,
            send_desktop_notification,
            download_update,
            get_update_distribution,
            take_update_install_error,
            install_update,
            is_update_package_available,
            cleanup_update_packages,
            quit_app,
            create_export_directory,
            export_json_file,
            get_cache_info,
            get_download_directory,
            clear_app_cache,
            clean_expired_cache,
            open_cache_directory,
            get_diagnostic_logs,
            get_diagnostic_logs_tail,
            clear_diagnostic_logs,
            get_diagnostic_verbose,
            set_diagnostic_verbose,
            get_album_detail,
            coolapk::commands::get_album_apps_for_order,
            coolapk::commands::set_album_app_order,
            get_album_list,
            get_album_replies,
            get_user_album_list,
            create_album,
            edit_album,
            add_album_apk,
            coolapk::commands::get_album_app,
            delete_album_apk,
            get_apk_discoverers,
            coolapk::commands::get_node_followers,
            get_apk_gift_list,
            coolapk::commands::claim_apk_gift,
            coolapk::commands::delete_my_gift,
            coolapk::commands::get_my_gift_list,
            get_apk_recommend_list,
            get_apk_related_apps,
            get_download_version_list,
            get_editor_choice_feeds,
            get_collection_item_list,
            get_collection_list,
            get_favorite_list,
            get_headline_feeds,
            get_collection_detail,
            create_collection,
            update_collection,
            delete_collection,
            remove_collection_item,
            coolapk::commands::set_collection_item_top,
            clear_collection_invalid_items,
            get_feed_collection_status,
            get_apk_collection_status,
            update_collection_item,
            follow_collection,
            unfollow_collection,
            like_collection,
            unlike_collection,
            follow_dyh,
            unfollow_dyh,
            follow_live,
            unfollow_live,
            get_feed_forward_list,
            get_feed_like_list,
            get_feed_change_history,
            coolapk::commands::get_feed_related_recommendations,
            coolapk::commands::get_feed_history_version,
            search_tags,
            follow_tag,
            unfollow_tag,
            get_device_feed_list,
            get_question_answers,
            get_related_questions,
            follow_question,
            unfollow_question,
            invite_question_answer,
            get_vote_comments,
            get_vote_option_users,
            create_user_vote,
            get_hit_history,
            get_recent_history,
            coolapk::commands::manage_recent_history,
            get_spam_feed_list,
            get_hidden_replies,
            get_followed_topics,
            search_users,
            get_search_suggestions_app,
            search_feed_topics,
            coolapk::commands::search_publish_topics,
            coolapk::commands::get_product_versions,
            get_product_detail_by_name,
            get_home_blocked_nodes,
            get_cloud_blocked_keywords,
            set_cloud_blocked_keyword,
            set_home_blocked_node,
            get_account_privacy,
            update_account_privacy,
            get_load_config,
            coolapk::commands::get_my_card_manager,
            coolapk::commands::update_my_card_config,
            get_home_tab_config,
            send_private_image,
            read_message,
            favorite_feed,
            unfavorite_feed,
            favorite_apk,
            unfavorite_apk,
            set_user_feed_top,
            set_feed_visibility,
            set_feed_reply_control,
            set_feed_reply_top,
            set_feed_reply_hidden,
            clear_view_history,
            delete_view_history,
            delete_feed,
            delete_reply,
            create_forward,
            upload_image,
            get_black_list,
            get_blocked_users,
            get_limit_list,
            add_to_black_list,
            remove_from_black_list,
            set_user_blocked,
            get_apk_url,
            get_apk_qr,
            start_apk_download,
            pause_apk_download,
            cancel_apk_download,
            delete_apk_download_file,
            apk_download_partial_exists,
            open_apk_download_directory,
            install_apk_download,
            coolapk::android_notifications::configure_android_background_notifications,
            get_hot_topics,
            get_picture_list,
            get_update_list,
            get_user_rating_list,
            search_albums,
            search_apks_by_developer,
            search_apks_by_tag,
            get_goods_search_hot_words,
            search_goods,
            coolapk::commands::prepare_goods_by_url,
            coolapk::commands::upload_publish_video,
            get_goods_detail,
            get_goods_list_types,
            get_goods_list,
            get_goods_store_items,
            edit_goods_store,
            get_product_albums,
            get_my_goods_feeds,
            create_goods_list,
            edit_goods_list,
            add_goods_to_goods_list,
            delete_goods_list_items,
            edit_goods_list_item,
            vote_goods_list_item,
            coolapk::commands::invite_goods_ranking_users,
            bind_feed_to_goods_list,
            coolapk::commands::set_goods_list_order,
            agent_bridge::agent_bridge_status,
            agent_bridge::agent_bridge_start,
            agent_bridge::agent_bridge_stop,
            agent_bridge::agent_bridge_save_preferences,
            agent_bridge::agent_bridge_rotate_token,
            agent_bridge::agent_bridge_set_mcp,
            agent_bridge::agent_bridge_confirm_result,
            agent_bridge::agent_bridge_usage_guide,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(&event, tauri::RunEvent::Exit) {
                diagnostics::end_session(app);
                // 退出时关闭本地 Agent 接口并清理 socket/配置文件，避免残留 token。
                let runtime = app.state::<agent_bridge::AgentBridgeRuntime>();
                agent_bridge::stop(runtime.inner());
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } = event
            {
                if !has_visible_windows {
                    // 主窗口关闭到托盘后，点击 macOS Dock 图标会触发 Reopen 事件。
                    show_main_window(app);
                }
            }

            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

use super::apk_download::{
    empty_download_verification, is_coolapk_download_host, is_windows_reserved_file_name, request_apk_download,
    resolve_apk_download_url, sanitize_apk_file_name,
};
#[cfg(test)]
use super::apk_download::{build_coolapk_download_url, download_object_string};
use super::http_session::{updater_client, Policy as SessionPolicy, UPDATE_ALLOWED_HOSTS};
use crate::coolapk::client::{CoolapkClient, DeviceProfile};
use crate::download_manager::{DownloadControl, DownloadManager};
use crate::diagnostics::{login_checkpoint, LoginStage};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use md5::{Digest, Md5};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime};
use tauri::{Emitter, Manager, State};

pub struct AppState {
    pub client: std::sync::Arc<CoolapkClient>,
    pub downloads: DownloadManager,
    pub login_session: Mutex<Option<std::sync::Arc<LoginSession>>>,
}

#[derive(Default)]
pub struct DesktopWebAccess {
    #[cfg(desktop)]
    server: tokio::sync::Mutex<Option<crate::web::DesktopWebServer>>,
}

#[cfg(desktop)]
const DESKTOP_WEB_STORE: &str = "desktop_web.json";

#[cfg(desktop)]
impl DesktopWebAccess {
    async fn configure(
        &self,
        app: &tauri::AppHandle,
        client: &std::sync::Arc<CoolapkClient>,
        enabled: Option<bool>,
        allow_lan: Option<bool>,
    ) -> Result<Value, String> {
        use tauri_plugin_store::StoreExt;

        let mut server = self.server.lock().await;
        let store = app.store(DESKTOP_WEB_STORE).map_err(|err| err.to_string())?;
        let saved = store.get("access").unwrap_or_else(|| json!({ "enabled": false, "allowLan": false }));
        let saved_enabled = saved["enabled"].as_bool().unwrap_or(false);
        let enabled_next = enabled.unwrap_or(saved_enabled);
        let allow_lan_next = allow_lan.unwrap_or_else(|| saved["allowLan"].as_bool().unwrap_or(false));
        if server.as_ref().is_some_and(|server| server.task.is_finished()) {
            *server = None;
        }

        let changed = enabled.is_some() || allow_lan.is_some();
        if changed || (enabled_next && server.is_none()) {
            let replacement = if enabled_next
                && server.as_ref().is_none_or(|current| current.lan_url.is_some() != allow_lan_next)
            {
                match crate::web::start_desktop(app.clone(), client.clone(), allow_lan_next).await {
                    Ok(replacement) => Some(replacement),
                    Err(err) if changed => return Err(err),
                    Err(err) => {
                        log::warn!("desktop_web.restore_failed: {err}");
                        None
                    }
                }
            } else {
                None
            };
            if changed {
                store.set("access", json!({ "enabled": enabled_next, "allowLan": allow_lan_next }));
                if let Err(err) = store.save() {
                    store.set("access", saved);
                    return Err(format!("无法保存 Web 访问设置（{err}）"));
                }
            }
            let previous = if let Some(replacement) = replacement {
                server.replace(replacement)
            } else if !enabled_next {
                server.take()
            } else {
                None
            };
            if let Some(previous) = previous { previous.stop(); }
        }

        Ok(json!({
            "localUrl": server.as_ref().map(|server| &server.url),
            "lanUrl": server.as_ref().and_then(|server| server.lan_url.as_ref()),
            "allowLan": allow_lan_next,
            "restoreFailed": enabled_next && server.is_none(),
        }))
    }
}

#[cfg(desktop)]
pub async fn restore_desktop_web_access(app: tauri::AppHandle) {
    let access = app.state::<DesktopWebAccess>();
    let state = app.state::<AppState>();
    if let Err(err) = access.configure(&app, &state.client, None, None).await {
        log::warn!("desktop_web.restore_failed: {err}");
    }
}

#[tauri::command]
pub async fn desktop_web_access(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    access: State<'_, DesktopWebAccess>,
    enabled: Option<bool>,
    allow_lan: Option<bool>,
) -> Result<Option<serde_json::Value>, String> {
    #[cfg(desktop)]
    {
        access.configure(&app, &state.client, enabled, allow_lan).await.map(Some)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state, access, enabled, allow_lan);
        Ok(None)
    }
}

#[derive(Default)]
pub struct LoginSession {
    callback_url: Mutex<Option<String>>,
    verification: tokio::sync::Mutex<LoginVerification>,
}

#[derive(Default)]
struct LoginVerification {
    attempted_access_callback: Option<String>,
    completed: bool,
    #[cfg(any(target_os = "ios", test))]
    ios_cookie_fingerprint: Option<String>,
    #[cfg(any(target_os = "ios", test))]
    ios_cookie_attempts: u8,
    #[cfg(any(target_os = "ios", test))]
    ios_cookie_next_retry: Option<Instant>,
}

impl LoginVerification {
    fn should_exchange(&self, callback: &str, has_session: bool) -> bool {
        has_session && self.attempted_access_callback.as_deref() != Some(callback)
    }

    /// 没有 Cookie 的等待不计次数；同一会话失败四次后暂停十秒，登录后仍可继续同步。
    #[cfg(any(target_os = "ios", test))]
    fn should_verify_ios_cookie(&mut self, cookie: &str, callback: Option<&str>) -> bool {
        let mut pairs = cookie.split(';').map(str::trim).collect::<Vec<_>>();
        pairs.sort_unstable();
        let fingerprint = format!("{:x}", Md5::digest(format!("{}\n{}", pairs.join(";"), callback.unwrap_or_default()).as_bytes()));
        if self.ios_cookie_fingerprint.as_deref() != Some(fingerprint.as_str()) {
            self.ios_cookie_fingerprint = Some(fingerprint);
            self.ios_cookie_attempts = 0;
            self.ios_cookie_next_retry = None;
        }
        if self.ios_cookie_attempts >= 4 {
            if self.ios_cookie_next_retry.is_some_and(|at| Instant::now() < at) { return false; }
            self.ios_cookie_attempts = 0;
        }
        self.ios_cookie_attempts += 1;
        if self.ios_cookie_attempts == 4 { self.ios_cookie_next_retry = Some(Instant::now() + Duration::from_secs(10)); }
        true
    }
}

/// iOS 官方页面可能在原 URL 内完成短信登录，不依赖网页是否发生跳转。
#[cfg(any(target_os = "ios", test))]
fn should_poll_ios_login_cookies(url: &reqwest::Url) -> bool {
    if url.scheme() != "https" { return false; }
    match url.host_str() {
        Some("account.coolapk.com") => matches!(url.path().trim_end_matches('/'), "/auth/login" | "/auth/callback"),
        Some("www.coolapk.com" | "m.coolapk.com" | "coolapk.com") => true,
        _ => false,
    }
}

/// 返回按钮只使用固定导航标记，官方远程页面仍不具备 IPC 权限。
#[cfg(any(target_os = "ios", test))]
fn is_ios_login_return_url(url: &reqwest::Url) -> bool {
    url.scheme() == "coolapk-login" && url.host_str() == Some("return") && matches!(url.path(), "" | "/") && url.username().is_empty() && url.password().is_none() && url.port().is_none() && url.query().is_none() && url.fragment().is_none()
}

/// 按域名优先级合并 Cookie，account 域覆盖其他子域的同名旧值。
#[cfg(any(target_os = "ios", test))]
fn merge_ios_login_cookies(mut cookies: Vec<(String, String, String)>) -> String {
    cookies.retain(|(domain, name, value)| is_coolapk_cookie_domain(domain) && (name != "SESSID" || CoolapkClient::has_valid_session_cookie(&format!("SESSID={value}"))));
    cookies.sort_by_key(|(domain, name, value)| {
        let domain = domain.trim_start_matches('.').to_ascii_lowercase();
        let priority = match domain.as_str() { "account.coolapk.com" => 3, "coolapk.com" => 2, _ => 1 };
        (priority, domain, name.clone(), value.clone())
    });
    let header = cookies.into_iter().map(|(_, name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("; ");
    merge_cookie_headers(None, Some(&header)).unwrap_or_default()
}

static IMAGE_SAVE_LOCK: Mutex<()> = Mutex::new(());
static IMAGE_TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

/// 登录窗口使用桌面 Chromium UA，避免网易易盾把鼠标事件误判为仅支持触摸事件。
const LOGIN_WEBVIEW_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";
/// 登录窗先加载酷安主站再跳转，浏览器才会给 account.coolapk.com 带上酷安域 Referer；
/// 直接导航到登录/退出路径没有 Referer，会被站点的 567 安全策略拦截。
/// 带片段标记是为了只在跳板页跳转，避免登录成功后回到主站落地页时再次被拉去 logout。
const LOGIN_BOUNCE_URL: &str = "https://www.coolapk.com/#coolapk-desktop-login";

// 发帖搜索使用独立接口，避免改变发现页的话题搜索行为。
// These operations have the same arguments and behavior in the app and the HTTP service.
macro_rules! shared_commands {
    ($($mode:ident fn $name:ident(
        $state:ident $(, $arg:ident: $ty:ty)* $(,)?
    ) -> $result:ty $body:block)*) => {
        $(shared_commands!(@native $mode fn $name($state $(, $arg: $ty)*) -> $result $body);)*

    };
    (@native async fn $name:ident($state:ident $(, $arg:ident: $ty:ty)*) -> $result:ty $body:block) => {
        #[tauri::command]
        pub async fn $name($state: State<'_, AppState> $(, $arg: $ty)*) -> Result<$result, String> $body
    };
    (@native sync fn $name:ident($state:ident $(, $arg:ident: $ty:ty)*) -> $result:ty $body:block) => {
        #[tauri::command]
        pub fn $name($state: State<'_, AppState> $(, $arg: $ty)*) -> Result<$result, String> $body
    };
}

include!("shared_commands.rs");

#[tauri::command]
pub async fn save_cookie_securely(state: State<'_, AppState>,
    cookie_str: String,
) -> Result<String, String> {
    log::info!(
        "login.cookie_received has_session={}",
        CoolapkClient::has_valid_session_cookie(&cookie_str)
    );
    state.client.set_user_cookie(cookie_str)?;
    // 保存和验证分开：回调页必须先确认服务端返回真实账号，再关登录窗口。
    log::info!("login.cookie_staged");
    Ok("登录 Cookie 已载入，正在验证会话".to_string())
}

#[tauri::command]
pub async fn persist_current_account(state: State<'_, AppState>,
    uid: String,
    username: String,
    user_avatar: String,
) -> Result<Value, String> {
    state
        .client
        .persist_current_account(&uid, &username, &user_avatar)
        .await
}

#[tauri::command]
pub async fn upload_publish_video(state: State<'_, AppState>, video_bytes: Vec<u8>, file_name: String, cover_bytes: Vec<u8>, duration: u64) -> Result<Value, String> {
    state.client.upload_publish_video(&video_bytes, &file_name, &cover_bytes, duration).await
}

#[tauri::command]
pub async fn upload_image(state: State<'_, AppState>,
    image_bytes: Vec<u8>,
    file_name: String,
    content_type: String,
    dir: String,
    to_uid: Option<String>,
    live_video_bytes: Option<Vec<u8>>,
    hdr: Option<u32>,
) -> Result<Value, String> {
    state
        .client
        .upload_image_with_live(
            &image_bytes,
            &file_name,
            &content_type,
            &dir,
            to_uid.as_deref(),
            live_video_bytes.as_deref(),
            hdr.unwrap_or(0),
        )
        .await
}

#[tauri::command]
pub async fn change_avatar(state: State<'_, AppState>,
    image_bytes: Vec<u8>,
    file_name: String,
    content_type: String,
) -> Result<Value, String> {
    state
        .client
        .change_avatar(&image_bytes, &file_name, &content_type)
        .await
}

#[tauri::command]
pub async fn get_live_photo_video_header(state: State<'_, AppState>, video_url: String) -> Result<String, String> {
    state.client.get_live_photo_video_header(&video_url).await
}

const APK_DOWNLOAD_MAX_BYTES: u64 = 8 * 1024 * 1024 * 1024;

fn constrain_windows_download_file_name(target_dir: &Path, file_name: String) -> Result<String, String> {
    if !cfg!(windows) {
        return Ok(file_name);
    }
    const MAX_WINDOWS_PATH_UNITS: usize = 240;
    let path = Path::new(&file_name);
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("apk");
    let suffix = format!(".{extension}");
    let stem = path.file_stem().and_then(|value| value.to_str()).unwrap_or("coolapk");
    let directory_units = target_dir.as_os_str().to_string_lossy().encode_utf16().count();
    let reserved_units = directory_units + 1 + suffix.encode_utf16().count() + ".part".encode_utf16().count();
    let max_stem_units = MAX_WINDOWS_PATH_UNITS.saturating_sub(reserved_units);
    if max_stem_units == 0 {
        return Err("下载目录路径过长，请选择更短的目录".to_string());
    }
    let mut shortened_stem = String::new();
    let mut used_units = 0;
    for character in stem.chars() {
        let units = character.len_utf16();
        if used_units + units > max_stem_units {
            break;
        }
        shortened_stem.push(character);
        used_units += units;
    }
    if shortened_stem.is_empty() {
        return Err("下载文件名过长且无法缩短".to_string());
    }
    Ok(format!("{shortened_stem}{suffix}"))
}

fn partial_download_path(target: &Path) -> Result<PathBuf, String> {
    let file_name = target.file_name().ok_or_else(|| "下载文件路径不合法".to_string())?;
    let mut partial_name = file_name.to_os_string();
    partial_name.push(".part");
    Ok(target.with_file_name(partial_name))
}

fn paths_equivalent(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        left.to_string_lossy().eq_ignore_ascii_case(&right.to_string_lossy())
    } else {
        left == right
    }
}

pub(crate) fn path_is_direct_child_of(path: &Path, target_dir: &Path) -> Result<bool, String> {
    let parent = path.parent().ok_or_else(|| "下载文件路径不合法".to_string())?;
    let canonical_dir = std::fs::canonicalize(target_dir).map_err(|_| "下载目录不存在或无法访问".to_string())?;
    let canonical_parent = std::fs::canonicalize(parent).map_err(|_| "下载文件所在目录不存在或无法访问".to_string())?;
    Ok(paths_equivalent(&canonical_dir, &canonical_parent))
}

pub(crate) fn reject_download_symlink(path: &Path) -> Result<(), String> {
    if let Ok(metadata) = std::fs::symlink_metadata(path) {
        if metadata.file_type().is_symlink() {
            return Err("拒绝操作符号链接下载文件".to_string());
        }
    }
    Ok(())
}

fn download_event_payload(
    task_id: &str,
    status: &str,
    downloaded: u64,
    total: u64,
    speed: u64,
    target_path: &std::path::Path,
    partial_path: &std::path::Path,
    error: Option<&str>,
) -> Value {
    let mut payload = json!({
        "taskId": task_id,
        "status": status,
        "downloaded": downloaded,
        "total": total,
        "speed": speed,
        "path": target_path.to_string_lossy(),
        "partialPath": partial_path.to_string_lossy(),
    });
    if let Some(error) = error {
        payload["error"] = json!(error);
    }
    payload
}

fn download_control(control: &tokio::sync::watch::Receiver<DownloadControl>) -> DownloadControl {
    *control.borrow()
}

async fn run_apk_download(
    app: &tauri::AppHandle,
    client: &CoolapkClient,
    control: &mut tokio::sync::watch::Receiver<DownloadControl>,
    task_id: &str,
    package_name: &str,
    apk_name: &str,
    apk_id: Option<&str>,
    version_code: Option<&str>,
    file_name: &str,
    dir: Option<&str>,
    target_path: Option<&str>,
    extra_analysis_data: Option<&str>,
) -> Result<Value, String> {
    use reqwest::header::CONTENT_TYPE;
    use tauri::Emitter;
    use tokio::io::AsyncWriteExt;

    let target_dir = user_save_dir(app, dir)?;
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|error| format!("创建下载目录失败：{error}"))?;
    let safe_file_name = constrain_windows_download_file_name(&target_dir, sanitize_apk_file_name(file_name)?)?;
    let target = if let Some(raw_path) = target_path.map(str::trim).filter(|value| !value.is_empty()) {
        let path = validate_download_path_for_file_operation(raw_path)?;
        if !path_is_direct_child_of(&path, &target_dir)? {
            return Err("下载文件必须位于当前下载目录中".to_string());
        }
        reject_download_symlink(&path)?;
        path
    } else {
        next_available_file_path(&target_dir, &safe_file_name)
    };
    let partial = partial_download_path(&target)?;
    reject_download_symlink(&partial)?;
    if target.is_file() && !partial.is_file() {
        return Err(format!("目标文件已经存在：{}", target.display()));
    }
    let existing_length = tokio::fs::metadata(&partial)
        .await
        .map(|metadata| metadata.len())
        .unwrap_or(0);
    if existing_length == 0 && !partial.exists() {
        // 先创建唯一的临时文件占位，避免两个并发任务在网络请求期间选中同一个目标路径。
        let reservation = tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&partial)
            .await
            .map_err(|error| format!("创建临时文件失败：{error}"))?;
        drop(reservation);
    }
    let _ = app.emit(
        "apk-download-progress",
        download_event_payload(task_id, "starting", existing_length, 0, 0, &target, &partial, None),
    );

    // 官方客户端先从应用详情取得数字应用 ID 和版本号，再请求 /v6/apk/download。
    let request_url = resolve_apk_download_url(client, package_name, apk_id, version_code, extra_analysis_data).await?;
    let host = request_url.host_str().unwrap_or_default().to_string();
    let is_coolapk_download = is_coolapk_download_host(&host);

    if download_control(control) == DownloadControl::Cancel {
        let _ = tokio::fs::remove_file(&partial).await;
        let _ = app.emit(
            "apk-download-progress",
            download_event_payload(task_id, "canceled", 0, 0, 0, &target, &partial, None),
        );
        return Ok(json!({ "status": "canceled", "path": target, "partialPath": partial }));
    }

    let mut response = request_apk_download(client, &request_url, existing_length, SessionPolicy::Download).await?;
    if response.status().as_u16() == 416 && existing_length > 0 {
        drop(response);
        let _ = tokio::fs::remove_file(&partial).await;
        return Err("服务器拒绝断点续传，已清理临时文件，请重试下载".to_string());
    }
    if !response.status().is_success() {
        return Err(format!("下载失败：HTTP {}", response.status()));
    }
    let response_status = response.status();
    let append = existing_length > 0 && response_status.as_u16() == 206;
    let initial_downloaded = if append { existing_length } else { 0 };
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if content_type.starts_with("text/html") || content_type.starts_with("application/xhtml+xml") {
        return Err("下载响应是网页内容，不是应用安装包，已拒绝保存".to_string());
    }
    let final_url = response.url().to_string();
    if is_coolapk_download {
        // 反编译 APK 的 CoolMarketDownloadNetworkExecutor 会在收到响应后调用
        // downloadVerify；接口异常时官方会继续下载，只有明确返回空结果才判定为劫持。
        if let Ok(verification) = client
            .verify_apk_download(apk_name, request_url.as_str(), &final_url)
            .await
        {
            if empty_download_verification(&verification) {
                return Err("酷安下载校验未通过，已拒绝保存安装包".to_string());
            }
        }
    }
    let total = if append {
        response
            .content_length()
            .map(|length| length.saturating_add(existing_length))
            .unwrap_or(0)
    } else {
        response.content_length().unwrap_or(0)
    };
    if total > APK_DOWNLOAD_MAX_BYTES {
        return Err("安装包体积超过 8GB，已拒绝下载".to_string());
    }
    let mut file = if append {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&partial)
            .await
            .map_err(|error| format!("打开断点文件失败：{error}"))?
    } else {
        tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&partial)
            .await
            .map_err(|error| format!("创建临时文件失败：{error}"))?
    };
    let mut downloaded = initial_downloaded;
    // 速度只统计「本次会话新增字节」：续传时 downloaded 从历史断点起算，
    // 若直接用它除以会话耗时，恢复后首秒速度会虚高到断点总量级，ETA 同步失真。
    let session_start_downloaded = initial_downloaded;
    let started_at = Instant::now();
    loop {
        match download_control(control) {
            DownloadControl::Pause => {
                drop(file);
                let _ = app.emit(
                    "apk-download-progress",
                    download_event_payload(task_id, "paused", downloaded, total, 0, &target, &partial, None),
                );
                return Ok(json!({ "status": "paused", "downloaded": downloaded, "total": total, "path": target, "partialPath": partial }));
            }
            DownloadControl::Cancel => {
                drop(file);
                let _ = tokio::fs::remove_file(&partial).await;
                let _ = app.emit(
                    "apk-download-progress",
                    download_event_payload(task_id, "canceled", 0, total, 0, &target, &partial, None),
                );
                return Ok(json!({ "status": "canceled", "downloaded": 0, "total": total, "path": target, "partialPath": partial }));
            }
            DownloadControl::Run => {}
        }
        let chunk = tokio::select! {
            result = response.chunk() => result.map_err(|error| format!("读取下载数据失败：{error}"))?,
            changed = control.changed() => {
                changed.map_err(|_| "下载任务控制器已关闭".to_string())?;
                continue;
            }
        };
        let Some(chunk) = chunk else { break };
        if chunk.is_empty() {
            continue;
        }
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > APK_DOWNLOAD_MAX_BYTES {
            drop(file);
            return Err("安装包体积超过 8GB，已中止下载".to_string());
        }
        file.write_all(&chunk)
            .await
            .map_err(|error| format!("写入临时文件失败：{error}"))?;
        let session_bytes = downloaded.saturating_sub(session_start_downloaded);
        let speed = session_bytes / started_at.elapsed().as_secs().max(1);
        let _ = app.emit(
            "apk-download-progress",
            download_event_payload(task_id, "downloading", downloaded, total, speed, &target, &partial, None),
        );
    }
    file.flush().await.map_err(|error| format!("刷新临时文件失败：{error}"))?;
    file.sync_all().await.map_err(|error| format!("同步临时文件失败：{error}"))?;
    drop(file);
    if total > 0 && downloaded != total {
        return Err(format!("下载中断：已下载 {downloaded}/{total} 字节"));
    }
    tokio::fs::rename(&partial, &target)
        .await
        .map_err(|error| format!("保存安装包失败：{error}"))?;
    #[cfg(not(target_os = "android"))]
    let published_path: Option<String> = None;
    #[cfg(target_os = "android")]
    let published_path = match publish_user_file(app, &target).await {
        Ok(location) => Some(location),
        Err(error) => {
        // 原始安装包仍可安装、打开或再次导出，不把已经完成的下载标记为失败。
        log::warn!("安装包已下载，公共目录保存失败：{error}");
        let _ = app.emit("android-file-save-error", &error);
        None
        }
    };
    let session_bytes = downloaded.saturating_sub(session_start_downloaded);
    let speed = session_bytes / started_at.elapsed().as_secs().max(1);
    let mut completed = download_event_payload(task_id, "completed", downloaded, total, speed, &target, &partial, None);
    completed["publicPath"] = json!(published_path);
    let _ = app.emit(
        "apk-download-progress",
        completed,
    );
    Ok(json!({ "status": "completed", "downloaded": downloaded, "total": total, "path": target, "partialPath": partial, "publicPath": published_path }))
}

#[tauri::command]
pub async fn start_apk_download(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    task_id: String,
    package_name: String,
    apk_name: String,
    apk_id: Option<String>,
    version_code: Option<String>,
    file_name: String,
    dir: Option<String>,
    target_path: Option<String>,
    extra_analysis_data: Option<String>,
) -> Result<Value, String> {
    if task_id.trim().is_empty() || package_name.trim().is_empty() {
        return Err("下载任务参数不完整".to_string());
    }
    let mut control = state.downloads.register(&task_id)?;
    let result = run_apk_download(
        &app,
        &state.client,
        &mut control,
        &task_id,
        &package_name,
        if apk_name.trim().is_empty() { &package_name } else { &apk_name },
        apk_id.as_deref(),
        version_code.as_deref(),
        &file_name,
        dir.as_deref(),
        target_path.as_deref(),
        extra_analysis_data.as_deref(),
    )
    .await;
    state.downloads.finish(&task_id);
    if let Err(error) = &result {
        let _ = app.emit(
            "apk-download-progress",
            json!({ "taskId": task_id, "status": "failed", "error": error }),
        );
    }
    result
}

#[tauri::command]
pub fn pause_apk_download(state: State<'_, AppState>, task_id: String) -> Result<(), String> {
    state.downloads.request(&task_id, DownloadControl::Pause)
}

#[tauri::command]
pub fn cancel_apk_download(state: State<'_, AppState>, task_id: String) -> Result<(), String> {
    state.downloads.request(&task_id, DownloadControl::Cancel)
}

pub(crate) fn validate_download_path_for_file_operation(raw_path: &str) -> Result<PathBuf, String> {
    let path = validate_custom_dir(raw_path.trim(), "下载文件路径")?;
    let name = path.file_name().and_then(|value| value.to_str()).unwrap_or_default();
    let lower_name = name.to_ascii_lowercase();
    let is_partial = lower_name.ends_with(".part");
    let base_name = if is_partial { &lower_name[..lower_name.len() - 5] } else { &lower_name };
    if name.is_empty()
        || name.contains("..")
        || is_windows_reserved_file_name(base_name)
        || ![".apk", ".xapk", ".apks"].iter().any(|suffix| base_name.ends_with(suffix))
    {
        return Err("下载文件路径不合法".to_string());
    }
    Ok(path)
}

#[tauri::command]
pub async fn delete_apk_download_file(
    app: tauri::AppHandle,
    target_path: Option<String>,
    partial_path: Option<String>,
    dir: Option<String>,
    public_path: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if let Some(location) = public_path.filter(|value| !value.is_empty()) {
        let result = call_android_update_method(&app, "deletePublishedApk", location).await?;
        if result != "deleted" { return Err(result.trim_start_matches("error:").to_string()); }
    }
    #[cfg(not(target_os = "android"))]
    let _ = public_path;
    let target_dir = user_save_dir(&app, dir.as_deref())?;
    for raw_path in [target_path, partial_path]
        .into_iter()
        .flatten()
        .filter(|path| !path.trim().is_empty())
    {
        let path = validate_download_path_for_file_operation(&raw_path)?;
        if !path_is_direct_child_of(&path, &target_dir)? {
            return Err("下载文件必须位于当前下载目录中".to_string());
        }
        reject_download_symlink(&path)?;
        if path.is_file() {
            tokio::fs::remove_file(&path)
                .await
                .map_err(|error| format!("删除下载文件失败：{error}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn install_apk_download(app: tauri::AppHandle, path: String) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let file = std::fs::canonicalize(&path).map_err(|_| "安装包不存在，请重新下载".to_string())?;
        let directory = user_save_dir(&app, None)?.canonicalize().map_err(|error| error.to_string())?;
        if file.parent() != Some(directory.as_path()) || !file.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("apk")) {
            return Err("只能安装应用下载目录内的 APK；拆分安装包请使用对应安装工具".to_string());
        }
        let result = call_android_update_method(&app, "installDownloadedApk", file.to_string_lossy().to_string()).await?;
        match result.as_str() {
            "started" | "permission_required" => Ok(result),
            _ => Err(result.trim_start_matches("error:").to_string()),
        }
    }
    #[cfg(not(target_os = "android"))]
    { let _ = (app, path); Err("此安装入口仅支持 Android".to_string()) }
}

#[tauri::command]
pub async fn open_apk_download_directory(
    app: tauri::AppHandle,
    dir: Option<String>,
) -> Result<(), String> {
    let target_dir = user_save_dir(&app, dir.as_deref())?;
    std::fs::create_dir_all(&target_dir).map_err(|error| format!("创建下载目录失败：{error}"))?;
    open_local_path(&app, &target_dir).await?;
    Ok(())
}

#[tauri::command]
pub fn set_network_proxy(state: State<'_, AppState>, proxy_url: Option<String>) -> Result<(), String> {
    state.client.set_network_proxy(proxy_url)
}

#[tauri::command]
pub async fn test_network_proxy(proxy_url: String) -> Result<super::network_proxy::ProxyTestResult, String> {
    super::network_proxy::test_connection(proxy_url.trim()).await
}

#[tauri::command]
pub async fn initialize_device_identity(state: State<'_, AppState>) -> Result<Value, String> {
    state.client.initialize_device_identity().await
}

#[tauri::command]
pub fn get_user_cookie(state: State<'_, AppState>) -> Result<Option<String>, String> {
    Ok(state.client.get_user_cookie())
}

#[tauri::command]
pub async fn save_account(
    state: State<'_, AppState>,
    uid: String,
    username: String,
    user_avatar: String,
    cookie: String,
) -> Result<Value, String> {
    state
        .client
        .save_account(&uid, &username, &user_avatar, &cookie)
        .await
}

#[tauri::command]
pub async fn login_by_account(
    state: State<'_, AppState>,
    account: String,
    password: String,
) -> Result<Value, String> {
    state.client.login_by_account(&account, &password).await
}

#[tauri::command]
pub async fn send_sms_vcode(state: State<'_, AppState>, mobile: String) -> Result<Value, String> {
    state.client.send_sms_vcode(&mobile).await
}

#[tauri::command]
pub async fn login_by_mobile(
    state: State<'_, AppState>,
    mobile: String,
    vcode: String,
) -> Result<Value, String> {
    state.client.login_by_mobile(&mobile, &vcode).await
}

#[tauri::command]
pub async fn get_image_data_url(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    url: String,
    cache_dir: Option<String>,
    cache_ttl_days: Option<u64>,
    image_fallback_ip: Option<String>,
) -> Result<String, String> {
    let uses_default_cache_dir = cache_dir.as_deref().map(str::trim).unwrap_or("").is_empty();
    if uses_default_cache_dir {
        if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
            if let Some((mime, bytes)) = cache.get(&url) {
                return Ok(format!("data:{mime};base64,{}", BASE64.encode(bytes.as_ref())));
            }
        }
    }

    let cache_file = image_cache_file(&app, cache_dir.as_deref(), &url)?;
    let ttl_days = cache_ttl_days.unwrap_or(7);

    if let Some((mime, bytes)) = read_image_cache_bytes(&cache_file, ttl_days).await {
        if uses_default_cache_dir {
            if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
                cache.insert(url.clone(), mime.clone(), std::sync::Arc::new(bytes.clone()));
            }
        }
        return Ok(format!("data:{mime};base64,{}", BASE64.encode(&bytes)));
    }

    #[cfg(desktop)]
    let data_url = match super::image_fallback::load(&state.client, &url, image_fallback_ip.as_deref()).await {
        Ok(value) => Ok(value),
        Err(error) if error.contains("HTTP 404") => {
            if let Some(fallback_url) = strip_coolapk_thumbnail_suffix(&url) {
                super::image_fallback::load(&state.client, &fallback_url, image_fallback_ip.as_deref()).await
            } else {
                Err(error)
            }
        }
        Err(error) => Err(error),
    }?;
    #[cfg(not(desktop))]
    let data_url = {
        let _ = image_fallback_ip;
        match state.client.get_image_data_url(&url).await {
            Ok(value) => Ok(value),
            Err(error) if error.contains("HTTP 404") => {
                if let Some(fallback_url) = strip_coolapk_thumbnail_suffix(&url) {
                    state.client.get_image_data_url(&fallback_url).await
                } else {
                    Err(error)
                }
            }
            Err(error) => Err(error),
        }?
    };
    // 写缓存失败不能影响图片显示，网络请求成功后始终优先返回图片。
    let _ = write_image_cache(&cache_file, &data_url).await;
    if uses_default_cache_dir {
        if let Ok((mime, bytes)) = decode_image_data_url(&data_url) {
            if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
                cache.insert(url, mime.to_string(), std::sync::Arc::new(bytes));
            }
        }
    }
    Ok(data_url)
}

fn validate_custom_dir(value: &str, label: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(value);
    if !path.is_absolute() {
        return Err(format!("{label}必须是当前平台的绝对路径：{value}"));
    }
    Ok(path)
}

pub(crate) fn user_save_dir(app: &tauri::AppHandle, custom_dir: Option<&str>) -> Result<PathBuf, String> {
    // Android 先在应用目录落盘，再通过 MediaStore/系统保存器导出；跨设备导入的桌面路径不适用。
    #[cfg(target_os = "android")]
    {
        let _ = custom_dir;
        return app.path().download_dir().map_err(|error| error.to_string());
    }
    #[cfg(not(target_os = "android"))]
    {
    if let Some(custom_dir) = custom_dir.map(str::trim).filter(|value| !value.is_empty()) {
        return validate_custom_dir(custom_dir, "自定义下载目录");
    }
    app.path()
        .download_dir()
        .map_err(|_| "无法获取系统下载目录，请在设置中选择下载目录".to_string())
    }
}

/// 返回当前平台实际使用的下载目录，便于设置页展示真实路径。
#[tauri::command]
pub fn get_download_directory(app: tauri::AppHandle, dir: Option<String>) -> Result<String, String> {
    Ok(user_save_dir(&app, dir.as_deref())?.to_string_lossy().to_string())
}

/// 通用下载不限制文件格式，完成前仅写临时文件，失败时清理半成品。
#[tauri::command]
pub async fn save_file(state: State<'_, AppState>, app: tauri::AppHandle, url: String, dir: Option<String>, cached_data_url: Option<String>, cache_dir: Option<String>, cache_ttl_days: Option<u64>) -> Result<String, String> {
    use tokio::io::AsyncReadExt;
    let target_dir = user_save_dir(&app, dir.as_deref())?;
    tokio::fs::create_dir_all(&target_dir).await.map_err(|error| format!("创建下载目录失败：{error}"))?;
    // 精确匹配原资源缓存，绝不拿静态缩略图代替动图原文件。
    let cached = if cached_data_url.is_some() { cached_data_url }
        else if url.starts_with("data:") { Some(url.clone()) }
        else if let Ok(cache_file) = image_cache_file(&app, cache_dir.as_deref(), &url) { read_image_cache(&cache_file, cache_ttl_days.unwrap_or(7)).await }
        else { None };
    if let Some(data_url) = cached {
        let (mime_type, bytes) = decode_file_data_url(&data_url)?;
        let file_name = build_download_file_name(&url, "", mime_type, &bytes);
        let target_path = save_image_bytes(&target_dir, &file_name, &bytes).await?;
        return publish_user_file(&app, &target_path).await;
    }
    let sequence = IMAGE_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let nonce = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let temp_path = target_dir.join(format!(".coolapk-download-{}-{nonce}-{sequence}.part", std::process::id()));
    let result = async {
        let (mime_type, disposition, final_url) = state.client.download_file_to(&url, &temp_path).await?;
        // 只读取文件头判断格式，大文件下载无需整份载入内存。
        let mut file = tokio::fs::File::open(&temp_path).await.map_err(|error| error.to_string())?;
        let mut header = [0u8; 64];
        let length = file.read(&mut header).await.map_err(|error| error.to_string())?;
        drop(file);
        let file_name = build_download_file_name(&final_url, &disposition, &mime_type, &header[..length]);
        let target_path = {
            let _lock = IMAGE_SAVE_LOCK.lock().map_err(|_| "文件保存锁已损坏".to_string())?;
            let target_path = next_available_file_path(&target_dir, &file_name);
            std::fs::rename(&temp_path, &target_path).map_err(|error| format!("保存下载文件失败：{error}"))?;
            target_path
        };
        publish_user_file(&app, &target_path).await
    }.await;
    if result.is_err() { let _ = tokio::fs::remove_file(&temp_path).await; }
    result
}

/// 优先采用服务器文件名，未知格式保留原扩展名；无格式信息时使用 bin。
fn build_download_file_name(url: &str, disposition: &str, mime_type: &str, header: &[u8]) -> String {
    // 引号内的分号属于文件名，不能当成参数分隔符。
    let mut parts = Vec::new();
    let mut start = 0;
    let mut quoted = false;
    let mut escaped = false;
    for (index, character) in disposition.char_indices() {
        if escaped { escaped = false; continue; }
        if quoted && character == '\\' { escaped = true; continue; }
        if character == '"' { quoted = !quoted; }
        else if character == ';' && !quoted { parts.push(&disposition[start..index]); start = index + 1; }
    }
    parts.push(&disposition[start..]);
    let parameters: Vec<(&str, &str)> = parts.into_iter().filter_map(|part| part.trim().split_once('=')).collect();
    let extended = parameters.iter().find(|(key, _)| key.eq_ignore_ascii_case("filename*")).and_then(|(_, value)| {
        let mut fields = value.trim_matches('"').splitn(3, '\'');
        if !fields.next()?.eq_ignore_ascii_case("utf-8") { return None; }
        fields.next()?;
        Some(decode_download_name(fields.next()?))
    });
    let declared = extended.or_else(|| parameters.iter().find(|(key, _)| key.eq_ignore_ascii_case("filename")).map(|(_, value)| value.trim().trim_matches('"').to_string()));
    let source_name = declared.filter(|name| !name.trim().is_empty()).unwrap_or_else(|| {
        reqwest::Url::parse(url).ok().and_then(|parsed| parsed.path_segments().and_then(|mut segments| segments.next_back()).map(decode_download_name)).unwrap_or_default()
    });
    // 丢弃目录部分和各平台非法字符，同时保留中文名称。
    let leaf = source_name.rsplit(['/', '\\']).next().unwrap_or_default();
    let safe_name: String = leaf.chars().filter(|character| !character.is_control() && !"<>:\"/\\|?*".contains(*character)).take(120).collect();
    let safe_name = safe_name.trim_matches([' ', '.']);
    let mut name = if safe_name.is_empty() { "coolapk_file".to_string() } else { safe_name.to_string() };
    let detected = detect_image_mime(header);
    let mime = detected.unwrap_or_else(|| mime_type.split(';').next().unwrap_or_default().trim());
    let extension = match mime.to_ascii_lowercase().as_str() {
        mime if mime.starts_with("image/") => image_extension(mime),
        "video/mp4" => "mp4", "video/webm" => "webm", "video/quicktime" => "mov", "audio/mpeg" => "mp3", "audio/mp4" => "m4a", "audio/flac" => "flac", "audio/ogg" => "ogg", "audio/wav" | "audio/x-wav" => "wav",
        "application/zip" | "application/x-zip-compressed" => "zip", "application/pdf" => "pdf", "application/x-7z-compressed" => "7z", "application/vnd.rar" | "application/x-rar-compressed" => "rar", "application/gzip" => "gz", "text/plain" => "txt", "text/html" => "html", "application/json" => "json", _ => "",
    };
    let has_extension = Path::new(&name).extension().is_some();
    let named_image = Path::new(&name).extension().and_then(|value| value.to_str()).is_some_and(|value| ["jpg", "jpeg", "png", "gif", "gifv", "webp", "avif", "bmp", "svg", "tif", "tiff", "ico", "heic", "heif"].contains(&value.to_ascii_lowercase().as_str()));
    if detected.is_some() || !has_extension || (named_image && mime.starts_with("image/") && extension != "bin") {
        let stem = Path::new(&name).file_stem().and_then(|value| value.to_str()).unwrap_or("coolapk_file");
        name = format!("{stem}.{}", if extension.is_empty() { "bin" } else { extension });
    }
    // Windows 设备名不能直接作为文件名，包括带扩展名的情况。
    let stem = name.split('.').next().unwrap_or_default().to_ascii_uppercase();
    if ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"].contains(&stem.as_str()) { name = format!("coolapk_{name}"); }
    name
}

/// 文件名解码保留加号，异常编码维持原名称，避免对中文字符串按错误字节位置切片。
fn decode_download_name(value: &str) -> String {
    decode_percent_bytes(value).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).unwrap_or_else(|_| value.to_string())
}

#[tauri::command]
pub async fn save_image(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    url: String,
    dir: Option<String>,
) -> Result<String, String> {
    let (file_name, bytes) = if url.starts_with("data:image/") {
        let (mime_type, bytes) = decode_image_data_url(&url)?;
        let file_name = build_generated_image_file_name("coolapk_image", mime_type);
        (file_name, bytes)
    } else {
        let data_url = state.client.get_image_data_url(&url).await?;
        let (mime_type, bytes) = decode_image_data_url(&data_url)?;
        let file_name = build_image_file_name(&url, mime_type);
        (file_name, bytes)
    };
    let target_dir = user_save_dir(&app, dir.as_deref())?;

    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|error| format!("创建图片保存目录失败：{error}"))?;
    let target_path = save_image_bytes(&target_dir, &file_name, &bytes).await?;

    publish_user_file(&app, &target_path).await
}

/// 保存前端生成的 Base64 分享图，目录为空时使用系统下载目录。
#[tauri::command]
pub async fn save_image_data_url(
    app: tauri::AppHandle,
    data_url: String,
    file_name: String,
    dir: Option<String>,
) -> Result<String, String> {
    if data_url.len() > 64 * 1024 * 1024 {
        return Err("分享图数据过大（超过 64MB）".to_string());
    }
    let (mime_type, bytes) = decode_image_data_url(&data_url)?;
    if bytes.len() > 48 * 1024 * 1024 {
        return Err("分享图文件过大（超过 48MB）".to_string());
    }
    let file_name = build_generated_image_file_name(&file_name, mime_type);
    let target_dir = user_save_dir(&app, dir.as_deref())?;
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|error| format!("创建分享图保存目录失败：{error}"))?;
    let target_path = save_image_bytes(&target_dir, &file_name, &bytes).await?;
    publish_user_file(&app, &target_path).await
}

/// 下载图片到应用缓存后交给系统默认图片查看器，避免把 HTTPS 地址交给浏览器。
#[tauri::command]
pub async fn open_image_in_system_viewer(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    url: String,
    cache_dir: Option<String>,
) -> Result<String, String> {
    let (file_name, bytes) = if url.starts_with("data:image/") {
        let (mime_type, bytes) = decode_image_data_url(&url)?;
        let mut hasher = Md5::new();
        hasher.update(url.as_bytes());
        let file_name = format!(
            "system-{}.{}",
            hex::encode(hasher.finalize()),
            image_extension(mime_type)
        );
        (file_name, bytes)
    } else {
        let data_url = state.client.get_image_data_url(&url).await?;
        let (mime_type, bytes) = decode_image_data_url(&data_url)?;
        let mut hasher = Md5::new();
        hasher.update(url.as_bytes());
        let file_name = format!(
            "system-{}.{}",
            hex::encode(hasher.finalize()),
            image_extension(mime_type)
        );
        (file_name, bytes)
    };
    let target_dir = image_cache_root(&app, cache_dir.as_deref())?;
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|error| format!("创建图片缓存目录失败：{error}"))?;
    let preferred_path = target_dir.join(&file_name);
    let target_path = if preferred_path.is_file() {
        preferred_path
    } else {
        save_image_bytes(&target_dir, &file_name, &bytes).await?
    };
    open_local_path(&app, &target_path).await?;
    Ok(target_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn set_hdr_image_viewer(app: tauri::AppHandle, request_id: u64, enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        // 直接切换主窗口 HDR 色彩模式，不在应用内看图界面之上再叠加原生弹窗层。
        let payload = json!({ "requestId": request_id, "enabled": enabled });
        let status = call_android_update_method(&app, "setHdrImageMode", payload.to_string()).await?;
        if matches!(status.as_str(), "ok" | "superseded") {
            Ok(())
        } else {
            Err(status.strip_prefix("error:").unwrap_or(&status).to_string())
        }
    }
    #[cfg(not(target_os = "android"))]
    { let _ = (app, request_id, enabled); Ok(()) }
}

async fn save_image_bytes(
    target_dir: &std::path::Path,
    file_name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    use tokio::io::AsyncWriteExt;

    let sequence = IMAGE_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let nonce = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temp_path = target_dir.join(format!(
        ".{file_name}.{}-{nonce}-{sequence}.part",
        std::process::id()
    ));
    let mut temp_file = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .await
        .map_err(|error| format!("创建图片临时文件失败：{error}"))?;
    if let Err(error) = async {
        temp_file.write_all(bytes).await?;
        temp_file.flush().await?;
        temp_file.sync_all().await
    }
    .await
    {
        drop(temp_file);
        let _ = tokio::fs::remove_file(&temp_path).await;
        return Err(format!("写入图片临时文件失败：{error}"));
    }
    drop(temp_file);

    let result = {
        let _lock = IMAGE_SAVE_LOCK
            .lock()
            .map_err(|_| "图片保存锁已损坏".to_string())?;
        let target_path = next_available_file_path(target_dir, file_name);
        std::fs::rename(&temp_path, &target_path)
            .map(|_| target_path)
            .map_err(|error| format!("保存图片失败：{error}"))
    };
    if result.is_err() {
        let _ = tokio::fs::remove_file(&temp_path).await;
    }
    result
}

fn decode_image_data_url(data_url: &str) -> Result<(&str, Vec<u8>), String> {
    let (mime_type, bytes) = decode_file_data_url(data_url)?;
    if !mime_type.starts_with("image/") { return Err("下载内容不是图片".to_string()); }
    Ok((mime_type, bytes))
}

/// 已加载的完整文件可直接保存，支持任意 MIME，不经过画布截图或格式转换。
fn decode_file_data_url(data_url: &str) -> Result<(&str, Vec<u8>), String> {
    let (header, payload) = data_url
        .split_once(',')
        .ok_or_else(|| "文件数据格式无效".to_string())?;
    let mime_type = header
        .strip_prefix("data:")
        .and_then(|value| value.split(';').next())
        .ok_or_else(|| "文件数据类型无效".to_string())?;
    let mime_type = if mime_type.is_empty() { "text/plain" } else { mime_type };
    let bytes = if header.ends_with(";base64") {
        BASE64.decode(payload).map_err(|error| format!("文件数据解码失败：{error}"))?
    } else {
        // 普通 Data URL 使用百分号编码，不能通过有损 UTF-8 转换处理二进制字节。
        decode_percent_bytes(payload)?
    };
    // CDN 可能把动图声明为 JPEG；以文件头为准，保留原始字节和正确扩展名。
    let mime_type = detect_image_mime(&bytes).unwrap_or(mime_type);
    Ok((mime_type, bytes))
}

fn decode_percent_bytes(value: &str) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let mut remaining = value.as_bytes();
    while !remaining.is_empty() {
        if remaining[0] == b'%' {
            let hex = remaining.get(1..3).and_then(|digits| std::str::from_utf8(digits).ok()).and_then(|digits| u8::from_str_radix(digits, 16).ok()).ok_or_else(|| "文件数据包含无效百分号编码".to_string())?;
            bytes.push(hex);
            remaining = &remaining[3..];
        } else {
            bytes.push(remaining[0]);
            remaining = &remaining[1..];
        }
    }
    Ok(bytes)
}

/// 使用文件头识别图片格式，不对原始数据进行转码。
fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") { Some("image/gif") }
    else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { Some("image/png") }
    else if bytes.starts_with(b"\xff\xd8\xff") { Some("image/jpeg") }
    else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { Some("image/webp") }
    else if bytes.starts_with(b"BM") { Some("image/bmp") }
    else if bytes.starts_with(b"II\x2a\0") || bytes.starts_with(b"MM\0\x2a") { Some("image/tiff") }
    else if bytes.get(4..8) == Some(b"ftyp") && matches!(bytes.get(8..12), Some(b"avif" | b"avis")) { Some("image/avif") }
    else { None }
}

fn image_extension(mime_type: &str) -> &'static str {
    match mime_type.to_ascii_lowercase().as_str() {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "image/bmp" => "bmp",
        "image/svg+xml" => "svg",
        "image/tiff" => "tiff",
        "image/x-icon" | "image/vnd.microsoft.icon" => "ico",
        "image/heic" => "heic",
        "image/heif" => "heif",
        _ => "bin",
    }
}

fn build_image_file_name(url: &str, mime_type: &str) -> String {
    let source_name = reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| {
            parsed
                .path_segments()
                .and_then(|mut segments| segments.next_back())
                .map(str::to_string)
        })
        .unwrap_or_default();
    let stem = std::path::Path::new(&source_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let safe_stem: String = stem
        .chars()
        .take(100)
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
        .collect();
    let final_stem = if safe_stem.is_empty() || safe_stem.eq_ignore_ascii_case("showimage") {
        let timestamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        format!("coolapk_image_{timestamp}")
    } else {
        safe_stem
    };
    format!("{final_stem}.{}", image_extension(mime_type))
}

fn build_generated_image_file_name(file_name: &str, mime_type: &str) -> String {
    let requested_stem = std::path::Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    let safe_stem: String = requested_stem
        .chars()
        .take(100)
        .filter(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
        .collect();
    let final_stem = if safe_stem.is_empty() {
        let timestamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        format!("coolapk_share_{timestamp}")
    } else {
        safe_stem
    };
    format!("{final_stem}.{}", image_extension(mime_type))
}

fn next_available_file_path(dir: &std::path::Path, file_name: &str) -> PathBuf {
    let initial = dir.join(file_name);
    if !initial.exists() {
        return initial;
    }

    let path = std::path::Path::new(file_name);
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("coolapk_image");
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("jpg");
    for index in 2..=9999 {
        let candidate = dir.join(format!("{stem}_{index}.{extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{stem}_{}.{}", std::process::id(), extension))
}

/// 为包含 HTML 与图片资源的导出包创建独立目录。
#[tauri::command]
pub fn create_export_directory(
    app: tauri::AppHandle,
    directory_name: String,
    dir: Option<String>,
) -> Result<String, String> {
    let safe_name: String = directory_name
        .chars()
        .take(100)
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .collect();
    if safe_name.is_empty() || safe_name == "." || safe_name == ".." {
        return Err("导出目录名不合法".to_string());
    }

    let parent = user_save_dir(&app, dir.as_deref())?;
    std::fs::create_dir_all(&parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    let mut target = parent.join(&safe_name);
    if target.exists() {
        for index in 2..=9999 {
            let candidate = parent.join(format!("{safe_name}_{index}"));
            if !candidate.exists() {
                target = candidate;
                break;
            }
        }
    }
    std::fs::create_dir(&target).map_err(|e| format!("创建导出目录失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn open_url(app: tauri::AppHandle, url: String, mode: Option<String>) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static BROWSER_WINDOW_ID: AtomicU64 = AtomicU64::new(1);

    // 协议白名单：仅允许 http/https/mailto/tel。
    // 拒绝 file:、ms-msdt:、smb:、javascript: 等可被系统协议处理器滥用的 scheme，
    // 防止来自动态/评论里的恶意链接触发本地程序。
    let parsed = reqwest::Url::parse(&url).map_err(|e| format!("无效链接: {e}"))?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if !matches!(scheme.as_str(), "http" | "https" | "mailto" | "tel") {
        return Err(format!("不支持的链接协议: {scheme}"));
    }

    // 非酷安域名直接交给系统浏览器，即使调用方传了 internal 也不创建应用内窗口。
    let system_mode = mode.as_deref() == Some("system");
    let coolapk_host = parsed.host_str().is_some_and(|host| {
        host == "coolapk.com" || host.ends_with(".coolapk.com")
    }) && parsed.username().is_empty() && parsed.password().is_none();
    if system_mode || !coolapk_host || (scheme != "http" && scheme != "https") {
        use tauri_plugin_opener::OpenerExt;
        // 使用插件实例才能在移动端调用 Android Intent / iOS 原生接口。
        return app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string());
    }

    // 应用本身即 WebView 浏览器：外部链接在新开窗口内浏览，不调起系统浏览器
    let label = format!(
        "browser_window_{}",
        BROWSER_WINDOW_ID.fetch_add(1, Ordering::Relaxed)
    );
    let title = parsed.host_str().unwrap_or("链接").to_string();

    // 移动端 UA：酷安网页（如账号安全页）在桌面 UA 下会白屏，与登录窗口同一套已验证可用的 UA
    let equipment_editor = is_equipment_action_url(&parsed, "editProductOwner");
    let equipment_page = equipment_editor || is_equipment_action_url(&parsed, "productOwnerShare");
    // 先创建空白窗口并同步登录 Cookie，首次请求就必须携带当前账号身份。
    let initial_url = if equipment_page { reqwest::Url::parse("about:blank").unwrap() } else { parsed.clone() };
    let navigation_app = app.clone();
    let editor_label = label.clone();
    let browser = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::External(initial_url))
        .initialization_script(r#"
            if (location.href === 'about:blank') {
                const showLoading = () => {
                    document.title = '正在打开装备页面';
                    const body = document.body || document.documentElement.appendChild(document.createElement('body'));
                    body.style.cssText = 'font:16px system-ui;padding:48px;color:#333;background:#fff';
                    body.textContent = '正在同步登录状态并打开装备页面…';
                };
                if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showLoading, { once: true });
                else showLoading();
            }
        "#)
        .on_navigation(move |url| {
            if equipment_editor && is_equipment_action_url(url, "addProductOwner") {
                let app = navigation_app.clone();
                let window_label = editor_label.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(main) = app.get_webview_window("main") {
                        if let Err(error) = main.emit("equipment-product-picker", json!({ "windowLabel": window_label })) {
                            log::warn!("装备产品选择器打开失败: {error}");
                            return;
                        }
                        let _ = main.set_focus();
                    }
                });
                return false;
            }
            true
        })
        // 页面拿到服务端轮换后的 `.coolapk.com` 会话后，立即清掉注入的 host-only 副本，
        // 否则两份 SESSID 会同时出现在请求头里，保存装备会被判「请求不合法」。
        .on_page_load(move |window, payload| {
            if !equipment_page || payload.event() != tauri::webview::PageLoadEvent::Finished { return; }
            if payload.url().scheme() != "https" || payload.url().host_str() != Some("m.coolapk.com") { return; }
            // 官方页面把产品缩略图写成 http://image.coolapk.com/…，Android WebView 默认禁止混合内容，
            // 缩略图会全部加载失败；同一张图 https 也提供，升级子资源协议即可恢复。
            let _ = window.eval(equipment_https_upgrade_script());
            tauri::async_runtime::spawn(drop_equipment_host_only_cookies(window));
        })
        .title(title)
        .user_agent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1")
        .inner_size(1100.0, 780.0);
    #[cfg(desktop)]
    let browser = browser.center();
    #[cfg(desktop)]
    let browser = browser.decorations(true);
    let window = browser
        .visible(true)
        .build()
        .map_err(|e| e.to_string())?;
    if equipment_page {
        log::info!("equipment.window_created");
        // 焦点请求可能被系统拒绝，但不应因此关闭已经创建的窗口。
        let _ = window.set_focus();
        let cookie = app.state::<AppState>().client.get_user_cookie();
        let result = async {
            tokio::time::timeout(Duration::from_secs(10), sync_equipment_webview_cookie(&window, cookie.as_deref()))
                .await.map_err(|_| "装备窗口登录态同步超时，请关闭该窗口后重新尝试".to_string())??;
            window.navigate(parsed).map_err(|_| "无法加载装备页面".to_string())?;
            let _ = window.set_focus();
            Ok::<(), String>(())
        }.await;
        if let Err(message) = &result {
            log::warn!("equipment.window_open_failed reason={message}");
            let _ = window.eval(&equipment_window_error_script(message));
        }
        result?;
    }
    Ok(())
}

fn equipment_window_error_script(message: &str) -> String {
    let message = serde_json::to_string(message).unwrap();
    format!("document.title = '装备页面打开失败'; const body = document.body || document.documentElement.appendChild(document.createElement('body')); body.style.cssText = 'font:16px system-ui;padding:48px;color:#333;background:#fff'; body.textContent = '装备页面打开失败：' + {message};")
}

/// 官方装备页把产品缩略图写成 `http://image.coolapk.com/…`：
/// Android WebView 默认 `MIXED_CONTENT_NEVER_ALLOW`，https 页面里的 http 图片会直接加载失败
/// （桌面 WebKit/Chrome 会自动升级，所以只有 Android 看到破图）。
/// 同一张图 https 同样可访问，因此在窗口内把 http 子资源升级为 https，
/// 并把仍然失败的图隐藏掉，避免新增产品时服务端没给 logo 留下破图占位。
fn equipment_https_upgrade_script() -> &'static str {
    r#"(function () {
  if (window.__coolapkEquipmentImages) return;
  window.__coolapkEquipmentImages = true;
  var watch = function (img) {
    if (!img || img.nodeName !== 'IMG' || img.dataset.coolapkWatch) return;
    img.dataset.coolapkWatch = '1';
    img.addEventListener('error', function () { img.style.visibility = 'hidden'; }, { once: true });
  };
  var upgrade = function (img) {
    if (!img || img.nodeName !== 'IMG') return;
    var raw = img.getAttribute('src') || '';
    if (!raw) { img.style.visibility = 'hidden'; return; }
    if (raw.indexOf('http://') === 0) {
      watch(img);
      img.setAttribute('src', 'https://' + raw.slice('http://'.length));
    } else if (raw.indexOf('https://') === 0) {
      watch(img);
    }
  };
  var scan = function (root) {
    if (!root || root.nodeType !== 1) return;
    if (root.nodeName === 'IMG') upgrade(root);
    var images = root.querySelectorAll ? root.querySelectorAll('img') : [];
    for (var i = 0; i < images.length; i++) upgrade(images[i]);
  };
  var start = function () {
    scan(document.body || document.documentElement);
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) scan(added[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();"#
}

/// 装备页面 Cookie 的核对地址。
const EQUIPMENT_COOKIE_URL: &str = "https://m.coolapk.com/mp/do";
/// 注入用的 host-only 域：Linux/macOS 的 Cookie API 写不出带前导点的域 Cookie，
/// 窗口打开时网页还没有任何会话，首次 GET 只能靠这份 host-only 登录身份。
const EQUIPMENT_HOST_ONLY_DOMAIN: &str = "m.coolapk.com";
/// 酷安网页自己下发的域 Cookie（写入时带前导点，Android/Windows 走这条）。
#[cfg(any(windows, target_os = "android"))]
pub(super) const EQUIPMENT_SERVER_COOKIE_ATTR: &str = ".coolapk.com";
/// 同上，cookie crate 读回时会去掉前导点的形式。Linux/macOS 既不能替换也不能删除这类记录，
/// 只能由网页与服务端维护；注入的 host-only 副本必须在页面拿到它之后清掉
/// （见 `equipment_host_only_cleanup`）。
const EQUIPMENT_SERVER_COOKIE_DOMAIN: &str = "coolapk.com";

fn equipment_webview_cookies(header: &str) -> Vec<tauri::webview::Cookie<'static>> {
    header.split(';').filter_map(|part| {
        let (name, value) = part.trim().split_once('=')?;
        let name = name.trim();
        if name.is_empty() || name.eq_ignore_ascii_case("ddid")
            || !name.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&byte)) {
            return None;
        }
        // 凭据只作用于装备网页域，不交给前端脚本或任意外部网址。
        Some(tauri::webview::Cookie::build((name.to_string(), value.trim().to_string()))
            .domain(EQUIPMENT_HOST_ONLY_DOMAIN).path("/").secure(true).http_only(true).build())
    }).collect()
}

/// 页面已经拿到服务端下发的 `.coolapk.com` 会话后，注入的 host-only 副本必须删掉：
/// 同名 Cookie 会同时出现在请求头里，而 host-only 副本的会话是旧的，浏览器把它排在前面，
/// 服务端就会用过期会话校验 requestHash，保存或移除装备返回「服务器错误，请求不合法！」。
/// 只有在同名域 Cookie 已存在时才删，避免把首次加载唯一的一份登录态清空。
fn equipment_host_only_cleanup(
    cookies: &[tauri::webview::Cookie<'_>],
) -> Vec<tauri::webview::Cookie<'static>> {
    cookies
        .iter()
        .filter(|cookie| cookie.domain() == Some(EQUIPMENT_HOST_ONLY_DOMAIN)
            && cookies.iter().any(|other| {
                other.domain() == Some(EQUIPMENT_SERVER_COOKIE_DOMAIN) && other.name() == cookie.name()
            }))
        .map(|cookie| cookie.clone().into_owned())
        .collect()
}

async fn drop_equipment_host_only_cookies(window: tauri::WebviewWindow) {
    let _ = tokio::task::spawn_blocking(move || {
        let Ok(target) = reqwest::Url::parse(EQUIPMENT_COOKIE_URL) else { return };
        // 响应里的 Set-Cookie 可能比 load 事件晚一点点落地，最多重试 5 次（约 0.5s）。
        for attempt in 0..5 {
            let Ok(stored) = window.cookies_for_url(target.clone()) else { return };
            let stale = equipment_host_only_cleanup(&stored);
            if stale.is_empty() {
                if attempt > 0 { log::info!("equipment.cookie_handoff_ok attempt={attempt}"); }
                return;
            }
            if attempt == 0 { log::info!("equipment.cookie_handoff count={}", stale.len()); }
            for cookie in stale {
                if window.delete_cookie(cookie).is_err() {
                    log::warn!("equipment.cookie_handoff_failed");
                    return;
                }
            }
            if attempt < 4 { std::thread::sleep(std::time::Duration::from_millis(100)); }
        }
        log::warn!("equipment.cookie_handoff_incomplete");
    })
    .await;
}

async fn sync_equipment_webview_cookie(window: &tauri::WebviewWindow, header: Option<&str>) -> Result<(), String> {
    let Some(header) = header.filter(|value| !value.trim().is_empty()) else { return Ok(()); };
    let cookies = equipment_webview_cookies(header);
    #[cfg(windows)]
    super::equipment_cookie_windows::write_equipment_cookies(window, cookies.clone()).await?;
    #[cfg(not(target_os = "android"))]
    {
        // Cookie API 是阻塞调用，放到独立线程才能让外层超时和窗口 UI 正常响应。
        let window = window.clone();
        return tokio::task::spawn_blocking(move || {
        // host-only 副本只留一条：先删掉上一轮留下的同名 host-only，再写入当前账号。
        // 网页自己下发的 `.coolapk.com` 记录无法通过 Cookie API 定位（前导点被去掉），
        // 只能在页面加载完成后清掉 host-only 副本，让服务端轮换过的那条成为唯一会话。
        #[cfg(not(windows))]
        {
        let target = reqwest::Url::parse(EQUIPMENT_COOKIE_URL).unwrap();
        let existing = window.cookies_for_url(target).map_err(|_| "读取装备窗口登录态失败".to_string())?;
        for cookie in &cookies {
            for old in existing.iter().filter(|old| old.name() == cookie.name()
                && old.domain() == Some(EQUIPMENT_HOST_ONLY_DOMAIN)) {
                window.delete_cookie(old.clone()).map_err(|_| "同步装备窗口登录态失败".to_string())?;
            }
            window.set_cookie(cookie.clone()).map_err(|_| "同步装备窗口登录态失败".to_string())?;
        }
        }
        // 只核对登录身份；浏览器会自行更新追踪 Cookie，不能要求整份 Cookie 完全一致。
        // 原生存储写入可能异步落地，短暂等待后再读取，避免首次回读误判失败。
        for attempt in 0..10 {
            let stored = window.cookies_for_url(reqwest::Url::parse(EQUIPMENT_COOKIE_URL).unwrap())
                .map_err(|_| "核对装备窗口登录态失败".to_string())?;
            match equipment_cookie_identity_conflict(&cookies, &stored) {
                None => return Ok(()),
                Some(name) => {
                    if attempt < 9 { std::thread::sleep(Duration::from_millis(50)); continue; }
                    log::warn!("equipment.cookie_identity_mismatch cookie={name}");
                    return Err("装备窗口登录态未同步成功，请重新打开装备页面".to_string());
                }
            }
        }
        Err("装备窗口登录态未同步成功，请重新打开装备页面".to_string())
        }).await.map_err(|_| "装备窗口登录态同步任务失败".to_string())?;
    }
    #[cfg(target_os = "android")]
    {
        // Android 的通用 set_cookie 是空实现，必须使用系统 CookieManager。
        let (sender, receiver) = tokio::sync::oneshot::channel();
        window.with_webview(move |webview| {
            webview.jni_handle().exec(move |env, _, _| {
                let result: jni::errors::Result<()> = (|| {
                    let manager = env.call_static_method("android/webkit/CookieManager", "getInstance", "()Landroid/webkit/CookieManager;", &[])?.l()?;
                    let address = env.new_string("https://m.coolapk.com/")?;
                    for cookie in cookies {
                        // 只写 `.coolapk.com` 域下的那条：系统 CookieManager 能按域替换，
                        // 再额外写一份 host-only 副本会让请求头出现新旧两个 SESSID。
                        let mut scoped = cookie.clone();
                        scoped.set_domain(EQUIPMENT_SERVER_COOKIE_ATTR);
                        let value = env.new_string(scoped.to_string())?;
                        env.call_method(&manager, "setCookie", "(Ljava/lang/String;Ljava/lang/String;)V", &[(&address).into(), (&value).into()])?;
                    }
                    env.call_method(&manager, "flush", "()V", &[])?;
                    Ok(())
                })();
                if result.is_err() && env.exception_check().unwrap_or(false) { let _ = env.exception_clear(); }
                let _ = sender.send(result.map_err(|_| "Android 装备窗口登录态同步失败".to_string()));
            });
        }).map_err(|_| "无法访问 Android 装备窗口".to_string())?;
        tokio::time::timeout(Duration::from_secs(5), receiver).await
            .map_err(|_| "同步 Android 装备窗口登录态超时".to_string())?
            .map_err(|_| "Android 装备窗口已关闭".to_string())?
    }
}


/// 本地负责写入的那份 Cookie 记录的作用域：Windows 走原生接口，直接改
/// `.coolapk.com` 继承下来的记录；Linux/macOS 只能写 host-only，页面加载后再交接给服务端记录。
#[cfg(any(not(target_os = "android"), test))]
fn equipment_managed_cookie_domain() -> &'static str {
    #[cfg(any(windows, target_os = "android"))]
    return EQUIPMENT_SERVER_COOKIE_DOMAIN;
    #[cfg(not(any(windows, target_os = "android")))]
    return EQUIPMENT_HOST_ONLY_DOMAIN;
}

/// 返回第一个身份不一致的 Cookie 名（SESSID/uid/token）：缺失、存在同名的其它值（重复记录）都算冲突。
/// 只核对本地写入的那份记录，网页与服务端自管的 `.coolapk.com` 会话不参与比较。
#[cfg(any(not(target_os = "android"), test))]
fn equipment_cookie_identity_conflict<'a>(
    expected: &'a [tauri::webview::Cookie<'_>],
    stored: &[tauri::webview::Cookie<'_>],
) -> Option<&'a str> {
    let managed = equipment_managed_cookie_domain();
    expected.iter().filter(|cookie| matches!(cookie.name(), "SESSID" | "uid" | "token")).find_map(|cookie| {
        let same_name: Vec<_> = stored.iter()
            .filter(|old| old.name() == cookie.name() && old.domain() == Some(managed))
            .collect();
        if same_name.is_empty() || same_name.iter().any(|old| old.value() != cookie.value()) {
            Some(cookie.name())
        } else {
            None
        }
    })
}

fn is_equipment_action_url(url: &reqwest::Url, method: &str) -> bool {
    url.scheme() == "https" && url.host_str() == Some("m.coolapk.com")
        && url.username().is_empty() && url.password().is_none()
        && url.path() == "/mp/do"
        && url.query_pairs().any(|(key, value)| key == "c" && value == "product")
        && url.query_pairs().any(|(key, value)| key == "m" && value == method)
}

/// 产品 logo 统一升级为 https：官方页面把它直接写进 `<img src>`，而 Android WebView
/// 默认禁止混合内容，http 图会被拦掉。非 http(s) 地址返回空串，避免页面里出现无效图片。
fn equipment_product_logo(raw: &str) -> String {
    let raw = raw.trim();
    if let Some(rest) = raw.strip_prefix("http://") {
        return format!("https://{rest}");
    }
    if raw.starts_with("https://") { raw.to_string() } else { String::new() }
}

fn equipment_product_callback(product: &Value) -> Result<String, String> {
    let number = |key: &str| product.get(key).and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok()));
    let second = number("second_category_id").unwrap_or(0);
    // 与官方产品选择器一致：指定二级分类直接回填，其余使用一级分类。
    let category = if [1013, 1000, 1001, 1002, 1003, 1005].contains(&second) {
        second
    } else {
        number("category_id").unwrap_or(0)
    };
    let id = number("id").unwrap_or(0);
    let title = product.get("title").and_then(Value::as_str).unwrap_or("");
    // 官方页面同样把 logo 直接写进 <img src>，http 图标在 Android WebView 里会被混合内容策略拦掉，
    // 这里统一升级到 https；非 http(s) 地址不传，页面里由 https 升级脚本隐藏空图。
    let logo = equipment_product_logo(product.get("logo").and_then(Value::as_str).unwrap_or(""));
    if category <= 0 || id <= 0 || title.is_empty() {
        return Err("产品缺少装备分类或产品信息".to_string());
    }
    // JSON 编码每个参数，名称中的引号、换行等不能变成可执行脚本。
    let args = [category.to_string(), id.to_string(), title.to_string(), logo]
        .iter().map(|value| serde_json::to_string(value).unwrap()).collect::<Vec<_>>().join(",");
    Ok(format!("if (typeof window.addProductOwner === 'function') {{ window.addProductOwner({args}); }} else {{ window.alert('装备编辑页面尚未就绪，请稍后重新添加'); }}"))
}

#[cfg(test)]
mod equipment_bridge_tests {
    use super::*;

    // 模拟各平台从 WebView 读回的 Cookie，写入前的 Cookie 仍由通用解析函数构造。
    fn equipment_stored_cookies(header: &str) -> Vec<tauri::webview::Cookie<'static>> {
        let mut cookies = equipment_webview_cookies(header);
        for cookie in &mut cookies {
            cookie.set_domain(equipment_managed_cookie_domain());
        }
        cookies
    }

    #[test]
    fn equipment_window_errors_are_rendered_as_text() {
        let message = "错误\"内容\\\n<script>alert(1)</script>";
        let script = equipment_window_error_script(message);
        assert!(script.contains("body.textContent"));
        assert!(script.contains(&serde_json::to_string(message).unwrap()));
        assert!(!script.contains("body.innerHTML"));
    }

    #[test]
    fn equipment_cookie_verification_rejects_stale_duplicate_identity() {
        let expected = equipment_webview_cookies("SESSID=current; uid=123");
        let mut stored = equipment_stored_cookies("SESSID=current; uid=123");
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), None);
        assert_eq!(equipment_cookie_identity_conflict(&expected, &[]), Some("SESSID"));
        stored.extend(equipment_stored_cookies("uid=other-account"));
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), Some("uid"));
    }

    #[test]
    fn equipment_cookie_verification_ignores_browser_managed_cookie_differences() {
        let expected = equipment_webview_cookies("SESSID=current; uid=123; token=auth; ntes_utid=old-tracker; forward=old-page; displayVersion=old-version; username=encoded-name");
        let mut stored = equipment_stored_cookies("SESSID=current; uid=123; token=auth; ntes_utid=new-tracker; username=decoded-name");
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), None);
        stored.iter_mut().find(|cookie| cookie.name() == "SESSID").unwrap().set_value("old-session");
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), Some("SESSID"));
    }

    #[test]
    fn equipment_login_cookie_is_scoped_and_not_embedded_in_javascript() {
        let cookies = equipment_webview_cookies(" SESSID=current-session; uid=123; token=a=b; ddid=api-only; malformed; bad name=value");
        assert_eq!(cookies.len(), 3);
        assert_eq!(cookies[0].name(), "SESSID");
        assert_eq!(cookies[0].value(), "current-session");
        assert_eq!(cookies[2].value(), "a=b");
        for cookie in &cookies {
            // 首次加载只能写 host-only（cookie crate 会去掉前导点，写不出 `.coolapk.com`）；
            // 服务端下发域 Cookie 后由 `equipment_host_only_cleanup` 清掉这份副本。
            assert_eq!(cookie.domain(), Some("m.coolapk.com"));
            assert_eq!(cookie.path(), Some("/"));
            assert_eq!(cookie.secure(), Some(true));
            assert_eq!(cookie.http_only(), Some(true));
            assert_eq!(cookie.expires(), None);
        }
        assert!(equipment_webview_cookies("").is_empty());
    }

    #[test]
    fn equipment_thumbnail_never_stays_on_insecure_http() {
        // 官方页面把 logo 直接写进 <img src>：http 图在 Android WebView（禁止混合内容）必然加载失败。
        assert_eq!(equipment_product_logo("http://image.coolapk.com/product_logo/a.jpg"), "https://image.coolapk.com/product_logo/a.jpg");
        assert_eq!(equipment_product_logo(" https://image.coolapk.com/b.png "), "https://image.coolapk.com/b.png");
        assert_eq!(equipment_product_logo(""), "");
        assert_eq!(equipment_product_logo("javascript:alert(1)"), "");
        // 官方页面自身的缩略图同样是 http，需要页内脚本升级到 https 并把空图隐藏。
        let script = equipment_https_upgrade_script();
        assert!(script.contains("http://"));
        assert!(script.contains("https://"));
        assert!(script.contains("MutationObserver"));
        assert!(script.contains("visibility"));
    }

    #[test]
    fn equipment_cookie_conflict_names_the_duplicated_identity() {
        let expected = equipment_webview_cookies("SESSID=current; uid=123; token=auth");
        let mut stored = equipment_stored_cookies("SESSID=current; uid=123; token=auth");
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), None);
        // 同一受管域内读到两个不同的会话值时，指出冲突的 Cookie 名。
        stored.extend(equipment_stored_cookies("SESSID=rotated"));
        assert_eq!(equipment_cookie_identity_conflict(&expected, &stored), Some("SESSID"));
    }

    #[test]
    fn equipment_host_only_cookie_is_dropped_only_after_server_cookie_exists() {
        let injected = equipment_webview_cookies("SESSID=account; uid=123; token=auth");
        // 服务端还没下发域 Cookie：保留 host-only，否则首次加载会丢登录态。
        assert!(equipment_host_only_cleanup(&injected).is_empty());
        let mut stored = injected.clone();
        stored.push(
            tauri::webview::Cookie::build(("SESSID", "rotated")).domain("coolapk.com").path("/").build(),
        );
        let dropped = equipment_host_only_cleanup(&stored);
        // 只交接服务端已经发了同名域 Cookie 的那一条，其余仍留给后续加载使用。
        assert_eq!(dropped.len(), 1);
        assert_eq!(dropped[0].name(), "SESSID");
        assert_eq!(dropped[0].value(), "account");
        assert_eq!(dropped[0].domain(), Some("m.coolapk.com"));
    }

    #[test]
    fn share_action_preserves_other_users_uid() {
        let url = reqwest::Url::parse("https://m.coolapk.com/mp/do?c=product&m=productOwnerShare&uid=456&from=home").unwrap();
        assert!(is_equipment_action_url(&url, "productOwnerShare"));
        assert!(url.query_pairs().any(|(key, value)| key == "uid" && value == "456"));
    }

    #[test]
    fn intercept_only_official_add_product_action() {
        for (url, expected) in [
            ("https://m.coolapk.com/mp/do?c=product&m=addProductOwner", true),
            ("https://m.coolapk.com/mp/do?c=product&m=editProductOwner", false),
            ("https://m.coolapk.com.evil.com/mp/do?c=product&m=addProductOwner", false),
            ("https://m.coolapk.com/other?c=product&m=addProductOwner", false),
            ("https://m.coolapk.com/mp/do?c=user&m=addProductOwner", false),
        ] {
            assert_eq!(is_equipment_action_url(&reqwest::Url::parse(url).unwrap(), "addProductOwner"), expected);
        }
    }

    #[test]
    fn official_category_mapping_and_safe_callback_arguments() {
        let product = json!({"id": "123", "second_category_id": 1002, "category_id": 9, "title": "产品\"名称\\换行\n", "logo": "https://image.coolapk.com/123.png"});
        let script = equipment_product_callback(&product).unwrap();
        assert!(script.contains("window.addProductOwner(\"1002\",\"123\","));
        assert!(script.contains(&serde_json::to_string(product["title"].as_str().unwrap()).unwrap()));
        let fallback = equipment_product_callback(&json!({"id": 123, "second_category_id": 999, "category_id": "9", "title": "设备", "logo": ""})).unwrap();
        assert!(fallback.contains("window.addProductOwner(\"9\",\"123\","));
        assert!(equipment_product_callback(&json!({"id": 123, "title": "设备"})).is_err());
    }
}

#[tauri::command]
pub async fn select_equipment_product(app: tauri::AppHandle, state: State<'_, AppState>, window_label: String, product_id: String) -> Result<(), String> {
    if !window_label.starts_with("browser_window_") || product_id.is_empty() || !product_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("无效的装备产品选择请求".to_string());
    }
    let window = app.get_webview_window(&window_label).ok_or("装备编辑窗口已关闭")?;
    if !is_equipment_action_url(&window.url().map_err(|e| e.to_string())?, "editProductOwner") {
        return Err("装备编辑窗口已离开编辑页面".to_string());
    }
    let response = state.client.get_product_detail(&product_id).await?;
    let product = response.get("data").ok_or("服务端未返回产品详情")?;
    let script = equipment_product_callback(product)?;
    // 请求期间用户可能关闭或导航到其他页面，执行前再次核对目标。
    if !is_equipment_action_url(&window.url().map_err(|e| e.to_string())?, "editProductOwner") {
        return Err("装备编辑窗口已离开编辑页面".to_string());
    }
    window.eval(&script).map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_login_window(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Emitter;
    use tauri::Manager;
    login_checkpoint(LoginStage::CloseRequested);
    let close_result = if let Some(win) = app.get_webview_window("login_window") {
        #[cfg(target_os = "android")]
        {
            // Android 登录页是独立 Activity。Window::close 只移除 Rust 窗口句柄，
            // 不能保证结束前台 Activity；明确调用 finish() 才会返回主界面。
            win.with_webview(|webview| {
                webview.jni_handle().exec(|env, activity, _| {
                    if env.call_method(activity, "finish", "()V", &[]).is_err() {
                        log::warn!("login.activity_finish_failed");
                    }
                });
            })
            .map_err(|error| error.to_string())
        }
        #[cfg(target_os = "ios")]
        {
            // iOS 没有桌面关窗动画，先隐藏登录窗口，再恢复主窗口为前台窗口。
            let result = win.hide().and_then(|_| win.close()).map_err(|error| error.to_string());
            if result.is_ok() {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }
            result
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            win.close().map_err(|error| error.to_string())
        }
    } else {
        Ok(())
    };
    // 即使关窗请求失败，也通知主窗口检查已保存的登录态。
    log::info!("login.window_closed close_ok={}", close_result.is_ok());
    if close_result.is_ok() { login_checkpoint(LoginStage::CloseCompleted); }
    let _ = app.emit("login-window-closed", ());
    close_result
}

#[tauri::command]
pub async fn fetch_external_page(state: State<'_, AppState>, url: String) -> Result<Value, String> {
    state.client.fetch_external_page(&url).await
}

/// 从主窗口当前 URL 推导应用自身源地址（dev 为 http://127.0.0.1:17520，打包后为 tauri 自定义协议源），
/// 用于登录回跳 forward 与关窗判定，避免 dev/生产环境不一致。
///
/// 安全约束：只允许应用自身的固定源。登录回跳会把 Cookie 拼进 URL 带回本地，
/// 若主窗口被导航到外部域名，绝不能把凭据回跳到该域。
const ALLOWED_APP_ORIGINS: &[&str] = &[
    "http://127.0.0.1:17520",
    "http://tauri.localhost",
    "tauri://localhost",
];

fn get_app_origin(app: &tauri::AppHandle) -> String {
    use tauri::Manager;
    if let Some(main) = app.get_webview_window("main") {
        if let Ok(url) = main.url() {
            if let Some(host) = url.host_str() {
                let origin = match url.port() {
                    Some(port) => format!("{}://{}:{}", url.scheme(), host, port),
                    None => format!("{}://{}", url.scheme(), host),
                };
                if ALLOWED_APP_ORIGINS.contains(&origin.as_str()) {
                    return origin;
                }
            }
        }
    }
    "http://127.0.0.1:17520".to_string()
}

fn login_callback_kind(url: &reqwest::Url, app_origin: &str) -> Option<&'static str> {
    if url.scheme() == "https"
        && url.host_str() == Some("account.coolapk.com")
        && url.path() == "/auth/callback"
    {
        return Some("official");
    }
    if url.as_str().starts_with(&format!("{app_origin}/"))
        && url
            .fragment()
            .is_some_and(|fragment| fragment.split('?').next() == Some("/auth_callback"))
    {
        return Some("app-origin");
    }
    None
}

/// 从回跳 URL 中提取 ck 参数（完整 cookie 字符串），例如
/// `http://127.0.0.1:17520/#/auth_callback?ck=uid%3D...%3BSESSID%3D...`
fn extract_callback_param(url: &str, key: &str) -> Option<String> {
    let queries = [
        url.split_once('?')
            .map(|(_, value)| value.split('#').next().unwrap_or(value)),
        url.split_once('#')
            .and_then(|(_, value)| value.split_once('?').map(|(_, query)| query)),
    ];
    for query in queries.into_iter().flatten() {
        for pair in query.split('&') {
            let mut parts = pair.splitn(2, '=');
            let name = percent_decode(parts.next().unwrap_or_default());
            if name == key {
                return Some(percent_decode(parts.next().unwrap_or_default()));
            }
        }
    }
    None
}

/// 从回跳 URL 中提取完整 Cookie 字符串。
fn extract_ck_from_url(url: &str) -> Option<String> {
    extract_callback_param(url, "ck")
}

/// 合并回调参数和 WebView2 Cookie 存储中的 Cookie，后者覆盖同名旧值。
fn merge_cookie_headers(first: Option<&str>, second: Option<&str>) -> Option<String> {
    let mut pairs: Vec<(String, String)> = Vec::new();
    for source in [first.unwrap_or_default(), second.unwrap_or_default()] {
        for item in source.split(';') {
            let mut parts = item.trim().splitn(2, '=');
            let name = parts.next().unwrap_or_default().trim();
            let value = parts.next().unwrap_or_default().trim();
            if name.is_empty() {
                continue;
            }
            if let Some(existing) = pairs.iter_mut().find(|(key, _)| key == name) {
                existing.1 = value.to_string();
            } else {
                pairs.push((name.to_string(), value.to_string()));
            }
        }
    }
    if pairs.is_empty() {
        None
    } else {
        Some(pairs.into_iter().map(|(name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("; "))
    }
}

/// 从登录 WebView 的 Cookie 存储读取酷安会话，包含 HttpOnly Cookie。
async fn get_login_webview_cookie<R: tauri::Runtime>(win: &tauri::WebviewWindow<R>) -> Result<String, String> {
    login_checkpoint(LoginStage::CookieReadStarted);
    // 在 WebView 线程直接访问系统 CookieManager，不依赖 Activity 或生成类中的自定义方法。
    #[cfg(target_os = "android")]
    {
        let (sender, receiver) = tokio::sync::oneshot::channel();
        win.with_webview(move |webview| {
            webview.jni_handle().exec(move |env, _, _| {
                let result: jni::errors::Result<String> = (|| {
                    let manager = env.call_static_method(
                        "android/webkit/CookieManager",
                        "getInstance",
                        "()Landroid/webkit/CookieManager;",
                        &[],
                    )?.l()?;
                    let mut combined: Option<String> = None;
                    for address in [
                        "https://account.coolapk.com/",
                        "https://www.coolapk.com/",
                        "https://m.coolapk.com/",
                        "https://api.coolapk.com/",
                    ] {
                        let address = env.new_string(address)?;
                        let value = env.call_method(
                            &manager,
                            "getCookie",
                            "(Ljava/lang/String;)Ljava/lang/String;",
                            &[(&address).into()],
                        )?.l()?;
                        if value.is_null() {
                            continue;
                        }
                        let value = jni::objects::JString::from(value);
                        let header: String = env.get_string(&value)?.into();
                        // account 域优先；其他子域只补充它没有的 Cookie。
                        combined = merge_cookie_headers(Some(&header), combined.as_deref());
                    }
                    Ok(combined.unwrap_or_default())
                })();
                if result.is_err() && env.exception_check().unwrap_or(false) {
                    let _ = env.exception_clear();
                }
                // JNI 错误只使用固定类别，不把可能包含敏感参数的异常写入日志。
                let _ = sender.send(result.map_err(|_| "Android CookieManager 读取失败".to_string()));
            });
        }).map_err(|_| "无法访问 Android 登录 WebView".to_string())?;
        return tokio::time::timeout(Duration::from_secs(5), receiver)
            .await
            .map_err(|_| "读取 Android 登录 Cookie 超时".to_string())?
            .map_err(|_| "Android 登录窗口已关闭".to_string())?;
    }

    #[cfg(target_os = "ios")]
    {
        use objc2::{msg_send, runtime::AnyObject};
        use objc2_foundation::{NSArray, NSHTTPCookie};
        let (sender, receiver) = tokio::sync::oneshot::channel();
        win.with_webview(move |webview| unsafe {
            // WKHTTPCookieStore 是异步接口。让主线程返回后再接收回调，避免同步等待超时。
            let view = &*(webview.inner() as *const AnyObject);
            let configuration: *mut AnyObject = msg_send![view, configuration];
            let store: *mut AnyObject = msg_send![configuration, websiteDataStore];
            let cookies: *mut AnyObject = msg_send![store, httpCookieStore];
            let sender = Mutex::new(Some(sender));
            let completion = block2::RcBlock::new(move |values: std::ptr::NonNull<NSArray<NSHTTPCookie>>| {
                let header = merge_ios_login_cookies(values.as_ref().iter()
                    .map(|cookie| (cookie.domain().to_string(), cookie.name().to_string(), cookie.value().to_string()))
                    .collect());
                if let Some(sender) = sender.lock().ok().and_then(|mut value| value.take()) {
                    login_checkpoint(LoginStage::CookieReadCompleted);
                    let _ = sender.send(header);
                }
            });
            let _: () = msg_send![cookies, getAllCookies: &*completion];
        }).map_err(|_| "无法访问 iOS 登录 WebView".to_string())?;
        return tokio::time::timeout(Duration::from_secs(5), receiver)
            .await
            .map_err(|_| "读取 iOS 登录 Cookie 超时".to_string())
            .and_then(|result| result.map_err(|_| "iOS 登录窗口已关闭".to_string()));
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let cookies = win.cookies().map_err(|e| e.to_string())?;
        Ok(cookies
            .into_iter()
            .filter(|cookie| {
                is_coolapk_cookie_domain(cookie.domain().unwrap_or_default())
            })
            .map(|cookie| format!("{}={}", cookie.name(), cookie.value()))
            .collect::<Vec<_>>()
            .join("; "))
    }
}

#[cfg(any(not(target_os = "android"), test))]
fn is_coolapk_cookie_domain(domain: &str) -> bool {
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    domain == "coolapk.com" || domain.ends_with(".coolapk.com")
}

/// APK 只在 ac=access_token 时把 code 交给 /account/accessToken。
fn extract_access_code_from_url(url: &str) -> Option<String> {
    if extract_callback_param(url, "ac").as_deref() != Some("access_token") {
        return None;
    }
    extract_callback_param(url, "code").filter(|code| !code.trim().is_empty())
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// 自动监控和手动同步共享兑换状态，避免并发消费一次性授权码。
async fn verify_login_webview(
    app: &tauri::AppHandle,
    win: &tauri::WebviewWindow,
    session: &LoginSession,
    automatic: bool,
) -> Result<bool, String> {
    #[cfg(not(target_os = "ios"))]
    let _ = automatic;
    let mut verification = session.verification.lock().await;
    if verification.completed {
        return Ok(true);
    }
    let callback = session.callback_url.lock().map_err(|_| "登录状态不可用".to_string())?.clone();
    let callback_cookie = callback.as_deref().and_then(extract_ck_from_url);
    let webview_cookie = match get_login_webview_cookie(win).await {
        Ok(cookie) => {
            log::info!("login.webview_cookie_read has_cookie={} has_session={}",
                !cookie.is_empty(), CoolapkClient::has_valid_session_cookie(&cookie));
            Some(cookie)
        }
        Err(error) => {
            log::warn!("login.webview_cookie_read_failed platform={} reason={}",
                std::env::consts::OS,
                if error.contains("超时") { "timeout" } else { "native_read" });
            if callback_cookie.is_none() {
                return Err("无法读取登录窗口凭据，请重试同步或重新打开登录窗口".to_string());
            }
            None
        }
    };
    let cookie = merge_cookie_headers(callback_cookie.as_deref(), webview_cookie.as_deref());
    let has_session = cookie.as_deref().is_some_and(CoolapkClient::has_valid_session_cookie);
    if !has_session {
        log::info!("login.cookie_not_ready");
        return Ok(false);
    }
    #[cfg(target_os = "ios")]
    if automatic && !verification.should_verify_ios_cookie(cookie.as_deref().unwrap_or_default(), callback.as_deref()) {
        return Ok(false);
    }
    let state = app.state::<AppState>();
    let code = callback.as_deref().and_then(extract_access_code_from_url);
    let mut valid = false;
    if let (Some(callback), Some(code)) = (callback.as_deref(), code) {
        if verification.should_exchange(callback, has_session) {
            // 只有真正发起兑换才标记使用；Cookie 读取失败不会消耗兑换机会。
            verification.attempted_access_callback = Some(callback.to_string());
            match state.client.login_by_access_code(&code, cookie.as_deref()).await {
                Ok(_) => {
                    log::info!("login.access_code_succeeded");
                    valid = true;
                }
                Err(error) => log::warn!("login.access_code_failed reason={}", login_failure_kind(&error)),
            }
        }
    }
    if !valid {
        match state.client.login_by_webview_cookie(cookie.as_deref().unwrap_or_default()).await {
            Ok(_) => {
                log::info!("login.webview_cookie_succeeded");
                valid = true;
            }
            Err(error) => log::warn!("login.webview_cookie_failed reason={}", login_failure_kind(&error)),
        }
    }
    verification.completed = valid;
    drop(verification);
    if valid && close_login_window(app.clone()).is_err() {
        log::warn!("login.window_close_failed");
    }
    Ok(valid)
}

#[tauri::command]
pub async fn sync_login_webview(app: tauri::AppHandle) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("login_window") else {
        return Ok(false);
    };
    let session = app.state::<AppState>().login_session.lock()
        .map_err(|_| "登录状态不可用".to_string())?.clone();
    let Some(session) = session else {
        return Ok(false);
    };
    log::info!("login.manual_sync_started");
    verify_login_webview(&app, &win, &session, false).await
}

#[cfg(target_os = "ios")]
fn apply_login_safe_area(win: &tauri::WebviewWindow) -> Result<(), String> {
    use objc2::{msg_send, rc::Retained, runtime::AnyObject};
    win.with_webview(|webview| unsafe {
        login_checkpoint(LoginStage::SafeAreaStarted);
        // Wry 使用 frame 和自动缩放管理 WebView，保持它的布局方式，避免额外约束影响窗口创建。
        let view = &*(webview.inner() as *const AnyObject);
        let scroll_view: Retained<AnyObject> = msg_send![view, scrollView];
        // UIScrollViewContentInsetAdjustmentAlways = 3，由 UIKit 随安全区变化调整正文边距。
        let _: () = msg_send![&scroll_view, setContentInsetAdjustmentBehavior: 3isize];
        log::info!("login.safe_area_applied platform=ios mode=scroll_insets");
        login_checkpoint(LoginStage::SafeAreaCompleted);
    }).map_err(|_| "设置 iOS 登录安全区失败".to_string())
}

#[tauri::command]
pub async fn open_login_webview(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    login_checkpoint(LoginStage::OpenRequested);

    if let Some(win) = app.get_webview_window("login_window") {
        let _ = win.set_focus();
        return Ok(());
    }

    let app_origin = get_app_origin(&app);
    let callback_url = format!("{}/#/auth_callback", app_origin);
    let target_login = reqwest::Url::parse_with_params(
        "https://account.coolapk.com/auth/login",
        &[("type", "coolapk"), ("forward", callback_url.as_str())],
    )
    .map_err(|e| e.to_string())?
    .to_string();
    // 先发起 logout 清理网页底层 Cookie 旧会话，防止服务端自动 302 静默跳回旧账号，强制弹出全新登录框
    let login_url = reqwest::Url::parse_with_params(
        "https://account.coolapk.com/auth/logout",
        &[("forward", target_login)],
    )
    .map_err(|e| e.to_string())?;

    log::info!("login.webview_opened");

    // 登录完成后由 Rust monitor 读取 WebView2 Cookie 存储，避免 document.cookie 丢失 HttpOnly 和跨域 Cookie。
    let js_script = r##"
        (function() {
            var APP_ORIGIN = "__APP_ORIGIN__";
            var LOGIN_URL = "__LOGIN_URL__";

            function isBouncePage() {
                return window.location.hostname === "www.coolapk.com" && window.location.hash === "#coolapk-desktop-login";
            }

            function isLogoutPage() {
                var href = window.location.href || "";
                return href.indexOf('auth/logout') !== -1;
            }

            function clearCoolapkCookies() {
                var expires = "Thu, 01 Jan 1970 00:00:00 GMT";
                var names = (document.cookie || "").split(';');
                for (var i = 0; i < names.length; i++) {
                    var name = (names[i].split('=')[0] || "").trim();
                    if (!name) continue;
                    document.cookie = name + "=; expires=" + expires + "; path=/; domain=.coolapk.com";
                    document.cookie = name + "=; expires=" + expires + "; path=/";
                }
            }

            function checkLogoutPage() {
                var text = (document.body && document.body.innerText) || "";
                // 必须等待退出页面真正加载完成，不能只看到 auth/logout URL 就跳转，
                // 否则会取消服务端清理 Cookie 的请求，旧账号会被登录页再次自动识别。
                if (text.indexOf('已经退出登录') !== -1) {
                    clearCoolapkCookies();
                    window.location.replace("https://account.coolapk.com/auth/login?type=coolapk&forward=" + encodeURIComponent(APP_ORIGIN + "/#/auth_callback"));
                    return true;
                }
                return isLogoutPage();
            }

            // 从酷安主站页面发起跳转，浏览器才会给登录路径请求带上酷安域 Referer。
            if (isBouncePage()) {
                window.location.replace(LOGIN_URL);
                return;
            }

            if (checkLogoutPage() && !isLogoutPage()) return;

            document.addEventListener('DOMContentLoaded', function() {
                checkLogoutPage();
            });
        })();
    "##
    .replace("__APP_ORIGIN__", &app_origin)
    .replace("__LOGIN_URL__", login_url.as_str());
    #[cfg(target_os = "ios")]
    let js_script = format!("{js_script}\n{}", include_str!("ios-login-controls.js"));

    // 授权回调通常会立即 302 到 forward 页面，定时读取 win.url() 可能完全看不到它。
    // 在 WebView 导航发生时同步捕获回调 URL，再交给异步任务兑换授权码。
    let session = std::sync::Arc::new(LoginSession::default());
    let navigation_session = session.clone();
    let navigation_app_origin = app_origin.clone();
    #[cfg(target_os = "ios")]
    let navigation_app = app.clone();
    login_checkpoint(LoginStage::WindowBuildStarted);
    let login_window = tauri::WebviewWindowBuilder::new(
        &app,
        "login_window",
        tauri::WebviewUrl::External(reqwest::Url::parse(LOGIN_BOUNCE_URL).map_err(|e| e.to_string())?),
    )
    .title("酷安官方授权登录")
    .inner_size(440.0, 620.0)
    .on_navigation(move |url| {
        #[cfg(target_os = "ios")]
        if is_ios_login_return_url(url) {
            let app = navigation_app.clone();
            let session = navigation_session.clone();
            tauri::async_runtime::spawn(async move {
                let current = app.state::<AppState>().login_session.lock().ok().and_then(|value| value.clone());
                if !current.as_ref().is_some_and(|value| std::sync::Arc::ptr_eq(value, &session)) { return; }
                if let Some(win) = app.get_webview_window("login_window") {
                    log::info!("login.ios_return_requested");
                    // 退出登录页不恢复旧会话；其他页面返回前先同步，用户无需杀掉应用。
                    let can_sync = win.url().ok().is_some_and(|url| should_poll_ios_login_cookies(&url));
                    if can_sync { let _ = verify_login_webview(&app, &win, &session, false).await; }
                    // 同步期间可能重新打开登录窗口，旧返回任务不能关闭新会话。
                    let current = app.state::<AppState>().login_session.lock().ok().and_then(|value| value.clone());
                    if current.as_ref().is_some_and(|value| std::sync::Arc::ptr_eq(value, &session)) && app.get_webview_window("login_window").is_some() {
                        let _ = close_login_window(app);
                    }
                }
            });
            return false;
        }
        if login_callback_kind(url, &navigation_app_origin).is_some()
            && extract_access_code_from_url(url.as_str()).is_some()
        {
            if let Ok(mut captured) = navigation_session.callback_url.lock() {
                *captured = Some(url.to_string());
            }
            log::info!("login.callback_navigation_captured");
            // 与官方 APK LoginFragment.shouldOverrideUrlLoading 一致：
            // 授权回调由客户端消费，不再放行到官网宣传落地页。
            return false;
        }
        true
    })
    .user_agent(LOGIN_WEBVIEW_USER_AGENT);
    #[cfg(target_os = "android")]
    let login_window = login_window.activity_name("LoginActivity");
    #[cfg(desktop)]
    let login_window = login_window.center();
    let window = login_window
    .initialization_script(js_script)
    .build()
    .map_err(|e| e.to_string())?;
    login_checkpoint(LoginStage::WindowBuildCompleted);

    #[cfg(target_os = "ios")]
    if apply_login_safe_area(&window).is_err() {
        log::warn!("login.safe_area_failed platform=ios");
    }
    let _ = window;
    *app.state::<AppState>().login_session.lock().map_err(|_| "登录状态不可用".to_string())? = Some(session.clone());

    // 监控授权回调；网页上的“已经登录”提示不能代替身份校验。
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last_url = None;
        let mut last_callback = None;
        let mut attempts = 0;
        let mut last_attempt: Option<Instant> = None;
        loop {
            tokio::time::sleep(Duration::from_millis(400)).await;
            let Some(win) = app_handle.get_webview_window("login_window") else { break };
            // 新窗口使用独立会话，旧监控任务不能处理新窗口的回调。
            let current = app_handle.state::<AppState>().login_session.lock()
                .ok().and_then(|value| value.clone());
            if !current.as_ref().is_some_and(|current| std::sync::Arc::ptr_eq(current, &session)) {
                break;
            }
            if session.verification.lock().await.completed {
                break;
            }
            let Ok(url) = win.url() else { continue };
            if last_url.as_deref() != Some(url.as_str()) {
                log::info!("login.navigation_changed");
                last_url = Some(url.to_string());
            }
            // 同时兼容包含 ck 但没有授权码的回调。
            if login_callback_kind(&url, &get_app_origin(&app_handle)).is_some() {
                if let Ok(mut captured) = session.callback_url.lock() {
                    if captured.is_none() {
                        *captured = Some(url.to_string());
                    }
                }
            }
            let callback = session.callback_url.lock().ok().and_then(|value| value.clone());
            if callback != last_callback {
                attempts = 0;
                last_attempt = None;
                last_callback = callback.clone();
            }
            // 跳板页本身不是登录落地页，不能在这里验证旧会话，否则会跳过 logout 直接复用旧账号。
            let on_bounce = url.scheme() == "https"
                && url.host_str() == Some("www.coolapk.com")
                && url.fragment() == Some("coolapk-desktop-login");
            let on_landing = !on_bounce
                && url.scheme() == "https"
                && matches!(url.host_str(), Some("www.coolapk.com" | "m.coolapk.com" | "coolapk.com"));
            #[cfg(target_os = "ios")]
            let ios_cookie_poll = callback.is_some() || (!on_bounce && should_poll_ios_login_cookies(&url));
            #[cfg(not(target_os = "ios"))]
            let ios_cookie_poll = false;
            // iOS 等待会话写入期间持续轮询，账号校验由会话指纹和失败后的冷却时间限频。
            if (callback.is_some() || on_landing || ios_cookie_poll) && (attempts < 4 || ios_cookie_poll)
                && last_attempt.is_none_or(|at| at.elapsed() >= Duration::from_secs(2))
            {
                attempts += 1;
                last_attempt = Some(Instant::now());
                log::info!("login.callback_attempt number={attempts}");
                match verify_login_webview(&app_handle, &win, &session, true).await {
                    Ok(true) => break,
                    _ => log::warn!("login.callback_unverified"),
                }
                if attempts == 4 && !ios_cookie_poll {
                    log::warn!("login.callback_retry_exhausted");
                }
            }
        }
    });

    Ok(())
}

#[cfg(test)]
mod login_callback_tests {
    use super::{
        extract_access_code_from_url, extract_callback_param, extract_ck_from_url,
        login_callback_kind, login_failure_kind, LOGIN_BOUNCE_URL, LOGIN_WEBVIEW_USER_AGENT,
    };

    #[test]
    fn login_bounce_url_uses_coolapk_origin_and_fragment_marker() {
        let url = reqwest::Url::parse(LOGIN_BOUNCE_URL).unwrap();
        assert_eq!(url.scheme(), "https");
        assert_eq!(url.host_str(), Some("www.coolapk.com"));
        assert_eq!(url.path(), "/");
        assert_eq!(url.fragment(), Some("coolapk-desktop-login"));
    }

    #[test]
    fn ios_waits_for_sms_login_on_account_page_but_not_logout_or_untrusted_pages() {
        for url in ["https://account.coolapk.com/auth/login", "https://account.coolapk.com/auth/login/?type=coolapk", "https://account.coolapk.com/auth/callback", "https://www.coolapk.com/"] {
            assert!(super::should_poll_ios_login_cookies(&reqwest::Url::parse(url).unwrap()));
        }
        for url in ["https://account.coolapk.com/auth/logout", "https://account.coolapk.com/other", "http://account.coolapk.com/auth/login", "https://account.coolapk.com.evil.test/auth/login"] {
            assert!(!super::should_poll_ios_login_cookies(&reqwest::Url::parse(url).unwrap()));
        }
    }

    #[test]
    fn ios_limits_same_cookie_verification_but_retries_new_sessions_and_callbacks() {
        let mut verification = super::LoginVerification::default();
        for _ in 0..4 { assert!(verification.should_verify_ios_cookie("SESSID=one; uid=12", None)); }
        assert!(!verification.should_verify_ios_cookie("uid=12; SESSID=one", None));
        assert!(verification.should_verify_ios_cookie("SESSID=two; uid=12", None));
        for _ in 0..3 { assert!(verification.should_verify_ios_cookie("SESSID=two; uid=12", None)); }
        assert!(!verification.should_verify_ios_cookie("SESSID=two; uid=12", None));
        assert!(verification.should_verify_ios_cookie("SESSID=two; uid=12", Some("new-callback")));
    }

    #[test]
    fn ios_resumes_verification_after_cooldown_even_if_login_keeps_the_same_cookie() {
        let mut verification = super::LoginVerification::default();
        for _ in 0..4 { assert!(verification.should_verify_ios_cookie("SESSID=unchanged", None)); }
        assert!(!verification.should_verify_ios_cookie("SESSID=unchanged", None));
        // 短信登录完成后 Cookie 可能不变，冷却结束必须重新校验，不能永久停掉自动同步。
        verification.ios_cookie_next_retry = Some(std::time::Instant::now());
        assert!(verification.should_verify_ios_cookie("SESSID=unchanged", None));
        assert_eq!(verification.ios_cookie_attempts, 1);
    }

    #[test]
    fn ios_cookie_merge_prefers_account_session_and_ignores_expired_or_unrelated_values() {
        let cookies = vec![
            ("account.coolapk.com", "SESSID", "account"),
            ("www.coolapk.com", "SESSID", "web-old"),
            (".coolapk.com", "SESSID", "root-old"),
            (".coolapk.com", "uid", "12"),
            ("account.coolapk.com", "SESSID", "deleted"),
            ("evil.test", "token", "unrelated"),
        ].into_iter().map(|(domain, name, value)| (domain.to_string(), name.to_string(), value.to_string())).collect();
        let header = super::merge_ios_login_cookies(cookies);
        assert_eq!(header.matches("SESSID=").count(), 1);
        assert!(header.contains("SESSID=account"));
        assert!(header.contains("uid=12"));
        assert!(!header.contains("unrelated"));
    }

    #[test]
    fn ios_return_navigation_only_accepts_the_fixed_marker() {
        assert!(super::is_ios_login_return_url(&reqwest::Url::parse("coolapk-login://return").unwrap()));
        for url in ["https://return/", "coolapk-login://return/other", "coolapk-login://return?cookie=secret", "coolapk-login://other", "coolapk-login://user@return"] {
            assert!(!super::is_ios_login_return_url(&reqwest::Url::parse(url).unwrap()));
        }
    }

    #[test]
    fn missing_cookie_does_not_consume_access_code_exchange() {
        let mut state = super::LoginVerification::default();
        let callback = "https://account.coolapk.com/auth/callback?ac=access_token&code=first";
        assert!(!state.should_exchange(callback, false));
        // 原生 Cookie 延迟到达后，同一授权回调仍然可以兑换。
        assert!(state.should_exchange(callback, true));
        state.attempted_access_callback = Some(callback.to_string());
        assert!(!state.should_exchange(callback, true));
        assert!(state.should_exchange("https://account.coolapk.com/auth/callback?ac=access_token&code=second", true));
    }

    #[test]
    fn cookie_domains_exclude_unrelated_and_lookalike_sites() {
        assert!(super::is_coolapk_cookie_domain(".coolapk.com"));
        assert!(super::is_coolapk_cookie_domain("account.coolapk.com"));
        assert!(!super::is_coolapk_cookie_domain("evilcoolapk.com"));
        assert!(!super::is_coolapk_cookie_domain("coolapk.com.evil.test"));
    }

    #[test]
    fn account_cookie_has_priority_over_other_subdomains() {
        assert_eq!(super::merge_cookie_headers(
            Some("SESSID=other; uid=12"), Some("SESSID=account")
        ).as_deref(), Some("SESSID=account; uid=12"));
    }

    #[test]
    fn login_webview_ua_keeps_desktop_mouse_events() {
        assert!(LOGIN_WEBVIEW_USER_AGENT.contains("Windows NT"));
        assert!(!LOGIN_WEBVIEW_USER_AGENT.contains("Mobile"));
    }

    #[test]
    fn extracts_access_code_and_cookie_from_hash_callback() {
        let url = "http://127.0.0.1:17520/#/auth_callback?ac=access_token&code=one%2Btime&ck=SESSID%3Dsession%3B%20uid%3D0";
        assert_eq!(extract_callback_param(url, "ac").as_deref(), Some("access_token"));
        assert_eq!(extract_access_code_from_url(url).as_deref(), Some("one+time"));
        assert_eq!(
            extract_ck_from_url(url).as_deref(),
            Some("SESSID=session; uid=0")
        );
    }

    #[test]
    fn extracts_access_code_from_account_query_callback() {
        let url = "https://account.coolapk.com/auth/callback?ac=access_token&code=server-code";
        assert_eq!(extract_access_code_from_url(url).as_deref(), Some("server-code"));
    }

    #[test]
    fn rejects_non_access_token_callback() {
        let url = "https://account.coolapk.com/auth/callback?ac=login&code=server-code";
        assert_eq!(extract_access_code_from_url(url), None);
    }

    #[test]
    fn classifies_transient_login_callbacks() {
        let official = reqwest::Url::parse(
            "https://account.coolapk.com/auth/callback?ac=access_token&code=server-code",
        )
        .unwrap();
        assert_eq!(
            login_callback_kind(&official, "http://127.0.0.1:17520"),
            Some("official")
        );

        let app = reqwest::Url::parse(
            "http://127.0.0.1:17520/#/auth_callback?ac=access_token&code=server-code",
        )
        .unwrap();
        assert_eq!(
            login_callback_kind(&app, "http://127.0.0.1:17520"),
            Some("app-origin")
        );

        let landing = reqwest::Url::parse("https://www.coolapk.com/").unwrap();
        assert_eq!(
            login_callback_kind(&landing, "http://127.0.0.1:17520"),
            None
        );
    }

    #[test]
    fn login_failure_logs_only_safe_categories() {
        assert_eq!(login_failure_kind("Coolapk API returned HTTP 403: secret response"), "http_403");
        assert_eq!(login_failure_kind("error sending request for url containing a token"), "transport");
        assert_eq!(login_failure_kind("授权回调没有带回有效的 SESSID"), "invalid_session");
        assert_eq!(login_failure_kind("unknown response with cookie=secret"), "other");
    }
}

/// 后台静默下载更新安装包，实时向前端广播下载进度；
/// 支持限速（speed_limit_kbps，0 为不限速）、多线路与加速代理自动回退，网络请求使用全局代理设置。
///
/// 安全约束：原始目标链接仅允许 https + GitHub 官方域名白名单，
/// 加速代理仅允许内置列表或用户配置的合法 https 前缀，
/// 结合文件名净化、体积上限、响应头与魔数校验，防止异常代理返回错误页面或非法文件。
const UPDATE_MAX_BYTES: u64 = 500 * 1024 * 1024;
const UPDATE_CONNECT_AND_HEADERS_TIMEOUT_SECS: u64 = 15;
const UPDATE_CHUNK_IDLE_TIMEOUT_SECS: u64 = 30;
const MAX_UPDATE_CUSTOM_PROXY_LEN: usize = 256;

const BUILTIN_UPDATE_PROXIES: &[(&str, &str)] = &[
    ("gh-proxy.com", "https://gh-proxy.com/"),
    ("gh-proxy.org", "https://gh-proxy.org/"),
    ("wget.la", "https://wget.la/"),
    ("ghproxy.net", "https://ghproxy.net/"),
];

#[derive(Debug, Clone, PartialEq, Eq)]
struct UpdateDownloadCandidate {
    label: String,
    url: String,
    proxy_host: Option<String>,
}

fn normalize_update_custom_proxy(raw: Option<&str>) -> Option<(String, String)> {
    let trimmed = raw?.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_UPDATE_CUSTOM_PROXY_LEN
        || trimmed.bytes().any(|b| b <= 0x20 || b == 0x7f)
    {
        return None;
    }
    let parsed = reqwest::Url::parse(trimmed).ok()?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return None;
    }
    let host = parsed.host_str()?.to_ascii_lowercase();
    if host.is_empty() {
        return None;
    }
    let origin = parsed.origin().ascii_serialization();
    let path = parsed.path().trim_end_matches('/');
    Some((format!("{origin}{path}/"), host))
}

fn build_update_download_candidates(
    target_url: &str,
    route: Option<&str>,
    preferred_proxy: Option<&str>,
    custom_proxy: Option<&str>,
) -> Vec<UpdateDownloadCandidate> {
    let direct = UpdateDownloadCandidate {
        label: "GitHub 直连".to_string(),
        url: target_url.to_string(),
        proxy_host: None,
    };
    let normalized_route = match route.map(str::trim) {
        Some("direct") => "direct",
        Some("proxy") => "proxy",
        _ => "auto",
    };
    if normalized_route == "direct" {
        return vec![direct];
    }

    let mut proxy_entries: Vec<(String, String, String)> = Vec::new();
    let mut push_proxy = |label: String, prefix: String, host: String| {
        if !proxy_entries.iter().any(|(_, existing, _)| existing == &prefix) {
            proxy_entries.push((label, prefix, host));
        }
    };

    match preferred_proxy.map(str::trim) {
        Some("custom") => {
            if let Some((prefix, host)) = normalize_update_custom_proxy(custom_proxy) {
                push_proxy(format!("自定义代理 ({host})"), prefix, host);
            }
        }
        Some(selected) => {
            if let Some((name, prefix)) = BUILTIN_UPDATE_PROXIES
                .iter()
                .find(|(name, _)| *name == selected)
            {
                push_proxy((*name).to_string(), (*prefix).to_string(), (*name).to_string());
            }
        }
        None => {}
    }

    for &(name, prefix) in BUILTIN_UPDATE_PROXIES {
        push_proxy(name.to_string(), prefix.to_string(), name.to_string());
    }

    let proxy_candidates = proxy_entries
        .into_iter()
        .map(|(label, prefix, host)| UpdateDownloadCandidate {
            label,
            url: format!("{prefix}{target_url}"),
            proxy_host: Some(host),
        });

    let mut candidates = Vec::new();
    if normalized_route == "proxy" {
        candidates.extend(proxy_candidates);
        candidates.push(direct);
    } else {
        candidates.push(direct);
        candidates.extend(proxy_candidates);
    }
    candidates
}

fn is_suspicious_update_content_type(content_type: Option<&str>) -> bool {
    let Some(raw) = content_type else {
        return false;
    };
    let mime = raw
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    matches!(
        mime.as_str(),
        "text/html" | "application/xhtml+xml" | "application/json" | "text/plain" | "text/xml"
    )
}

fn is_valid_update_package_header(extension: &str, header: &[u8]) -> bool {
    if header.is_empty() {
        return false;
    }
    match extension {
        "exe" => header.len() >= 2 && &header[..2] == b"MZ",
        "msi" => header.len() >= 4 && header[..4] == [0xD0, 0xCF, 0x11, 0xE0],
        "apk" => header.len() >= 2 && &header[..2] == b"PK",
        "deb" => header.len() >= 8 && &header[..8] == b"!<arch>\n",
        "rpm" => header.len() >= 4 && header[..4] == [0xED, 0xAB, 0xEE, 0xDB],
        "appimage" => header.len() >= 4 && &header[..4] == b"\x7fELF",
        "dmg" => {
            let trimmed = header
                .iter()
                .skip_while(|b| b.is_ascii_whitespace())
                .copied()
                .take(16)
                .collect::<Vec<_>>();
            let lower = String::from_utf8_lossy(&trimmed).to_ascii_lowercase();
            !(lower.starts_with("<!doctype")
                || lower.starts_with("<html")
                || lower.starts_with("<?xml")
                || lower.starts_with('{'))
        }
        _ => false,
    }
}

async fn download_update_from_candidate(
    app: &tauri::AppHandle,
    candidate: &UpdateDownloadCandidate,
    partial_path: &Path,
    extension: &str,
    limit_bytes_per_sec: u64,
) -> Result<(), String> {
    use tauri::Emitter;
    use tokio::io::AsyncWriteExt;

    let client = updater_client(candidate.proxy_host.as_deref())?;
    let mut response = tokio::time::timeout(
        std::time::Duration::from_secs(UPDATE_CONNECT_AND_HEADERS_TIMEOUT_SECS),
        client.get(&candidate.url).send(),
    )
    .await
    .map_err(|_| format!("连接超时（>{UPDATE_CONNECT_AND_HEADERS_TIMEOUT_SECS}s）"))?
    .map_err(|e| e.to_string())?;

    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok());
    if is_suspicious_update_content_type(content_type) {
        return Err(format!(
            "返回了非安装包内容（{}）",
            content_type.unwrap_or("unknown")
        ));
    }

    let total = response.content_length().unwrap_or(0);
    if total > UPDATE_MAX_BYTES {
        return Err("更新包体积异常（超过 500MB），已拒绝下载".to_string());
    }
    let mut file = tokio::fs::File::create(partial_path)
        .await
        .map_err(|e| e.to_string())?;
    let mut downloaded: u64 = 0;
    let mut header_probe = Vec::with_capacity(32);
    let mut header_verified = false;
    // 限速：按 1 秒滑动窗口累积字节数，超出配额后补眠
    let mut window_bytes: u64 = 0;
    let mut window_start = tokio::time::Instant::now();
    loop {
        let next_chunk = tokio::time::timeout(
            std::time::Duration::from_secs(UPDATE_CHUNK_IDLE_TIMEOUT_SECS),
            response.chunk(),
        )
        .await
        .map_err(|_| format!("下载传输超时（>{UPDATE_CHUNK_IDLE_TIMEOUT_SECS}s 无响应）"))?
        .map_err(|e| e.to_string())?;

        let Some(chunk) = next_chunk else {
            break;
        };
        downloaded += chunk.len() as u64;
        if downloaded > UPDATE_MAX_BYTES {
            drop(file);
            let _ = tokio::fs::remove_file(partial_path).await;
            return Err("更新包体积异常（超过 500MB），已中止下载".to_string());
        }
        if !header_verified {
            let need = 32usize.saturating_sub(header_probe.len());
            if need > 0 {
                let take = need.min(chunk.len());
                header_probe.extend_from_slice(&chunk[..take]);
            }
            if header_probe.len() >= 8 {
                if !is_valid_update_package_header(extension, &header_probe) {
                    drop(file);
                    let _ = tokio::fs::remove_file(partial_path).await;
                    return Err("下载内容不是有效的安装包文件".to_string());
                }
                header_verified = true;
            }
        }
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        if limit_bytes_per_sec > 0 {
            window_bytes += chunk.len() as u64;
            let elapsed = window_start.elapsed().as_secs_f64();
            if elapsed >= 1.0 {
                window_bytes = 0;
                window_start = tokio::time::Instant::now();
            } else {
                let budget = window_bytes as f64 / limit_bytes_per_sec as f64;
                if budget > elapsed {
                    tokio::time::sleep(std::time::Duration::from_secs_f64(budget - elapsed)).await;
                }
            }
        }
        if total > 0 {
            let _ = app.emit(
                "update-download-progress",
                serde_json::json!({ "downloaded": downloaded, "total": total }),
            );
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    file.sync_all().await.map_err(|e| e.to_string())?;
    // Windows 下启动安装程序前必须释放下载文件句柄，否则 CreateProcess 可能返回 os error 32。
    drop(file);
    if downloaded == 0 || !is_valid_update_package_header(extension, &header_probe) {
        let _ = tokio::fs::remove_file(partial_path).await;
        return Err("下载内容为空或不是有效的安装包文件".to_string());
    }
    // 服务端声明了文件大小时校验完整性，避免保存半成品安装包
    if total > 0 && downloaded != total {
        let _ = tokio::fs::remove_file(partial_path).await;
        return Err(format!("下载中断：已下载 {downloaded}/{total} 字节"));
    }
    Ok(())
}

#[tauri::command]
pub async fn download_update(
    app: tauri::AppHandle,
    url: String,
    speed_limit_kbps: Option<u64>,
    route: Option<String>,
    proxy: Option<String>,
    custom_proxy: Option<String>,
) -> Result<String, String> {
    use tauri::Emitter;

    let parsed_url = reqwest::Url::parse(&url).map_err(|e| format!("更新链接无效: {e}"))?;
    if parsed_url.scheme() != "https" {
        return Err("更新链接必须为 HTTPS".to_string());
    }
    let host = parsed_url
        .host_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !UPDATE_ALLOWED_HOSTS.contains(&host.as_str()) {
        return Err(format!("更新链接域名不在允许列表内: {host}"));
    }

    let dir = update_cache_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    // 文件名净化：只保留安全字符，防路径穿越，并按平台限制扩展名。
    let raw_name = url.rsplit('/').next().unwrap_or("").trim();
    let safe_name: String = raw_name
        .chars()
        .take(128)
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    if safe_name.is_empty() || !is_update_package_extension(Path::new(&safe_name)) {
        return Err("更新包文件名不合法".to_string());
    }
    // 每次下载使用独立文件名，避免旧任务或另一个应用实例仍持有同名安装包时互相锁定。
    let extension = safe_name.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    let stem = safe_name
        .get(..safe_name.len().saturating_sub(extension.len() + 1))
        .filter(|value| !value.is_empty())
        .unwrap_or("coolapk-desktop-update");
    let nonce = SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let unique_name = format!("{stem}-{}-{nonce}.{extension}", std::process::id());
    let path = dir.join(unique_name);
    let partial_path = path.with_extension(format!("{extension}.part"));

    let limit_bytes_per_sec = speed_limit_kbps.unwrap_or(0).saturating_mul(1024);
    let candidates = build_update_download_candidates(
        &url,
        route.as_deref(),
        proxy.as_deref(),
        custom_proxy.as_deref(),
    );

    let mut errors = Vec::new();
    let mut succeeded = false;
    for (index, candidate) in candidates.iter().enumerate() {
        if index > 0 {
            let _ = app.emit(
                "update-download-progress",
                serde_json::json!({ "downloaded": 0, "total": 0, "reset": true }),
            );
        }
        match download_update_from_candidate(
            &app,
            candidate,
            &partial_path,
            &extension,
            limit_bytes_per_sec,
        )
        .await
        {
            Ok(()) => {
                succeeded = true;
                break;
            }
            Err(error) => {
                let _ = tokio::fs::remove_file(&partial_path).await;
                log::warn!("更新下载线路 [{}] 失败：{}", candidate.label, error);
                errors.push(format!("{}: {}", candidate.label, error));
            }
        }
    }

    if !succeeded {
        return Err(format!("所有下载线路均失败（{}）", errors.join("；")));
    }

    tokio::fs::rename(&partial_path, &path)
        .await
        .map_err(|e| format!("保存更新包失败：{e}"))?;
    #[cfg(target_os = "android")]
    {
        let published = call_android_update_method(
            &app,
            "publishUpdateApk",
            path.to_string_lossy().to_string(),
        ).await;
        // 下载已完成；导出到公共下载目录失败时保留私有 APK，仍可通过 FileProvider 安装。
        match published {
            Ok(location) if location.starts_with("content://") => {
                let _ = tokio::fs::remove_file(&path).await;
                return Ok(location);
            }
            Ok(status) if status == "private_fallback" => {}
            Ok(status) => {
                log::warn!("APK 已下载，导出到下载目录失败，使用私有更新包：{status}");
            }
            Err(error) => {
                log::warn!("APK 已下载，调用下载目录导出失败，使用私有更新包：{error}");
            }
        }
    }
    Ok(path.to_string_lossy().to_string())
}

/// 将文本内容以 JSON 形式导出到指定目录（dir 为空时使用系统下载目录），返回完整保存路径
#[tauri::command]
pub async fn export_json_file(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
    dir: Option<String>,
) -> Result<String, String> {
    // 文件名净化：只保留安全字符，拒绝 .. 路径穿越与空名，并限制长度与内容体积
    let safe_name: String = file_name
        .chars()
        .take(100)
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    if safe_name.is_empty() || safe_name == "." || safe_name == ".." || safe_name.contains("..") {
        return Err("导出文件名不合法".to_string());
    }
    // 保留较高上限以兼容大型 JSON/TXT/HTML 文本导出；HTML 图片资源单独保存。
    if content.len() > 256 * 1024 * 1024 {
        return Err("导出内容过大（超过 256MB）".to_string());
    }

    let dir = user_save_dir(&app, dir.as_deref())?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建导出目录失败：{e}"))?;
    let path = next_available_file_path(&dir, &safe_name);
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    publish_user_file(&app, &path).await
}

fn dir_total_size(dir: &std::path::Path) -> u64 {
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_dir() {
                    total += dir_total_size(&entry.path());
                } else {
                    total += meta.len();
                }
            }
        }
    }
    total
}

const IMAGE_CACHE_CONTAINER: &str = "CoolapkDesktopCache";
const IMAGE_CACHE_MAGIC: &str = "COOLAPK_IMAGE_CACHE_V1";
const IMAGE_MEM_CACHE_MAX_BYTES: usize = 16 * 1024 * 1024;
const IMAGE_MEM_CACHE_MAX_ENTRY_BYTES: usize = 2 * 1024 * 1024;
const IMAGE_MEM_CACHE_MAX_ENTRIES: usize = 160;

#[derive(Default)]
struct ImageMemCache {
    order: std::collections::VecDeque<String>,
    entries: std::collections::HashMap<String, (String, std::sync::Arc<Vec<u8>>)>,
    total_bytes: usize,
}

impl ImageMemCache {
    fn get(&mut self, key: &str) -> Option<(String, std::sync::Arc<Vec<u8>>)> {
        let value = self.entries.get(key)?.clone();
        if let Some(pos) = self.order.iter().position(|item| item == key) {
            self.order.remove(pos);
        }
        self.order.push_back(key.to_string());
        Some(value)
    }

    fn insert(&mut self, key: String, mime: String, bytes: std::sync::Arc<Vec<u8>>) {
        let len = bytes.len();
        if len == 0 || len > IMAGE_MEM_CACHE_MAX_ENTRY_BYTES {
            return;
        }
        if let Some((_, old)) = self.entries.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(old.len());
            if let Some(pos) = self.order.iter().position(|item| item == &key) {
                self.order.remove(pos);
            }
        }
        self.total_bytes += len;
        self.order.push_back(key.clone());
        self.entries.insert(key, (mime, bytes));
        while self.entries.len() > IMAGE_MEM_CACHE_MAX_ENTRIES || self.total_bytes > IMAGE_MEM_CACHE_MAX_BYTES {
            let Some(oldest) = self.order.pop_front() else { break };
            if let Some((_, evicted)) = self.entries.remove(&oldest) {
                self.total_bytes = self.total_bytes.saturating_sub(evicted.len());
            }
        }
    }

    fn clear(&mut self) {
        self.order.clear();
        self.entries.clear();
        self.total_bytes = 0;
    }
}

type InFlightImageResult = Result<(String, std::sync::Arc<Vec<u8>>), String>;
static IMAGE_MEM_CACHE: std::sync::LazyLock<Mutex<ImageMemCache>> =
    std::sync::LazyLock::new(|| Mutex::new(ImageMemCache::default()));
static IMAGE_IN_FLIGHT: std::sync::LazyLock<
    Mutex<std::collections::HashMap<String, tokio::sync::broadcast::Sender<InFlightImageResult>>>,
> = std::sync::LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

struct ImageInFlightGuard {
    key: String,
}

impl Drop for ImageInFlightGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = IMAGE_IN_FLIGHT.lock() {
            map.remove(&self.key);
        }
    }
}

fn clear_image_mem_cache() {
    if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
        cache.clear();
    }
}

fn strip_coolapk_thumbnail_suffix(url: &str) -> Option<String> {
    let mut parsed = reqwest::Url::parse(url).ok()?;
    if parsed.host_str() != Some("image.coolapk.com") {
        return None;
    }
    let path = parsed.path().to_string();
    let lower = path.to_ascii_lowercase();
    for suffix in [".xs.jpg", ".s.jpg", ".m.jpg", ".b.jpg", ".t.jpg"] {
        if lower.ends_with(suffix) {
            let trimmed = &path[..path.len() - suffix.len()];
            parsed.set_path(trimmed);
            return Some(parsed.to_string());
        }
    }
    None
}

fn image_cache_root(app: &tauri::AppHandle, custom_dir: Option<&str>) -> Result<PathBuf, String> {
    #[cfg(target_os = "android")]
    let custom_dir = { let _ = custom_dir; None::<&str> };
    let base = custom_dir
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| validate_custom_dir(value, "自定义缓存目录"))
        .unwrap_or_else(|| app.path().app_cache_dir().map_err(|e| e.to_string()))?;
    Ok(base.join(IMAGE_CACHE_CONTAINER).join("images"))
}

fn image_cache_file(
    app: &tauri::AppHandle,
    custom_dir: Option<&str>,
    url: &str,
) -> Result<PathBuf, String> {
    let mut hasher = Md5::new();
    hasher.update(url.as_bytes());
    let key = hex::encode(hasher.finalize());
    Ok(image_cache_root(app, custom_dir)?.join(format!("{key}.bin")))
}

async fn read_image_cache_bytes(path: &std::path::Path, ttl_days: u64) -> Option<(String, Vec<u8>)> {
    let metadata = tokio::fs::metadata(path).await.ok()?;
    if ttl_days > 0 {
        let max_age = Duration::from_secs(ttl_days.saturating_mul(24 * 60 * 60));
        let modified = metadata.modified().ok()?;
        if SystemTime::now().duration_since(modified).ok()? > max_age {
            let _ = tokio::fs::remove_file(path).await;
            return None;
        }
    }

    let bytes = tokio::fs::read(path).await.ok()?;
    let first_break = bytes.iter().position(|byte| *byte == b'\n')?;
    let second_break = bytes[first_break + 1..]
        .iter()
        .position(|byte| *byte == b'\n')?
        + first_break
        + 1;
    let magic = std::str::from_utf8(&bytes[..first_break]).ok()?;
    let mime = std::str::from_utf8(&bytes[first_break + 1..second_break]).ok()?;
    if magic != IMAGE_CACHE_MAGIC || !mime.starts_with("image/") {
        let _ = tokio::fs::remove_file(path).await;
        return None;
    }
    Some((mime.to_string(), bytes[second_break + 1..].to_vec()))
}

async fn read_image_cache(path: &std::path::Path, ttl_days: u64) -> Option<String> {
    let (mime, raw) = read_image_cache_bytes(path, ttl_days).await?;
    Some(format!("data:{mime};base64,{}", BASE64.encode(&raw)))
}

async fn write_image_cache_bytes(path: &std::path::Path, mime: &str, image: &[u8]) -> Result<(), String> {
    if !mime.starts_with("image/") {
        return Err("图片类型不正确".to_string());
    }
    let parent = path.parent().ok_or_else(|| "缓存目录不正确".to_string())?;
    tokio::fs::create_dir_all(parent)
        .await
        .map_err(|e| format!("创建缓存目录失败：{e}"))?;

    let mut content = format!("{IMAGE_CACHE_MAGIC}\n{mime}\n").into_bytes();
    content.extend_from_slice(image);
    let seq = IMAGE_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let temp = path.with_extension(format!("tmp-{}-{seq}", std::process::id()));
    tokio::fs::write(&temp, content)
        .await
        .map_err(|e| format!("写入图片缓存失败：{e}"))?;
    if tokio::fs::rename(&temp, path).await.is_err() {
        let _ = tokio::fs::remove_file(path).await;
        if let Err(e) = tokio::fs::rename(&temp, path).await {
            let _ = tokio::fs::remove_file(&temp).await;
            return Err(format!("保存图片缓存失败：{e}"));
        }
    }
    Ok(())
}

async fn write_image_cache(path: &std::path::Path, data_url: &str) -> Result<(), String> {
    let (meta, encoded) = data_url
        .split_once(',')
        .ok_or_else(|| "图片数据格式不正确".to_string())?;
    let mime = meta
        .strip_prefix("data:")
        .and_then(|value| value.strip_suffix(";base64"))
        .filter(|value| value.starts_with("image/"))
        .ok_or_else(|| "图片类型不正确".to_string())?;
    let image = BASE64
        .decode(encoded)
        .map_err(|e| format!("图片缓存解码失败：{e}"))?;
    write_image_cache_bytes(path, mime, &image).await
}

/// 供 `coolapk-image` 自定义二进制协议直接读取图片原始字节（跳过 Base64 与 WebView evaluateJavascript 主线程解析）。
pub async fn load_image_protocol_bytes(
    app: &tauri::AppHandle,
    url: &str,
    ttl_days: u64,
) -> Result<(String, Vec<u8>), String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "图片地址无效".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("不支持的图片协议".to_string());
    }

    if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
        if let Some((mime, bytes)) = cache.get(url) {
            return Ok((mime, (*bytes).clone()));
        }
    }

    let (sender, mut receiver) = {
        let mut in_flight = IMAGE_IN_FLIGHT
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(existing) = in_flight.get(url) {
            (None, Some(existing.subscribe()))
        } else {
            let (tx, _) = tokio::sync::broadcast::channel(1);
            in_flight.insert(url.to_string(), tx.clone());
            (Some(tx), None)
        }
    };

    if let Some(rx) = receiver.as_mut() {
        if let Ok(shared) = rx.recv().await {
            return shared.map(|(mime, bytes)| (mime, (*bytes).clone()));
        }
        // 上游取消时继续回退到独立加载
    }

    let _guard = sender.as_ref().map(|_| ImageInFlightGuard {
        key: url.to_string(),
    });

    let result: InFlightImageResult = async {
        let cache_file = image_cache_file(app, None, url)?;
        if let Some((mime, bytes)) = read_image_cache_bytes(&cache_file, ttl_days).await {
            let shared = std::sync::Arc::new(bytes);
            if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
                cache.insert(url.to_string(), mime.clone(), shared.clone());
            }
            return Ok((mime, shared));
        }

        let client = app.state::<AppState>().client.clone();
        let fetched = match client.get_image_bytes(url).await {
            Ok(data) => Ok(data),
            Err(error) if error.contains("HTTP 404") => {
                if let Some(fallback_url) = strip_coolapk_thumbnail_suffix(url) {
                    client.get_image_bytes(&fallback_url).await
                } else {
                    Err(error)
                }
            }
            Err(error) => Err(error),
        }?;

        let (mime, bytes) = fetched;
        let _ = write_image_cache_bytes(&cache_file, &mime, &bytes).await;
        let shared = std::sync::Arc::new(bytes);
        if let Ok(mut cache) = IMAGE_MEM_CACHE.lock() {
            cache.insert(url.to_string(), mime.clone(), shared.clone());
        }
        Ok((mime, shared))
    }
    .await;

    if let Some(tx) = sender {
        let _ = tx.send(result.clone());
    }
    result.map(|(mime, bytes)| (mime, (*bytes).clone()))
}

fn cache_locations(
    app: &tauri::AppHandle,
    custom_dir: Option<&str>,
) -> Result<(PathBuf, PathBuf), String> {
    let image = image_cache_root(app, custom_dir)?;
    let update = update_cache_dir(app)?;
    Ok((image, update))
}

pub(super) fn update_cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(target_os = "android")]
    {
        // Tauri 的 Android app_data_dir 是应用数据根目录；files 子目录可由 FileProvider 安全共享。
        Ok(app.path().app_data_dir().map_err(|e| e.to_string())?
            .join("files")
            .join("coolapk-desktop-update"))
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("updates"))
    }
    #[cfg(not(any(target_os = "android", target_os = "macos", target_os = "linux")))]
    {
        let _ = app;
        Ok(std::env::temp_dir().join("coolapk-desktop-update"))
    }
}

fn is_update_package_extension(path: &std::path::Path) -> bool {
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or_default();
    #[cfg(target_os = "android")]
    { extension.eq_ignore_ascii_case("apk") }
    #[cfg(target_os = "macos")]
    { extension.eq_ignore_ascii_case("dmg") }
    #[cfg(target_os = "linux")]
    { extension.eq_ignore_ascii_case("AppImage") || extension.eq_ignore_ascii_case("deb") || extension.eq_ignore_ascii_case("rpm") }
    #[cfg(not(any(target_os = "android", target_os = "macos", target_os = "linux")))]
    { extension.eq_ignore_ascii_case("exe") || extension.eq_ignore_ascii_case("msi") }
}

/// 启动时校验待安装包是否仍存在且位于应用更新目录内。
#[tauri::command]
pub async fn is_update_package_available(app: tauri::AppHandle, installer_path: String) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    if installer_path.starts_with("content://") {
        return Ok(call_android_update_method(&app, "isUpdatePackageAvailable", installer_path).await? == "available");
    }
    let expected_dir = update_cache_dir(&app)?;
    let expected_dir = match expected_dir.canonicalize() {
        Ok(path) => path,
        Err(_) => return Ok(false),
    };
    let canonical = match std::fs::canonicalize(installer_path) {
        Ok(path) => path,
        Err(_) => return Ok(false),
    };
    if !canonical.starts_with(&expected_dir) || !is_update_package_extension(&canonical) {
        return Ok(false);
    }
    let metadata = match std::fs::metadata(canonical) {
        Ok(metadata) => metadata,
        Err(_) => return Ok(false),
    };
    Ok(metadata.is_file() && metadata.len() > 0)
}

/// 清理没有被待安装记录引用的旧安装包和未完成下载文件。
/// 更新包不属于普通图片/WebView缓存，不能由 clear_app_cache 直接删除。
#[tauri::command]
pub fn cleanup_update_packages(app: tauri::AppHandle, keep_path: Option<String>) -> Result<(), String> {
    let update_dir = update_cache_dir(&app)?;
    if !update_dir.exists() {
        return Ok(());
    }
    let canonical_keep = keep_path.and_then(|path| {
        let canonical = std::fs::canonicalize(path).ok()?;
        let expected_dir = update_dir.canonicalize().ok()?;
        if canonical.starts_with(expected_dir) && is_update_package_extension(&canonical) {
            Some(canonical)
        } else {
            None
        }
    });
    for entry in std::fs::read_dir(&update_dir)
        .map_err(|error| format!("读取更新目录失败：{error}"))?
        .flatten()
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_download_artifact = is_update_package_extension(&path)
            || path
                .extension()
                .and_then(|value| value.to_str())
                .is_some_and(|value| value.eq_ignore_ascii_case("part"));
        let canonical_path = path.canonicalize().unwrap_or_else(|_| path.clone());
        if is_download_artifact && canonical_keep.as_ref() != Some(&canonical_path) {
            let _ = std::fs::remove_file(path);
        }
    }
    Ok(())
}

/// 统计应用自己管理的图片缓存和更新包临时文件，并返回实际图片缓存目录。
#[tauri::command]
pub fn get_cache_info(
    app: tauri::AppHandle,
    cache_dir: Option<String>,
) -> Result<serde_json::Value, String> {
    let (image, update) = cache_locations(&app, cache_dir.as_deref())?;
    let _ = std::fs::create_dir_all(&image);
    let image_bytes = dir_total_size(&image);
    let update_bytes = dir_total_size(&update);
    Ok(serde_json::json!({
        "bytes": image_bytes + update_bytes,
        "imageBytes": image_bytes,
        "webviewBytes": 0,
        "updateBytes": update_bytes,
        "path": image.to_string_lossy(),
    }))
}

/// 只删除应用自己管理的图片缓存，不触碰 WebView profile 和更新包。
#[tauri::command]
pub fn clear_app_cache(
    app: tauri::AppHandle,
    cache_dir: Option<String>,
) -> Result<serde_json::Value, String> {
    clear_image_mem_cache();
    let (image, _update) = cache_locations(&app, cache_dir.as_deref())?;
    let _ = std::fs::remove_dir_all(&image);
    let _ = std::fs::create_dir_all(&image);
    // 更新包由独立的待安装流程管理，清理普通缓存时必须保留，
    // 否则用户下载后暂不安装，重启或手动清理缓存就会丢失安装包。
    get_cache_info(app, cache_dir)
}

/// 删除超过设置天数的原生图片缓存，启动和修改过期时间时调用。
#[tauri::command]
pub fn clean_expired_cache(
    app: tauri::AppHandle,
    cache_dir: Option<String>,
    cache_ttl_days: u64,
) -> Result<serde_json::Value, String> {
    let image = image_cache_root(&app, cache_dir.as_deref())?;
    if cache_ttl_days > 0 {
        let max_age = Duration::from_secs(cache_ttl_days.saturating_mul(24 * 60 * 60));
        if let Ok(entries) = std::fs::read_dir(&image) {
            for entry in entries.flatten() {
                let path = entry.path();
                let expired = entry
                    .metadata()
                    .ok()
                    .and_then(|meta| meta.modified().ok())
                    .and_then(|modified| SystemTime::now().duration_since(modified).ok())
                    .is_some_and(|age| age > max_age);
                if expired && path.is_file() {
                    let _ = std::fs::remove_file(path);
                }
            }
        }
    }
    get_cache_info(app, cache_dir)
}

/// 打开当前图片缓存目录，方便用户查看实际落盘文件。
#[tauri::command]
pub async fn open_cache_directory(
    app: tauri::AppHandle,
    cache_dir: Option<String>,
) -> Result<String, String> {
    let image = image_cache_root(&app, cache_dir.as_deref())?;
    std::fs::create_dir_all(&image).map_err(|e| format!("创建缓存目录失败：{e}"))?;
    open_local_path(&app, &image).await?;
    Ok(image.to_string_lossy().to_string())
}

/// 返回当前 Windows 发行方式。安装版目录带有 NSIS 的 uninstall.exe；否则视为单文件便携版。
#[tauri::command]
pub fn get_update_distribution() -> String {
    #[cfg(target_os = "windows")]
    {
        let is_installed = std::env::current_exe()
            .ok()
            .and_then(|path| path.parent().map(|parent| parent.join("uninstall.exe")))
            .is_some_and(|path| path.is_file());
        if is_installed {
            "installer".to_string()
        } else {
            "portable".to_string()
        }
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        super::desktop_update::distribution().to_string()
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        "installer".to_string()
    }
}

/// 按当前发行方式启动更新，保留各平台的安装和授权流程。
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, installer_path: String, portable: bool) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        install_update_windows(&app, installer_path, portable).map(|_| "started".to_string())
    }
    #[cfg(target_os = "android")]
    {
        if portable {
            return Err("Android 更新包必须是 APK".to_string());
        }
        install_update_android(app, installer_path).await
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            super::desktop_update::install(&app, &installer_path, portable)
        }).await.map_err(|error| error.to_string())?.map(|_| "started".to_string())
    }
    #[cfg(not(any(target_os = "windows", target_os = "android", target_os = "macos", target_os = "linux")))]
    {
        let _ = app;
        let _ = installer_path;
        let _ = portable;
        Err("当前平台暂不支持应用内自动安装，请前往发布页面手动下载安装".to_string())
    }
}

#[tauri::command]
pub fn take_update_install_error(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = update_cache_dir(&app)?.join("install-error.txt");
    match std::fs::read_to_string(&path) {
        Ok(error) => {
            let _ = std::fs::remove_file(path);
            Ok(Some(error))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

async fn publish_user_file(app: &tauri::AppHandle, path: &Path) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        static SAVE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let _save_guard = SAVE_LOCK.lock().await;
        let mut status = call_android_update_method(app, "publishSavedFile", path.to_string_lossy().to_string()).await?;
        let started = Instant::now();
        while status == "pending" {
            if started.elapsed() > Duration::from_secs(300) { return Err("等待保存位置超时，文件仍保留在应用目录".to_string()); }
            tokio::time::sleep(Duration::from_millis(300)).await;
            status = call_android_update_method(app, "takeSavedFileResult", String::new()).await?;
        }
        if !status.starts_with("content://") { return Err(status.trim_start_matches("error:").to_string()); }
        if !path.extension().is_some_and(|extension| ["apk", "xapk", "apks"].iter().any(|allowed| extension.eq_ignore_ascii_case(allowed))) {
            let _ = tokio::fs::remove_file(path).await;
        }
        Ok(status)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(path.to_string_lossy().to_string())
    }
}

async fn open_local_path(app: &tauri::AppHandle, path: &Path) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let status = call_android_update_method(app, "openLocalPath", path.to_string_lossy().to_string()).await?;
        if status == "opened" { Ok(()) } else { Err(status.trim_start_matches("error:").to_string()) }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        opener::open(path).map_err(|error| format!("打开文件位置失败：{error}"))
    }
}

#[cfg(target_os = "android")]
async fn install_update_android(app: tauri::AppHandle, installer_path: String) -> Result<String, String> {
    let location = if installer_path.starts_with("content://") {
        installer_path
    } else {
        let canonical = std::fs::canonicalize(&installer_path)
            .map_err(|_| "更新安装包不存在，可能已被清理，请重新下载".to_string())?;
        let expected_dir = update_cache_dir(&app)?
            .canonicalize()
            .map_err(|_| "更新目录不存在，请重新下载 APK".to_string())?;
        if !canonical.starts_with(&expected_dir) || !is_update_package_extension(&canonical) {
            return Err("拒绝安装不在更新目录内的 APK".to_string());
        }
        canonical.to_string_lossy().to_string()
    };
    let status = call_android_update_method(&app, "launchUpdateInstaller", location).await?;
    match status.as_str() {
        "started" | "permission_required" => Ok(status),
        error if error.starts_with("error:") => Err(error.trim_start_matches("error:").to_string()),
        _ => Err(format!("Android 安装器返回未知结果：{status}")),
    }
}

#[cfg(target_os = "android")]
pub(crate) async fn call_android_update_method(
    app: &tauri::AppHandle,
    method: &'static str,
    argument: String,
) -> Result<String, String> {
    let window = app.get_webview_window("main")
        .ok_or_else(|| "Android 主窗口不可用".to_string())?;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    window.with_webview(move |webview| {
        webview.jni_handle().exec(move |env, activity, _| {
            let result: jni::errors::Result<String> = (|| {
                let argument = env.new_string(argument)?;
                let value = env.call_method(
                    activity,
                    method,
                    "(Ljava/lang/String;)Ljava/lang/String;",
                    &[(&argument).into()],
                )?.l()?;
                let value = jni::objects::JString::from(value);
                Ok(env.get_string(&value)?.into())
            })();
            let result = result.map_err(|error| {
                // JNI 默认只返回 JavaException；清除挂起异常后读取真实原因，便于定位混淆和系统安装器错误。
                let exception = env.exception_occurred().ok();
                let _ = env.exception_clear();
                let detail = exception.filter(|value| !value.is_null()).and_then(|exception| {
                    let value = env.call_method(exception, "toString", "()Ljava/lang/String;", &[]).ok()?.l().ok()?;
                    let value = jni::objects::JString::from(value);
                    let detail: String = env.get_string(&value).ok()?.into();
                    Some(detail)
                });
                // 读取异常详情本身也可能抛出异常，不能污染后续 JNI 调用。
                let _ = env.exception_clear();
                format!("Android {method} 调用失败：{}", detail.unwrap_or_else(|| error.to_string()))
            });
            let _ = sender.send(result);
        });
    }).map_err(|error| format!("调用 Android 安装器失败：{error}"))?;
    tokio::time::timeout(Duration::from_secs(120), receiver)
        .await
        .map_err(|_| "等待 Android 安装器响应超时".to_string())?
        .map_err(|_| "Android 安装器未返回结果".to_string())?
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn install_update_windows(app: &tauri::AppHandle, installer_path: String, portable: bool) -> Result<(), String> {
    // 只允许执行更新目录内的 .exe/.msi 安装包：
    // 路径必须真实存在于下载目录（canonicalize 解析 .. / 符号链接后再前缀校验），
    // 防止前端被注入时借助该命令执行任意文件。
    let canonical = std::fs::canonicalize(&installer_path)
        .map_err(|_| "更新安装包不存在，可能已被清理，请重新下载".to_string())?;
    let expected_dir = update_cache_dir(app)?;
    let expected_dir = expected_dir.canonicalize().unwrap_or(expected_dir);
    if !canonical.starts_with(&expected_dir) {
        return Err("拒绝安装不在更新目录内的文件".to_string());
    }
    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext != "exe" && ext != "msi" {
        return Err("拒绝安装非安装包文件".to_string());
    }

    if portable {
        if ext != "exe" {
            return Err("便携版更新包必须是 EXE 文件".to_string());
        }
        let current_exe = std::env::current_exe()
            .and_then(std::fs::canonicalize)
            .map_err(|error| format!("无法定位当前程序：{error}"))?;
        let current_dir = current_exe
            .parent()
            .ok_or_else(|| "无法定位便携版所在目录".to_string())?;
        let write_probe = current_dir.join(format!(
            ".coolapk-update-write-test-{}",
            std::process::id()
        ));
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&write_probe)
            .map_err(|error| format!("便携版所在目录不可写，无法自动更新：{error}"))?;
        let _ = std::fs::remove_file(write_probe);
        std::process::Command::new(&canonical)
            .arg("--coolapk-apply-portable-update")
            .arg(std::process::id().to_string())
            .arg(current_exe)
            .spawn()
            .map_err(|error| format!("启动便携版更新助手失败：{error}"))?;
        return Ok(());
    }

    std::process::Command::new(&canonical)
        .args(["/S", "/UPDATE", "/R"])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 退出整个应用（用于更新前关闭窗口）
#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    crate::persist_current_window_geometry(&app);
    app.exit(0);
}

// === 应用集 ===
// === 头条/编辑精选 ===
// === 应用额外 ===
// === 图片 ===
// === 用户 ===
// === 搜索 ===
// === 好物 / 购物生态 ===
#[cfg(test)]
mod cache_tests {
    use super::{
        build_download_file_name, build_generated_image_file_name, build_image_file_name, decode_file_data_url, decode_image_data_url, next_available_file_path, read_image_cache,
        save_image_bytes, validate_custom_dir, write_image_cache,
    };
    use std::time::{SystemTime, UNIX_EPOCH};

    #[tokio::test]
    async fn image_cache_round_trip_keeps_binary_data() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-image-cache-test-{unique}"));
        let path = root.join("sample.bin");
        let expected = "data:image/png;base64,Y2FjaGUtdGVzdA==";

        write_image_cache(&path, expected).await.unwrap();
        let actual = read_image_cache(&path, 7).await;

        assert_eq!(actual.as_deref(), Some(expected));
        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn invalid_image_cache_is_ignored() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-image-cache-invalid-{unique}"));
        let path = root.join("sample.bin");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(&path, b"broken-cache").unwrap();

        assert!(read_image_cache(&path, 7).await.is_none());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn image_save_helpers_keep_original_format_and_avoid_overwrite() {
        let (mime_type, bytes) = decode_image_data_url("data:image/png;base64,YWJj").unwrap();
        assert_eq!(mime_type, "image/png");
        assert_eq!(bytes, b"abc");
        assert_eq!(
            build_image_file_name("https://image.coolapk.com/feed/2026/abc123.jpg", mime_type),
            "abc123.png"
        );

        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-image-save-test-{unique}"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("abc123.png"), b"existing").unwrap();
        assert_eq!(
            next_available_file_path(&root, "abc123.png"),
            root.join("abc123_2.png")
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn image_save_detects_gif_bytes_despite_jpeg_content_type() {
        // 模拟 CDN 错报 JPEG，确认下载内容保持 GIF 字节且文件名使用 GIF 扩展名。
        for payload in ["R0lGODlh", "R0lGODdh"] {
            let data_url = format!("data:image/jpeg;charset=utf-8;base64,{payload}");
            let (mime_type, bytes) = decode_image_data_url(&data_url).unwrap();
            assert_eq!(mime_type, "image/gif");
            assert!(bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a"));
            assert_eq!(build_image_file_name("https://image.coolapk.com/feed/demo.jpg", mime_type), "demo.gif");
        }
    }

    #[test]
    fn generic_download_names_preserve_any_format_and_server_names() {
        assert_eq!(build_download_file_name("https://example.com/demo.jpg", "", "image/jpeg", b"GIF89a"), "demo.gif");
        assert_eq!(build_download_file_name("https://example.com/demo.jpg", "", "image/jpeg", b"RIFFxxxxWEBP"), "demo.webp");
        assert_eq!(build_download_file_name("https://example.com/demo.jpg", "", "image/jpeg", b"\0\0\0\x18ftypavif"), "demo.avif");
        assert_eq!(build_download_file_name("https://example.com/demo.jpg", "", "image/heic", b"\0\0\0\x18ftypheic"), "demo.heic");
        assert_eq!(build_download_file_name("https://example.com/demo.jpg", "", "image/svg+xml", b"<svg/>"), "demo.svg");
        for extension in ["mp4", "zip", "7z", "apk", "custom"] {
            let expected = format!("demo.{extension}");
            assert_eq!(build_download_file_name(&format!("https://example.com/{expected}?token=1"), "", "application/octet-stream", b"binary"), expected);
        }
        assert_eq!(build_download_file_name("https://example.com/download", "attachment; filename=backup.zip", "application/zip", b"PK\x03\x04"), "backup.zip");
        assert_eq!(build_download_file_name("https://example.com/download", "attachment; filename=\"报告;2026.custom\"", "application/octet-stream", b""), "报告;2026.custom");
        assert_eq!(build_download_file_name("https://example.com/download", "attachment; filename*=UTF-8''%中文.custom", "application/octet-stream", b""), "%中文.custom");
        assert_eq!(build_download_file_name("https://example.com/download", "attachment; filename=fallback.zip; filename*=UTF-8''%E6%B5%8B%E8%AF%95%2B.zip", "application/zip", b"PK\x03\x04"), "测试+.zip");
        assert_eq!(build_download_file_name("https://example.com/download", "attachment; filename=../../CON.zip", "application/zip", b""), "coolapk_CON.zip");
        assert_eq!(build_download_file_name("https://example.com/", "", "application/octet-stream", b"unknown"), "coolapk_file.bin");
        assert_eq!(build_download_file_name("https://example.com/", "", "video/mp4", b""), "coolapk_file.mp4");
    }

    #[test]
    fn loaded_file_data_is_decoded_without_changing_binary_bytes() {
        let (mime, bytes) = decode_file_data_url("data:application/octet-stream;base64,AP/+AQ==").unwrap();
        assert_eq!(mime, "application/octet-stream");
        assert_eq!(bytes, [0, 255, 254, 1]);
        assert_eq!(decode_file_data_url("data:application/zip,%00%FF%FE%01").unwrap().1, bytes);
        assert_eq!(decode_file_data_url("data:,a+b%20c").unwrap(), ("text/plain", b"a+b c".to_vec()));
        assert!(decode_file_data_url("data:application/zip,%GG").is_err());
    }

    #[test]
    fn generated_image_file_name_is_safe_and_uses_payload_format() {
        assert_eq!(
            build_generated_image_file_name("coolapk-feed-42.png", "image/jpeg"),
            "coolapk-feed-42.jpg"
        );
        assert_eq!(
            build_generated_image_file_name("../unsafe/name.png", "image/png"),
            "name.png"
        );
    }

    #[test]
    fn json_export_path_avoids_overwrite() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-json-export-test-{unique}"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("history.json"), b"existing").unwrap();

        assert_eq!(
            next_available_file_path(&root, "history.json"),
            root.join("history_2.json")
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn concurrent_image_saves_do_not_overwrite_each_other() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-image-concurrent-{unique}"));
        std::fs::create_dir_all(&root).unwrap();

        let (first, second) = tokio::join!(
            save_image_bytes(&root, "same.png", b"first"),
            save_image_bytes(&root, "same.png", b"second")
        );
        let first = first.unwrap();
        let second = second.unwrap();
        assert_ne!(first, second);
        assert_eq!(std::fs::read(first).unwrap(), b"first");
        assert_eq!(std::fs::read(second).unwrap(), b"second");
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_custom_directory_that_is_not_absolute_on_current_platform() {
        #[cfg(target_os = "windows")]
        let incompatible = "/home/user/Downloads";
        #[cfg(not(target_os = "windows"))]
        let incompatible = r"D:\Downloads";

        assert!(validate_custom_dir(incompatible, "自定义目录").is_err());
        assert!(validate_custom_dir("relative/downloads", "自定义目录").is_err());
    }
}

#[cfg(test)]
mod download_tests {
    use super::{
        build_coolapk_download_url, constrain_windows_download_file_name,
        empty_download_verification, partial_download_path, sanitize_apk_file_name,
        validate_download_path_for_file_operation,
    };
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn download_file_name_keeps_supported_extension_and_removes_path_separators() {
        assert_eq!(sanitize_apk_file_name("酷安/测试.apk").unwrap(), "酷安_测试.apk");
        assert_eq!(sanitize_apk_file_name("demo").unwrap(), "demo.apk");
        assert!(sanitize_apk_file_name("..").is_err());
        #[cfg(windows)]
        assert_eq!(sanitize_apk_file_name("CON.apk").unwrap(), "_CON.apk");
    }

    #[test]
    fn download_partial_path_keeps_platform_path_separators() {
        let target = std::env::temp_dir().join("coolapk").join("demo.apk");
        assert_eq!(partial_download_path(&target).unwrap(), target.with_file_name("demo.apk.part"));
    }

    #[test]
    fn long_download_file_name_is_shortened_only_for_windows() {
        let root = std::env::temp_dir().join("coolapk-download-path");
        let file_name = format!("{}.apk", "a".repeat(400));
        let result = constrain_windows_download_file_name(&root, file_name.clone()).unwrap();
        #[cfg(windows)]
        assert!(root.join(&result).to_string_lossy().encode_utf16().count() <= 240);
        #[cfg(not(windows))]
        assert_eq!(result, file_name);
    }

    #[test]
    fn official_download_url_uses_the_v6_download_endpoint_and_required_fields() {
        let url = build_coolapk_download_url("com.demo.app", "943417", "275").unwrap();
        assert_eq!(url.scheme(), "https");
        assert_eq!(url.host_str(), Some("api.coolapk.com"));
        assert_eq!(url.path(), "/v6/apk/download");
        assert_eq!(url.query(), Some("pn=com.demo.app&aid=943417&vc=275&extra="));
    }

    #[test]
    fn app_detail_version_accepts_coolapk_apkversioncode_field() {
        let detail = json!({ "apkversioncode": 7245864 });
        assert_eq!(super::download_object_string(Some(&detail), &["versionCode", "versioncode", "version_code", "apkversioncode"]), Some("7245864".to_string()));
    }

    #[test]
    fn only_official_api_hosts_use_the_coolapk_post_download_protocol() {
        assert!(super::is_coolapk_download_host("api.coolapk.com"));
        assert!(super::is_coolapk_download_host("api-dev.coolapk.com"));
        assert!(!super::is_coolapk_download_host("download.coolapk.com"));
        assert!(!super::is_coolapk_download_host("cdn.coolapk.com"));
    }

    #[test]
    fn download_verification_only_rejects_an_explicit_empty_result() {
        assert!(empty_download_verification(&json!({ "data": "" })));
        assert!(!empty_download_verification(&json!({ "data": "verified" })));
        assert!(!empty_download_verification(&json!({ "data": { "ok": true } })));
    }

    #[test]
    fn download_file_operations_accept_apk_and_partial_paths() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("coolapk-download-path-test-{unique}"));
        std::fs::create_dir_all(&root).unwrap();
        let apk = root.join("demo.apk").to_string_lossy().to_string();
        let partial = root.join("demo.apk.part").to_string_lossy().to_string();
        let text = root.join("demo.txt").to_string_lossy().to_string();
        assert!(validate_download_path_for_file_operation(&apk).is_ok());
        assert!(validate_download_path_for_file_operation(&partial).is_ok());
        assert!(validate_download_path_for_file_operation(&text).is_err());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn update_download_candidates_follow_route_and_deduplicate_proxies() {
        let target = "https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe";

        let auto_default = super::build_update_download_candidates(target, Some("auto"), Some("gh-proxy.org"), None);
        assert_eq!(
            auto_default.iter().map(|c| c.url.as_str()).collect::<Vec<_>>(),
            vec![
                target,
                "https://gh-proxy.org/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://gh-proxy.com/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://wget.la/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://ghproxy.net/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
            ]
        );
        assert_eq!(auto_default[0].proxy_host, None);
        assert_eq!(auto_default[1].proxy_host.as_deref(), Some("gh-proxy.org"));

        let direct_only = super::build_update_download_candidates(target, Some("direct"), Some("wget.la"), None);
        assert_eq!(direct_only.len(), 1);
        assert_eq!(direct_only[0].url, target);
        assert_eq!(direct_only[0].proxy_host, None);

        let proxy_custom = super::build_update_download_candidates(
            target,
            Some("proxy"),
            Some("custom"),
            Some("https://mirror.example.com/gh"),
        );
        assert_eq!(
            proxy_custom.iter().map(|c| c.url.as_str()).collect::<Vec<_>>(),
            vec![
                "https://mirror.example.com/gh/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://gh-proxy.com/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://gh-proxy.org/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://wget.la/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                "https://ghproxy.net/https://github.com/coolapk-desktop/coolapk-desktop/releases/download/v1.51.3/coolapk-desktop_1.51.3_x64-setup.exe",
                target,
            ]
        );
        assert_eq!(proxy_custom[0].proxy_host.as_deref(), Some("mirror.example.com"));
        assert_eq!(proxy_custom.last().unwrap().proxy_host, None);

        // 自定义代理与内置代理重合时不重复尝试；非法自定义代理忽略并退回内置代理列表。
        let dup_custom = super::build_update_download_candidates(
            target,
            Some("auto"),
            Some("custom"),
            Some("https://wget.la/"),
        );
        assert_eq!(dup_custom.len(), 5);
        assert_eq!(dup_custom[1].proxy_host.as_deref(), Some("wget.la"));

        let invalid_custom = super::build_update_download_candidates(
            target,
            Some("auto"),
            Some("custom"),
            Some("http://insecure.example.com/"),
        );
        assert_eq!(invalid_custom.len(), 5);
        assert_eq!(invalid_custom[1].proxy_host.as_deref(), Some("gh-proxy.com"));
    }

    #[test]
    fn update_custom_proxy_and_content_validation_reject_unsafe_inputs() {
        assert_eq!(
            super::normalize_update_custom_proxy(Some(" https://proxy.example.com/prefix/ ")),
            Some(("https://proxy.example.com/prefix/".to_string(), "proxy.example.com".to_string()))
        );
        for bad in [
            "",
            "http://proxy.example.com/",
            "https://user:pass@proxy.example.com/",
            "https://proxy.example.com/?a=1",
            "https://proxy.example.com/#frag",
            "not-a-url",
        ] {
            assert_eq!(super::normalize_update_custom_proxy(Some(bad)), None, "bad={bad}");
        }

        assert!(super::is_suspicious_update_content_type(Some("text/html; charset=utf-8")));
        assert!(super::is_suspicious_update_content_type(Some("application/json")));
        assert!(!super::is_suspicious_update_content_type(Some("application/octet-stream")));
        assert!(!super::is_suspicious_update_content_type(None));

        assert!(super::is_valid_update_package_header("exe", b"MZ\x90\x00\x03\x00\x00\x00"));
        assert!(!super::is_valid_update_package_header("exe", b"<!DOCTYPE html>"));
        assert!(super::is_valid_update_package_header("apk", b"PK\x03\x04\x14\x00\x00\x00"));
        assert!(super::is_valid_update_package_header("deb", b"!<arch>\ndebian-binary"));
        assert!(super::is_valid_update_package_header("rpm", b"\xed\xab\xee\xdb\x03\x00\x00\x00"));
        assert!(super::is_valid_update_package_header("appimage", b"\x7fELF\x02\x01\x01\x00"));
        assert!(super::is_valid_update_package_header("dmg", b"\x00\x00\x00\x00koly"));
        assert!(!super::is_valid_update_package_header("dmg", b"  <html>403</html>"));
    }

    #[test]
    fn strip_thumbnail_suffix_and_mem_cache_lru_work() {
        assert_eq!(
            super::strip_coolapk_thumbnail_suffix("https://image.coolapk.com/feed/a.jpg.xs.jpg"),
            Some("https://image.coolapk.com/feed/a.jpg".to_string())
        );
        assert_eq!(
            super::strip_coolapk_thumbnail_suffix("https://image.coolapk.com/product_logo/a.png.t.jpg"),
            Some("https://image.coolapk.com/product_logo/a.png".to_string())
        );
        assert_eq!(
            super::strip_coolapk_thumbnail_suffix("https://avatar.coolapk.com/cover/a.jpg.s.jpg"),
            None
        );

        let mut cache = super::ImageMemCache::default();
        let data = std::sync::Arc::new(vec![1u8; 1024]);
        cache.insert("k1".into(), "image/jpeg".into(), data.clone());
        assert_eq!(cache.get("k1").map(|(m, b)| (m, b.len())), Some(("image/jpeg".into(), 1024)));
        cache.clear();
        assert!(cache.get("k1").is_none());
    }
}

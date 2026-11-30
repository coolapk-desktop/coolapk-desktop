use webview2_com::{GetCookiesCompletedHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2_2};
use windows::core::{HSTRING, Interface, PWSTR};

use super::commands::EQUIPMENT_SERVER_COOKIE_ATTR;

/// 把当前账号的 Cookie 写进装备窗口的原生存储。
///
/// 每个 Cookie 名只保留 `.coolapk.com` 域下的一条记录：酷安网页每次 GET 都会用
/// `domain=.coolapk.com` 轮换 SESSID/uid/token，若再留一份 `m.coolapk.com` host-only 副本，
/// 浏览器会把旧值排在 Cookie 头前面，服务端就会用过期会话校验 requestHash，
/// 保存或移除装备返回「服务器错误，请求不合法！」。
pub(crate) async fn write_equipment_cookies(
    window: &tauri::WebviewWindow,
    cookies: Vec<tauri::webview::Cookie<'static>>,
) -> Result<(), String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |view| unsafe {
            let start = (|| -> windows::core::Result<()> {
                let core = view
                    .controller()
                    .CoreWebView2()?
                    .cast::<ICoreWebView2_2>()?;
                let manager = core.CookieManager()?;
                let callback_manager = manager.clone();
                manager.GetCookies(
                    &HSTRING::from("https://m.coolapk.com/mp/do"),
                    &GetCookiesCompletedHandler::create(Box::new(move |status, existing| {
                        let result = (|| -> windows::core::Result<()> {
                            status?;
                            // 先清掉同名旧记录（含旧版本写下的 host-only 副本），保证名字唯一。
                            if let Some(existing) = existing {
                                let mut count = 0;
                                existing.Count(&mut count)?;
                                for index in 0..count {
                                    let old = existing.GetValueAtIndex(index)?;
                                    let mut name = PWSTR::null();
                                    old.Name(&mut name)?;
                                    let text = name.to_string();
                                    windows::Win32::System::Com::CoTaskMemFree(Some(name.0.cast()));
                                    let name = text?;
                                    if cookies.iter().any(|cookie| cookie.name() == name) {
                                        callback_manager.DeleteCookie(&old)?;
                                    }
                                }
                            }
                            for cookie in cookies {
                                let native = callback_manager.CreateCookie(
                                    &HSTRING::from(cookie.name()),
                                    &HSTRING::from(cookie.value()),
                                    &HSTRING::from(EQUIPMENT_SERVER_COOKIE_ATTR),
                                    &HSTRING::from("/"),
                                )?;
                                native.SetExpires(-1.0)?;
                                native.SetIsSecure(true)?;
                                native.SetIsHttpOnly(true)?;
                                callback_manager.AddOrUpdateCookie(&native)?;
                            }
                            Ok(())
                        })();
                        let _ = sender.send(
                            result.map_err(|_| "Windows 装备窗口原生登录态同步失败".to_string()),
                        );
                        Ok(())
                    })),
                )?;
                Ok(())
            })();
            if start.is_err() {
                log::warn!("equipment.native_cookie_write_start_failed");
            }
        })
        .map_err(|_| "无法访问 Windows 装备窗口".to_string())?;
    receiver
        .await
        .map_err(|_| "Windows 装备窗口登录态同步中断".to_string())?
}

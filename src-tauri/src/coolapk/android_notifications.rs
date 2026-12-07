use serde::Deserialize;
#[cfg(any(target_os = "android", test))]
use serde_json::{Value, json};

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundConfig {
    pub enabled: bool,
    pub uid: String,
    pub interval_minutes: u64,
    pub notify_replies: bool,
    pub notify_at: bool,
    pub notify_pm: bool,
    #[serde(default)]
    pub like_mute_until: i64,
    #[serde(default)]
    pub sound: bool,
}

#[cfg(any(target_os = "android", test))]
fn current_time_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(any(target_os = "android", test))]
const LIKE_MUTE_PERMANENT: i64 = -1;

#[cfg(any(target_os = "android", test))]
fn is_like_muted_at(config: &BackgroundConfig, now_ms: i64) -> bool {
    config.like_mute_until == LIKE_MUTE_PERMANENT
        || (config.like_mute_until > 0 && config.like_mute_until > now_ms)
}

#[cfg(any(target_os = "android", test))]
fn apply_like_mute(mut result: [u64; 7], like_muted: bool) -> [u64; 7] {
    if like_muted {
        result[6] = result[6].saturating_sub(result[3]);
        result[3] = 0;
    }
    result
}

#[cfg(any(target_os = "android", test))]
fn counts(response: &Value) -> [u64; 7] {
    let data = response.get("data").unwrap_or(response);
    let keys: [&[&str]; 7] = [
        &["commentme", "commentMe", "comment"], &["atme", "atMe"],
        &["atcommentme", "atCommentMe"], &["feedlike", "feedLike"],
        &["contacts_follow", "contactsFollow", "follow"], &["message", "messageCount"],
        &["badge_v18", "badge", "count", "total", "unreadCount"],
    ];
    let mut result = keys.map(|aliases| aliases.iter().find_map(|key| data.get(key).and_then(|value|
        value.as_u64().or_else(|| value.as_str()?.parse().ok()))).unwrap_or(0));
    // v18 普通通知包含回复和 @，总数按 APK 规则排除关注，不能重复累加旧分类。
    if let Some(notification) = data.get("notification_v18").and_then(|value| value.as_u64().or_else(|| value.as_str()?.parse().ok())) {
        result[0] = notification;
        result[1] = 0;
        result[2] = 0;
        result[6] = notification + result[3] + result[5];
    } else { result[6] = result[6].max(result[..6].iter().sum()); }
    result
}

#[cfg(any(target_os = "android", test))]
fn increased_at(previous: [u64; 7], current: [u64; 7], config: &BackgroundConfig, now_ms: i64) -> bool {
    let like_muted = is_like_muted_at(config, now_ms);
    let previous = apply_like_mute(previous, like_muted);
    let current = apply_like_mute(current, like_muted);
    let enabled = [config.notify_replies || config.notify_at, config.notify_at, config.notify_at, !like_muted, true, config.notify_pm];
    (0..6).any(|index| enabled[index] && current[index] > previous[index])
        || (current[..6].iter().all(|count| *count == 0) && current[6] > previous[6]
            && (config.notify_replies || config.notify_at || config.notify_pm))
}

#[cfg(test)]
fn increased(previous: [u64; 7], current: [u64; 7], config: &BackgroundConfig) -> bool {
    increased_at(previous, current, config, current_time_ms())
}

#[cfg(any(target_os = "android", test))]
fn self_sent(item: &Value, uid: &str) -> bool {
    !uid.is_empty() && sender_uid(item) == uid
}

#[cfg(any(target_os = "android", test))]
fn item_id(item: &Value, fields: &[&str]) -> String {
    fields.iter().filter_map(|key| item.get(*key)).find_map(|value| {
        value.as_str().map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned)
            .or_else(|| value.as_u64().map(|value| value.to_string()))
    }).unwrap_or_default()
}

#[cfg(any(target_os = "android", test))]
fn sender_uid(item: &Value) -> String {
    item_id(item, &["fromuid", "fromUid", "senderUid", "sender_uid", "messageFromUid",
        "message_from_uid", "lastMessageFromUid", "last_message_from_uid"])
}

#[cfg(any(target_os = "android", test))]
fn positive_id(value: &str) -> bool {
    value.as_bytes().first().is_some_and(|first| (b'1'..=b'9').contains(first))
        && value.bytes().all(|byte| byte.is_ascii_digit())
}

#[cfg(any(target_os = "android", test))]
fn unread_message_count(item: &Value) -> u64 {
    ["unreadNum", "unread_num", "unreadCount", "unread_count"].iter()
        .filter_map(|key| item.get(key).and_then(|value| value.as_u64().or_else(|| value.as_str()?.parse().ok())))
        .max().filter(|count| *count > 0).unwrap_or_else(|| {
            u64::from(["isnew", "isNew"].iter().any(|key| item.get(key).is_some_and(|value|
                value.as_u64().or_else(|| value.as_str()?.parse().ok()).is_some_and(|count| count > 0))))
        })
}

#[cfg(any(target_os = "android", test))]
fn inline_reply_target(item: &Value, category: &str, uid: &str) -> Option<Value> {
    let (kind, id) = match category {
        "message" => {
            let sender = sender_uid(item);
            let partner = item_id(item, &["messageUid"]);
            if sender == uid || (!partner.is_empty() && sender != partner) || unread_message_count(item) != 1 {
                return None;
            }
            ("message", sender)
        }
        "notification" | "comment" | "atComment" => {
            let note_type = item_id(item, &["note_type", "noteType"]);
            if item_id(item, &["target_type", "targetType"]) != "feed_reply"
                || !matches!(note_type.as_str(), "" | "feed_reply" | "feed_reply_reply")
                || item_id(item, &["fromuid", "from_uid"]) == uid
                || item_id(item, &["isnew", "isNew"]) == "0"
                || item_id(item, &["unread_count", "unreadCount"]).parse::<u64>().is_ok_and(|count| count > 1) {
                return None;
            }
            ("comment", item_id(item, &["target_id", "targetId"]))
        }
        _ => return None,
    };
    (positive_id(uid) && positive_id(&id)).then(|| json!({"kind": kind, "accountUid": uid, "id": id}))
}

#[cfg(any(target_os = "android", test))]
fn self_message_count(response: &Value, uid: &str) -> u64 {
    let items = response.get("data").unwrap_or(response).as_array();
    items.into_iter().flatten().filter(|item| self_sent(item, uid)).map(unread_message_count).sum()
}

#[cfg(target_os = "android")]
static INLINE_REPLY_CLIENT: std::sync::OnceLock<std::sync::Arc<super::client::CoolapkClient>> = std::sync::OnceLock::new();

#[cfg(target_os = "android")]
pub(crate) fn initialize_inline_replies(client: std::sync::Arc<super::client::CoolapkClient>) {
    let _ = INLINE_REPLY_CLIENT.set(client);
}

#[cfg(target_os = "android")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_com_coolapk_desktop_CoolNotificationReplyReceiver_sendNative(
    mut env: jni::JNIEnv<'_>,
    _receiver: jni::objects::JObject<'_>,
    kind: jni::objects::JString<'_>,
    account_uid: jni::objects::JString<'_>,
    target_id: jni::objects::JString<'_>,
    message: jni::objects::JString<'_>,
) -> jni::sys::jint {
    let mut read = |input| env.get_string(input).ok().map(|value| value.to_string_lossy().into_owned());
    let (Some(kind), Some(account_uid), Some(target_id), Some(message)) =
        (read(&kind), read(&account_uid), read(&target_id), read(&message)) else { return 1; };
    let Some(client) = INLINE_REPLY_CLIENT.get() else { return 1; };
    let message = message.trim();
    if !positive_id(&account_uid) || !positive_id(&target_id) || message.is_empty() || message.encode_utf16().count() > 1000 {
        return 1;
    }
    tauri::async_runtime::block_on(async {
        let result = tokio::time::timeout(std::time::Duration::from_secs(7), async {
            match kind.as_str() {
                "message" if target_id != account_uid =>
                    client.send_private_message_for_account(&target_id, message, Some(&account_uid)).await,
                "comment" => client.reply_feed_for_account("", message, Some(&target_id), None, None, Some(&account_uid)).await,
                _ => Err("无效的通知回复目标".into()),
            }
        }).await;
        match result {
            Ok(Ok(_)) => 0,
            Ok(Err(_)) => 1,
            Err(_) => 2,
        }
    })
}

#[tauri::command]
pub async fn configure_android_background_notifications(app: tauri::AppHandle, config: BackgroundConfig) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        use std::time::Duration;
        use tauri::{Emitter, Manager};
        use super::commands::{AppState, call_android_update_method};
        static GENERATION: AtomicU64 = AtomicU64::new(0);
        let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
        let enabled = config.enabled && !config.uid.trim().is_empty();
        let result = call_android_update_method(&app, "setBackgroundNotifications", enabled.to_string()).await?;
        if result.starts_with("error:") { return Err(result.trim_start_matches("error:").to_string()); }
        if !enabled { return Ok(()); }
        tauri::async_runtime::spawn(async move {
            let mut previous = None;
            let delay = Duration::from_secs(config.interval_minutes.clamp(1, 30) * 60);
            loop {
                if GENERATION.load(Ordering::SeqCst) != generation { break; }
                let mut state = call_android_update_method(&app, "backgroundNotificationState", String::new()).await;
                if previous.is_none() && matches!(state.as_deref(), Ok("stopped")) {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    state = call_android_update_method(&app, "backgroundNotificationState", String::new()).await;
                }
                if let Ok(error) = &state {
                    if let Some(message) = error.strip_prefix("error:") {
                        let _ = app.emit("android-background-notification-error", message);
                        break;
                    }
                }
                if state.is_err() || matches!(state.as_deref(), Ok("stopped")) { break; }
                if let Ok(response) = app.state::<AppState>().client.get_notification_count().await {
                    let now_ms = current_time_ms();
                    let like_muted = is_like_muted_at(&config, now_ms);
                    let mut current = apply_like_mute(counts(&response), like_muted);
                    if current[5] > 0 {
                        if let Ok(messages) = app.state::<AppState>().client.list_messages(1, "", "").await {
                            let own = self_message_count(&messages, &config.uid).min(current[5]);
                            current[5] -= own;
                            current[6] = current[6].saturating_sub(own);
                        }
                    }
                    if GENERATION.load(Ordering::SeqCst) != generation { break; }
                    if matches!(state.as_deref(), Ok("background")) {
                        if let Some(last) = previous.filter(|last| increased_at(*last, current, &config, now_ms)) {
                            let total = current[6];
                            let enabled = [config.notify_replies || config.notify_at, config.notify_at, config.notify_at, !like_muted, true, config.notify_pm];
                            let categories = ["notification", "atMe", "atComment", "like", "follow", "message"];
                            let increased_category = (0..6).find(|index| enabled[*index] && current[*index] > last[*index]);
                            let index = increased_category.unwrap_or(0);
                            let mut payload = serde_json::json!({ "title": "酷安新通知",
                                "body": format!("你有 {total} 条未读通知，点击查看详情。"),
                                "category": categories[index], "sound": config.sound,
                                "route": if index == 5 { "/messages" } else { "/notifications" } });
                            let app_state = app.state::<AppState>();
                            let client = &app_state.client;
                            let details = if increased_category.is_none() { Err("仅总数增加，保留汇总通知".to_string()) }
                                else if index == 5 { client.list_messages(1, "", "").await }
                                else { client.get_notifications(["list", "atMeList", "atCommentMeList", "feedLikeList", "contactsFollowList"][index], 1, "", "", "").await };
                            if GENERATION.load(Ordering::SeqCst) != generation { break; }
                            if let Ok(details) = details {
                                if let Some(items) = details.get("data").unwrap_or(&details).as_array() {
                                    let item = if index == 5 {
                                        items.iter().find(|item| !self_sent(item, &config.uid) && unread_message_count(item) > 0)
                                            .or_else(|| items.iter().find(|item| !self_sent(item, &config.uid)))
                                    } else { items.first() };
                                    if let Some(item) = item {
                                        let string = |keys: &[&str]| -> String { keys.iter().find_map(|key| item.get(*key).and_then(Value::as_str)).unwrap_or("").to_string() };
                                        let title = string(if index == 3 { &["likeUsername"] } else { &["fromusername", "username", "title"] });
                                        let body = string(&["note", "message", "lastMessage"]);
                                        if !title.is_empty() { payload["title"] = serde_json::json!(title); }
                                        if !body.is_empty() { payload["body"] = serde_json::json!(body); }
                                        payload["avatar"] = serde_json::json!(string(if index == 3 { &["likeAvatar"] } else { &["fromUserAvatar", "userAvatar"] }));
                                        // 只有一条新增通知且能确认所属实体时，才绑定发送操作。
                                        let target = (current[6].saturating_sub(last[6]) == 1
                                            && current[index].saturating_sub(last[index]) == 1
                                            && (0..6).filter(|i| current[*i] > last[*i]).count() == 1)
                                            .then(|| inline_reply_target(item, categories[index], &config.uid)).flatten();
                                        if index == 5 {
                                            let uid = item_id(item, &["messageUid", "fromuid", "fromUid"]);
                                            if positive_id(&uid) { payload["route"] = json!(format!("/messages?uid={uid}")); }
                                        } else {
                                            let feed = item_id(item, &["feedId", "feed_id", "fid"]);
                                            if positive_id(&feed) {
                                                let route = target.as_ref().and_then(|target| target["id"].as_str())
                                                    .map_or_else(|| format!("/feed/{feed}"), |id| format!("/feed/{feed}?replyId={id}"));
                                                payload["route"] = json!(route);
                                            }
                                        }
                                        if let Some(target) = target { payload["replyTarget"] = target; }
                                    }
                                }
                            }
                            match call_android_update_method(&app, "showCoolNotification", payload.to_string()).await {
                                Ok(result) if result.starts_with("error:") => { let _ = app.emit("android-background-notification-error", result.trim_start_matches("error:")); }
                                Err(error) => { let _ = app.emit("android-background-notification-error", error); }
                                _ => {}
                            }
                        }
                        let _ = app.emit("android-background-notification-count", &response);
                    }
                    previous = Some(current);
                }
                tokio::time::sleep(delay).await;
            }
        });
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    { let _ = (app, config.enabled, config.uid, config.interval_minutes, config.notify_replies, config.notify_at, config.notify_pm, config.like_mute_until, config.sound); Ok(()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn filters_disabled_categories_and_handles_total_only_responses() {
        let config = BackgroundConfig { enabled: true, uid: "1".into(), interval_minutes: 1, notify_replies: false, notify_at: true, notify_pm: false, like_mute_until: 0, sound: false };
        let empty = counts(&json!({"data": {"badge_v18": 0}}));
        assert!(!increased(empty, counts(&json!({"data": {"message": 1, "badge_v18": 1}})), &config));
        assert!(increased(empty, counts(&json!({"data": {"atme": "1", "badge_v18": 1}})), &config));
        assert!(increased(empty, counts(&json!({"data": {"badge_v18": 1}})), &config));
        assert!(!increased(counts(&json!({"badge": 2})), counts(&json!({"badge": 2})), &config));
    }
    #[test]
    fn suppresses_like_notifications_while_muted_and_resumes_after_expiry() {
        let empty = counts(&json!({"data": {"notification_v18": 0, "feedlike": 0, "badge_v18": 0}}));
        let liked = counts(&json!({"data": {"notification_v18": 0, "feedlike": 2, "badge_v18": 2}}));
        let timed_config = BackgroundConfig { enabled: true, uid: "1".into(), interval_minutes: 1, notify_replies: true, notify_at: true, notify_pm: true, like_mute_until: 2000, sound: false };
        assert!(!increased_at(empty, liked, &timed_config, 1500));
        assert!(increased_at(empty, liked, &timed_config, 2500));

        let permanent_config = BackgroundConfig { like_mute_until: LIKE_MUTE_PERMANENT, ..timed_config.clone() };
        assert!(!increased_at(empty, liked, &permanent_config, 0));
        assert!(!increased_at(empty, liked, &permanent_config, i64::MAX - 1));

        let invalid_config = BackgroundConfig { like_mute_until: -100, ..timed_config };
        assert!(increased_at(empty, liked, &invalid_config, 1500));
    }
    #[test]
    fn official_v18_total_does_not_double_count_reply_at_or_follow() {
        assert_eq!(counts(&json!({"data": {"notification_v18": 2, "commentme": 2, "atme": 1, "feedlike": 3, "contacts_follow": 4, "message": 1, "badge_v18": 99}})), [2, 0, 0, 3, 4, 1, 6]);
    }
    #[test]
    fn excludes_only_explicitly_self_sent_unread_messages() {
        assert!(self_sent(&json!({"fromuid": "123", "unreadNum": 0}), "123"));
        assert_eq!(self_message_count(&json!({"data": [
            {"fromuid": "123", "unreadNum": 2},
            {"fromuid": 456, "unreadNum": 3},
            {"unreadNum": 4}
        ]}), "123"), 2);
    }

    #[test]
    fn quick_reply_targets_only_a_confirmed_incoming_message_or_comment() {
        let message = json!({"fromuid": 2, "messageUid": "2", "unreadNum": "1"});
        assert_eq!(inline_reply_target(&message, "message", "1"), Some(json!({"kind": "message", "id": "2", "accountUid": "1"})));
        assert!(inline_reply_target(&message, "message", "2").is_none());
        assert!(inline_reply_target(&json!({"messageUid": "2", "unreadNum": 1}), "message", "1").is_none());
        assert!(inline_reply_target(&json!({"fromuid": "2", "messageUid": "3", "unreadNum": 1}), "message", "1").is_none());
        assert!(inline_reply_target(&json!({"fromuid": "2", "unreadNum": 2}), "message", "1").is_none());
        let comment = json!({"id": 90, "target_type": "feed_reply", "target_id": 42, "fid": 48});
        assert_eq!(inline_reply_target(&comment, "notification", "1"), Some(json!({"kind": "comment", "id": "42", "accountUid": "1"})));
        assert!(inline_reply_target(&comment, "like", "1").is_none());
        assert!(inline_reply_target(&json!({"note_type": "reply_like", "target_type": "feed_reply", "target_id": 42}), "notification", "1").is_none());
        assert!(inline_reply_target(&json!({"note_type": "feed_reply", "target_type": "feed_reply", "target_id": 42, "isnew": 0}), "notification", "1").is_none());
        assert!(inline_reply_target(&json!({"target_type": "feed", "target_id": 42}), "notification", "1").is_none());
    }
}

//! 仅在桌面端直连且公开配图迟迟收不到响应头时，允许一次额外的 HTTPS 请求。
use super::client::{CoolapkClient, base_http_client_builder};
use super::http_session::Policy;
use super::network_proxy;
use reqwest::{Response, Url};
use std::{
    future::Future,
    net::Ipv4Addr,
    sync::{LazyLock, Mutex, MutexGuard},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::Semaphore;

const HOST: &str = "image.coolapk.com";
const DELAY: Duration = Duration::from_millis(1500);
static SLOTS: Semaphore = Semaphore::const_new(2);

// 只保留本次进程的汇总数据。并发请求更新和读取快照时使用同一把锁，不跨 await。
#[derive(Clone, Copy, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImageFallbackStats {
    primary_success: u64,
    backup_started: u64,
    backup_active: u64,
    backup_won: u64,
    backup_failed: u64,
    backup_cancelled: u64,
    winning_total_ms: u64,
    last_win_at_ms: Option<u64>,
}

type Counters = Mutex<ImageFallbackStats>;
static STATS: LazyLock<Counters> = LazyLock::new(Counters::default);

fn lock(stats: &Counters) -> MutexGuard<'_, ImageFallbackStats> {
    stats.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
pub(crate) fn get_image_fallback_stats() -> ImageFallbackStats {
    *lock(&STATS)
}

// select! 可能在备用请求完成前丢弃 future。只有真正开始轮询才计数，取消不算失败。
struct BackupAttempt<'a> {
    stats: &'a Counters,
    started: Instant,
    outcome: Option<bool>,
}

impl<'a> BackupAttempt<'a> {
    fn start(stats: &'a Counters) -> Self {
        let mut snapshot = lock(stats);
        snapshot.backup_started += 1;
        snapshot.backup_active += 1;
        Self {
            stats,
            started: Instant::now(),
            outcome: None,
        }
    }
}

impl Drop for BackupAttempt<'_> {
    fn drop(&mut self) {
        let mut stats = lock(self.stats);
        stats.backup_active -= 1;
        match self.outcome {
            None => stats.backup_cancelled += 1,
            Some(false) => stats.backup_failed += 1,
            Some(true) => {
                stats.backup_won += 1;
                stats.winning_total_ms += self.started.elapsed().as_millis() as u64;
                stats.last_win_at_ms = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .ok()
                    .map(|d| d.as_millis() as u64);
            }
        }
    }
}

fn candidate(raw: &str, ip: &str) -> Option<(Url, Ipv4Addr)> {
    let ip: Ipv4Addr = ip.trim().parse().ok()?;
    // 设置也可能从文件导入。拒绝非公网地址、特殊用途网段和自定义端口。
    if ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_documentation()
        || matches!(
            ip.octets(),
            [0 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [192, 0, 0, _]
                | [192, 88, 99, _]
                | [198, 18..=19, ..]
        )
    {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    if url.scheme() != "https"
        || url.host_str() != Some(HOST)
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.path().starts_with("/feed/")
    {
        return None;
    }
    let (_, extension) = url.path().rsplit_once('.')?;
    matches!(
        extension.to_ascii_lowercase().as_str(),
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif"
    )
    .then_some((url, ip))
}

pub(super) async fn load(
    client: &CoolapkClient,
    raw: &str,
    ip: Option<&str>,
) -> Result<String, String> {
    let Some((url, ip)) = ip
        .and_then(|ip| candidate(raw, ip))
        .filter(|_| network_proxy::is_direct())
    else {
        return client.get_image_data_url(raw).await;
    };
    let request = client.resource_request(raw, true, Policy::Follow)?;
    let primary = async {
        request
            .send()
            .await
            .map_err(|e| format!("failed to fetch image: {e}"))
    };
    race(&url, primary, backup(&url, ip), DELAY, &SLOTS, &STATS).await
}

fn backup_request(url: &Url, ip: Ipv4Addr) -> Option<reqwest::RequestBuilder> {
    // 等待期间用户可能已启用代理。仅覆盖本次请求的域名解析，保留主机名和 TLS 校验。
    if !network_proxy::is_direct() {
        return None;
    }
    let client = base_http_client_builder()
        .no_proxy()
        .resolve(HOST, (ip, 443).into())
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?;
    // 单独构造请求，不复制主请求的 Cookie 或账号信息。
    Some(
        CoolapkClient::cdn_request(&client, url.clone(), "https://www.coolapk.com/")
            .timeout(Duration::from_secs(12) - DELAY),
    )
}

async fn backup(url: &Url, ip: Ipv4Addr) -> Option<String> {
    let response = backup_request(url, ip)?.send().await.ok()?;
    if response.status() != reqwest::StatusCode::OK
        || !response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)?
            .to_str()
            .ok()?
            .starts_with("image/")
    {
        return None;
    }
    let data = CoolapkClient::read_image_response(url, response)
        .await
        .ok()?;
    (!data.ends_with(',')).then_some(data)
}

async fn race(
    url: &Url,
    headers: impl Future<Output = Result<Response, String>>,
    backup: impl Future<Output = Option<String>>,
    delay: Duration,
    slots: &Semaphore,
    stats: &Counters,
) -> Result<String, String> {
    tokio::pin!(headers);
    let read_primary = async |response: Response| {
        CoolapkClient::read_image_response(url, response)
            .await
            .inspect(|_| lock(stats).primary_success += 1)
    };
    // 只计算等待响应头的时间，已开始传输的大图不会因下载时间长而重复下载。
    if let Ok(response) = tokio::time::timeout(delay, &mut headers).await {
        return read_primary(response?).await;
    }
    let primary = async { read_primary(headers.await?).await };
    let Ok(permit) = slots.try_acquire() else {
        return primary.await;
    };
    let limited = async move {
        let _permit = permit;
        let mut attempt = BackupAttempt::start(stats);
        let data = backup.await;
        attempt.outcome = Some(data.is_some());
        data
    };
    // 不创建后台任务。备用请求失败时保留原请求，任一方成功或外层取消时释放另一方。
    tokio::select! {
        biased;
        result = primary => result,
        Some(data) = limited => Ok(data),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::{pending, ready};

    const IMAGE: &str = "https://image.coolapk.com/feed/photo.jpeg.m.jpg";

    fn response(status: u16, content_type: &str) -> Result<Response, String> {
        Ok(axum::http::Response::builder()
            .status(status)
            .header("content-type", content_type)
            .body("abc")
            .unwrap()
            .into())
    }

    #[test]
    fn only_public_feed_images_and_public_ipv4() {
        assert!(candidate(IMAGE, "1.2.3.4").is_some());
        for bad in [
            "",
            "cdn.example",
            "127.0.0.1",
            "0.0.0.0",
            "169.254.169.254",
            "10.0.0.1",
            "192.168.1.1",
            "172.16.0.1",
            "100.64.1.1",
            "192.0.2.1",
            "198.18.0.1",
            "224.0.0.1",
            "::1",
            "1.2.3.4:443",
        ] {
            assert!(candidate(IMAGE, bad).is_none(), "{bad}");
        }
        for url in [
            "http://image.coolapk.com/feed/a.jpg",
            "https://image.coolapk.com.example/feed/a.jpg",
            "https://image.coolapk.com:8443/feed/a.jpg",
            "https://user@image.coolapk.com/feed/a.jpg",
            "https://api.coolapk.com/v6/message/showImage",
            "https://image.coolapk.com/message/a.jpg",
            "https://image.coolapk.com/feed/file.zip",
            "https://image.coolapk.com/feed/a.jpg?key=value",
            "https://image.coolapk.com/feed/a.jpg#fragment",
        ] {
            assert!(candidate(url, "1.2.3.4").is_none(), "{url}");
        }
    }

    #[tokio::test]
    async fn backup_keeps_the_original_https_url_without_credentials() {
        let (url, ip) = candidate(IMAGE, "1.2.3.4").unwrap();
        let request = backup_request(&url, ip).unwrap().build().unwrap();
        assert_eq!(request.url().as_str(), IMAGE);
        for name in ["cookie", "authorization", "x-app-token"] {
            assert!(!request.headers().contains_key(name));
        }
    }

    #[tokio::test]
    async fn prompt_headers_never_start_backup() {
        let url = Url::parse(IMAGE).unwrap();
        let stats = Counters::default();
        for status in [200, 403, 429] {
            let data = race(
                &url,
                ready(response(status, "image/jpeg")),
                async { panic!("unexpected backup") },
                DELAY,
                &Semaphore::new(1),
                &stats,
            )
            .await;
            if status == 200 {
                assert_eq!(data.unwrap(), "data:image/jpeg;base64,YWJj");
            } else {
                assert!(data.unwrap_err().contains(&status.to_string()));
            }
        }
        assert_eq!(lock(&stats).primary_success, 1);
        assert_eq!(lock(&stats).backup_started, 0);
    }

    #[tokio::test]
    async fn slow_headers_allow_a_backup_and_release_the_slot() {
        let url = Url::parse(IMAGE).unwrap();
        let stats = Counters::default();
        let slots = Semaphore::new(1);
        let result = tokio::time::timeout(
            Duration::from_secs(2),
            race(
                &url,
                pending(),
                ready(Some("backup".into())),
                Duration::ZERO,
                &slots,
                &stats,
            ),
        )
        .await
        .unwrap();
        assert_eq!(result.unwrap(), "backup");
        assert_eq!(slots.available_permits(), 1);
        let snapshot = *lock(&stats);
        assert_eq!(snapshot.backup_started, 1);
        assert_eq!(snapshot.backup_won, 1);
        assert!(snapshot.last_win_at_ms.is_some());
        assert_eq!(snapshot.backup_active + snapshot.primary_success, 0);
    }

    #[tokio::test]
    async fn cancelled_backup_is_not_a_failure() {
        let url = Url::parse(IMAGE).unwrap();
        let stats = Counters::default();
        let slots = Semaphore::new(1);
        let (tx, rx) = tokio::sync::oneshot::channel();
        let primary = async {
            rx.await.unwrap();
            response(200, "image/jpeg")
        };
        let backup = async {
            assert_eq!(lock(&stats).backup_active, 1);
            tx.send(()).unwrap();
            pending().await
        };
        tokio::time::timeout(
            Duration::from_secs(2),
            race(&url, primary, backup, Duration::ZERO, &slots, &stats),
        )
        .await
        .unwrap()
        .unwrap();
        let snapshot = *lock(&stats);
        assert_eq!(snapshot.primary_success, 1);
        assert_eq!(snapshot.backup_cancelled, 1);
        assert_eq!(
            snapshot.backup_active + snapshot.backup_failed + snapshot.backup_won,
            0
        );
        assert_eq!(snapshot.last_win_at_ms, None);
    }

    #[tokio::test]
    async fn failed_or_busy_backup_keeps_the_original_request() {
        let url = Url::parse(IMAGE).unwrap();
        for capacity in [0, 1] {
            let stats = Counters::default();
            let slots = Semaphore::new(capacity);
            let called = std::cell::Cell::new(false);
            let primary = async {
                tokio::time::sleep(Duration::from_millis(40)).await;
                response(200, "image/png")
            };
            let result = race(
                &url,
                primary,
                async {
                    called.set(true);
                    None
                },
                Duration::ZERO,
                &slots,
                &stats,
            )
            .await;
            assert_eq!(result.unwrap(), "data:image/png;base64,YWJj");
            assert_eq!(called.get(), capacity == 1);
            assert_eq!(slots.available_permits(), capacity);
            let snapshot = *lock(&stats);
            assert_eq!(snapshot.primary_success, 1);
            assert_eq!(snapshot.backup_started, capacity as u64);
            assert_eq!(snapshot.backup_failed, capacity as u64);
            assert_eq!(snapshot.backup_active + snapshot.backup_cancelled, 0);
        }
    }

    // 手动联网测试。只使用公开配图，未指定测试数据时不发起任何请求。
    #[tokio::test]
    #[ignore = "需要提供 COOLAPK_TEST_CDN_IP 和 COOLAPK_TEST_IMAGE_URL"]
    async fn public_image_is_identical_when_primary_stalls() {
        let raw = std::env::var("COOLAPK_TEST_IMAGE_URL").expect("请指定公开配图 URL");
        let ip = std::env::var("COOLAPK_TEST_CDN_IP").expect("请指定备用节点 IP");
        let (url, addr) = candidate(&raw, &ip).expect("请检查配图 URL 和备用节点 IP");
        let client = CoolapkClient::new();
        let original = load(&client, &raw, None).await.unwrap();
        let enabled = load(&client, &raw, Some(&ip)).await.unwrap();
        assert!(original == enabled);
        let before = get_image_fallback_stats();
        let started = std::time::Instant::now();
        let result = tokio::time::timeout(
            Duration::from_secs(14),
            race(&url, pending(), backup(&url, addr), DELAY, &SLOTS, &STATS),
        )
        .await
        .expect("备用节点未返回可用图片")
        .unwrap();
        println!("主请求无响应时的总耗时 {:?}", started.elapsed());
        assert!(original == result);
        let after = get_image_fallback_stats();
        assert_eq!(after.backup_started, before.backup_started + 1);
        assert_eq!(after.backup_won, before.backup_won + 1);
        assert_eq!(after.backup_active, 0);
        assert!(after.last_win_at_ms.is_some());
        println!(
            "备用请求耗时 {} ms",
            after.winning_total_ms - before.winning_total_ms
        );
    }
}

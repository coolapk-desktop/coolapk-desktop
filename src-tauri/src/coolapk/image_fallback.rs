//! 仅在桌面端直连且公开配图迟迟收不到响应头时，允许一次额外的 HTTPS 请求。
use super::client::{CoolapkClient, base_http_client_builder};
use super::http_session::Policy;
use super::network_proxy;
use reqwest::{Response, Url};
use std::{future::Future, net::Ipv4Addr, time::Duration};
use tokio::sync::Semaphore;

const HOST: &str = "image.coolapk.com";
const DELAY: Duration = Duration::from_millis(1500);
static SLOTS: Semaphore = Semaphore::const_new(2);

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
    race(&url, primary, backup(&url, ip), DELAY, &SLOTS).await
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
) -> Result<String, String> {
    tokio::pin!(headers);
    // 只计算等待响应头的时间，已开始传输的大图不会因下载时间长而重复下载。
    if let Ok(response) = tokio::time::timeout(delay, &mut headers).await {
        return CoolapkClient::read_image_response(url, response?).await;
    }
    let primary = async { CoolapkClient::read_image_response(url, headers.await?).await };
    let Ok(permit) = slots.try_acquire() else {
        return primary.await;
    };
    let limited = async move {
        let _permit = permit;
        backup.await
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
        for status in [200, 403, 429] {
            let data = race(
                &url,
                ready(response(status, "image/jpeg")),
                async { panic!("unexpected backup") },
                DELAY,
                &Semaphore::new(1),
            )
            .await;
            if status == 200 {
                assert_eq!(data.unwrap(), "data:image/jpeg;base64,YWJj");
            } else {
                assert!(data.unwrap_err().contains(&status.to_string()));
            }
        }
    }

    #[tokio::test]
    async fn slow_headers_allow_a_backup_and_release_the_slot() {
        let url = Url::parse(IMAGE).unwrap();
        let slots = Semaphore::new(1);
        let result = tokio::time::timeout(
            Duration::from_secs(2),
            race(
                &url,
                pending(),
                ready(Some("backup".into())),
                Duration::ZERO,
                &slots,
            ),
        )
        .await
        .unwrap();
        assert_eq!(result.unwrap(), "backup");
        assert_eq!(slots.available_permits(), 1);
    }

    #[tokio::test]
    async fn failed_or_busy_backup_keeps_the_original_request() {
        let url = Url::parse(IMAGE).unwrap();
        for capacity in [0, 1] {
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
            )
            .await;
            assert_eq!(result.unwrap(), "data:image/png;base64,YWJj");
            assert_eq!(called.get(), capacity == 1);
            assert_eq!(slots.available_permits(), capacity);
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
        let started = std::time::Instant::now();
        let result = tokio::time::timeout(
            Duration::from_secs(14),
            race(&url, pending(), backup(&url, addr), DELAY, &SLOTS),
        )
        .await
        .expect("备用节点未返回可用图片")
        .unwrap();
        println!("主请求无响应时的总耗时 {:?}", started.elapsed());
        assert!(original == result);
    }
}

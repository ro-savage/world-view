// Trusted operator configuration only. Never fetch a hostname or URL supplied
// by a visitor or by the dashboard site editor.
use super::*;
use anyhow::{Context, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};

#[derive(Deserialize)]
struct Catalogue {
    host: String,
    #[serde(default)]
    titles: HashMap<String, String>,
    #[serde(default)]
    feeds: Vec<Feed>,
}
#[derive(Deserialize)]
struct Feed {
    path: String,
    items: String,
    prefix: String,
}
fn collect(feed: &Feed, body: &Value, titles: &mut HashMap<String, String>) -> anyhow::Result<u64> {
    for item in body[&feed.items].as_array().context("missing items")? {
        if let (Some(id), Some(title)) = (item["id"].as_u64(), item["title"].as_str()) {
            let name = title.split_whitespace().collect::<Vec<_>>().join(" ");
            if id > 0
                && !name.is_empty()
                && name.len() <= 512
                && !name.chars().any(char::is_control)
            {
                titles.insert(format!("{}{id}", feed.prefix), name);
            }
        }
    }
    let pages = body["meta"]["total_pages"].as_u64().unwrap_or(1);
    ensure!(pages <= 50 && titles.len() <= 5000);
    Ok(pages)
}
async fn refresh(a: &App, site: &str, c: &Catalogue) -> anyhow::Result<()> {
    let (policy, _) = policy(a, site)
        .await
        .map_err(|_| anyhow::anyhow!("unknown site"))?;
    ensure!(c.host == policy.host);
    let mut titles = c.titles.clone();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    for feed in &c.feeds {
        let base = reqwest::Url::parse(&format!("https://{}{}", c.host, feed.path))?;
        ensure!(base.host_str() == Some(c.host.as_str()) && feed.path.starts_with('/'));
        for i in 1..=50 {
            let mut url = base.clone();
            url.query_pairs_mut()
                .append_pair("page", &i.to_string())
                .append_pair("per_page", "100");
            let mut response = client.get(url).send().await?.error_for_status()?;
            let mut bytes = vec![];
            while let Some(chunk) = response.chunk().await? {
                ensure!(bytes.len() + chunk.len() <= 8_000_000);
                bytes.extend_from_slice(&chunk);
            }
            if i >= collect(feed, &serde_json::from_slice(&bytes)?, &mut titles)? {
                break;
            }
        }
    }
    titles.retain(|path, _| {
        !policy.denied(path)
            && (policy.routes.contains_key(path)
                || policy.pages.contains(path)
                || policy
                    .numeric_pages
                    .iter()
                    .any(|r| policy.approved_page(r, path)))
    });
    sqlx::query("insert into reporting.titles(site,host,labels) values($1,$2,$3) on conflict(site) do update set host=excluded.host,labels=excluded.labels,updated=now()")
 .bind(site).bind(&c.host).bind(json!(titles)).execute(&a.db).await?;
    Ok(())
}
pub async fn worker(a: App) {
    let Ok(encoded) = env::var("WV_TITLE_FEEDS") else {
        return;
    };
    let Some(feeds) = STANDARD
        .decode(encoded)
        .ok()
        .and_then(|b| serde_json::from_slice::<HashMap<String, Catalogue>>(&b).ok())
    else {
        eprintln!("Invalid page title configuration");
        return;
    };
    loop {
        for (site, c) in &feeds {
            if refresh(&a, site, c).await.is_err() {
                eprintln!("Page title refresh failed for {site}");
            }
        }
        tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn title_feed_only_maps_public_names_to_numeric_paths() {
        let mut labels = HashMap::new();
        let source = Feed {
            path: "/api".into(),
            items: "items".into(),
            prefix: "/news/".into(),
        };
        let data = json!({"items":[{"id":7,"title":"  The\n  news  ","email":"secret"},{"id":"private?token","title":"secret"}],"meta":{"total_pages":3}});
        assert_eq!(collect(&source, &data, &mut labels).unwrap(), 3);
        assert_eq!(json!(labels), json!({"/news/7":"The news"}));
    }
}

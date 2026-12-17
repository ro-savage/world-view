use super::*;
use anyhow::{Context, ensure};
use reqwest::Client;
#[derive(Clone, Deserialize)]
struct Account {
    site: String,
    provider: String,
    account: String,
    refresh_token: String,
    developer_token: Option<String>,
    manager: Option<String>,
    #[serde(default)]
    terms: Vec<String>,
    #[serde(default)]
    generative: bool,
    #[serde(skip)]
    connection: Option<Uuid>,
    #[serde(skip)]
    queries: bool,
}
fn accounts() -> anyhow::Result<Vec<Account>> {
    let Ok(file) = env::var("WV_GOOGLE_FILE") else {
        return Ok(vec![]);
    };
    let config: Vec<Account> = serde_json::from_slice(&std::fs::read(file)?)?;
    for c in &config {
        ensure!(
            code(&c.site)
                && matches!(c.provider.as_str(), "search" | "ads")
                && (c.provider != "ads" || c.account.bytes().all(|b| b.is_ascii_digit()))
        );
    }
    Ok(config)
}
pub fn file_search(site: &str) -> Result<bool> {
    Ok(accounts()
        .map_err(|_| Error::Bad("Check connector configuration"))?
        .iter()
        .any(|c| c.site == site && c.provider == "search"))
}
async fn connected(a: &App, site: Option<&str>) -> Result<Vec<Account>> {
    let rows =
        sqlx::query("select * from marketing.search_connections where $1::text is null or site=$1")
            .bind(site)
            .fetch_all(&a.db)
            .await?;
    rows.into_iter()
        .map(|r| {
            let site: String = r.get("site");
            Ok(Account {
                refresh_token: search::open(&site, r.get("sealed"))?,
                site,
                account: r.get("account"),
                connection: Some(r.get("id")),
                queries: r.get("queries"),
                generative: r.get("generative"),
                provider: "search".into(),
                terms: vec![],
                developer_token: None,
                manager: None,
            })
        })
        .collect()
}
// The worker is local to this server. Count overlapping jobs so one finishing
// cannot stop a dashboard refresh while another is still running.
struct Import(Arc<Mutex<HashMap<String, usize>>>, String);
impl Import {
    fn start(a: &App, s: &str) -> Self {
        *a.imports.lock().unwrap().entry(s.into()).or_default() += 1;
        Self(a.imports.clone(), s.into())
    }
}
impl Drop for Import {
    fn drop(&mut self) {
        let mut jobs = self.0.lock().unwrap();
        if let Some(n) = jobs.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                jobs.remove(&self.1);
            }
        }
    }
}
fn backfill(a: &App, s: &str, list: Vec<Account>, end: NaiveDate, days: i64) {
    let job = Import::start(a, s);
    let app = a.clone();
    tokio::spawn(async move {
        let _job = job;
        for c in list {
            for i in 0..days {
                if !run(&app, &c, end - Duration::days(i))
                    .await
                    .unwrap_or(false)
                {
                    break;
                }
            }
        }
    });
}
pub async fn initial(a: &App, s: &str, days: i64) -> Result<()> {
    let list = connected(a, Some(s)).await?;
    backfill(
        a,
        s,
        list,
        Utc::now().date_naive() - Duration::days(1),
        days,
    );
    Ok(())
}
#[derive(Default)]
struct Fact {
    level: String,
    label: String,
    campaign: String,
    zone: String,
    currency: String,
    clicks: i64,
    impressions: i64,
    cost: Option<i64>,
    position: Option<f64>,
}
fn num(v: &Value) -> anyhow::Result<i64> {
    v.as_i64()
        .or_else(|| v.as_str()?.parse().ok())
        .or_else(|| v.as_f64().map(|n| n as i64))
        .context("metric")
}
fn term(c: &Account, s: &str, n: i64) -> Option<String> {
    if (c.queries && n > 0) || (n >= 10 && c.terms.iter().any(|x| x == s)) {
        Some(s.into())
    } else {
        None
    }
}
async fn search(
    base: &str,
    client: &Client,
    c: &Account,
    bearer: &str,
    p: &Policy,
    day: NaiveDate,
) -> anyhow::Result<Vec<Fact>> {
    let mut url = reqwest::Url::parse(base)?;
    url.path_segments_mut()
        .unwrap()
        .pop_if_empty()
        .push(&c.account)
        .push("searchAnalytics")
        .push("query");
    let mut all = vec![];
    for (level, dimension) in [
        ("total", ""),
        ("query", "query"),
        ("page", "page"),
        ("device", "device"),
        ("country", "country"),
        ("ai", ""),
        ("ai-page", "page"),
        ("ai-country", "country"),
    ] {
        if level == "query" && !c.queries && c.terms.is_empty() {
            continue;
        }
        let ai = level.starts_with("ai");
        if ai && (!c.generative || day < NaiveDate::from_ymd_opt(2026, 5, 18).unwrap()) {
            continue;
        }
        let mut offset = 0;
        loop {
            let body = json!({"startDate":day,"endDate":day,"dimensions":if dimension.is_empty(){vec![]}else{vec![dimension]},"type":"web","scope":if ai{"generativeAi"}else{"overall"},"rowLimit":25000,"startRow":offset});
            let result = client
                .post(url.clone())
                .bearer_auth(bearer)
                .json(&body)
                .send()
                .await?
                .error_for_status()?
                .json::<Value>()
                .await?;
            let Some(rows) = result["rows"].as_array() else {
                break;
            };
            for r in rows {
                let key = r["keys"][0].as_str().unwrap_or("");
                let impressions = num(&r["impressions"])?;
                let label = match dimension {
                    "" => {
                        if ai {
                            "Generative results".into()
                        } else {
                            "All results".into()
                        }
                    }
                    "query" => {
                        let Some(t) = term(c, key, impressions) else {
                            continue;
                        };
                        t
                    }
                    "page" => {
                        let Ok(u) = reqwest::Url::parse(key) else {
                            continue;
                        };
                        if u.host_str() != Some(p.host.as_str())
                            || p.denied(u.path())
                            || !(p.routes.contains_key(u.path())
                                || p.numeric_pages.iter().any(|r| p.approved_page(r, u.path()))
                                || p.pages.iter().any(|v| v == u.path()))
                        {
                            continue;
                        }
                        u.path().into()
                    }
                    _ => key.into(),
                };
                all.push(Fact {
                    level: level.into(),
                    label,
                    zone: "America/Los_Angeles".into(),
                    clicks: num(&r["clicks"])?,
                    impressions,
                    position: if ai { None } else { r["position"].as_f64() },
                    ..Default::default()
                })
            }
            if rows.len() < 25000 {
                break;
            }
            offset += 25000;
            ensure!(offset <= 100000);
        }
    }
    Ok(all)
}
async fn ads(
    client: &Client,
    c: &Account,
    bearer: &str,
    day: NaiveDate,
) -> anyhow::Result<Vec<Fact>> {
    let mut all = vec![];
    for (level, fields, resource) in [
        ("campaign", "campaign.name", "campaign"),
        ("ad", "ad_group.id, ad_group_ad.ad.id", "ad_group_ad"),
        ("term", "search_term_view.search_term", "search_term_view"),
        ("keyword", "ad_group_criterion.keyword.text", "keyword_view"),
    ] {
        let query = format!(
            "SELECT customer.currency_code, customer.time_zone, campaign.id, {fields}, metrics.clicks, metrics.impressions, metrics.cost_micros FROM {resource} WHERE segments.date = '{day}'"
        );
        let mut body = json!({"query":query});
        for i in 0..100 {
            let mut req = client
                .post(format!(
                    "https://googleads.googleapis.com/v26/customers/{}/googleAds:search",
                    c.account
                ))
                .bearer_auth(bearer)
                .header(
                    "developer-token",
                    c.developer_token.as_deref().context("developer token")?,
                );
            if let Some(m) = &c.manager {
                req = req.header("login-customer-id", m)
            }
            let result = req
                .json(&body)
                .send()
                .await?
                .error_for_status()?
                .json::<Value>()
                .await?;
            for r in result["results"].as_array().into_iter().flatten() {
                let metric = &r["metrics"];
                let impressions = num(&metric["impressions"])?;
                let label = match level {
                    "campaign" => r["campaign"]["name"].as_str().context("campaign")?.into(),
                    "ad" => format!(
                        "{} / {}",
                        num(&r["adGroup"]["id"])?,
                        num(&r["adGroupAd"]["ad"]["id"])?
                    ),
                    _ => {
                        let v = if level == "term" {
                            &r["searchTermView"]["searchTerm"]
                        } else {
                            &r["adGroupCriterion"]["keyword"]["text"]
                        };
                        let Some(t) = term(c, v.as_str().context("term")?, impressions) else {
                            continue;
                        };
                        t
                    }
                };
                all.push(Fact {
                    level: level.into(),
                    label,
                    campaign: num(&r["campaign"]["id"])?.to_string(),
                    zone: r["customer"]["timeZone"]
                        .as_str()
                        .context("timezone")?
                        .into(),
                    currency: r["customer"]["currencyCode"]
                        .as_str()
                        .context("currency")?
                        .into(),
                    clicks: num(&metric["clicks"])?,
                    impressions,
                    cost: Some(num(&metric["costMicros"])?),
                    position: None,
                })
            }
            if result["nextPageToken"].is_null() {
                break;
            }
            ensure!(i < 99);
            body["pageToken"] = result["nextPageToken"].clone()
        }
    }
    Ok(all)
}
async fn import(a: &App, c: &Account, day: NaiveDate) -> anyhow::Result<()> {
    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let (token_url, id, secret, base) = if let Some(connection) = c.connection {
        ensure!(
            sqlx::query_scalar::<_, bool>(
                "select exists(select from marketing.search_connections where id=$1)"
            )
            .bind(connection)
            .fetch_one(&a.db)
            .await?
        );
        let login = a.login.as_ref().context("Dashboard OAuth client")?;
        (
            login.token_url.clone(),
            login.client_id.clone(),
            login.secret.clone(),
            search::sites_url(login),
        )
    } else {
        (
            "https://oauth2.googleapis.com/token".into(),
            env::var("WV_GOOGLE_ID")?,
            env::var("WV_GOOGLE_SECRET")?,
            "https://www.googleapis.com/webmasters/v3/sites".into(),
        )
    };
    let token = client
        .post(token_url)
        .form(&[
            ("client_id", id),
            ("client_secret", secret),
            ("refresh_token", c.refresh_token.clone()),
            ("grant_type", "refresh_token".into()),
        ])
        .send()
        .await?
        .error_for_status()?
        .json::<Value>()
        .await?;
    let bearer = token["access_token"].as_str().context("access token")?;
    let (p, _) = policy(a, &c.site)
        .await
        .map_err(|_| anyhow::anyhow!("site"))?;
    let facts = if c.provider == "search" {
        if c.connection.is_some() {
            ensure!(search::matches_host(&c.account, &p.host));
        }
        search(&base, &client, c, bearer, &p, day).await?
    } else {
        ads(&client, c, bearer, day).await?
    };
    let mut tx = a.reads.begin().await?;
    if let Some(connection) = c.connection {
        sqlx::query("select id from marketing.search_connections where id=$1 for share")
            .bind(connection)
            .fetch_one(&mut *tx)
            .await?;
    }
    // A scheduled refresh and an operator backfill may cover the same day.
    sqlx::query("select pg_advisory_xact_lock(hashtextextended($1,2))")
        .bind(format!("{}:{}:{}:{}", c.site, c.provider, c.account, day))
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "delete from marketing.facts where site=$1 and provider=$2 and account=$3 and day=$4",
    )
    .bind(&c.site)
    .bind(&c.provider)
    .bind(&c.account)
    .bind(day)
    .execute(&mut *tx)
    .await?;
    for f in facts {
        sqlx::query("insert into marketing.facts values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict(site,provider,account,day,level,label,campaign) do update set clicks=marketing.facts.clicks+excluded.clicks,impressions=marketing.facts.impressions+excluded.impressions,cost=marketing.facts.cost+excluded.cost, position=(marketing.facts.position*marketing.facts.impressions+excluded.position*excluded.impressions)/nullif(marketing.facts.impressions+excluded.impressions,0)").bind(&c.site).bind(&c.provider).bind(&c.account).bind(day).bind(f.level).bind(f.label).bind(f.campaign).bind(f.zone).bind(f.currency).bind(f.clicks).bind(f.impressions).bind(f.cost).bind(f.position).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}
async fn run(a: &App, c: &Account, day: NaiveDate) -> Result<bool> {
    let ok = import(a, c, day).await.is_ok();
    // A cancelled backfill should not overwrite a new connection's run status.
    if let Some(id) = c.connection
        && !sqlx::query_scalar::<_, bool>(
            "select exists(select from marketing.search_connections where id=$1)",
        )
        .bind(id)
        .fetch_one(&a.db)
        .await?
    {
        return Ok(false);
    }
    sqlx::query("insert into marketing.runs values($1,$2,$3,$4,$5,now()) on conflict(site,provider,account,day) do update set at=now(),ok=excluded.ok").bind(&c.site).bind(&c.provider).bind(&c.account).bind(day).bind(ok).execute(&a.reads).await?;
    Ok(ok)
}
pub async fn scheduled(a: &App) {
    if a.demo {
        return;
    }
    let Ok(mut list) = accounts() else {
        eprintln!("invalid reporting configuration");
        return;
    };
    match connected(a, None).await {
        Ok(connections) => list.extend(connections),
        Err(_) => eprintln!("Search Console connections unavailable"),
    }
    for c in list {
        let _job = Import::start(a, &c.site);
        for offset in 1..=7 {
            let day = Utc::now().date_naive() - Duration::days(offset);
            let recent=sqlx::query_scalar::<_,bool>("select exists(select from marketing.runs where site=$1 and provider=$2 and account=$3 and day=$4 and at>now()-interval '23 hours')").bind(&c.site).bind(&c.provider).bind(&c.account).bind(day).fetch_one(&a.reads).await;
            if matches!(recent, Ok(false)) && !run(a, &c, day).await.unwrap_or(false) {
                break;
            }
        }
    }
}
#[derive(Deserialize)]
pub struct Dates {
    start: NaiveDate,
    end: NaiveDate,
    outcome: Option<String>,
}
pub async fn sync(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(d): Json<Dates>,
) -> Result {
    let who = auth(&a, &h, &s, "admin").await?;
    a.limit("sync", 2)?;
    let mut list: Vec<_> = accounts()
        .map_err(|_| Error::Bad("Check connector configuration"))?
        .into_iter()
        .filter(|c| c.site == s)
        .collect();
    if !a.demo {
        list.extend(connected(&a, Some(&s)).await?);
    }
    if list.is_empty() || a.demo {
        return Err(Error::Bad("No Google accounts configured for this site"));
    }
    check((0..=490).contains(&(d.end - d.start).num_days()) && d.end <= Utc::now().date_naive())?;
    audit(&a, &s, &who, "sync", "").await?;
    backfill(&a, &s, list, d.end, (d.end - d.start).num_days() + 1);
    Ok(Json(json!(true)))
}
pub async fn report(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(d): Json<Dates>,
) -> Result {
    auth(&a, &h, &s, "analyst").await?;
    check((0..=730).contains(&(d.end - d.start).num_days()))?;
    // Sample before reading so a job finishing during this query triggers one final fetch.
    let importing = a.imports.lock().unwrap().contains_key(&s);
    let mut report: Value = sqlx::query_scalar(include_str!("../sql/marketing.sql"))
        .bind(s)
        .bind(d.start)
        .bind(d.end)
        .bind(d.outcome.unwrap_or("signup".into()))
        .fetch_one(&a.reads)
        .await?;
    report["importing"] = json!(importing);
    Ok(Json(report))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paid_and_organic_terms_require_review_and_volume() {
        let c:Account=serde_json::from_value(json!({"site":"a","account":"b","provider":"search","refresh_token":"","terms":["meetup"]})).unwrap();
        assert!(term(&c, "meetup", 9).is_none());
        assert!(term(&c, "secret", 10000).is_none());
        assert_eq!(term(&c, "meetup", 10).as_deref(), Some("meetup"));
        assert_eq!(num(&json!("240000000")).unwrap(), 240000000);
    }
}

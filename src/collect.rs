use super::*;
#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields, default)]
struct Source {
    domain: String,
    source: String,
    medium: String,
    campaign: String,
    content: String,
    term: String,
    group: String,
    paid: bool,
}
fn number(s: &str) -> bool {
    !s.is_empty() && s.len() <= 20 && s.bytes().all(|b| b.is_ascii_digit())
}
impl Source {
    fn classify(&self, p: &Policy) -> Result<Value> {
        let allowed = |s: &String| s.is_empty() || p.codes.contains(s);
        check(
            [&self.source, &self.medium, &self.term]
                .into_iter()
                .all(allowed)
                && [&self.campaign, &self.content, &self.group]
                    .into_iter()
                    .all(|s| allowed(s) || number(s))
                && (self.domain.is_empty() || p.domains.contains(&self.domain)),
        )?;
        let domain = self.domain.trim_start_matches("www.");
        let assistant = matches!(
            domain,
            "chatgpt.com"
                | "claude.ai"
                | "gemini.google.com"
                | "perplexity.ai"
                | "copilot.microsoft.com"
                | "chat.openai.com"
        ) || matches!(
            self.source.as_str(),
            "chatgpt" | "claude" | "perplexity" | "gemini" | "copilot"
        );
        let channel = if self.paid || matches!(self.medium.as_str(), "cpc" | "ppc" | "paid") {
            "Paid search"
        } else {
            match self.medium.as_str() {
                "email" | "newsletter" => "Email",
                "social" => "Social",
                "affiliate" => "Affiliate",
                "video" => "Video",
                "shopping" => "Shopping",
                "display" => "Display",
                "organic" => "Organic search",
                _ if assistant => "AI assistants",
                _ if domain.starts_with("google.")
                    || matches!(
                        domain,
                        "bing.com" | "duckduckgo.com" | "yahoo.com" | "ecosia.org"
                    ) =>
                {
                    "Organic search"
                }
                _ if matches!(
                    domain,
                    "linkedin.com"
                        | "facebook.com"
                        | "t.co"
                        | "x.com"
                        | "reddit.com"
                        | "instagram.com"
                ) =>
                {
                    "Social"
                }
                _ if domain == "youtube.com" => "Video",
                _ if !self.campaign.is_empty() || !self.source.is_empty() => "Campaign",
                _ if !domain.is_empty() => "Referral",
                _ => "Direct / unknown",
            }
        };
        Ok(
            json!({"channel":channel,"domain":domain,"source":if self.source.is_empty(){domain}else{&self.source},"medium":self.medium,"campaign":self.campaign,"content":self.content,"term":self.term,"group":self.group,"paid":self.paid,"conflict":self.paid&&!matches!(self.medium.as_str(),""|"cpc"|"ppc"|"paid"),"rule":1}),
        )
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Event {
    id: Uuid,
    kind: String,
    label: String,
    at: i64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Metric {
    name: String,
    value: f64,
    seq: i32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Selections {
    at: i64,
    #[serde(default)]
    seq: i32,
    values: HashMap<String, String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Batch {
    dimensions: Option<Selections>,
    v: u8,
    version: i32,
    id: Uuid,
    token: Option<Uuid>,
    tab: Option<Uuid>,
    parent: Option<Uuid>,
    at: i64,
    route: String,
    page: Option<String>,
    nav: String,
    width: u16,
    lang: String,
    score: Option<u8>,
    #[serde(default)]
    source: Source,
    #[serde(default)]
    active: i32,
    #[serde(default)]
    events: Vec<Event>,
    #[serde(default)]
    metrics: Vec<Metric>,
}
fn technology(
    peer: std::net::IpAddr,
    a: &App,
    h: &HeaderMap,
    b: &Batch,
    ua: &str,
    p: &Policy,
) -> Value {
    let (browser, major) = ["Edg/", "Firefox/", "Chrome/", "Version/"]
        .iter()
        .zip(["Edge", "Firefox", "Chrome", "Safari"])
        .find_map(|(k, name)| {
            ua.split_once(k).map(|(_, v)| {
                (
                    name,
                    v.split('.').next().and_then(|s| s.parse::<u16>().ok()),
                )
            })
        })
        .unwrap_or(("Other", None));
    let os = ["Android", "iPhone", "iPad", "Windows", "Mac OS", "Linux"]
        .into_iter()
        .find(|x| ua.contains(x))
        .unwrap_or("Other");
    let device = if os == "iPad" || os == "Android" && !ua.contains("Mobile") {
        "Tablet"
    } else if ua.contains("Mobile") || os == "iPhone" {
        "Mobile"
    } else {
        "Desktop"
    };
    let mut t = json!({"browser":browser,"major":major,"os":os,"device":device,"viewport":match b.width{0..=599=>"Small",600..=1023=>"Medium",_=>"Large"},"language":b.lang,"release":p.release});
    if p.collector.is_empty()
        && let Some(geo) = &a.geo
    {
        geo.location(h, peer, a.proxy.is_some(), &mut t);
    }
    t
}
pub fn bot(ua: &str) -> bool {
    let lower = ua.to_ascii_lowercase();
    [
        "bot",
        "spider",
        "crawler",
        "slurp",
        "preview",
        "headlesschrome",
    ]
    .iter()
    .any(|x| lower.contains(x))
}
pub async fn ingest(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    axum::extract::ConnectInfo(peer): axum::extract::ConnectInfo<std::net::SocketAddr>,
    Json(b): Json<Batch>,
) -> Result<StatusCode> {
    check(code(&s))?;
    a.limit("collect", 6000)?;
    a.limit(&format!("site:{s}"), 3000)?;
    let (p, v) = policy(&a, &s).await?;
    origin(&a, &h, &p)?;
    let ua = h
        .get("user-agent")
        .and_then(|x| x.to_str().ok())
        .unwrap_or("");
    let excluded = if bot(ua) {
        "bot"
    } else if p.ignore.contains(&b.source.domain) {
        "referrer"
    } else if !p.routes.contains_key(&b.route) {
        "route"
    } else {
        ""
    };
    if !excluded.is_empty() {
        sqlx::query("insert into traffic.exclusions(site,day,reason) values($1,current_date,$2) on conflict(site,day,reason) do update set n=traffic.exclusions.n+1").bind(&s).bind(excluded).execute(&a.db).await?;
        return Ok(StatusCode::NO_CONTENT);
    }
    check(
        b.v == 1
            && v == b.version
            && matches!(b.nav.as_str(), "document" | "route" | "restore")
            && b.lang.len() <= 3
            && b.lang.bytes().all(|c| c.is_ascii_lowercase())
            && b.events.len() <= 80
            && b.metrics.len() <= 20
            && (0..=86400).contains(&b.active)
            && b.score.unwrap_or(0) < 100,
    )?;
    if let Some(page) = &b.page {
        check(p.approved_page(&b.route, page))?
    }
    if b.token.is_none() {
        check(
            b.tab.is_none()
                && b.parent.is_none()
                && b.events.is_empty()
                && b.active == 0
                && b.score.is_none(),
        )?
    } else {
        check(p.recognize && b.tab.is_some())?
    }
    let source = b.source.classify(&p)?;

    let now = Utc::now();
    let at = DateTime::from_timestamp_millis(b.at).ok_or(Error::Bad("Timestamp"))?;
    check(at < now + Duration::minutes(1) && at > now - Duration::hours(24))?;
    if let Some(d) = &b.dimensions {
        check(
            b.token.is_some()
                && d.at >= b.at
                && d.at <= now.timestamp_millis() + 60000
                && d.seq >= 0
                && !d.values.is_empty()
                && d.values.iter().all(|(name, v)| {
                    p.dimensions
                        .get(name)
                        .is_some_and(|dim| dim.values.contains(v))
                }),
        )?;
    }
    for e in &b.events {
        check(
            matches!(
                e.kind.as_str(),
                "click"
                    | "impression"
                    | "scroll"
                    | "form-start"
                    | "submit"
                    | "invalid"
                    | "outbound"
                    | "mail"
                    | "phone"
                    | "download"
                    | "search"
                    | "404"
                    | "custom"
            ) && (p.codes.contains(&e.label)
                || p.domains.contains(&e.label)
                || matches!(
                    e.label.as_str(),
                    "link"
                        | "button"
                        | "form"
                        | "25"
                        | "50"
                        | "75"
                        | "100"
                        | "none"
                        | "few"
                        | "many"
                        | "unknown"
                ))
                && e.at >= b.at
                && e.at <= now.timestamp_millis() + 60000,
        )?
    }
    for m in &b.metrics {
        check(
            (0.0..=3600000.).contains(&m.value)
                && m.seq >= 0
                && match m.name.as_str() {
                    "LCP" | "CLS" | "FCP" | "TTFB" | "INP" | "Load" => b.nav == "document",
                    "Route" => b.nav != "document",
                    _ => false,
                },
        )?
    }
    let mut tx = a.db.begin().await?;
    sqlx::query("set local synchronous_commit=off")
        .execute(&mut *tx)
        .await?;
    let hash = b.token.map(|x| digest(&s, &x.to_string()));
    sqlx::query("select pg_advisory_xact_lock(hashtextextended($1,1))")
        .bind(hash.clone().unwrap_or_else(|| b.id.to_string()))
        .execute(&mut *tx)
        .await?;
    let prev: Option<(
        Option<String>,
        Option<Uuid>,
        DateTime<Utc>,
        i32,
        String,
        String,
        String,
        i32,
    )> = sqlx::query_as(
        "select b.digest,v.visit,v.at,v.active,v.nav,v.route,v.page,v.version from traffic.views v
     left join traffic.visits vs using(site,visit) left join core.browsers b using(site,browser)
     where site=$1 and id=$2",
    )
    .bind(&s)
    .bind(b.id)
    .fetch_optional(&mut *tx)
    .await?;
    let activity = b
        .events
        .iter()
        .filter_map(|e| DateTime::from_timestamp_millis(e.at))
        .max()
        .unwrap_or(at)
        .max(
            b.dimensions
                .as_ref()
                .and_then(|d| DateTime::from_timestamp_millis(d.at))
                .unwrap_or(at),
        )
        .max(if b.active > prev.as_ref().map_or(0, |x| x.3) {
            now
        } else {
            at
        });
    let visit = if let Some((owner, visit, time, _, nav, route, page, revision)) = prev {
        check(
            owner == hash
                && time == at
                && nav == b.nav
                && route == b.route
                && page == b.page.as_deref().unwrap_or(&b.route)
                && revision == v,
        )?;
        // A dynamically added replay module can join a view already submitted
        // by analytics. The first sample for a visit always wins.
        if let (Some(visit), Some(score)) = (visit, b.score) {
            sqlx::query("with sample as (update traffic.visits set sample=coalesce(sample,$4) where site=$1 and visit=$3 and sample is null returning sample) update traffic.views set eligible=true,selected=coalesce((select sample from sample),(select sample from traffic.visits where site=$1 and visit=$3))<$5 where site=$1 and id=$2 and route=$6 and version=$7 and $5>0 and not eligible")
           .bind(&s).bind(b.id).bind(visit).bind(i16::from(score)).bind(i16::from(p.rate_for(&b.route))).bind(&b.route).bind(v).execute(&mut *tx).await?;
        }
        sqlx::query("update traffic.views set active=greatest(active,$3),received=now() where site=$1 and id=$2").bind(&s).bind(b.id).bind(b.active).execute(&mut *tx).await?;
        visit
    } else {
        check(at > now - Duration::minutes(if a.demo { 1440 } else { 5 }))?;
        let visit = if let Some(hash) = hash {
            let browser:Uuid=sqlx::query_scalar("insert into core.browsers values($1,$2,$3,$4,$4,$5) on conflict(site,digest) do update set first_seen=least(core.browsers.first_seen,$4),original=case when core.browsers.first_seen>$4 then $5 else core.browsers.original end returning browser").bind(&s).bind(Uuid::new_v4()).bind(hash).bind(at).bind(source).fetch_one(&mut *tx).await?;
            let last:Option<(Uuid,DateTime<Utc>)>=sqlx::query_as("select visit,last_seen from traffic.visits where site=$1 and browser=$2 order by started desc limit 1").bind(&s).bind(browser).fetch_optional(&mut *tx).await?;
            if let Some((id, end)) = last
                && at < end + Duration::minutes(30)
            {
                Some(id)
            } else {
                let id = Uuid::new_v4();
                sqlx::query("insert into traffic.visits values($1,$2,$3,$4,$4,$5)")
                    .bind(&s)
                    .bind(id)
                    .bind(browser)
                    .bind(at)
                    .bind(last.is_some())
                    .execute(&mut *tx)
                    .await?;
                Some(id)
            }
        } else {
            None
        };
        let score: Option<i16> = if let Some(id) = visit {
            sqlx::query_scalar("update traffic.visits set sample=coalesce(sample,$3) where site=$1 and visit=$2 returning sample").bind(&s).bind(id).bind(b.score.map(i16::from)).fetch_one(&mut *tx).await?
        } else {
            None
        };
        let rate = p.rate_for(&b.route);
        let eligible = visit.is_some()
            && b.score.is_some()
            && rate > 0
            && !b.page.as_ref().is_some_and(|x| p.denied(x));
        sqlx::query("insert into traffic.views(site,id,visit,at,tab,parent,route,page,nav,source,tech,active,version,eligible,selected) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)")
 .bind(&s).bind(b.id).bind(visit).bind(at).bind(b.tab).bind(b.parent).bind(&b.route).bind(b.page.as_ref().unwrap_or(&b.route)).bind(&b.nav).bind(b.source.classify(&p)?).bind(technology(peer.ip(),&a,&h,&b,ua,&p)).bind(b.active).bind(v).bind(eligible).bind(eligible&&score.is_some_and(|x|x<i16::from(rate))).execute(&mut *tx).await?;
        visit
    };
    if let Some(id) = visit {
        if let Some(d) = b.dimensions {
            // A late performance update or a retried request must not undo a selection.
            sqlx::query("insert into traffic.dimensions as old(site,visit,name,value,at,seq)
              select $1,$2,key,value,$3,$4 from jsonb_each_text($5)
              on conflict(site,visit,name) do update set value=excluded.value,at=excluded.at,seq=excluded.seq
              where (old.at,old.seq)<(excluded.at,excluded.seq)")
              .bind(&s).bind(id).bind(DateTime::from_timestamp_millis(d.at)).bind(d.seq)
              .bind(json!(d.values)).execute(&mut *tx).await?;
        }
        sqlx::query("with u as(update traffic.visits set last_seen=greatest(last_seen,$3),started=least(started,$4) where site=$1 and visit=$2 returning browser) update core.browsers set last_seen=greatest(last_seen,$3) where site=$1 and browser=(select browser from u)").bind(&s).bind(id).bind(activity).bind(at).execute(&mut *tx).await?;
    }
    for e in b.events {
        sqlx::query("insert into traffic.events values($1,$2,$3,$4,$5,$6) on conflict do nothing")
            .bind(&s)
            .bind(e.id)
            .bind(b.id)
            .bind(DateTime::from_timestamp_millis(e.at))
            .bind(e.kind)
            .bind(e.label)
            .execute(&mut *tx)
            .await?;
    }
    for m in b.metrics {
        sqlx::query("insert into traffic.metrics values($1,$2,$3,$4,$5) on conflict(site,view_id,metric) do update set seq=excluded.seq,val=excluded.val where traffic.metrics.seq<excluded.seq").bind(&s).bind(b.id).bind(m.name).bind(m.value).bind(m.seq).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Forget {
    token: Option<Uuid>,
    session: Option<Uuid>,
}
pub async fn forget(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(x): Json<Forget>,
) -> Result<StatusCode> {
    a.limit("forget", 150)?;
    let (mut p, _) = policy(&a, &s).await?;
    p.enabled = true;
    let mut h = h;
    h.remove("sec-gpc");
    origin(&a, &h, &p)?;
    check(x.token.is_some() || x.session.is_some())?;
    let mut tx = a.db.begin().await?;
    if let Some(session) = x.session {
        let fingerprint = digest(&s, &session.to_string());
        sqlx::query("select pg_advisory_xact_lock(hashtextextended($1,3))")
            .bind(&fingerprint)
            .execute(&mut *tx)
            .await?;
        sqlx::query("insert into replay.revoked(site,digest) values($1,$2) on conflict do nothing")
            .bind(&s)
            .bind(&fingerprint)
            .execute(&mut *tx)
            .await?;
        sqlx::query("delete from replay.standalone where site=$1 and digest=$2")
            .bind(&s)
            .bind(&fingerprint)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(token) = x.token {
        sqlx::query("delete from core.browsers where site=$1 and digest=$2")
            .bind(&s)
            .bind(digest(&s, &token.to_string()))
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paid_signal_wins_without_erasing_campaign_claims() {
        let p = Policy {
            domains: vec!["google.com".into()],
            codes: vec!["newsletter".into(), "email".into()],
            ..Default::default()
        };
        let claim = Source {
            domain: "google.com".into(),
            medium: "email".into(),
            source: "newsletter".into(),
            ..Default::default()
        };
        assert_eq!(claim.classify(&p).unwrap()["channel"], "Email");
        let paid = Source {
            paid: true,
            ..claim
        }
        .classify(&p)
        .unwrap();
        assert_eq!(paid["channel"], "Paid search");
        assert_eq!(paid["source"], "newsletter");
        assert_eq!(paid["conflict"], true);
    }
    #[test]
    fn reject_arbitrary_referrers_and_freeform_tags() {
        let p = Policy::default();
        for s in [
            Source {
                domain: "search.example/secret".into(),
                ..Default::default()
            },
            Source {
                term: "typed search".into(),
                ..Default::default()
            },
            Source {
                content: "1234&secret".into(),
                ..Default::default()
            },
        ] {
            assert!(s.classify(&p).is_err())
        }
    }
}

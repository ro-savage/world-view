use super::*;
#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Range {
    pub start: Option<NaiveDate>,
    pub end: Option<NaiveDate>,
    filters: HashMap<String, String>,
    pub offset: i64,
    steps: Vec<String>,
    minutes: Option<i32>,
}
impl Range {
    pub async fn dates(&self, a: &App, site: &str) -> Result<(NaiveDate, NaiveDate)> {
        let hi = match self.end {
            Some(d) => d,
            None => {
                sqlx::query_scalar(
                    "select (now() at time zone zone)::date from core.sites where site=$1",
                )
                .bind(site)
                .fetch_one(&a.db)
                .await?
            }
        };
        check(
            hi >= NaiveDate::from_ymd_opt(1900, 1, 1).unwrap()
                && hi < NaiveDate::from_ymd_opt(2200, 1, 1).unwrap(),
        )?;
        let lo = self.start.unwrap_or(hi - Duration::days(6));
        check(
            (0..=730).contains(&(hi - lo).num_days())
                && self.filters.len() <= 20
                && (0..1000000).contains(&self.offset)
                && self.steps.len() <= 12,
        )?;
        Ok((lo, hi))
    }
}
const STATS: &str = concat!(
    include_str!("../sql/base.sql"),
    include_str!("../sql/stats.sql")
);
const SESSIONS: &str = concat!(
    include_str!("../sql/base.sql"),
    include_str!("../sql/sessions.sql")
);
pub async fn stats(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Range>,
) -> Result {
    auth(&a, &h, &s, "stats").await?;
    let (lo, hi) = r.dates(&a, &s).await?;
    let data: Value = sqlx::query_scalar(STATS)
        .bind(s)
        .bind(lo)
        .bind(hi)
        .bind(json!(r.filters))
        .bind(json!(r.steps))
        .bind(r.minutes.unwrap_or(30).clamp(1, 1440) as f64)
        .fetch_one(&a.reads)
        .await?;
    Ok(Json(data))
}
pub async fn sessions(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Range>,
) -> Result {
    let who = auth(&a, &h, &s, "analyst").await?;
    let (lo, hi) = r.dates(&a, &s).await?;
    audit(&a, &s, &who, "sessions", "").await?;
    Ok(Json(
        sqlx::query_scalar(SESSIONS)
            .bind(s)
            .bind(lo)
            .bind(hi)
            .bind(json!(r.filters))
            .bind(r.offset)
            .fetch_one(&a.reads)
            .await?,
    ))
}
#[derive(Deserialize, Default)]
pub struct Cursor {
    #[serde(default)]
    pub offset: i64,
}
pub async fn history(
    State(a): State<App>,
    Path((s, id)): Path<(String, Uuid)>,
    h: HeaderMap,
    Query(r): Query<Cursor>,
) -> Result {
    let who = auth(&a, &h, &s, "analyst").await?;
    audit(&a, &s, &who, "history", &id.to_string()).await?;
    let data: Value = sqlx::query_scalar(include_str!("../sql/history.sql"))
        .bind(s)
        .bind(id)
        .bind(r.offset.max(0))
        .fetch_one(&a.reads)
        .await?;
    if data == json!([]) {
        return Err(Error::Missing);
    }
    Ok(Json(data))
}
pub async fn erase(
    State(a): State<App>,
    Path((s, id)): Path<(String, Uuid)>,
    h: HeaderMap,
) -> Result {
    let who = auth(&a, &h, &s, "admin").await?;
    audit(&a, &s, &who, "erase", &id.to_string()).await?;
    sqlx::query("delete from core.browsers where site=$1 and browser=$2")
        .bind(s)
        .bind(id)
        .execute(&a.db)
        .await?;
    Ok(Json(json!(true)))
}
pub async fn live(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result {
    auth(&a, &h, &s, "analyst").await?;
    let data=sqlx::query_scalar("select jsonb_build_object('now',now(),
 'last',(select max(received) from traffic.views where site=$1),
 'sessions',(select count(*) from traffic.visits where site=$1 and last_seen>=now()-interval '5 minutes'),
 'views',(select count(*) from traffic.views where site=$1 and at>=now()-interval '5 minutes'),
 'recent',(select jsonb_agg(t) from (select at,page,source,tech,browser,(select array_agg(name) from reporting.hits where site=$1 and view_id=p.id) goals from reporting.pages p where site=$1 order by at desc limit 30)t))").bind(s).fetch_one(&a.reads).await?;
    Ok(Json(data))
}
pub async fn maintain(a: &App) -> Result<()> {
    sqlx::raw_sql(include_str!("../sql/maintain.sql"))
        .execute(&a.reads)
        .await?;
    Ok(())
}

pub async fn portfolio(State(a): State<App>, h: HeaderMap, Json(r): Json<Range>) -> Result {
    let Json(access) = sites(State(a.clone()), h).await?;
    let allowed: Vec<_> = access["sites"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["role"] != "server")
        .filter_map(|s| s["site"].as_str())
        .collect();
    let lo = r.start.ok_or(Error::Bad("Dates required"))?;
    let hi = r.end.ok_or(Error::Bad("Dates required"))?;
    check((0..=730).contains(&(hi - lo).num_days()))?;
    let rows:Value=sqlx::query_scalar("select coalesce(jsonb_agg(d order by site),'[]') from (
 select s.site,s.zone,count(distinct p.browser) browsers,count(distinct visit) sessions,count(id) views
 from core.sites s left join reporting.pages p on s.site=p.site and at>=($2::date)::timestamp at time zone zone and at<($3::date+1)::timestamp at time zone zone and at>now()-interval '90 days'
 where s.site=any($1) group by s.site,s.zone)d").bind(allowed).bind(lo).bind(hi).fetch_one(&a.reads).await?;
    Ok(Json(rows))
}

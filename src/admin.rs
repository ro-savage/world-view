use super::*;
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Dimension {
    label: String,
    pub values: Vec<String>,
}
impl Dimension {
    fn valid(&self, key: &str) -> bool {
        let text = |v: &str| {
            !v.is_empty() && v.len() <= 96 && v.trim() == v && !v.chars().any(char::is_control)
        };
        key.len() <= 32
            && key.starts_with(|c: char| c.is_ascii_lowercase())
            && key
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
            && text(&self.label)
            && (1..=200).contains(&self.values.len())
            && self.values.iter().all(|v| text(v))
            && self
                .values
                .iter()
                .collect::<std::collections::HashSet<_>>()
                .len()
                == self.values.len()
    }
}
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Policy {
    pub host: String,
    pub collector: String,
    pub website_origin: String,
    pub enabled: bool,
    pub recognize: bool,
    #[serde(default = "gpc_default")]
    pub respect_gpc: bool,
    pub replay: bool,
    pub rate: u8,
    pub routes: HashMap<String, Option<u8>>,
    pub deny: Vec<String>,
    pub codes: Vec<String>,
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    pub dimensions: HashMap<String, Dimension>,
    pub domains: Vec<String>,
    pub ignore: Vec<String>,
    pub pages: Vec<String>,
    pub numeric_pages: Vec<String>,
    pub classes: Vec<String>,
    pub words: Vec<String>,
    pub css: String,
    pub release: String,
    pub turbo: bool,
}
fn gpc_default() -> bool {
    true
}
impl Policy {
    fn validate(&self) -> Result<()> {
        delivery::validate(self)?;
        if self.dimensions.len() > 10 || !self.dimensions.iter().all(|(key, d)| d.valid(key)) {
            return Err(Error::Bad(
                "Use up to 10 dimensions with lowercase keys and 1–200 distinct approved values each",
            ));
        }
        check(
            self.host.len() < 254
                && self.host.split('.').all(code)
                && self.rate <= 100
                && self.routes.len() <= 500
                && self.routes.values().all(|x| x.unwrap_or(0) <= 100)
                && self.routes.keys().chain(&self.deny).all(|v| {
                    v.starts_with('/')
                        && v.len() < 200
                        && v.split('/').all(|s| s.is_empty() || s == ":id" || code(s))
                })
                && self.codes.iter().chain(&self.classes).all(|s| code(s))
                && self
                    .domains
                    .iter()
                    .chain(&self.ignore)
                    .all(|s| s.split('.').all(code))
                && self.numeric_pages.iter().all(|pattern| {
                    self.routes.contains_key(pattern)
                        && pattern.split('/').filter(|s| *s == ":id").count() == 1
                })
                && self.words.iter().all(|s| s.len() < 500)
                && self
                    .pages
                    .iter()
                    .all(|s| s.starts_with('/') && s.split('/').skip(1).all(code))
                && (code(&self.release) || self.release.is_empty())
                && self.css.len() < 100000
                && !self.css.contains('<'),
        )?;
        for r in self.routes.keys() {
            for t in self.routes.keys() {
                if r != t
                    && r.matches(":id").count() == t.matches(":id").count()
                    && r.split('/').count() == t.split('/').count()
                    && r.split('/')
                        .zip(t.split('/'))
                        .all(|(a, b)| a == b || a == ":id" || b == ":id")
                {
                    return Err(Error::Bad("Ambiguous route patterns"));
                }
            }
        }
        Ok(())
    }
    pub fn approved_page(&self, route: &str, page: &str) -> bool {
        let numeric = self.numeric_pages.iter().any(|r| r == route);
        (numeric || self.pages.iter().any(|s| s == page))
            && route.split('/').count() == page.split('/').count()
            && route
                .split('/')
                .zip(page.split('/'))
                .all(|(segment, part)| {
                    if segment != ":id" {
                        return segment == part;
                    }
                    !numeric
                        || (!part.is_empty()
                            && part.len() <= 10
                            && !part.starts_with('0')
                            && part.bytes().all(|b| b.is_ascii_digit()))
                })
    }
    pub fn denied(&self, r: &str) -> bool {
        r.split('/').any(|x| {
            matches!(
                x.to_ascii_lowercase().as_str(),
                "login"
                    | "admin"
                    | "account"
                    | "payment"
                    | "checkout"
                    | "private"
                    | "signin"
                    | "sign-in"
                    | "password"
                    | "subscribe"
            )
        }) || self.deny.iter().any(|d| {
            d == "/"
                || d.split('/').count() <= r.split('/').count()
                    && d.split('/')
                        .zip(r.split('/'))
                        .all(|(a, b)| a == b || a == ":id")
                || r == d
                || r.starts_with(&format!("{d}/"))
        })
    }
    pub fn rate_for(&self, r: &str) -> u8 {
        if !self.replay || !self.routes.contains_key(r) || self.denied(r) {
            return 0;
        }
        self.routes[r].unwrap_or(self.rate)
    }
}
pub async fn policy(a: &App, s: &str) -> Result<(Policy, i32)> {
    let (v, n): (Value, i32) =
        sqlx::query_as("select config,version from core.sites where site=$1")
            .bind(s)
            .fetch_optional(&a.db)
            .await?
            .ok_or(Error::Missing)?;
    Ok((
        serde_json::from_value(v).map_err(|_| Error::Bad("Invalid policy"))?,
        n,
    ))
}
pub fn origin(a: &App, h: &HeaderMap, p: &Policy) -> Result<()> {
    if !p.enabled || (p.respect_gpc && h.get("sec-gpc").is_some_and(|value| value == "1")) {
        return Err(Error::Denied);
    }
    if !p.collector.is_empty() {
        return delivery::direct(h, p);
    }
    if let Some(key) = &a.proxy {
        if h.get("x-wv-key").and_then(|v| v.to_str().ok()) != Some(key) {
            return Err(Error::Denied);
        }
    }
    let from = h
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !reqwest::Url::parse(from).is_ok_and(|u| {
        u.origin().ascii_serialization() == from
            && u.host_str() == Some(&p.host)
            && matches!(u.scheme(), "http" | "https")
    }) {
        return Err(Error::Denied);
    }
    Ok(())
}
pub async fn config(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result {
    a.limit("config", 4000)?;
    let (mut p, v) = policy(&a, &s).await?;
    if h.contains_key("origin") {
        if p.collector.is_empty() {
            let mut proxy = p.clone();
            // Config is public. The client must learn the site policy before
            // deciding whether it may collect, even on a GPC-enabled browser.
            proxy.enabled = true;
            proxy.respect_gpc = false;
            origin(&a, &h, &proxy)?;
        } else {
            delivery::direct(&h, &p)?
        }
    }
    p.css.clear();
    Ok(Json(json!({"policy":p,"version":v})))
}
fn key(h: &HeaderMap) -> &str {
    h.get("authorization")
        .and_then(|x| x.to_str().ok())
        .and_then(|x| x.strip_prefix("Bearer "))
        .unwrap_or("")
}
// Both dashboard roles have identical site permissions. User management and
// Search Console consent separately require a human dashboard admin.
async fn operator(a: &App, h: &HeaderMap) -> Result<Option<String>> {
    if !a.root.is_empty() && digest("", key(h)) == digest("", &a.root) {
        return Ok(Some("owner".into()));
    }
    Ok(login::member(a, h)
        .await?
        .map(|member| member.id.to_string()))
}
pub async fn auth(a: &App, h: &HeaderMap, s: &str, scope: &str) -> Result<String> {
    a.limit("private", 1500)?;
    if let Some(actor) = operator(a, h).await? {
        return Ok(actor);
    }
    if key(h).is_empty() {
        return Err(Error::Denied);
    }
    let (actor, role): (String, String) =
        sqlx::query_as("select actor,role from core.grants where site=$1 and digest=$2")
            .bind(s)
            .bind(digest(s, key(h)))
            .fetch_optional(&a.db)
            .await?
            .ok_or(Error::Denied)?;
    if role == scope
        || role == "admin" && scope != "reviewer"
        || scope == "analyst" && role == "reviewer"
        || scope == "stats" && matches!(role.as_str(), "reviewer" | "analyst")
    {
        Ok(actor)
    } else {
        Err(Error::Denied)
    }
}
pub async fn audit(a: &App, s: &str, who: &str, action: &str, target: &str) -> Result<()> {
    sqlx::query("insert into core.audit values($1,$2,$3,$4)")
        .bind(s)
        .bind(who)
        .bind(action)
        .bind(target)
        .execute(&a.db)
        .await?;
    Ok(())
}
pub async fn sites(State(a): State<App>, h: HeaderMap) -> Result {
    a.limit("login", 500)?;
    let owner = operator(&a, &h).await?.is_some();
    if !owner && key(&h).is_empty() {
        return Err(Error::Denied);
    }
    let rows=sqlx::query("select site,zone,coalesce(config->>'host',site) host, version from core.sites order by site").fetch_all(&a.db).await?;
    let mut sites = vec![];
    for r in rows {
        let s: String = r.get("site");
        let role = if owner {
            "owner".to_string()
        } else {
            let Some(role) = sqlx::query_scalar::<_, String>(
                "select role from core.grants where site=$1 and digest=$2",
            )
            .bind(&s)
            .bind(digest(&s, key(&h)))
            .fetch_optional(&a.db)
            .await?
            else {
                continue;
            };
            role
        };
        sites.push(json!({"site":s,"host":r.get::<String,_>("host"),"zone":r.get::<String,_>("zone"),"role":role,"version":r.get::<i32,_>("version")}))
    }
    if !owner && sites.is_empty() {
        return Err(Error::Denied);
    }
    Ok(Json(json!({"sites":sites,"demo":a.demo,"owner":owner})))
}
#[derive(Deserialize)]
pub struct New {
    site: String,
    zone: String,
    policy: Policy,
}
pub async fn create(State(a): State<App>, h: HeaderMap, Json(n): Json<New>) -> Result {
    let operator = operator(&a, &h).await?.ok_or(Error::Denied)?;
    n.policy.validate()?;
    check(
        code(&n.site)
            && sqlx::query_scalar::<_, bool>(
                "select exists(select from pg_timezone_names where name=$1)",
            )
            .bind(&n.zone)
            .fetch_one(&a.db)
            .await?,
    )?;
    sqlx::query("with t as (insert into core.sites(site,zone,config) values($1,$2,$3) returning *) insert into core.policies select site,version,config,now() from t").bind(&n.site).bind(n.zone).bind(json!(n.policy)).execute(&a.db).await?;
    audit(&a, &n.site, &operator, "created", "").await?;
    Ok(Json(json!(true)))
}
#[derive(Deserialize)]
pub struct Edit {
    version: i32,
    policy: Policy,
}
pub async fn update(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(n): Json<Edit>,
) -> Result {
    let actor = auth(&a, &h, &s, "admin").await?;
    n.policy.validate()?;
    let r=sqlx::query("with t as (update core.sites set config=$2,version=version+1 where site=$1 and version=$3 returning *) insert into core.policies select site,version,config,now() from t").bind(&s).bind(json!(n.policy)).bind(n.version).execute(&a.db).await?;
    if r.rows_affected() == 0 {
        return Err(Error::Bad("Settings changed. Reload this site."));
    }
    audit(&a, &s, &actor, "policy", &n.version.to_string()).await?;
    Ok(Json(json!(true)))
}
pub async fn settings(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result {
    auth(&a, &h, &s, "analyst").await?;
    let admin = auth(&a, &h, &s, "admin").await.is_ok();
    let (p, v) = policy(&a, &s).await?;
    let data:Value=sqlx::query_scalar("select jsonb_build_object('goals',(select jsonb_agg(g order by name,version desc) from goals.rules g where site=$1),'saved',(select jsonb_agg(t order by name) from reporting.saved t where site=$1),'grants',(select jsonb_agg(jsonb_build_object('actor',actor,'role',role)) from core.grants where site=$1 and $2),'audit',(select jsonb_agg(t) from (select * from core.audit where site=$1 and $2 order by at desc limit 50)t))").bind(&s).bind(admin).fetch_one(&a.db).await?;
    let titles:Option<Value>=sqlx::query_scalar("select labels from reporting.titles where site=$1 and host=$2 and updated>now()-interval '24 hours'")
      .bind(&s).bind(&p.host).fetch_optional(&a.db).await?;
    Ok(Json(
        json!({"policy":p,"version":v,"data":data,"titles":titles}),
    ))
}
#[derive(Deserialize)]
pub struct Role {
    role: String,
}
pub async fn grant(
    State(a): State<App>,
    Path((s, user)): Path<(String, String)>,
    h: HeaderMap,
    Json(r): Json<Role>,
) -> Result {
    let operator = operator(&a, &h).await?.ok_or(Error::Denied)?;
    check(
        code(&user)
            && user != "owner"
            && matches!(
                r.role.as_str(),
                "admin" | "analyst" | "stats" | "reviewer" | "server"
            ),
    )?;
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    sqlx::query("insert into core.grants values($1,$2,$3,$4)")
        .bind(&s)
        .bind(digest(&s, &token))
        .bind(&user)
        .bind(r.role)
        .execute(&a.db)
        .await?;
    audit(&a, &s, &operator, "granted", &user).await?;
    Ok(Json(json!({"key":token})))
}
pub async fn revoke(
    State(a): State<App>,
    Path((s, user)): Path<(String, String)>,
    h: HeaderMap,
) -> Result {
    let operator = operator(&a, &h).await?.ok_or(Error::Denied)?;
    check(code(&user))?;
    sqlx::query("delete from core.grants where site=$1 and actor=$2")
        .bind(&s)
        .bind(&user)
        .execute(&a.db)
        .await?;
    audit(&a, &s, &operator, "revoked", &user).await?;
    Ok(Json(json!(true)))
}
#[derive(Deserialize)]
pub struct Rule {
    name: String,
    kind: String,
    label: String,
    unit: String,
    engaged: bool,
    enabled: bool,
    #[serde(default)]
    backfill: bool,
}
pub async fn goal(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Rule>,
) -> Result {
    let who = auth(&a, &h, &s, "admin").await?;
    check(
        !r.name.is_empty()
            && r.name.len() < 80
            && code(&r.kind)
            && r.label.len() < 200
            && matches!(r.unit.as_str(), "session" | "event" | "browser")
            && (r.kind != "confirmed" || r.unit == "event"),
    )?;
    sqlx::query("insert into goals.rules select $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6,case when $7 and max(version) is null then now()-interval '90 days' else now() end,$8,$9 from goals.rules where site=$1 and name=$2").bind(&s).bind(&r.name).bind(r.kind).bind(r.label).bind(r.unit).bind(r.engaged).bind(r.backfill).bind(&who).bind(r.enabled).execute(&a.db).await?;
    audit(&a, &s, &who, "goal", &r.name).await?;
    Ok(Json(json!(true)))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Confirmation {
    key: String,
    view: Option<Uuid>,
    label: String,
    amount: Option<i64>,
    currency: Option<String>,
    at: Option<DateTime<Utc>>,
}
pub async fn outcome(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Confirmation>,
) -> Result {
    auth(&a, &h, &s, "server").await?;
    let at = r.at.unwrap_or_else(Utc::now);
    check(
        code(&r.key)
            && code(&r.label)
            && at <= Utc::now() + Duration::minutes(1)
            && at > Utc::now() - Duration::days(90)
            && match (&r.amount, &r.currency) {
                (Some(_), Some(c)) => c.len() == 3 && c.bytes().all(|b| b.is_ascii_uppercase()),
                (None, None) => true,
                _ => false,
            },
    )?;
    if let Some(id) = r.view {
        check(sqlx::query_scalar::<_,bool>("select exists(select from traffic.views where site=$1 and id=$2 and at<=$3+interval '1 minute')").bind(&s).bind(id).bind(at).fetch_one(&a.db).await?)?
    }
    let n = sqlx::query(
        "insert into goals.outcomes values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
    )
    .bind(&s)
    .bind(digest(&s, &r.key))
    .bind(r.view)
    .bind(at)
    .bind(r.label)
    .bind(r.amount)
    .bind(r.currency)
    .execute(&a.db)
    .await?;
    Ok(Json(json!({"created":n.rows_affected()==1})))
}
#[derive(Deserialize)]
pub struct Saved {
    kind: String,
    name: String,
    data: Option<Value>,
}
pub async fn save(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Saved>,
) -> Result {
    let who = auth(&a, &h, &s, "admin").await?;
    let v = r.data.ok_or(Error::Bad("Missing settings"))?;
    check(
        matches!(r.kind.as_str(), "segment" | "funnel" | "note")
            && r.name.len() < 100
            && v.is_object()
            && v.to_string().len() < 4096,
    )?;
    sqlx::query("insert into reporting.saved values($1,$2,$3,$4) on conflict(site,kind,name) do update set data=excluded.data").bind(&s).bind(&r.kind).bind(&r.name).bind(v).execute(&a.db).await?;
    audit(&a, &s, &who, "save", &r.name).await?;
    Ok(Json(json!(true)))
}
pub async fn unsave(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<Saved>,
) -> Result {
    let who = auth(&a, &h, &s, "admin").await?;
    sqlx::query("delete from reporting.saved where site=$1 and kind=$2 and name=$3")
        .bind(&s)
        .bind(r.kind)
        .bind(&r.name)
        .execute(&a.db)
        .await?;
    audit(&a, &s, &who, "remove", &r.name).await?;
    Ok(Json(json!(true)))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fail_closed_eligibility() {
        let mut p = Policy {
            replay: true,
            rate: 100,
            routes: HashMap::from([
                ("/events/:id".into(), Some(25)),
                ("/events/42".into(), None),
                ("/login".into(), Some(100)),
            ]),
            ..Default::default()
        };
        assert_eq!(p.rate_for("/events/:id"), 25);
        assert_eq!(p.rate_for("/events/42"), 100);
        assert_eq!(p.rate_for("/login"), 0);
        assert_eq!(p.rate_for("/new"), 0);
        p.deny.push("/events/:id".into());
        assert_eq!(p.rate_for("/events/42"), 0);
    }
    #[test]
    fn overlapping_route_patterns_must_have_unique_priority() {
        let mut p = Policy {
            host: "example.org".into(),
            routes: HashMap::from([("/events/:id".into(), Some(100))]),
            ..Default::default()
        };
        assert!(p.validate().is_ok());
        p.routes.insert("/:id/42".into(), Some(25));
        assert!(p.validate().is_err());
    }
}

#[cfg(test)]
mod page_tests {
    use super::*;
    #[test]
    fn public_id_is_opt_in_and_must_match_the_whole_path() {
        let mut p = Policy {
            host: "example.com".into(),
            routes: HashMap::from([("/events/:id".into(), None)]),
            ..Default::default()
        };
        assert!(!p.approved_page("/events/:id", "/events/312"));
        p.numeric_pages.push("/events/:id".into());
        assert!(p.validate().is_ok());
        assert!(p.approved_page("/events/:id", "/events/312"));
        for unsafe_path in [
            "/events/new",
            "/events/312?token=a",
            "/events/312/preview",
            "/events/312#secret",
            "/events/0",
            "/events/0007",
            "/profiles/312",
            "/events/12345678901",
            "/events/%32",
            "/events/+1",
        ] {
            assert!(!p.approved_page("/events/:id", unsafe_path));
        }
    }
}

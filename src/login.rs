// Google OpenID Connect, using the server-side authorization code flow.
// Only an opaque, revocable session cookie reaches the dashboard.
use super::*;
use anyhow::{Context, ensure};
use axum::{http::header, response::Redirect};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header, jwk::JwkSet};
use std::time::Duration as Timeout;

#[derive(Clone)]
pub struct Login {
    origin: String,
    pub(crate) client_id: String,
    pub(crate) secret: String,
    pub(crate) http: reqwest::Client,
    pub(crate) token_url: String,
    keys_url: String,
}

#[derive(Serialize, Clone)]
pub struct Member {
    pub id: Uuid,
    pub email: String,
    pub role: String,
}

pub(crate) fn random() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn normalize(input: &str) -> Result<String> {
    let email = input.trim().to_ascii_lowercase();
    let bad = Error::Bad("Enter a valid email address");
    let Some((local, domain)) = email.split_once('@') else {
        return Err(bad);
    };
    let valid = !local.is_empty()
        && local.len() <= 64
        && email.len() <= 254
        && local.is_ascii()
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^_`{|}~".contains(&b))
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && domain.contains('.')
        && domain.split('.').all(|s| {
            !s.is_empty()
                && s.len() <= 63
                && !s.starts_with('-')
                && !s.ends_with('-')
                && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        });
    if !valid {
        return Err(bad);
    }
    Ok(email)
}

impl Login {
    pub async fn configure(db: &PgPool, _demo: bool) -> anyhow::Result<Option<Self>> {
        let Ok(id) = env::var("WV_LOGIN_CLIENT_ID") else {
            ensure!(
                env::var_os("WV_LOGIN_CLIENT_SECRET").is_none(),
                "Missing WV_LOGIN_CLIENT_ID"
            );
            return Ok(None);
        };
        let secret = env::var("WV_LOGIN_CLIENT_SECRET")?;
        ensure!(
            !id.trim().is_empty() && !secret.trim().is_empty(),
            "Empty login credentials"
        );
        let origin = env::var("WV_PUBLIC_URL")?.trim_end_matches('/').to_owned();
        let url = reqwest::Url::parse(&origin)?;
        ensure!(
            url.origin().ascii_serialization() == origin
                && (url.scheme() == "https"
                    || (url.scheme() == "http"
                        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))),
            "WV_PUBLIC_URL must be an HTTPS origin or loopback HTTP origin"
        );
        let mut tx = db.begin().await?;
        sqlx::query("select pg_advisory_xact_lock(928322)")
            .execute(&mut *tx)
            .await?;
        if !sqlx::query_scalar::<_, bool>("select exists(select from core.users)")
            .fetch_one(&mut *tx)
            .await?
        {
            let first = normalize(
                &env::var("WV_FIRST_ADMIN_EMAIL")
                    .context("Set WV_FIRST_ADMIN_EMAIL for first startup")?,
            )
            .map_err(|_| anyhow::anyhow!("Invalid WV_FIRST_ADMIN_EMAIL"))?;
            sqlx::query("insert into core.users(id,email,role) values($1,$2,'admin')")
                .bind(Uuid::new_v4())
                .bind(first)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        let login = Self {
            origin,
            client_id: id,
            secret,
            http: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Timeout::from_secs(10))
                .build()?,
            token_url: "https://oauth2.googleapis.com/token".into(),
            keys_url: "https://www.googleapis.com/oauth2/v3/certs".into(),
        };
        // Local integration tests run a signing fixture with ephemeral RSA keys.
        // Release binaries can only exchange codes at Google's fixed endpoints.
        #[cfg(debug_assertions)]
        if _demo && login.client_id == "integration-test" {
            let port = env::var("WV_TEST_GOOGLE_PORT")?.parse::<u16>()?;
            return Ok(Some(Self {
                token_url: format!("http://127.0.0.1:{port}/token"),
                keys_url: format!("http://127.0.0.1:{port}/keys"),
                ..login
            }));
        }
        Ok(Some(login))
    }
    pub(crate) fn redirect(&self) -> String {
        format!("{}/auth/google/callback", self.origin)
    }
    fn prefix(&self) -> &str {
        if self.origin.starts_with("https://") {
            "__Host-"
        } else {
            ""
        }
    }
    pub(crate) fn cookie(&self, key: &str, value: &str, ttl: i32) -> axum::http::HeaderValue {
        // Only the short-lived browser binding must accompany Google's
        // cross-site POST. Keep the authenticated session SameSite=Lax.
        let attributes = match (self.prefix(), key) {
            ("", _) => "SameSite=Lax",
            (_, "login" | "search") => "SameSite=None; Secure",
            _ => "SameSite=Lax; Secure",
        };
        format!(
            "{}wv_{key}={value}; HttpOnly; Path=/; {attributes}; Max-Age={ttl}",
            self.prefix()
        )
        .parse()
        .unwrap()
    }
    pub(crate) fn get<'a>(&self, h: &'a HeaderMap, key: &str) -> Option<&'a str> {
        let name = format!("{}wv_{key}", self.prefix());
        h.get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|kv| kv.trim().split_once('='))
            .find_map(|(k, v)| {
                (k == name && v.len() == 64 && v.bytes().all(|b| b.is_ascii_hexdigit()))
                    .then_some(v)
            })
    }
    async fn exchange(&self, code: &str, verifier: &str, nonce: &str) -> anyhow::Result<Claims> {
        #[derive(Deserialize)]
        struct Tokens {
            id_token: String,
        }
        let token = self
            .http
            .post(&self.token_url)
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("client_secret", &self.secret),
                ("redirect_uri", &self.redirect()),
                ("code", code),
                ("code_verifier", verifier),
                ("grant_type", "authorization_code"),
            ])
            .send()
            .await?
            .error_for_status()?
            .json::<Tokens>()
            .await?
            .id_token;
        let header = decode_header(&token)?;
        ensure!(header.alg == Algorithm::RS256, "Wrong algorithm");
        let kid = header.kid.context("Missing key identifier")?;
        let keys = self
            .http
            .get(&self.keys_url)
            .send()
            .await?
            .error_for_status()?
            .json::<JwkSet>()
            .await?;
        let key = DecodingKey::from_jwk(keys.find(&kid).context("Unknown key")?)?;
        let mut rules = Validation::new(Algorithm::RS256);
        rules.set_audience(&[&self.client_id]);
        rules.set_issuer(&["https://accounts.google.com", "accounts.google.com"]);
        rules.set_required_spec_claims(&["iss", "aud", "exp", "sub"]);
        rules.validate_nbf = true;
        rules.leeway = 0;
        let claims = decode::<Claims>(&token, &key, &rules)?.claims;
        ensure!(
            claims.email_verified
                && claims.nonce == nonce
                && !claims.sub.is_empty()
                && claims.azp.as_ref().is_none_or(|azp| azp == &self.client_id),
            "Invalid identity"
        );
        Ok(claims)
    }
}
#[derive(Deserialize)]
struct Claims {
    sub: String,
    email: String,
    email_verified: bool,
    nonce: String,
    azp: Option<String>,
}

pub async fn start(State(a): State<App>) -> Result<Response> {
    a.limit("google-login", 100)?;
    let Some(login) = &a.login else {
        return Ok(Redirect::to("/").into_response());
    };
    let state = random();
    let nonce = random();
    let verifier = random();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    sqlx::query("insert into core.login_attempts values($1,$2,$3,now()+interval '10 minutes')")
        .bind(digest("state", &state))
        .bind(digest("verifier", &verifier))
        .bind(&nonce)
        .execute(&a.db)
        .await?;
    let mut url = reqwest::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", login.client_id.as_str()),
        ("redirect_uri", &login.redirect()),
        ("response_type", "code"),
        ("scope", "openid email"),
        ("prompt", "select_account"),
        ("state", &state),
        ("nonce", &nonce),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    // Keep single-use codes and state out of reverse-proxy query logs.
    if login.origin.starts_with("https://") {
        url.query_pairs_mut()
            .append_pair("response_mode", "form_post");
    }
    let mut response = Redirect::to(url.as_str()).into_response();
    response
        .headers_mut()
        .append(header::SET_COOKIE, login.cookie("login", &verifier, 600));
    Ok(response)
}
#[derive(Deserialize)]
pub struct Callback {
    state: Option<String>,
    code: Option<String>,
}

async fn finish(a: &App, login: &Login, h: &HeaderMap, query: Callback) -> Result<String> {
    let verifier = login.get(h, "login").ok_or(Error::Denied)?;
    let state = query.state.ok_or(Error::Denied)?;
    let nonce:String=sqlx::query_scalar("delete from core.login_attempts where digest=$1 and browser_digest=$2 and expires>now() returning nonce")
        .bind(digest("state",&state)).bind(digest("verifier",verifier)).fetch_optional(&a.db).await?.ok_or(Error::Denied)?;
    let claims = login
        .exchange(&query.code.ok_or(Error::Denied)?, verifier, &nonce)
        .await
        .map_err(|_| Error::Denied)?;
    let email = normalize(&claims.email)?;
    let mut tx = a.db.begin().await?;
    // An invitation can be claimed once. Subsequent logins must match the
    // same Google subject as well as the exact approved email.
    let id: Uuid = sqlx::query_scalar(
        "update core.users set google_sub=$2,last_login=now()
        where email=$1 and (google_sub is null or google_sub=$2) returning id",
    )
    .bind(email)
    .bind(claims.sub)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(Error::Denied)?;
    if let Some(old) = login.get(h, "session") {
        sqlx::query("delete from core.dashboard_sessions where digest=$1")
            .bind(digest("session", old))
            .execute(&mut *tx)
            .await?;
    }
    let token = random();
    sqlx::query("insert into core.dashboard_sessions values($1,$2,now()+interval '7 days')")
        .bind(digest("session", &token))
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(token)
}
pub async fn callback(
    State(a): State<App>,
    h: HeaderMap,
    axum::Form(query): axum::Form<Callback>,
) -> Response {
    if let Some(state) = query.state.as_deref().filter(|s| s.starts_with("search-")) {
        return search::callback(&a, &h, state, query.code).await;
    }
    let mut res = Redirect::to("/").into_response();
    if let Some(login) = &a.login {
        res.headers_mut()
            .append(header::SET_COOKIE, login.cookie("login", "", 0));
        if let Ok(token) = finish(&a, login, &h, query).await {
            res.headers_mut()
                .append(header::SET_COOKIE, login.cookie("session", &token, 604800));
        }
    }
    res
}

// Cookie requests require a custom header. No dashboard route supports
// cross-origin preflights. Bearer credentials have separate API-only scopes.
fn dashboard_request(login: &Login, h: &HeaderMap) -> Result<()> {
    if !h.get("x-world-view").is_some_and(|v| v == "dashboard")
        || h.get(header::ORIGIN)
            .is_some_and(|v| v.as_bytes() != login.origin.as_bytes())
        || h.get("sec-fetch-site").is_some_and(|v| v != "same-origin")
    {
        return Err(Error::Denied);
    }
    Ok(())
}
pub async fn member(a: &App, h: &HeaderMap) -> Result<Option<Member>> {
    let Some(login) = &a.login else {
        return Ok(None);
    };
    if h.contains_key(header::AUTHORIZATION) {
        return Ok(None);
    }
    let Some(token) = login.get(h, "session") else {
        return Ok(None);
    };
    dashboard_request(login, h)?;
    let row:Option<(Uuid,String,String)>=sqlx::query_as("select u.id,u.email,u.role from core.dashboard_sessions s join core.users u on u.id=s.user_id where s.digest=$1 and s.expires>now()")
        .bind(digest("session",token)).fetch_optional(&a.db).await?;
    Ok(row.map(|(id, email, role)| Member { id, email, role }))
}
pub async fn me(State(a): State<App>, h: HeaderMap) -> Result {
    Ok(Json(json!({"user":member(&a,&h).await?})))
}
pub async fn logout(State(a): State<App>, h: HeaderMap) -> Result<Response> {
    let login = a.login.as_ref().ok_or(Error::Denied)?;
    dashboard_request(login, &h)?;
    if let Some(token) = login.get(&h, "session") {
        sqlx::query("delete from core.dashboard_sessions where digest=$1")
            .bind(digest("session", token))
            .execute(&a.db)
            .await?;
    }
    let mut res = Json(json!(true)).into_response();
    for key in ["session", "login"] {
        res.headers_mut()
            .append(header::SET_COOKIE, login.cookie(key, "", 0));
    }
    Ok(res)
}

pub(crate) async fn admin(a: &App, h: &HeaderMap) -> Result<Member> {
    member(a, h)
        .await?
        .filter(|u| u.role == "admin")
        .ok_or(Error::Denied)
}
pub async fn users(State(a): State<App>, h: HeaderMap) -> Result {
    admin(&a, &h).await?;
    Ok(Json(sqlx::query_scalar("select coalesce(jsonb_agg(t order by email),'[]') from
       (select id,email,role,invited_at,last_login,google_sub is not null as active from core.users)t")
        .fetch_one(&a.db).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Invite {
    email: String,
    role: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    role: String,
}

async fn manage(
    a: &App,
    h: &HeaderMap,
    id: Option<Uuid>,
    email: Option<String>,
    role: Option<String>,
) -> Result {
    let who = admin(a, h).await?;
    if Some(who.id) == id {
        return Err(Error::Bad("Another admin must change your access"));
    }
    if let Some(role) = role.as_deref() {
        check(matches!(role, "admin" | "user"))?
    }
    let mut tx = a.db.begin().await?;
    // Serialize changes and recheck the caller after waiting. Two admins cannot
    // demote each other concurrently and leave the installation without an admin.
    sqlx::query("select pg_advisory_xact_lock(928322)")
        .execute(&mut *tx)
        .await?;
    let allowed: bool =
        sqlx::query_scalar("select exists(select from core.users where id=$1 and role='admin')")
            .bind(who.id)
            .fetch_one(&mut *tx)
            .await?;
    if !allowed {
        return Err(Error::Denied);
    }
    let target = id.unwrap_or_else(Uuid::new_v4);
    let action = match (id, role) {
        (None, Some(r)) => {
            let address = normalize(&email.ok_or(Error::Bad("Missing email"))?)?;
            sqlx::query("insert into core.users(id,email,role) values($1,$2,$3)")
                .bind(target)
                .bind(address)
                .bind(&r)
                .execute(&mut *tx)
                .await?;
            format!("invite {r}")
        }
        (Some(_), Some(r)) => {
            let result = sqlx::query("update core.users set role=$2 where id=$1")
                .bind(target)
                .bind(&r)
                .execute(&mut *tx)
                .await?;
            if result.rows_affected() == 0 {
                return Err(Error::Missing);
            }
            format!("set {r}")
        }
        (Some(_), None) => {
            let result = sqlx::query("delete from core.users where id=$1")
                .bind(target)
                .execute(&mut *tx)
                .await?;
            if result.rows_affected() == 0 {
                return Err(Error::Missing);
            }
            "remove user".into()
        }
        _ => return Err(Error::Bad("Missing role")),
    };
    sqlx::query("insert into core.audit(actor,action,subject) values($1,$2,$3)")
        .bind(who.id.to_string())
        .bind(action)
        .bind(target.to_string())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":target})))
}
pub async fn invite(State(a): State<App>, h: HeaderMap, Json(i): Json<Invite>) -> Result {
    manage(&a, &h, None, Some(i.email), Some(i.role)).await
}
pub async fn change(
    State(a): State<App>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
    Json(i): Json<Change>,
) -> Result {
    manage(&a, &h, Some(id), None, Some(i.role)).await
}
pub async fn remove(State(a): State<App>, h: HeaderMap, Path(id): Path<Uuid>) -> Result {
    manage(&a, &h, Some(id), None, None).await
}

// Search Console consent never issues a dashboard session. The browser must
// return to the initiating admin session to select a property and start imports.
use super::*;
use axum::{http::header, response::Redirect};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};

const SCOPE: &str = "https://www.googleapis.com/auth/webmasters.readonly";
const CONFIG: Error = Error::Bad("Configure WV_SEARCH_KEY to enable Search Console");
const FAILED: Error = Error::Bad("Could not authorise Search Console");
fn key() -> Result<aead::LessSafeKey> {
    let secret = env::var("WV_SEARCH_KEY").map_err(|_| CONFIG)?;
    if secret.len() != 64 || !secret.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(CONFIG);
    }
    let k =
        aead::UnboundKey::new(&aead::AES_256_GCM, &Sha256::digest(secret)).map_err(|_| CONFIG)?;
    Ok(aead::LessSafeKey::new(k))
}
fn seal(site: &str, token: &str) -> Result<Vec<u8>> {
    let mut nonce = [0; 12];
    SystemRandom::new().fill(&mut nonce).map_err(|_| FAILED)?;
    let mut data = token.as_bytes().to_vec();
    key()?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(site.as_bytes()),
            &mut data,
        )
        .map_err(|_| FAILED)?;
    data.extend(nonce);
    Ok(data)
}
pub fn open(site: &str, mut data: Vec<u8>) -> Result<String> {
    if data.len() < 28 {
        return Err(FAILED);
    }
    let split = data.len() - 12;
    let (body, nonce) = data.split_at_mut(split);
    let token = key()?
        .open_in_place(
            aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| FAILED)?,
            aead::Aad::from(site.as_bytes()),
            body,
        )
        .map_err(|_| FAILED)?;
    String::from_utf8(token.to_vec()).map_err(|_| FAILED)
}
pub fn sites_url(_login: &login::Login) -> String {
    #[cfg(debug_assertions)]
    if let Some(base) = _login
        .token_url
        .strip_suffix("/token")
        .filter(|s| s.starts_with("http://127.0.0.1:"))
    {
        return format!("{base}/webmasters/v3/sites");
    }
    "https://www.googleapis.com/webmasters/v3/sites".into()
}
async fn admin<'a>(a: &'a App, h: &HeaderMap) -> Result<(&'a login::Login, String, Uuid)> {
    let who = login::admin(a, h).await?;
    let login = a.login.as_ref().ok_or(Error::Denied)?;
    let session = digest("session", login.get(h, "session").ok_or(Error::Denied)?);
    Ok((login, session, who.id))
}
pub async fn start(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result<Response> {
    let (login, session, _) = admin(&a, &h).await?;
    key()?;
    policy(&a, &s).await?;
    a.limit("search-connect", 10)?;
    if google::file_search(&s)? {
        return Err(Error::Bad(
            "Search Console is managed by the server configuration",
        ));
    }
    let state = format!("search-{}", login::random());
    let verifier = login::random();
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier));
    sqlx::query("insert into core.search_attempts(session_hash,site,state_hash,verifier_hash,expires)
 values($1,$2,$3,$4,now()+interval '10 minutes') on conflict(session_hash) do update set
 site=excluded.site,state_hash=excluded.state_hash,verifier_hash=excluded.verifier_hash,expires=excluded.expires,properties=null,sealed=null")
 .bind(session).bind(s).bind(digest("search",&state)).bind(digest("verifier",&verifier)).execute(&a.db).await?;
    let mut url = reqwest::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    let redirect = login.redirect();
    url.query_pairs_mut().extend_pairs([
        ("client_id", login.client_id.as_str()),
        ("redirect_uri", &redirect),
        ("scope", SCOPE),
        ("response_type", "code"),
        ("access_type", "offline"),
        ("prompt", "consent select_account"),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    if redirect.starts_with("https://") {
        url.query_pairs_mut()
            .append_pair("response_mode", "form_post");
    }
    let mut r = Json(json!({"url":url.as_str()})).into_response();
    r.headers_mut()
        .append(header::SET_COOKIE, login.cookie("search", &verifier, 600));
    Ok(r)
}
async fn finish(
    a: &App,
    login: &login::Login,
    h: &HeaderMap,
    state: &str,
    code: Option<String>,
) -> Result<String> {
    let verifier = login.get(h, "search").ok_or(Error::Denied)?;
    let (s, session): (String, String) = sqlx::query_as(
        "update core.search_attempts t set state_hash=null
 from core.dashboard_sessions d join core.users u on u.id=d.user_id
 where d.digest=t.session_hash and u.role='admin' and d.expires>now() and t.expires>now()
 and t.state_hash=$1 and t.verifier_hash=$2 returning t.site,t.session_hash",
    )
    .bind(digest("search", state))
    .bind(digest("verifier", verifier))
    .fetch_optional(&a.db)
    .await?
    .ok_or(Error::Denied)?;
    if !crate::code(&s) {
        return Err(FAILED);
    }
    let Some(code) = code else {
        return Ok(format!("/?site={s}&search=cancelled"));
    };
    let (p, _) = policy(a, &s).await?;
    let token = login
        .http
        .post(&login.token_url)
        .form(&[
            ("client_id", login.client_id.as_str()),
            ("client_secret", &login.secret),
            ("redirect_uri", &login.redirect()),
            ("code", &code),
            ("code_verifier", verifier),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| FAILED)?
        .json::<Value>()
        .await
        .map_err(|_| FAILED)?;
    if !token["scope"]
        .as_str()
        .is_some_and(|v| v.split_whitespace().any(|s| s == SCOPE))
    {
        return Err(FAILED);
    }
    let refresh = token["refresh_token"].as_str().ok_or(FAILED)?;
    let listing = login
        .http
        .get(sites_url(login))
        .bearer_auth(token["access_token"].as_str().ok_or(FAILED)?)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| FAILED)?
        .json::<Value>()
        .await
        .map_err(|_| FAILED)?;
    let properties: Vec<_> = listing["siteEntry"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|v| {
            matches!(
                v["permissionLevel"].as_str(),
                Some("siteOwner" | "siteFullUser" | "siteRestrictedUser")
            )
        })
        .filter_map(|v| v["siteUrl"].as_str())
        .filter(|x| matches_host(x, &p.host))
        .collect();
    if properties.is_empty() {
        return Ok(format!("/?site={s}&search=missing"));
    }
    let saved=sqlx::query("update core.search_attempts set sealed=$1,properties=$2,expires=now()+interval '10 minutes' where session_hash=$3 and state_hash is null and verifier_hash=$4 and expires>now()")
 .bind(seal(&s,refresh)?).bind(properties).bind(session).bind(digest("verifier",verifier)).execute(&a.db).await?;
    check(saved.rows_affected() == 1)?;
    Ok(format!("/?site={s}&search=choose"))
}
pub fn matches_host(account: &str, host: &str) -> bool {
    account == format!("sc-domain:{host}")
        || account == format!("https://{host}/")
        || account == format!("http://{host}/")
}
pub async fn callback(a: &App, h: &HeaderMap, state: &str, code: Option<String>) -> Response {
    let Some(login) = &a.login else {
        return Error::Denied.into_response();
    };
    let path = finish(a, login, h, state, code)
        .await
        .unwrap_or_else(|_| "/?search=failed".into());
    let mut res = Redirect::to(&path).into_response();
    res.headers_mut()
        .append(header::SET_COOKIE, login.cookie("search", "", 0));
    res
}
pub async fn status(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result {
    let (_, session, _) = admin(&a, &h).await?;
    let info:Value=sqlx::query_scalar("select jsonb_build_object('account',c.account,'generative',c.generative,'queries',c.queries,
 'properties',coalesce((select properties from core.search_attempts where session_hash=$2 and site=$1 and expires>now()),'{}'::text[]),
 'refreshed',max(r.at) filter(where ok),'failed',count(*) filter(where not ok))
 from core.sites s left join marketing.search_connections c using(site)
 left join marketing.runs r on r.site=s.site and r.provider='search' and r.account=c.account
 where s.site=$1 group by s.site,c.account,c.generative,c.queries")
 .bind(&s).bind(session).fetch_one(&a.db).await?;
    let mut v = info;
    v["configured"] = json!(key().is_ok());
    v["file"] = json!(google::file_search(&s)?);
    Ok(Json(v))
}
#[derive(Deserialize)]
pub struct Choice {
    account: String,
    generative: bool,
    queries: bool,
    days: i64,
}
pub async fn save(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(choice): Json<Choice>,
) -> Result {
    let (_, session, who) = admin(&a, &h).await?;
    let (p, _) = policy(&a, &s).await?;
    check(
        matches_host(&choice.account, &p.host)
            && (1..=90).contains(&choice.days)
            && !google::file_search(&s)?,
    )?;
    let mut tx = a.db.begin().await?;
    let sealed:Vec<u8>=sqlx::query_scalar("delete from core.search_attempts where site=$1 and session_hash=$2 and expires>now() and $3=any(properties) returning sealed")
 .bind(&s).bind(session).bind(&choice.account).fetch_optional(&mut *tx).await?.ok_or(Error::Bad("Selection expired. Connect again."))?;
    open(&s, sealed.clone())?;
    let id = Uuid::new_v4();
    sqlx::query("insert into marketing.search_connections values($1,$2,$3,$4,$5,$6)
 on conflict(site) do update set id=excluded.id,account=excluded.account,sealed=excluded.sealed,generative=excluded.generative,queries=excluded.queries")
 .bind(&s).bind(id).bind(&choice.account).bind(sealed).bind(choice.generative).bind(choice.queries).execute(&mut *tx).await?;
    tx.commit().await?;
    audit(&a, &s, &who.to_string(), "search-connect", &choice.account).await?;
    google::initial(&a, &s, choice.days).await?;
    Ok(Json(json!(true)))
}
pub async fn disconnect(State(a): State<App>, Path(s): Path<String>, h: HeaderMap) -> Result {
    let (_, _, who) = admin(&a, &h).await?;
    let mut tx = a.db.begin().await?;
    sqlx::query("delete from core.search_attempts where site=$1")
        .bind(&s)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from marketing.search_connections where site=$1")
        .bind(&s)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    audit(&a, &s, &who.to_string(), "search-disconnect", "").await?;
    Ok(Json(json!(true)))
}

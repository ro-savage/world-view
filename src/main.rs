use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::{
    collections::HashMap,
    env,
    sync::{Arc, Mutex},
};
use tower_http::{
    compression::CompressionLayer,
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};
use uuid::Uuid;
mod admin;
mod collect;
mod delivery;
mod google;
mod login;
mod replay;
mod report;
mod search;
mod titles;
use admin::*;
mod geo;
use geo::Geo;
#[derive(Clone)]
struct App {
    db: PgPool,
    reads: PgPool,
    root: String,
    login: Option<login::Login>,
    demo: bool,
    geo: Option<Arc<Geo>>,
    proxy: Option<String>,
    imports: Arc<Mutex<HashMap<String, usize>>>,
    limits: Arc<Mutex<HashMap<String, (i64, u32)>>>,
    slots: Arc<tokio::sync::Semaphore>,
}
#[derive(Debug)]
enum Error {
    Bad(&'static str),
    Denied,
    Missing,
    Busy,
    Db(sqlx::Error),
}
impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        Self::Db(e)
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (s, msg) = match self {
            Self::Bad(m) => (400, m),
            Self::Denied => (403, "Access denied"),
            Self::Missing => (404, "Unavailable"),
            Self::Busy => (429, "Try later"),
            Self::Db(e) => {
                if let Some(d) = e.as_database_error() {
                    if d.is_unique_violation() {
                        return (StatusCode::CONFLICT, "Already exists").into_response();
                    }
                    eprintln!("database error code {:?}", d.code());
                } else {
                    eprintln!("database unavailable or invalid query result")
                }
                (503, "Database unavailable")
            }
        };
        (StatusCode::from_u16(s).unwrap(), msg).into_response()
    }
}
type Result<T = Json<Value>> = std::result::Result<T, Error>;
fn check(ok: bool) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(Error::Bad("Invalid data"))
    }
}
fn digest(site: &str, key: &str) -> String {
    format!("{:x}", Sha256::digest(format!("{site}:{key}")))
}
fn code(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
impl App {
    fn limit(&self, group: &str, n: u32) -> Result<()> {
        let mut map = self.limits.lock().unwrap();
        let now = Utc::now().timestamp() / 10;
        if map.len() > 5000 {
            map.retain(|_, x| x.0 == now);
            if map.len() > 5000 {
                return Err(Error::Busy);
            }
        }
        let bucket = map.entry(group.into()).or_default();
        if bucket.0 != now {
            *bucket = (now, 0)
        }
        bucket.1 += 1;
        if bucket.1 > n {
            Err(Error::Busy)
        } else {
            Ok(())
        }
    }
}
async fn pool(url: &str, size: u32, timeout: u32) -> anyhow::Result<PgPool> {
    Ok(sqlx::postgres::PgPoolOptions::new().max_connections(size)
 .acquire_timeout(std::time::Duration::from_secs(4))
 .after_connect(move|c,_|Box::pin(async move{
 sqlx::Executor::execute(c,format!("set time zone 'UTC'; set statement_timeout='{timeout}s'; set lock_timeout='3s'; set idle_in_transaction_session_timeout='10s';").as_str()).await?; Ok(())}))
 .connect(url).await?)
}
#[tokio::main(worker_threads = 2)]
async fn main() -> anyhow::Result<()> {
    let url = env::var("DATABASE_URL")?;
    let demo = env::var("WV_DEMO").as_deref() == Ok("1");
    let bind = env::var("WV_BIND").unwrap_or("127.0.0.1:7340".into());
    let root = env::var("WV_ADMIN_KEY").unwrap_or_default();
    anyhow::ensure!(
        !demo || bind.starts_with("127.0.0.1:"),
        "Demo is loopback only"
    );
    anyhow::ensure!(
        root.is_empty() || root.len() >= 32,
        "Set a random WV_ADMIN_KEY of at least 32 characters"
    );
    anyhow::ensure!(
        demo || !root.is_empty() || env::var_os("WV_LOGIN_CLIENT_ID").is_some(),
        "Configure Google login or a server API key"
    );
    let proxy = env::var("WV_PROXY_KEY").ok();
    anyhow::ensure!(
        proxy.as_ref().is_none_or(|key| key.len() >= 32),
        "WV_PROXY_KEY must have at least 32 characters"
    );
    let geo = Geo::load(proxy.is_some()).await?;
    let db = pool(&url, 5, 8).await?;
    let reads = pool(&url, 3, 25).await?;
    sqlx::raw_sql(concat!(
        include_str!("../sql/init.sql"),
        include_str!("../sql/standalone.sql"),
        include_str!("../sql/login.sql")
    ))
    .execute(&reads)
    .await?;
    let mode:bool=sqlx::query_scalar("insert into core.environment values(true,$1) on conflict(singleton) do update set singleton=true returning demo").bind(demo).fetch_one(&reads).await?;
    anyhow::ensure!(
        mode == demo,
        "Demo and production databases must be separate"
    );
    if demo {
        sqlx::raw_sql(include_str!("../sql/demo.sql"))
            .execute(&reads)
            .await?;
        replay::seed(&reads).await?;
    }
    let login = login::Login::configure(&db, demo).await?;
    if login.is_none() {
        eprintln!(
            "Google sign-in is unavailable. Configure WV_LOGIN_CLIENT_ID, WV_LOGIN_CLIENT_SECRET, WV_PUBLIC_URL and WV_FIRST_ADMIN_EMAIL."
        )
    }
    let app = App {
        login,
        db,
        reads,
        demo,
        root,
        proxy,
        geo,
        imports: Default::default(),
        limits: Default::default(),
        slots: Arc::new(tokio::sync::Semaphore::new(2)),
    };
    report::maintain(&app)
        .await
        .map_err(|e| anyhow::anyhow!("{e:?}"))?;
    if env::args().nth(1).as_deref() == Some("maintain") {
        return Ok(());
    }
    tokio::spawn(titles::worker(app.clone()));
    let jobs = app.clone();
    tokio::spawn(async move {
        loop {
            google::scheduled(&jobs).await;
            tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
            if report::maintain(&jobs).await.is_err() {
                eprintln!("maintenance failed")
            }
        }
    });
    let mut router = Router::new()
        .route(
            "/health",
            get(async |State(a): State<App>| -> Result<StatusCode> {
                sqlx::query("select 1").execute(&a.db).await?;
                Ok(StatusCode::NO_CONTENT)
            }),
        )
        .route("/wv/{site}/config", get(config))
        .route(
            "/wv/{site}/collect",
            post(collect::ingest)
                .options(delivery::preflight)
                .layer(DefaultBodyLimit::max(32768)),
        )
        .route(
            "/wv/{site}/record",
            post(replay::upload)
                .options(delivery::preflight)
                .layer(DefaultBodyLimit::max(512000)),
        )
        .route(
            "/wv/{site}/forget",
            post(collect::forget).options(delivery::preflight),
        )
        .route("/auth/google", get(login::start))
        .route(
            "/auth/google/callback",
            get(login::callback)
                .post(login::callback)
                .layer(DefaultBodyLimit::max(16384)),
        )
        .route("/api/v1/me", get(login::me))
        .route("/api/v1/logout", post(login::logout))
        .route("/api/v1/users", get(login::users).post(login::invite))
        .route(
            "/api/v1/users/{id}",
            put(login::change).delete(login::remove),
        )
        .route("/api/v1/portfolio", post(report::portfolio))
        .route("/api/v1/sites", get(sites).post(create))
        .route("/api/v1/{site}/settings", get(settings).put(update))
        .route("/api/v1/{site}/grants/{actor}", put(grant).delete(revoke))
        .route("/api/v1/{site}/goals", post(goal))
        .route("/api/v1/{site}/goal-breakdown", post(report::goals))
        .route("/api/v1/{site}/heatmap", post(replay::heatmap))
        .route("/api/v1/{site}/outcomes", post(outcome))
        .route("/api/v1/{site}/saved", post(save).delete(unsave))
        .route("/api/v1/{site}/report", post(report::stats))
        .route("/api/v1/{site}/live", get(report::live))
        .route("/api/v1/{site}/sessions", post(report::sessions))
        .route("/api/v1/{site}/standalone", post(replay::list))
        .route(
            "/api/v1/{site}/history/{browser}",
            get(report::history).delete(report::erase),
        )
        .route(
            "/api/v1/{site}/replay/{view}",
            get(replay::read).delete(replay::remove),
        )
        .route(
            "/api/v1/{site}/search-console",
            get(search::status)
                .post(search::start)
                .put(search::save)
                .delete(search::disconnect),
        )
        .route("/api/v1/{site}/marketing", post(google::report))
        .route("/api/v1/{site}/sync", post(google::sync));
    if demo {
        router = router.nest_service("/lab", ServeDir::new("dist/lab"));
    }
    let router = router
        .route_service(
            "/sites/{site}/{page}",
            ServeFile::new("dist/public/index.html"),
        )
        .fallback_service(ServeDir::new("dist/public"))
        .layer(axum::middleware::map_response(async |mut r: Response| {
            if r.status() == StatusCode::UNPROCESSABLE_ENTITY {
                r = (StatusCode::BAD_REQUEST, "Invalid fields").into_response()
            }
            let cache = match r
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
            {
                Some(t) if t.contains("javascript") || t.starts_with("font/") => {
                    "public, max-age=300"
                }
                _ => "no-store",
            };
            r.headers_mut().insert(
                "cache-control",
                cache.parse::<axum::http::HeaderValue>().unwrap(),
            );
            r
        }))
        .layer(axum::middleware::from_fn(delivery::cors))
        .layer(CompressionLayer::new())
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::X_FRAME_OPTIONS,
            "SAMEORIGIN".parse::<axum::http::HeaderValue>().unwrap(),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::REFERRER_POLICY,
            "no-referrer".parse::<axum::http::HeaderValue>().unwrap(),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            "nosniff".parse::<axum::http::HeaderValue>().unwrap(),
        ))
        .with_state(app);
    let socket = tokio::net::TcpListener::bind(&bind).await?;
    println!("World View listening on {bind}");
    axum::serve(
        socket,
        router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        #[cfg(unix)]
        {
            let mut term =
                tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                    .expect("SIGTERM");
            tokio::select! {_=tokio::signal::ctrl_c()=>(),_=term.recv()=>()}
        }
        #[cfg(not(unix))]
        let _ = tokio::signal::ctrl_c().await;
    })
    .await?;
    Ok(())
}

// Only the three public browser assets are shared freely. All site-specific
// responses require the configured website origin for direct (CORS) delivery.
use super::*;
use axum::{
    extract::Request,
    http::{Method, header},
    middleware::Next,
};

fn parse_origin(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(value).ok()?;
    let host = url.host_str()?;
    let local = host == "127.0.0.1" || host == "localhost" || host.ends_with(".localhost");
    if url.origin().ascii_serialization() != value
        || !(url.scheme() == "https" || local && url.scheme() == "http")
    {
        return None;
    }
    Some(url)
}
pub fn validate(p: &Policy) -> Result<()> {
    if p.collector.is_empty() {
        return check(p.website_origin.is_empty());
    }
    check(parse_origin(&p.collector).is_some())?;
    if !p.website_origin.is_empty() {
        check(parse_origin(&p.website_origin).is_some_and(|url| url.host_str() == Some(&p.host)))?;
    }
    Ok(())
}
pub fn direct(headers: &HeaderMap, p: &Policy) -> Result<()> {
    let allowed = if p.website_origin.is_empty() {
        format!("https://{}", p.host)
    } else {
        p.website_origin.clone()
    };
    if p.collector.is_empty()
        || headers.get(header::ORIGIN).and_then(|x| x.to_str().ok()) != Some(&allowed)
    {
        return Err(Error::Denied);
    }
    Ok(())
}
pub async fn preflight(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
) -> Result<StatusCode> {
    a.limit("preflight", 4000)?;
    let (p, _) = policy(&a, &s).await?;
    direct(&h, &p)?;
    check(
        h.get(header::ACCESS_CONTROL_REQUEST_METHOD)
            .is_some_and(|m| m == "POST"),
    )?;
    if let Some(raw) = h.get(header::ACCESS_CONTROL_REQUEST_HEADERS) {
        check(raw.to_str().is_ok_and(|v| {
            v.split(',')
                .all(|k| k.trim().eq_ignore_ascii_case("content-type"))
        }))?
    }
    Ok(StatusCode::NO_CONTENT)
}
pub async fn cors(req: Request, next: Next) -> Response {
    let asset = matches!(
        req.uri().path(),
        "/wv/worldview.js" | "/wv/worldview-rp.js" | "/wv/record.js"
    );
    let site_route = matches!(
        req.uri().path().split('/').collect::<Vec<_>>().as_slice(),
        ["", "wv", _, "collect" | "record" | "forget" | "config"]
    );
    let preflight = req.method() == Method::OPTIONS;
    let from = req.headers().get(header::ORIGIN).cloned();
    let mut response = next.run(req).await;
    if !response.status().is_success() {
        return response;
    }
    let out = response.headers_mut();
    if asset {
        out.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    } else if site_route && let Some(from) = from {
        // The handlers validate Origin before a successful response. Never opt in
        // to cookies, authorization or CORS for any private API.
        out.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, from);
        out.append(header::VARY, "Origin".parse().unwrap());
        if preflight {
            out.insert(
                header::ACCESS_CONTROL_ALLOW_METHODS,
                "POST".parse().unwrap(),
            );
            out.insert(
                header::ACCESS_CONTROL_ALLOW_HEADERS,
                "Content-Type".parse().unwrap(),
            );
            out.insert(header::ACCESS_CONTROL_MAX_AGE, "600".parse().unwrap());
        }
    }
    response
}

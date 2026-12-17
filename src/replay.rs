use super::*;
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use std::io::Read;
// v1 uses dictionary text. v2 also permits bounded, inert public copy on
// text nodes, and boolean select state. No HTML, URLs or DOM attributes
// are interpreted from text. Keep existing tag indices stable for playback.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: i32,
    tag: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    text: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    copy: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    selected: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    multiple: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    classes: Vec<u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    children: Vec<Node>,
}
impl Node {
    fn valid(&self, p: &Policy, format: u8) -> bool {
        self.id > 0
            && self.tag < if format == 1 { 60 } else { 63 }
            && self.copy.as_ref().is_none_or(|s| {
                format == 2
                    && self.tag == 2
                    && self.text.is_none()
                    && s.len() <= 64000
                    && !s.chars().any(char::is_control)
            })
            && self.selected.is_none_or(|_| self.tag == 61)
            && self.multiple.is_none_or(|_| self.tag == 60)
            && (self.tag != 2 || self.children.is_empty())
            && self.text.is_none_or(|x| usize::from(x) < p.words.len())
            && self
                .classes
                .iter()
                .all(|&i| usize::from(i) < p.classes.len())
            && self.children.iter().all(|n| n.valid(p, format))
    }
}
#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", deny_unknown_fields)]
enum Change {
    Snapshot {
        root: Node,
        width: u16,
        height: u16,
        x: i32,
        y: i32,
    },
    Patch {
        add: Vec<(i32, Option<i32>, Node)>,
        remove: Vec<(i32, i32)>,
        classes: Vec<(i32, Vec<u16>)>,
        text: Vec<(i32, Option<u16>)>,
    },
    Scroll {
        id: i32,
        x: i32,
        y: i32,
    },
    Click {
        id: i32,
        x: i32,
        y: i32,
    },
    Move {
        id: i32,
        x: i32,
        y: i32,
    },
    Resize {
        width: u16,
        height: u16,
    },
    Selection {
        options: Vec<(i32, bool)>,
    },
    End,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    ms: u32,
    change: Change,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Segment {
    route: String,
    page: Option<String>,
    tab: Uuid,
    parent: Option<Uuid>,
    at: i64,
    score: u8,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Packet {
    segment: Option<Segment>,
    v: u8,
    id: Uuid,
    token: Uuid,
    version: i32,
    seq: i32,
    frames: Vec<Frame>,
}
impl Packet {
    fn valid(&self, p: &Policy) -> bool {
        if !matches!(self.v, 1 | 2)
            || self.frames.is_empty()
            || self.frames.len() > 1500
            || !(0..360).contains(&self.seq)
        {
            return false;
        }
        let mut prev = 0;
        for (i, f) in self.frames.iter().enumerate() {
            if f.ms < prev
                || f.ms > 1800000
                || matches!(f.change, Change::Snapshot { .. }) != (self.seq == 0 && i == 0)
            {
                return false;
            }
            let valid = match &f.change {
                Change::Snapshot {
                    root,
                    width,
                    height,
                    ..
                } => {
                    root.tag == 0
                        && root.valid(p, self.v)
                        && *width > 0
                        && *height > 0
                        && *width <= 10000
                        && *height <= 10000
                }
                Change::Patch {
                    add, classes, text, ..
                } => {
                    add.iter().all(|(_, _, n)| n.valid(p, self.v))
                        && classes
                            .iter()
                            .all(|(_, list)| list.iter().all(|&c| usize::from(c) < p.classes.len()))
                        && text
                            .iter()
                            .all(|(_, t)| t.is_none_or(|x| usize::from(x) < p.words.len()))
                }
                Change::Selection { options } => {
                    self.v == 2
                        && !options.is_empty()
                        && options.len() <= 4096
                        && options.iter().all(|(id, _)| *id > 0)
                }
                Change::End => i + 1 == self.frames.len(),
                _ => true,
            };
            if !valid {
                return false;
            }
            prev = f.ms
        }
        true
    }
}
pub async fn upload(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    body: axum::body::Bytes,
) -> Result<StatusCode> {
    let _slot = a.slots.try_acquire().map_err(|_| Error::Busy)?;
    a.limit("replay", 600)?;
    let (p, v) = policy(&a, &s).await?;
    origin(&a, &h, &p)?;
    check(p.replay)?;
    if collect::bot(
        h.get("user-agent")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default(),
    ) {
        return Ok(StatusCode::NO_CONTENT);
    }
    let mut plain = Vec::new();
    if body.starts_with(&[31, 139]) {
        GzDecoder::new(body.as_ref())
            .take(512001)
            .read_to_end(&mut plain)
            .map_err(|_| Error::Bad("Compression"))?;
    } else {
        plain.extend_from_slice(&body)
    }
    check(plain.len() <= 512000)?;
    let packet: Packet =
        serde_json::from_slice(&plain).map_err(|_| Error::Bad("Invalid recording"))?;
    check(packet.version == v && packet.valid(&p))?;
    let last = packet.frames.last().unwrap();
    let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
    serde_json::to_writer(&mut enc, &packet.frames).map_err(|_| Error::Bad("Encoding"))?;
    let payload = enc.finish().map_err(|_| Error::Busy)?;
    check(payload.len() < 110000)?;
    let mut tx = a.reads.begin().await?;
    let statement = if let Some(seg) = &packet.segment {
        let at = DateTime::from_timestamp_millis(seg.at).ok_or(Error::Bad("Timestamp"))?;
        check(at < Utc::now() + Duration::minutes(1) && at > Utc::now() - Duration::minutes(35))?;
        let page = seg.page.as_ref().unwrap_or(&seg.route);
        if seg.page.is_some() || p.numeric_pages.contains(&seg.route) {
            check(p.approved_page(&seg.route, page))?
        }
        if seg.score >= p.rate_for(&seg.route) || p.denied(page) {
            return Err(Error::Denied);
        }
        let session = digest(&s, &packet.token.to_string());
        sqlx::query("select pg_advisory_xact_lock(hashtextextended($1,3))")
            .bind(&session)
            .execute(&mut *tx)
            .await?;
        sqlx::query("insert into replay.standalone(site,id,version,digest,tab,parent,at,page)
         select $1,$2,$3,$4,$5,$6,$7,$8 where not exists(select from traffic.views where site=$1 and id=$2)
         and not exists(select from replay.revoked where site=$1 and digest=$4)
         on conflict do nothing")
        .bind(&s).bind(packet.id).bind(v).bind(&session).bind(seg.tab).bind(seg.parent).bind(at).bind(page).execute(&mut *tx).await?;
        let owner:Option<Uuid>=sqlx::query_scalar("select id from replay.standalone where site=$1 and id=$2 and digest=$3 and version=$4 and not withdrawn and page=$5 and at=$6 for update")
        .bind(&s).bind(packet.id).bind(session).bind(v).bind(page).bind(at).fetch_optional(&mut *tx).await?;
        if owner.is_none() {
            return Err(Error::Denied);
        }
        "insert into replay.parts(site,view_id,seq,payload,duration,final) select $1,$2,$3,$4,$5,$6 where (select coalesce(sum(octet_length(payload)),0) from replay.parts where site=$1 and view_id=$2)<4000000 on conflict do nothing"
    } else {
        let route:Option<String>=sqlx::query_scalar("select route from traffic.views p join traffic.visits v using(site,visit) join core.browsers b using(site,browser) where p.site=$1 and p.id=$2 and b.digest=$3 and p.selected and not p.withdrawn and p.version=$4 and p.at>now()-interval '35 minutes' for update of p")
 .bind(&s).bind(packet.id).bind(digest(&s,&packet.token.to_string())).bind(v).fetch_optional(&mut *tx).await?;
        if !route.is_some_and(|r| p.rate_for(&r) > 0) {
            return Err(Error::Denied);
        }
        "insert into replay.chunks(site,view_id,seq,payload,duration,final) select $1,$2,$3,$4,$5,$6 where (select coalesce(sum(octet_length(payload)),0) from replay.chunks where site=$1 and view_id=$2)<4000000 on conflict do nothing"
    };
    sqlx::query(statement)
        .bind(&s)
        .bind(packet.id)
        .bind(packet.seq)
        .bind(payload)
        .bind(last.ms as i32)
        .bind(matches!(last.change, Change::End))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize, Default)]
#[serde(default)]
pub struct ReadOptions {
    clip: bool,
}

pub async fn read(
    Query(options): Query<ReadOptions>,
    State(a): State<App>,
    Path((s, id)): Path<(String, Uuid)>,
    h: HeaderMap,
) -> Result {
    let who = auth(&a, &h, &s, "reviewer").await?;
    let _slot = a.slots.try_acquire().map_err(|_| Error::Busy)?;
    audit(&a, &s, &who, "play", &id.to_string()).await?;
    let (manifest,standalone,group):(Value,bool,String)=sqlx::query_as(
       "select jsonb_build_object('css',config->'css','words',config->'words','classes',config->'classes','page',page,'at',at),standalone,grouping_key
        from replay.segments join core.policies using(site,version) where site=$1 and id=$2 and not withdrawn and grouping_key is not null and at>now()-interval '7 days' order by standalone limit 1")
        .bind(&s).bind(id).fetch_optional(&a.reads).await?.ok_or(Error::Missing)?;
    let chunks: Vec<(i32, Vec<u8>, bool)> = sqlx::query_as(
        "select seq,payload,final from replay.chunks where site=$1 and view_id=$2 and not $3
         union all select seq,payload,final from replay.parts where site=$1 and view_id=$2 and $3 order by seq",
    ).bind(&s).bind(id).bind(standalone).fetch_all(&a.reads).await?;
    let mut frames = vec![];
    let mut complete = false;
    let mut bytes = 0;
    for (i, (n, b, last)) in chunks.into_iter().enumerate() {
        if n != i as i32 || complete {
            complete = false;
            break;
        }
        let mut data = Vec::new();
        GzDecoder::new(b.as_slice())
            .take(512001)
            .read_to_end(&mut data)
            .map_err(|_| Error::Missing)?;
        bytes += data.len();
        if bytes > 12_000_000 {
            break;
        }
        let mut batch: Vec<Frame> = serde_json::from_slice(&data).map_err(|_| Error::Missing)?;
        frames.append(&mut batch);
        complete = last;
    }
    if frames.is_empty() {
        return Err(Error::Missing);
    }
    let mut result =
        json!({"manifest":manifest,"frames":frames,"complete":complete,"recorder":"rrweb 2.4.0"});
    if !options.clip {
        result["segments"] = sqlx::query_scalar(include_str!("../sql/replay-timeline.sql"))
            .bind(&s)
            .bind(standalone)
            .bind(group)
            .fetch_one(&a.reads)
            .await?;
    }
    Ok(Json(result))
}
pub async fn remove(
    State(a): State<App>,
    Path((s, id)): Path<(String, Uuid)>,
    h: HeaderMap,
) -> Result {
    let who = auth(&a, &h, &s, "reviewer").await?;
    audit(&a, &s, &who, "delete replay", &id.to_string()).await?;
    sqlx::query("with unlinked as (update replay.standalone set withdrawn=true where site=$1 and id=$2 returning id),
       purged as (delete from replay.parts where site=$1 and view_id in(select id from unlinked)),
       removed as (update traffic.views set withdrawn=true where site=$1 and id=$2 returning id) delete from replay.chunks where site=$1 and view_id in(select id from removed)").bind(s).bind(id).execute(&a.db).await?;
    Ok(Json(json!(true)))
}

pub async fn seed(db: &PgPool) -> anyhow::Result<()> {
    use std::io::Write;
    let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
    enc.write_all(include_bytes!("../sql/fixture.json"))?;
    sqlx::query("insert into replay.chunks(site,view_id,seq,payload,duration,final) select site,id,0,$1,2480,true from traffic.views where site='events' and id=md5('demo-recording')::uuid and not withdrawn and at>now()-interval '7 days' on conflict do nothing").bind(enc.finish()?).execute(db).await?;
    Ok(())
}

pub async fn list(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(range): Json<report::Range>,
) -> Result {
    let actor = auth(&a, &h, &s, "reviewer").await?;
    let (lo, hi) = range.dates(&a, &s).await?;
    audit(&a, &s, &actor, "standalone recordings", "").await?;
    Ok(Json(
        sqlx::query_scalar(include_str!("../sql/standalone-list.sql"))
            .bind(s)
            .bind(lo)
            .bind(hi)
            .bind(range.offset)
            .fetch_one(&a.reads)
            .await?,
    ))
}

// Only coarse viewport bins cross the API. Never include DOM text or input values.
#[derive(Default, Clone, Copy, Serialize)]
struct Bin {
    count: u32,
    repeats: u32,
    top: u32,
}
#[derive(Default)]
struct Viewport {
    width: i32,
    height: i32,
    scrolled: bool,
    previous: Option<(u32, i32, i32, u32)>,
}
impl Viewport {
    fn apply(&mut self, f: Frame, bins: &mut [Bin]) {
        match f.change {
            Change::Snapshot {
                width,
                height,
                x,
                y,
                ..
            } => {
                self.width = width.into();
                self.height = height.into();
                self.scrolled = x != 0 || y != 0;
            }
            Change::Resize { width, height } => {
                self.width = width.into();
                self.height = height.into();
                self.scrolled = true;
                self.previous = None;
            }
            Change::Scroll { .. } => {
                self.scrolled = true;
                self.previous = None;
            }
            Change::Click { x, y, .. }
                if (0..self.width).contains(&x) && (0..self.height).contains(&y) =>
            {
                let cell = &mut bins[((y * 16 / self.height) * 20 + x * 20 / self.width) as usize];
                cell.count += 1;
                if !self.scrolled {
                    cell.top += 1
                }
                let (start, px, py, streak) = match self.previous {
                    Some((start, px, py, n))
                        if f.ms.abs_diff(start) <= 1000
                            && (px - x).abs() <= 32
                            && (py - y).abs() <= 32 =>
                    {
                        (start, px, py, n + 1)
                    }
                    _ => (f.ms, x, y, 1),
                };
                if streak == 3 {
                    cell.repeats += 1
                }
                self.previous = Some((start, px, py, streak));
            }
            _ => {}
        }
    }
}
pub async fn heatmap(
    State(a): State<App>,
    Path(s): Path<String>,
    h: HeaderMap,
    Json(r): Json<report::Range>,
) -> Result {
    let who = auth(&a, &h, &s, "reviewer").await?;
    let (lo, hi) = r.dates(&a, &s).await?;
    let device = r.device.ok_or(Error::Bad("Choose device"))?;
    let page = r.page.ok_or(Error::Bad("Choose page"))?;
    check(
        matches!(device.as_str(), "Mobile" | "Desktop" | "Tablet")
            && page.starts_with('/')
            && page.len() < 300,
    )?;
    let slot = a
        .slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Busy)?;
    audit(&a, &s, &who, "heatmap", &device).await?;
    let rows = sqlx::query(concat!(
        include_str!("../sql/base.sql"),
        include_str!("../sql/heatmap.sql")
    ))
    .bind(&s)
    .bind(lo)
    .bind(hi)
    .bind(json!(r.filters))
    .bind(None::<NaiveDate>)
    .bind(None::<NaiveDate>)
    .bind(&page)
    .bind(device)
    .fetch_all(&a.reads)
    .await?;
    // Decode on the bounded blocking pool, keeping the ingestion workers free.
    tokio::task::spawn_blocking(move || {
        let _slot = slot;
        aggregate_heatmap(rows)
    })
    .await
    .map_err(|_| Error::Busy)?
}
fn aggregate_heatmap(rows: Vec<sqlx::postgres::PgRow>) -> Result {
    let mut bins = [Bin::default(); 320];
    let mut scroll = Value::Null;
    let mut screen = Viewport::default();
    let mut sample = None;
    let mut current = None;
    let mut next = 0;
    let mut views = 0;
    let mut bytes = 0;
    for row in rows {
        let Some(id) = row.get::<Option<Uuid>, _>(0) else {
            scroll = row.get(4);
            continue;
        };
        let seq: i32 = row.get(1);
        if current != Some(id) {
            current = Some(id);
            next = 0;
            screen = Viewport::default();
        }
        if seq != next {
            continue;
        }
        let mut plain = Vec::new();
        GzDecoder::new(row.get::<&[u8], _>(2))
            .take(512001)
            .read_to_end(&mut plain)
            .map_err(|_| Error::Missing)?;
        bytes += plain.len();
        if bytes > 32_000_000 {
            break;
        }
        let frames: Vec<Frame> = serde_json::from_slice(&plain).map_err(|_| Error::Missing)?;
        if seq == 0 {
            views += 1
        }
        for f in frames {
            screen.apply(f, &mut bins);
            if sample.is_none() && screen.width > 0 && !screen.scrolled {
                sample = Some(json!({"id":id,"width":screen.width,"height":screen.height}));
            }
        }
        next = if row.get::<bool, _>(3) { -1 } else { seq + 1 };
    }
    let cells: Vec<_> = bins
        .iter()
        .enumerate()
        .filter(|(_, v)| v.count > 0)
        .map(|(i, v)| json!({"x":i%20,"y":i/20,"count":v.count,"repeats":v.repeats,"top":v.top}))
        .collect();
    Ok(Json(
        json!({"cells":cells,"sample":sample,"scroll":scroll,"recordings":views,"clicks":bins.iter().map(|b|b.count).sum::<u32>(),"repeats":bins.iter().map(|b|b.repeats).sum::<u32>()}),
    ))
}

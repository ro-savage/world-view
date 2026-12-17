// Lookup is local. The only output is a coarse location, never the source IP.
use super::*;
use ipnetwork::IpNetwork;
use std::{collections::HashSet, net::IpAddr};

pub struct Geo {
    db: maxminddb::Reader<Vec<u8>>,
    edges: Vec<IpNetwork>,
    proxies: HashSet<IpAddr>,
}

impl Geo {
    pub async fn load(keyed: bool) -> anyhow::Result<Option<Arc<Self>>> {
        let Ok(path) = env::var("WV_MMDB") else {
            return Ok(None);
        };
        let mut proxies = HashSet::new();
        let mut edges = vec![];
        if let Ok(host) = env::var("WV_EDGE_PROXY") {
            proxies.extend(
                tokio::net::lookup_host((host.as_str(), 80))
                    .await?
                    .map(|s| s.ip().to_canonical()),
            );
            edges = std::fs::read_to_string(env::var("WV_CLOUDFLARE_RANGES")?)?
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(|l| l.trim().parse())
                .collect::<std::result::Result<_, _>>()?;
            anyhow::ensure!(
                !proxies.is_empty()
                    && !edges.is_empty()
                    && edges.iter().all(|n: &IpNetwork| n.prefix() >= 8),
                "Missing or invalid trusted proxy configuration"
            );
        }
        anyhow::ensure!(
            keyed || !proxies.is_empty(),
            "WV_MMDB needs a trusted proxy"
        );
        let db = maxminddb::Reader::open_readfile(path)?;
        Ok(Some(Arc::new(Self { db, edges, proxies })))
    }
    pub fn location(&self, h: &HeaderMap, peer: IpAddr, keyed: bool, t: &mut Value) {
        let mut country = None;
        let ip = if keyed {
            single_ip(h, "x-wv-ip")
        } else {
            let Some(edge) = trusted_edge(h, peer, &self.proxies, &self.edges) else {
                return;
            };
            country = edge.1;
            edge.0
        };
        let row = ip.and_then(|ip| self.db.lookup::<Value>(ip).ok().flatten());
        let place = coarse(row.as_ref(), country);
        for (k, v) in place {
            t[k] = v
        }
    }
}
fn single_ip(h: &HeaderMap, name: &str) -> Option<IpAddr> {
    let mut all = h.get_all(name).iter();
    let ip = all.next()?.to_str().ok()?.parse::<IpAddr>().ok()?;
    if all.next().is_some() {
        return None;
    }
    Some(ip.to_canonical())
}
fn trusted_edge<'a>(
    h: &'a HeaderMap,
    peer: IpAddr,
    proxies: &HashSet<IpAddr>,
    edges: &[IpNetwork],
) -> Option<(Option<IpAddr>, Option<&'a str>)> {
    // Kamal Proxy with forward_headers:false replaces any client-supplied
    // X-Forwarded-For with the actual socket peer. Reject chains.
    if !proxies.contains(&peer.to_canonical()) {
        return None;
    }
    let edge = single_ip(h, "x-forwarded-for")?;
    if !edges.iter().any(|net| net.contains(edge)) {
        return None;
    }
    let country = h
        .get("cf-ipcountry")
        .and_then(|v| v.to_str().ok())
        .filter(|c| c.len() == 2 && *c != "XX" && c.bytes().all(|b| b.is_ascii_uppercase()));
    Some((single_ip(h, "cf-connecting-ip"), country))
}
fn coarse(row: Option<&Value>, edge_country: Option<&str>) -> serde_json::Map<String, Value> {
    let mut place = serde_json::Map::new();
    let code = row.and_then(|v| v["country"]["iso_code"].as_str());
    let Some(country) = edge_country.or(code) else {
        return place;
    };
    place.insert("country".into(), json!(country));
    let Some(r) = row else { return place };
    // DB-IP Lite does not supply a radius. Withhold locality when a radius
    // is explicitly poor, or when the two country estimates disagree.
    if code != Some(country)
        || r["location"]["accuracy_radius"]
            .as_u64()
            .is_some_and(|n| n > 100)
    {
        return place;
    }
    for (key, label) in [
        ("region", &r["subdivisions"][0]["names"]["en"]),
        ("city", &r["city"]["names"]["en"]),
    ] {
        if let Some(name) = label
            .as_str()
            .filter(|name| !name.is_empty() && name.len() <= 128)
        {
            place.insert(key.into(), json!(name));
        }
    }
    place
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn address_requires_both_trusted_hops() {
        let proxy = "192.0.2.2".parse().unwrap();
        let peers = HashSet::from([proxy]);
        let nets = ["198.51.100.0/24".parse().unwrap()];
        let mut h = HeaderMap::new();
        h.insert("cf-connecting-ip", "203.0.113.7".parse().unwrap());
        h.insert("cf-ipcountry", "NZ".parse().unwrap());
        h.insert("x-forwarded-for", "198.51.100.9".parse().unwrap());
        assert!(trusted_edge(&h, "192.0.2.4".parse().unwrap(), &peers, &nets).is_none());
        assert_eq!(
            trusted_edge(&h, proxy, &peers, &nets),
            Some((Some("203.0.113.7".parse().unwrap()), Some("NZ")))
        );
        for value in ["203.0.113.7", "198.51.100.9, 203.0.113.7"] {
            h.insert("x-forwarded-for", value.parse().unwrap());
            assert!(trusted_edge(&h, proxy, &peers, &nets).is_none())
        }
    }
    #[test]
    fn city_lite_and_uncertain_results() {
        let mut data = json!({"country":{"iso_code":"NZ"},"subdivisions":[{"names":{"en":"Auckland"}}],"city":{"names":{"en":"Auckland"}},"location":{"latitude":123}});
        let place = coarse(Some(&data), None);
        assert_eq!(place["country"], "NZ");
        assert_eq!(place["city"], "Auckland");
        assert_eq!(place.len(), 3);
        assert_eq!(coarse(Some(&data), Some("AU")).len(), 1);
        data["location"]["accuracy_radius"] = json!(200);
        assert_eq!(coarse(Some(&data), Some("NZ")).len(), 1);
        assert_eq!(coarse(None, Some("NZ"))["country"], "NZ");
    }
}

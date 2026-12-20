//! Tarayıcı eklentisi ile masaüstü uygulaması arasında anahtarsız (tokensiz) eşleştirme.
//!
//! Akış: eklenti `POST /pair/request` ile eşleştirme ister, uygulama kısa bir doğrulama kodu
//! gösterir, kullanıcı hem eklentide hem uygulamada aynı kodu görüp "İzin ver" der, eklenti
//! `POST /pair/poll` ile köprü anahtarını alır. Anahtarı elle kopyalamak gerekmez.
//!
//! Güvenlik: yalnızca tarayıcı eklentisi kaynaklarından (`chrome-extension://`,
//! `moz-extension://`) istek kabul edilir. Web sayfaları `Origin` başlığını değiştiremez, bu
//! yüzden bir site eşleştirme başlatamaz. Her istek kullanıcı onayı gerektirir, süresi dolar ve
//! hız sınırlıdır.

use rand::Rng;
use serde::Serialize;
use std::time::{Duration, Instant};

pub const PAIR_TTL: Duration = Duration::from_secs(120);
const MIN_INTERVAL: Duration = Duration::from_millis(1500);
const MAX_PENDING: usize = 4;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PairRequestInfo {
    pub request_id: String,
    /// Kullanıcının eklentideki kodla karşılaştıracağı 6 haneli kod ("482 913").
    pub code: String,
    pub browser: String,
    /// Kısaltılmış eklenti kimliği (denetim için).
    pub origin: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Decision {
    Pending,
    Approved,
    Denied,
}

#[derive(Debug, Clone)]
struct Entry {
    info: PairRequestInfo,
    full_origin: String,
    created: Instant,
    decision: Decision,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PollOutcome {
    Pending,
    Approved,
    Denied,
    Expired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PairError {
    RateLimited,
}

#[derive(Debug, Default)]
pub struct PairingRegistry {
    items: Vec<Entry>,
    last_request: Option<Instant>,
}

/// Eklenti kaynağı mı? Tarayıcı bu başlığı sayfa betiklerinin değiştirmesine izin vermez.
pub fn is_extension_origin(origin: &str) -> bool {
    for scheme in [
        "chrome-extension://",
        "moz-extension://",
        "safari-web-extension://",
    ] {
        if let Some(rest) = origin.strip_prefix(scheme) {
            return !rest.is_empty()
                && rest.len() <= 64
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        }
    }
    false
}

fn short_origin(origin: &str) -> String {
    let tail = origin.rsplit("://").next().unwrap_or(origin);
    if tail.len() > 12 {
        format!("{}...", &tail[..12])
    } else {
        tail.to_string()
    }
}

fn clean_browser(browser: &str) -> String {
    let cleaned: String = browser
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == ' ' || *c == '.' || *c == '-')
        .take(24)
        .collect();
    let cleaned = cleaned.trim().to_string();
    if cleaned.is_empty() {
        "Tarayici".to_string()
    } else {
        cleaned
    }
}

impl PairingRegistry {
    fn prune(&mut self, now: Instant) {
        self.items
            .retain(|e| now.duration_since(e.created) < PAIR_TTL);
    }

    pub fn create(
        &mut self,
        browser: &str,
        origin: &str,
        now: Instant,
    ) -> Result<PairRequestInfo, PairError> {
        self.prune(now);
        if let Some(last) = self.last_request {
            if now.duration_since(last) < MIN_INTERVAL {
                return Err(PairError::RateLimited);
            }
        }
        self.last_request = Some(now);

        // Aynı eklentinin eski isteği yenisiyle değiştirilir, liste şişmez.
        self.items.retain(|e| e.full_origin != origin);
        while self.items.len() >= MAX_PENDING {
            self.items.remove(0);
        }

        let mut rng = rand::thread_rng();
        let n: u32 = rng.gen_range(100_000..1_000_000);
        let code = format!("{} {}", n / 1000, format!("{:03}", n % 1000));
        let mut id_bytes = [0u8; 16];
        rng.fill(&mut id_bytes);
        let info = PairRequestInfo {
            request_id: hex::encode(id_bytes),
            code,
            browser: clean_browser(browser),
            origin: short_origin(origin),
        };
        self.items.push(Entry {
            info: info.clone(),
            full_origin: origin.to_string(),
            created: now,
            decision: Decision::Pending,
        });
        Ok(info)
    }

    /// Eklentinin durum sorgusu. Onaylı istek tek seferlik teslim edilir ve silinir.
    pub fn poll(&mut self, request_id: &str, origin: &str, now: Instant) -> PollOutcome {
        self.prune(now);
        let Some(pos) = self
            .items
            .iter()
            .position(|e| e.info.request_id == request_id && e.full_origin == origin)
        else {
            return PollOutcome::Expired;
        };
        match self.items[pos].decision {
            Decision::Pending => PollOutcome::Pending,
            Decision::Approved => {
                self.items.remove(pos);
                PollOutcome::Approved
            }
            Decision::Denied => {
                self.items.remove(pos);
                PollOutcome::Denied
            }
        }
    }

    /// Kullanıcının uygulamadaki kararı. İstek yoksa veya süresi dolduysa `false`.
    pub fn decide(&mut self, request_id: &str, approve: bool, now: Instant) -> bool {
        self.prune(now);
        match self.items.iter_mut().find(|e| e.info.request_id == request_id) {
            Some(e) if e.decision == Decision::Pending => {
                e.decision = if approve {
                    Decision::Approved
                } else {
                    Decision::Denied
                };
                true
            }
            _ => false,
        }
    }

    /// Henüz karar verilmemiş istekler (pencere sonradan açıldıysa gösterilir).
    pub fn pending(&mut self, now: Instant) -> Vec<PairRequestInfo> {
        self.prune(now);
        self.items
            .iter()
            .filter(|e| e.decision == Decision::Pending)
            .map(|e| e.info.clone())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

    #[test]
    fn only_extension_origins_are_accepted() {
        assert!(is_extension_origin(ORIGIN));
        assert!(is_extension_origin("moz-extension://1234-abcd"));
        assert!(!is_extension_origin("https://www.youtube.com"));
        assert!(!is_extension_origin("http://localhost:1420"));
        assert!(!is_extension_origin("chrome-extension://"));
        assert!(!is_extension_origin("chrome-extension://a/b"));
        assert!(!is_extension_origin(""));
    }

    #[test]
    fn approval_flow_delivers_exactly_once() {
        let mut reg = PairingRegistry::default();
        let t0 = Instant::now();
        let info = reg.create("Chrome", ORIGIN, t0).unwrap();
        assert_eq!(info.code.len(), 7);
        assert_eq!(reg.poll(&info.request_id, ORIGIN, t0), PollOutcome::Pending);
        assert_eq!(reg.pending(t0).len(), 1);

        assert!(reg.decide(&info.request_id, true, t0));
        assert!(reg.pending(t0).is_empty());
        assert_eq!(reg.poll(&info.request_id, ORIGIN, t0), PollOutcome::Approved);
        // Anahtar ikinci kez teslim edilmez.
        assert_eq!(reg.poll(&info.request_id, ORIGIN, t0), PollOutcome::Expired);
    }

    #[test]
    fn denial_and_wrong_origin_never_leak_approval() {
        let mut reg = PairingRegistry::default();
        let t0 = Instant::now();
        let info = reg.create("Edge", ORIGIN, t0).unwrap();
        assert!(reg.decide(&info.request_id, true, t0));
        // Başka bir eklenti aynı kimlikle sorgulasa da onay alamaz.
        assert_eq!(
            reg.poll(&info.request_id, "chrome-extension://zzzz", t0),
            PollOutcome::Expired
        );

        let t1 = t0 + Duration::from_secs(5);
        let denied = reg.create("Edge", "chrome-extension://other", t1).unwrap();
        assert!(reg.decide(&denied.request_id, false, t1));
        assert_eq!(
            reg.poll(&denied.request_id, "chrome-extension://other", t1),
            PollOutcome::Denied
        );
    }

    #[test]
    fn requests_expire_and_are_rate_limited() {
        let mut reg = PairingRegistry::default();
        let t0 = Instant::now();
        let info = reg.create("Chrome", ORIGIN, t0).unwrap();
        assert_eq!(
            reg.create("Chrome", ORIGIN, t0 + Duration::from_millis(200)),
            Err(PairError::RateLimited)
        );
        let late = t0 + PAIR_TTL + Duration::from_secs(1);
        assert_eq!(reg.poll(&info.request_id, ORIGIN, late), PollOutcome::Expired);
        assert!(!reg.decide(&info.request_id, true, late));
    }

    #[test]
    fn new_request_replaces_the_old_one_from_same_extension() {
        let mut reg = PairingRegistry::default();
        let t0 = Instant::now();
        let a = reg.create("Chrome", ORIGIN, t0).unwrap();
        let b = reg
            .create("Chrome", ORIGIN, t0 + Duration::from_secs(3))
            .unwrap();
        assert_ne!(a.request_id, b.request_id);
        assert_eq!(reg.pending(t0 + Duration::from_secs(3)).len(), 1);
    }

    #[test]
    fn browser_label_is_sanitised() {
        assert_eq!(clean_browser("Chrome <script>"), "Chrome script");
        assert_eq!(clean_browser("<>"), "Tarayici");
    }
}

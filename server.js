const express = require("express");
const path = require("path");
const { pool, init } = require("./db");

const HOST = process.env.BLYNK_HOST || "blynk.cloud";
const TOKEN = process.env.BLYNK_TOKEN;
const POLL_MS = Number(process.env.POLL_SECONDS || 30) * 1000;
const TZ = process.env.TZ_NAME || "Asia/Ho_Chi_Minh";
const PORT = process.env.PORT || 3000;

// ---------- Blynk HTTP API ----------
async function isOnline() {
  const r = await fetch(`https://${HOST}/external/api/isHardwareConnected?token=${TOKEN}`);
  return (await r.text()).trim() === "true";
}

async function blynkGet(pins) {
  const r = await fetch(`https://${HOST}/external/api/get?token=${TOKEN}&${pins.join("&")}`);
  if (!r.ok) throw new Error(`Blynk ${r.status}: ${await r.text()}`);
  return r.json();
}

async function poll() {
  try {
    if (!(await isOnline())) return console.log("ESP đang offline, bỏ qua lượt này");
    const d = await blynkGet(["v0", "v1", "v2"]);
    const temp = Number(d.v0), hum = Number(d.v1), led = Number(d.v2) === 1;
    if (Number.isNaN(temp) || Number.isNaN(hum)) return console.log("Dữ liệu không hợp lệ:", d);
    await pool.query("INSERT INTO readings (temp, hum, led) VALUES ($1, $2, $3)", [temp, hum, led]);
    console.log(`Đã lưu: ${temp}°C ${hum}% led=${led}`);
  } catch (e) {
    console.error("poll lỗi:", e.message);
  }
}

// ---------- API ----------
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/latest", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT ts, temp::float, hum::float, led FROM readings ORDER BY ts DESC LIMIT 1");
    let online = false;
    if (TOKEN) { try { online = await isOnline(); } catch {} }
    res.json({ reading: rows[0] || null, online });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get("/api/report", async (req, res) => {
  const days = Math.min(Math.max(parseInt(req.query.days) || 7, 1), 30);
  const where = "ts >= now() - make_interval(days => $1)";
  try {
    const [summary, daily, hourly, peak] = await Promise.all([
      pool.query(`
        SELECT COUNT(*)::int AS samples,
               ROUND(AVG(temp)::numeric,1)::float AS temp_avg, MIN(temp)::float AS temp_min, MAX(temp)::float AS temp_max,
               ROUND(AVG(hum)::numeric,1)::float  AS hum_avg,  MIN(hum)::float  AS hum_min,  MAX(hum)::float  AS hum_max,
               ROUND(100.0 * AVG(led::int), 1)::float AS led_on_pct
        FROM readings WHERE ${where}`, [days]),
      pool.query(`
        SELECT to_char(ts AT TIME ZONE $2, 'YYYY-MM-DD') AS day,
               ROUND(AVG(temp)::numeric,1)::float AS temp_avg, MIN(temp)::float AS temp_min, MAX(temp)::float AS temp_max,
               ROUND(AVG(hum)::numeric,1)::float AS hum_avg, COUNT(*)::int AS samples
        FROM readings WHERE ${where} GROUP BY 1 ORDER BY 1`, [days, TZ]),
      pool.query(`
        SELECT to_char(h, 'DD/MM HH24:00') AS label,
               ROUND(AVG(temp)::numeric,1)::float AS temp, ROUND(AVG(hum)::numeric,1)::float AS hum
        FROM (SELECT date_trunc('hour', ts AT TIME ZONE $2) AS h, temp, hum
              FROM readings WHERE ${where}) s
        GROUP BY h ORDER BY h`, [days, TZ]),
      pool.query(`
        SELECT temp::float, to_char(ts AT TIME ZONE $2, 'DD/MM HH24:MI') AS at
        FROM readings WHERE ${where} ORDER BY temp DESC LIMIT 1`, [days, TZ]),
    ]);
    res.json({ summary: summary.rows[0], daily: daily.rows, hourly: hourly.rows, peak: peak.rows[0] || null });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/led", async (req, res) => {
  if (!TOKEN) return res.status(400).json({ error: "Chưa cấu hình BLYNK_TOKEN" });
  try {
    const state = req.body.state ? 1 : 0;
    const r = await fetch(`https://${HOST}/external/api/update?token=${TOKEN}&v2=${state}`);
    if (!r.ok) return res.status(502).json({ error: await r.text() });
    res.json({ ok: true, state });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- Khởi động ----------
(async () => {
  await init();
  if (TOKEN) { poll(); setInterval(poll, POLL_MS); }
  else console.warn("⚠ Chưa có BLYNK_TOKEN: chỉ xem được dữ liệu có sẵn trong DB");
  app.listen(PORT, () => console.log(`Server chạy tại cổng ${PORT}`));
})();
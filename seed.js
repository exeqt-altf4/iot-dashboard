const { pool, init } = require("./db");

(async () => {
  await init();
  if (process.argv[2] === "clear") {
    await pool.query("TRUNCATE readings");
    console.log("Đã xóa toàn bộ dữ liệu");
  } else {
    const r = await pool.query(`
      INSERT INTO readings (ts, temp, hum, led)
      SELECT t,
        round((28 + 4*sin(extract(epoch FROM t)/86400*2*pi() - 2.5) + random()*1.5)::numeric, 1),
        round((68 - 12*sin(extract(epoch FROM t)/86400*2*pi() - 2.5) + random()*3)::numeric, 1),
        random() > 0.7
      FROM generate_series(now() - interval '7 days', now(), interval '10 minutes') AS t`);
    console.log(`Đã chèn ${r.rowCount} dòng dữ liệu mẫu`);
  }
  await pool.end();
})();
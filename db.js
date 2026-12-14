const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || "postgres://iot:iot@localhost:5432/iot",
});

async function init() {
  for (let i = 1; i <= 15; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS readings (
          id   BIGSERIAL PRIMARY KEY,
          ts   TIMESTAMPTZ NOT NULL DEFAULT now(),
          temp REAL,
          hum  REAL,
          led  BOOLEAN
        )`);
      await pool.query("CREATE INDEX IF NOT EXISTS readings_ts_idx ON readings (ts)");
      return;
    } catch (e) {
      console.log(`DB chưa sẵn sàng (${i}/15): ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error("Không kết nối được PostgreSQL");
}

module.exports = { pool, init };
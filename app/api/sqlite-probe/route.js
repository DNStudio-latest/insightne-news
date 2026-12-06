// TEMPORARY test (SQLite on the server). Removed again after the test. Holds no data and reads no secrets.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");
    db.exec("create table t(id integer primary key, body text); insert into t(body) values ('বাংলা'), ('ককবরক');");
    const rows = db.prepare("select id, body from t order by id").all();
    db.close();
    return Response.json({ ok: true, node: process.version, rows });
  } catch (e) {
    return Response.json({ ok: false, node: process.version, error: String(e && e.message) }, { status: 500 });
  }
}

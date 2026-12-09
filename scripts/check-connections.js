// Verifies connectivity to Neon Postgres, Neon Auth JWKS, and Neon S3 storage.
// Prints no secrets. Run: npm run check:connections
import "dotenv/config";
import pg from "pg";
import { S3Client, ListBucketsCommand } from "@aws-sdk/client-s3";

async function checkPostgres() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      "select current_database() as db, current_user as usr, version() as ver"
    );
    const r = rows[0];
    return `db="${r.db}" user=${r.usr} ${r.ver.split(",")[0]}`;
  } finally {
    await client.end();
  }
}

async function checkJwks() {
  const res = await fetch(process.env.NEON_AUTH_JWKS_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return `${body.keys?.length ?? 0} key(s)`;
}

async function checkS3() {
  const s3 = new S3Client({
    region: process.env.AWS_REGION,
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    forcePathStyle: true,
  });
  const out = await s3.send(new ListBucketsCommand({}));
  const names = (out.Buckets ?? []).map((b) => b.Name);
  return `${names.length} bucket(s)${names.length ? ": " + names.join(", ") : ""}`;
}

async function checkRender() {
  const res = await fetch("https://api.render.com/v1/owners?limit=20", {
    headers: { Authorization: `Bearer ${process.env.RENDER_API_KEY}`, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const owners = await res.json();
  return owners.map((o) => `${o.owner.name} (${o.owner.id})`).join(", ");
}

const checks = {
  Postgres: checkPostgres,
  "Neon Auth JWKS": checkJwks,
  "S3 storage": checkS3,
  "Render API": checkRender,
};
let failed = false;
for (const [name, fn] of Object.entries(checks)) {
  try {
    console.log(`OK   ${name}: ${await fn()}`);
  } catch (err) {
    failed = true;
    console.log(`FAIL ${name}: ${err.name}: ${err.message}`);
  }
}
process.exit(failed ? 1 : 0);

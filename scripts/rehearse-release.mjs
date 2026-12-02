import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import React from "react";
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@supabase/supabase-js";

const cli = resolve("node_modules/supabase/dist/supabase.js");
const source = "origin";
const target = "restore";
const ports = { origin: 45521, restore: 45621 };
const root = name => join(tmpdir(), "acta-release-" + name + "-c9288c7");
const container = name => "supabase_db_acta-release-" + name;
const cut = "20261130160000";
const migrations = readdirSync("supabase/migrations").filter(file => file.endsWith(".sql") && file >= cut).sort();
const run = (cmd,args,options={}) => execFileSync(cmd,args,{stdio:["pipe","pipe","pipe"],...options});
const supabase = (name,args) => run(process.execPath,[cli,...args,"--workdir",root(name)]);
const sql = (name,statement) => run("docker",["exec","-i",container(name),"psql","-X","-At","-U","postgres","-v","ON_ERROR_STOP=1"],{input:statement}).toString().trim();
const hash = data => createHash("sha256").update(data).digest("hex");
const unwrap = ({data,error}) => { if(error) throw new Error(error.message); return data; };

function stack(name) {
  const status = supabase(name, ["status","-o","env"]).toString();
  const values = Object.fromEntries([...status.matchAll(/^([A-Z_]+)="([^"]*)"\r?$/gm)].map(match => [match[1],match[2]]));
  assert.equal(values.API_URL,"http://127.0.0.1:"+ports[name]);
  assert.ok(values.SERVICE_ROLE_KEY && values.ANON_KEY);
  const binding = run("docker",["port",container(name),"5432/tcp"]).toString();
  assert.ok(binding.split(/\r?\n/).some(line => line.endsWith(":"+(ports[name]+1))));
  const auth = { persistSession:false,autoRefreshToken:false };
  return { admin:createClient(values.API_URL,values.SERVICE_ROLE_KEY,{auth}), teacher:createClient(values.API_URL,values.ANON_KEY,{auth}) };
}

const beforeData = name => sql(name,`
select jsonb_build_object(
 'minutes',(select jsonb_agg(to_jsonb(a) - '{supersedes_minutes_id,rectification_reason,rectified_by,rectified_at}'::text[] order by a.id) from public.minutes a),
 'signatures',(select jsonb_agg(to_jsonb(s) - 'roster_id' order by s.id) from public.handwritten_signatures s),
 'documents',(select jsonb_agg(to_jsonb(d) order by d.id) from public.documents d),
 'audit',(select jsonb_agg(to_jsonb(l) order by l.id) from public.audit_logs l)
)::text;`);

assert.equal(migrations.length,9);
const origin = stack(source);
const restored = stack(target);
const baseline = name => sql(name,"select count(*) from public.meetings; select count(*) from auth.users; select max(version) from supabase_migrations.schema_migrations;");
for(const name of [source,target]) assert.equal(baseline(name).replaceAll("\r",""),"0\n0\n20261130091500");
const email = "release-rehearsal@example.invalid";
const password = randomBytes(24).toString("base64url");
const teacherId = unwrap(await origin.admin.auth.admin.createUser({email,password,email_confirm:true})).user.id;
const institutionId = unwrap(await origin.admin.from("institutions").insert({name:"Institución sintética de ensayo",handwriting_authorized:true}).select("id").single()).id;
unwrap(await origin.admin.from("profiles").insert({id:teacherId,institution_id:institutionId,role:"teacher",full_name:"Docente sintético",email}));
unwrap(await origin.teacher.auth.signInWithPassword({email,password}));
const meeting = unwrap(await origin.teacher.rpc("create_institutional_meeting",{
 p_title:"Ensayo sintético de recuperación",p_scheduled:new Date().toISOString(),p_venue:"Sala de pruebas",p_reason:"Ensayo",p_agenda:"Plan de recuperación",
 p_people:[{name:"Presidencia de prueba",position:"Rector",chair:true,secretary:false,required_signer:true},{name:"Secretaría de prueba",position:"Secretario",chair:false,secretary:true,required_signer:true}]
}));
unwrap(await origin.admin.from("meeting_participants").update({consent_status:"granted",consent_text_version:"ensayo",consent_at:new Date().toISOString()}).eq("meeting_id",meeting));
for(const status of ["recording","processing","draft"]) unwrap(await origin.admin.from("meetings").update({status}).eq("id",meeting));
const minutes = unwrap(await origin.admin.from("minutes").insert({meeting_id:meeting,version:1,status:"approved",approved_at:new Date().toISOString(),generator:"demo",summary:"Acta sintética anterior a las nueve migraciones"}).select("id").single()).id;
unwrap(await origin.admin.from("meetings").update({status:"approved"}).eq("id",meeting));
const parts = unwrap(await origin.admin.from("meeting_participants").select("id,display_name").eq("meeting_id",meeting));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/G/oAAAAASUVORK5CYII=";
unwrap(await origin.teacher.rpc("sign_handwritten",{p_minutes:minutes,p_version:"aceptacion-firma-v1-2026-08",
 p_signatures:parts.map(part => ({participant_id:part.id,signer_name:part.display_name,accepted:true,signature_path:png}))}));
const pdf = await renderToBuffer(React.createElement(Document,null,React.createElement(Page,null,React.createElement(Text,null,"PDF sintético original de ensayo"))));
const path = institutionId+"/"+meeting+"/ensayo-original.pdf";
const sha = hash(pdf);
unwrap(await origin.admin.from("documents").insert({minutes_id:minutes,meeting_id:meeting,storage_path:path,sha256:sha,document_code:"ACTA-ENSAYO-V1",version:1,kind:"final"}));
unwrap(await origin.admin.storage.from("acta-documents").upload(path,pdf,{contentType:"application/pdf"}));
const expected = hash(beforeData(source));
const dump = run("docker",["exec",container(source),"pg_dump","-U","postgres","-d","postgres","--data-only","--disable-triggers","--no-owner","--no-privileges","-t","public.*","-t","auth.users","-t","auth.identities"]);
const folder = mkdtempSync(join(tmpdir(),"acta-release-synthetic-"));
const pdfArchived = Buffer.from(await unwrap(await origin.admin.storage.from("acta-documents").download(path)).arrayBuffer());
assert.equal(hash(pdfArchived),sha);
writeFileSync(join(folder,"data.sql"),dump);
writeFileSync(join(folder,"original.pdf"),pdfArchived);
const manifest = { database:hash(dump), pdf:sha, rows:expected, path };
writeFileSync(join(folder,"manifest.json"),JSON.stringify(manifest,null,2));
const dumpInput = readFileSync(join(folder,"data.sql"));
const pdfInput = readFileSync(join(folder,"original.pdf"));
assert.equal(hash(dumpInput),manifest.database);
assert.equal(hash(pdfInput),manifest.pdf);
console.log("Respaldo sintético y manifiesto verificados.");
run("docker", ["exec","-i",container(target),"psql","-X","-1","-q","-U","supabase_admin","-d","postgres","-v","ON_ERROR_STOP=1","-f","-"], {input:dumpInput});
unwrap(await restored.admin.storage.from("acta-documents").upload(path,pdfInput,{contentType:"application/pdf"}));
unwrap(await restored.teacher.auth.signInWithPassword({email,password}));
assert.equal(hash(beforeData(target)),expected);
console.log("Restauración base verificada: Auth, filas y Storage.");

for(const filename of migrations) writeFileSync(join(root(target),"supabase/migrations",filename),readFileSync(join("supabase/migrations",filename)));
supabase(target,["migration","up"]);
const versions = sql(target,"select version from supabase_migrations.schema_migrations where version >= '20261130160000' order by version;");
assert.deepEqual(versions.split(/\r?\n/),migrations.map(filename => filename.split("_")[0]));
assert.equal(hash(beforeData(target)),expected);
assert.equal(hash(Buffer.from(await unwrap(await restored.admin.storage.from("acta-documents").download(path)).arrayBuffer())),sha);
assert.equal(sql(target,"select relrowsecurity from pg_class where oid='public.handwritten_signatures'::regclass; select has_column_privilege('authenticated','public.minutes_provenance','source_text','select');").replaceAll("\r",""),"t\nf");
console.log("Nueve migraciones aplicadas y esquema verificado. Acta, firmas, auditoría y SHA-256 del PDF conservados.");

const abandoned = await restored.teacher.rpc("create_minutes_rectification",{p_minutes:minutes,p_reason:"Rectificación sintética para ensayo de recuperación",p_additional:[]});
const version2 = unwrap(abandoned);
assert.equal(unwrap(await restored.admin.from("handwritten_signatures").select("id").eq("minutes_id",version2)).length,0);
assert.equal((await restored.admin.from("meetings").update({status:"signed"}).eq("id",meeting)).error?.code,"23514");
assert.ok((await restored.admin.from("minutes").update({summary:"Cambio no autorizado"}).eq("id",minutes)).error);
unwrap(await restored.teacher.rpc("cancel_minutes_rectification",{p_minutes:version2}));
assert.equal(unwrap(await restored.admin.from("meetings").select("status").eq("id",meeting).single()).status,"signed");
assert.equal(unwrap(await restored.admin.from("minutes").select("summary").eq("id",minutes).single()).summary,"Acta sintética anterior a las nueve migraciones");
assert.equal(hash(Buffer.from(await unwrap(await restored.admin.storage.from("acta-documents").download(path)).arrayBuffer())),sha);
console.log("Recuperación comprobada: intento de cierre rechazado, desistimiento y PDF original íntegro.");
console.log("Respaldo sintético: "+folder);

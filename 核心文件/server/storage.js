import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A single service process owns the in-memory identity map and its SQLite file.
// Each write commits the interview cursor, client data and current report together.
export function openStorage(){
  const test = process.env.NODE_TEST_CONTEXT || process.env.SAIG_CHECK_ONLY === '1'
  const path = process.env.SAIG_DB_PATH || (test ? ':memory:' : fileURLToPath(new URL('../database/runtime/diagnosis.sqlite',import.meta.url)))
  if(path !== ':memory:') mkdirSync(dirname(resolve(path)),{recursive:true,mode:0o700})
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;')
  if(db.prepare('PRAGMA user_version').get().user_version > 1)throw Error('数据库版本高于本服务支持范围')
  db.exec(readFileSync(new URL('../database/schema.sql',import.meta.url),'utf8'))
  const select='SELECT s.*,r.report_json FROM sessions s LEFT JOIN reports r ON s.id=r.session_id'
  const rows=db.prepare(select)
  const byId=db.prepare(select+' WHERE s.id=?')
  const decode=row=>row&&({
    session:JSON.parse(row.session_json),meta:JSON.parse(row.interview_json),
    last:row.last_active_ms,report:JSON.parse(row.report_json)
  })
  const purge = db.prepare('DELETE FROM sessions WHERE last_active_ms < ?')
  const remove = db.prepare('DELETE FROM sessions WHERE id=?')
  const touch = db.prepare('UPDATE sessions SET last_active_ms=? WHERE id=?')
  const put = db.prepare(`INSERT INTO sessions(id,revision,status,last_active_ms,session_json,interview_json)
    VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,status=excluded.status,
    last_active_ms=excluded.last_active_ms,session_json=excluded.session_json,interview_json=excluded.interview_json`)
  const clear = db.prepare('DELETE FROM reports WHERE session_id=?')
  const report = db.prepare('INSERT INTO reports(id,session_id,revision,report_json) VALUES(?,?,?,?)')
  return {
    restore(since){
      purge.run(since)
      return rows.all().map(decode)
    },
    previous(id){return decode(byId.get(id))},
    remove(id){remove.run(id)},
    touch(id,last){touch.run(last,id)},
    write(s,meta,last,r){
      db.exec('BEGIN IMMEDIATE')
      try{
        put.run(s.id,s.revision,s.status,last,JSON.stringify(s),JSON.stringify(meta))
        clear.run(s.id)
        if(r)report.run(r.id,s.id,r.revision,JSON.stringify(r))
        db.exec('COMMIT')
      }catch(error){
        db.exec('ROLLBACK')
        throw error
      }
    }
  }
}

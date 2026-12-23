import Foundation
import SQLite3

// Canonical ASCII hex encoding check, not a substitute for GCM authentication.
func isEncryptedEnvelope(_ value:String)->Bool {
    let bytes=value.utf8
    return (58...8248).contains(bytes.count) && bytes.count%2==0 &&
        bytes.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
}

/// A local outbox contains encrypted envelopes only. No credentials or keys.
enum EncryptedOutbox {
    private enum Failure: Error { case database, full }
    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private static func withDB<T>(_ body: (OpaquePointer) throws -> T) throws -> T {
        try LiveLocalStore.prepare()
        let folder=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        var db:OpaquePointer?
        guard sqlite3_open_v2(folder.appendingPathComponent("schoolday-live.sqlite").path,&db,SQLITE_OPEN_READWRITE|SQLITE_OPEN_FULLMUTEX,nil)==SQLITE_OK,let db else {
            sqlite3_close(db);throw Failure.database
        }
        defer { sqlite3_close(db) }
        sqlite3_busy_timeout(db,5000)
        return try body(db)
    }
    private static func exec(_ db: OpaquePointer,_ sql:String) throws {
        guard sqlite3_exec(db,sql,nil,nil,nil)==SQLITE_OK else { throw Failure.database }
    }
    private static func statement<T>(_ db:OpaquePointer,_ sql:String,_ values:[String],_ body:(OpaquePointer)throws->T)throws->T {
        var stmt:OpaquePointer?
        guard sqlite3_prepare_v2(db,sql,-1,&stmt,nil)==SQLITE_OK,let stmt else {throw Failure.database}
        defer{sqlite3_finalize(stmt)}
        for (i,value) in values.enumerated() {
            let code=value.withCString { sqlite3_bind_text(stmt,Int32(i+1),$0,-1,transient) }
            guard code==SQLITE_OK else{throw Failure.database}
        }
        return try body(stmt)
    }
    static func put(account:String,conversation:String,id:String,ciphertext:String) async throws {
        try await Task.detached(priority:.utility) {
            try withDB { db in
                guard isEncryptedEnvelope(ciphertext) else {throw Failure.database}
                try exec(db,"BEGIN IMMEDIATE")
                do {
                    let count=try statement(db,"SELECT COUNT(*) FROM encrypted_outbox WHERE account_id=?",[account]){s in
                        guard sqlite3_step(s)==SQLITE_ROW else{throw Failure.database};return sqlite3_column_int(s,0)
                    }
                    guard count<500 else {throw Failure.full}
                    try statement(db,"INSERT INTO encrypted_outbox(id,account_id,conversation_id,ciphertext,created_at) VALUES(?,?,?,?,?)",[id,account,conversation,ciphertext,String(Int64(Date().timeIntervalSince1970*1000))]){s in
                        guard sqlite3_step(s)==SQLITE_DONE else{throw Failure.database}
                    }
                    try exec(db,"COMMIT")
                }catch{try? exec(db,"ROLLBACK");throw error}
            }
        }.value
    }
    static func load(account:String,conversation:String) async throws -> [String:String] {
        try await Task.detached(priority:.utility) {
            try withDB{db in
                try statement(db,"SELECT id,ciphertext FROM encrypted_outbox WHERE account_id=? AND conversation_id=? ORDER BY created_at LIMIT 500",[account,conversation]){s in
                    var result:[String:String]=[:]
                    while true {
                        let code=sqlite3_step(s)
                        if code==SQLITE_DONE{return result}
                        guard code==SQLITE_ROW,let id=sqlite3_column_text(s,0),let text=sqlite3_column_text(s,1) else{throw Failure.database}
                        let byteCount=Int(sqlite3_column_bytes(s,1))
                        guard (58...8248).contains(byteCount),
                              let ciphertext=String(bytes:UnsafeBufferPointer(start:text,count:byteCount),encoding:.utf8),
                              isEncryptedEnvelope(ciphertext) else{throw Failure.database}
                        result[String(cString:id)]=ciphertext
                    }
                }
            }
        }.value
    }
    static func remove(account:String,conversation:String,id:String) async throws {
        try await Task.detached(priority:.utility) {
            try withDB{db in
                try statement(db,"DELETE FROM encrypted_outbox WHERE account_id=? AND conversation_id=? AND id=?",[account,conversation,id]){s in
                    guard sqlite3_step(s)==SQLITE_DONE else{throw Failure.database}
                }
            }
        }.value
    }
}

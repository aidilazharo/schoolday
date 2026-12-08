import Foundation
import Network
import CryptoKit

// Matches the Android foreground LAN wire format. Discovery only locates a
// candidate endpoint; the already paired conversation key authenticates data.
final class NearbyLan {
    private let queue = DispatchQueue(label: "schoolday.lan")
    private let conversation: String
    private let ownId: String
    private let peerId: String
    private let key: SymmetricKey
    private let received: (String, String) -> Void
    private let state: (String) -> Void
    private var listener: NWListener?
    private var browser: NWBrowser?
    private var endpoint: NWEndpoint?
    private var connections: [ObjectIdentifier: NWConnection] = [:]
    private var seen: Set<String> = []
    private var seenOrder: [String] = []
    private var running = false
    private let serviceType = "_schoolday._tcp"

    init(conversation: String, ownId: String, peerId: String, key: SymmetricKey,
         received: @escaping (String, String) -> Void, state: @escaping (String) -> Void) {
        self.conversation=conversation; self.ownId=ownId; self.peerId=peerId; self.key=key
        self.received=received; self.state=state
    }
    private func hex(_ bytes: Data) -> String { bytes.map { String(format: "%02x", $0) }.joined() }
    private func mac(_ value: String) -> String {
        hex(Data(HMAC<SHA256>.authenticationCode(for: Data(value.utf8), using:key)))
    }
    private func name(_ id: String) -> String {
        "sd-" + String(mac("schoolday-lan-v1|" + conversation + "|" + id).prefix(32))
    }
    private func ack(_ id: String, _ sender: String, _ ciphertext: String) -> String {
        mac("schoolday-lan-ack-v1|" + conversation + "|" + id + "|" + sender + "|" + ciphertext)
    }
    private func bytes(_ text: String) -> Data? {
        guard text.utf8.count >= 58, text.utf8.count <= 8248, text.utf8.count % 2 == 0 else { return nil }
        let a=Array(text.utf8); var out=Data()
        func digit(_ c: UInt8) -> UInt8? { if c>=48 && c<=57 { return c-48 }; if c>=97 && c<=102 { return c-87 }; return nil }
        for i in stride(from:0,to:a.count,by:2) {
            guard let x=digit(a[i]),let y=digit(a[i+1]) else { return nil }; out.append(x*16+y)
        }
        return out
    }
    private func report(_ message: String) { DispatchQueue.main.async { [state] in state(message) } }
    func start() {
        queue.async { [self] in
            guard !running else { return }; running=true
            do {
                let parameters=NWParameters.tcp
                parameters.includePeerToPeer=false
                let l=try NWListener(using:parameters,on:.any)
                l.service=NWListener.Service(name:name(ownId),type:serviceType)
                l.newConnectionHandler={ [weak self] c in self?.accept(c) }
                l.stateUpdateHandler={ [weak self] s in if case .failed = s { self?.report("Nearby listener unavailable") } }
                listener=l;l.start(queue:queue)
                let b=NWBrowser(for:.bonjour(type:serviceType,domain:nil),using:parameters)
                b.browseResultsChangedHandler={ [weak self] results,_ in
                    guard let self,self.running else { return }
                    self.endpoint=results.first(where:{ r in
                        if case let .service(n,_,_,_)=r.endpoint { return n.hasPrefix(self.name(self.peerId)) };return false
                    })?.endpoint
                    self.report(self.endpoint == nil ? "Looking for paired contact…" : "Paired contact discovered")
                }
                b.stateUpdateHandler={ [weak self] s in
                    if case .failed = s { self?.report("Nearby discovery unavailable") }
                    if case .waiting = s { self?.report("Waiting for local network permission or connection") }
                }
                browser=b;b.start(queue:queue)
            } catch { report("Nearby listener unavailable") }
        }
    }
    private func track(_ c: NWConnection) {
        connections[ObjectIdentifier(c)]=c
    }
    private func end(_ c: NWConnection) {
        connections.removeValue(forKey:ObjectIdentifier(c))
        c.stateUpdateHandler=nil;c.cancel()
    }
    private func frame(_ object: [String:Any]) -> Data? {
        guard var data=try? JSONSerialization.data(withJSONObject:object),data.count<10000 else { return nil }
        data.append(10);return data
    }
    private func read(_ c: NWConnection, accumulated: Data = Data(), done: @escaping (Data?) -> Void) {
        c.receive(minimumIncompleteLength:1,maximumLength:4096) { [weak self] data,_,complete,error in
            guard let self,error == nil else { done(nil);return }
            var next=accumulated
            if let data { next.append(data) }
            guard next.count<=10000 else { done(nil);return }
            if let e=next.firstIndex(of:10) {
                guard next.index(after:e)==next.endIndex else { done(nil);return }
                done(Data(next[..<e]));return
            }
            if complete { done(nil);return }
            self.read(c,accumulated:next,done:done)
        }
    }
    private func accept(_ c: NWConnection) {
        guard running,connections.count<8 else { c.cancel();return }
        track(c)
        queue.asyncAfter(deadline:.now()+5) { [weak self, weak c] in if let c { self?.end(c) } }
        c.start(queue:queue)
        read(c) { [weak self] data in
            guard let self,self.running,let data,
                  let v=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
                  v["v"] as? Int == 1,v["conversation"] as? String == self.conversation,
                  v["sender"] as? String == self.peerId,
                  let id=v["id"] as? String,UUID(uuidString:id)?.uuidString.lowercased()==id,
                  let ciphertext=v["ciphertext"] as? String,let raw=self.bytes(ciphertext),
                  let box=try? AES.GCM.SealedBox(combined:raw),
                  let plain=try? AES.GCM.open(box,using:self.key,authenticating:Data((self.conversation+"|"+id+"|"+self.peerId).utf8)),
                  let text=String(data:plain,encoding:.utf8),
                  let reply=self.frame(["ack":self.ack(id,self.peerId,ciphertext)]) else { self?.end(c);return }
            if self.seen.insert(id).inserted {
                self.seenOrder.append(id)
                if self.seenOrder.count>2000 { self.seen.remove(self.seenOrder.removeFirst()) }
                DispatchQueue.main.async { [received=self.received] in received(id,text) }
            }
            c.send(content:reply,completion:.contentProcessed{ [weak self] _ in self?.end(c) })
        }
    }
    func send(id: String, ciphertext: String) async -> Bool {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                guard running,let endpoint,connections.count<8,
                      let data=frame(["v":1,"conversation":conversation,"sender":ownId,"id":id,"ciphertext":ciphertext]) else {
                    continuation.resume(returning:false);return
                }
                let c=NWConnection(to:endpoint,using:.tcp);track(c)
                var completed=false
                func finish(_ ok: Bool) {
                    guard !completed else { return };completed=true;end(c);continuation.resume(returning:ok)
                }
                queue.asyncAfter(deadline:.now()+5) { finish(false) }
                c.stateUpdateHandler={ s in
                    switch s {
                    case .ready:
                        c.send(content:data,completion:.contentProcessed{ error in
                            if error != nil { finish(false);return }
                            self.read(c) { response in
                                guard let response,let object=(try? JSONSerialization.jsonObject(with:response)) as? [String:Any],
                                      let tag=object["ack"] as? String else { finish(false);return }
                                let expected=self.ack(id,self.ownId,ciphertext)
                                let actual=Array(tag.utf8),wanted=Array(expected.utf8)
                                guard actual.count==wanted.count else { finish(false);return }
                                let difference=zip(actual,wanted).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) }
                                finish(difference==0)
                            }
                        })
                    case .failed, .cancelled: finish(false)
                    default: break
                    }
                }
                c.start(queue:queue)
            }
        }
    }
    func stop() {
        queue.async { [self] in
            running=false;endpoint=nil;browser?.cancel();browser=nil;listener?.cancel();listener=nil
            for c in Array(connections.values) { end(c) }
            seen.removeAll();seenOrder.removeAll()
        }
    }
}

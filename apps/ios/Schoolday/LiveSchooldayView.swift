import SwiftUI
import CryptoKit
import UIKit

private struct LiveUser: Decodable { let id: String; let fullName: String; let email: String }
private struct LiveSession: Decodable { let token: String; let user: LiveUser }
private struct LiveChallenge: Decodable { let requestId: String }
private struct LiveCapabilities: Decodable {
    let accountAuthentication: Bool
    let accountRegistration: Bool
    let privateSync: Bool
    let walletSettlement: Bool
}
private struct LiveServiceStatus: Decodable { let mode: String; let capabilities: LiveCapabilities }
private struct LiveConversation: Decodable { let conversationId: String }
private struct LiveOK: Decodable { let ok: Bool }
private struct LiveEnvelope: Decodable { let id: String; let sender: String; let ciphertext: String; let created: Int64 }
private struct LiveInbox: Decodable { let accepted: Bool; let messages: [LiveEnvelope] }
private struct LiveFailure: Decodable { let error: String }
private struct LiveLine: Identifiable { let id: String; let own: Bool; let text: String }
private struct LiveError: LocalizedError { let text: String; var errorDescription: String? { text } }
private let liveBase = Bundle.main.object(forInfoDictionaryKey: "SchooldayAPIBaseURL") as? String ?? ""
private var liveURL: URL? {
    guard let url = URL(string: liveBase), url.scheme == "https", url.host != nil, url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return nil }
    return url
}
private final class LiveNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
private let liveNetwork = URLSession(configuration: .ephemeral, delegate: LiveNoRedirect(), delegateQueue: nil)
private func liveRequest<T: Decodable>(_ path: String, _ body: [String: Any]? = nil, token: String? = nil) async throws -> T {
    guard let base = liveURL, let url = URL(string: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + path) else { throw LiveError(text: "Account service is not configured.") }
    var req = URLRequest(url: url); req.timeoutInterval = 20
    req.httpMethod = body == nil ? "GET" : "POST"
    if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body); req.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    let (data, response) = try await liveNetwork.data(for: req)
    guard let response = response as? HTTPURLResponse else { throw LiveError(text: "Service unavailable.") }
    guard (200..<300).contains(response.statusCode) else { throw LiveError(text: (try? JSONDecoder().decode(LiveFailure.self, from: data).error) ?? "Request failed.") }
    return try JSONDecoder().decode(T.self, from: data)
}
private extension Data {
    var liveHex: String { map { String(format: "%02x", $0) }.joined() }
    init?(liveHex s: String) {
        guard s.count % 2 == 0 else { return nil }
        var out = Data(); var i = s.startIndex
        while i < s.endIndex {
            let j = s.index(i, offsetBy: 2)
            guard let v = UInt8(s[i..<j], radix: 16) else { return nil }
            out.append(v); i = j
        }
        self = out
    }
}

private struct LivePointsPackage: Decodable, Identifiable { let id: String; let points: Int; let amountSen: Int }
private struct LivePointsAction: Decodable, Identifiable { let id: String; let title: String; let points: Int }
private struct LivePointsWallet: Decodable { let balance: Int; let packages: [LivePointsPackage]; let actions: [LivePointsAction]; let free: [String] }
private struct LivePointsSection: View {
    let token: String
    @State private var wallet: LivePointsWallet?
    @State private var status = ""
    var body: some View {
        Section("Points wallet") {
            DisclosureGroup(wallet.map { "\($0.balance) points" } ?? "Points") {
                Text("Apple In-App Purchase is not enabled. No real purchases are available.")
                    .font(.caption)
                Button("Refresh balance") { Task { await refresh() } }
                if let wallet {
                    ForEach(wallet.packages) { p in
                        HStack { Text("\(p.points) points"); Spacer(); Text(String(format: "RM %.2f", Double(p.amountSen)/100)) }
                    }
                    Text("Planned optional extras (no deductions yet)").font(.headline)
                    ForEach(wallet.actions) { a in
                        HStack { Text(a.title); Spacer(); Text(a.points == 0 ? "Free" : "\(a.points) pts") }
                    }
                    Text("Basic messaging, learning and safety remain free.").font(.caption)
                }
                if !status.isEmpty { Text(status).font(.caption) }
            }
        }.task { await refresh() }
    }
    @MainActor private func refresh() async {
        do { wallet = try await liveRequest("/v1/wallet", token: token); status = "" }
        catch { status = "Wallet unavailable. Messaging remains free." }
    }
}

struct LiveSchooldayView: View {
    @State private var registering = false
    @State private var service: LiveServiceStatus?
    @State private var serviceError = false
    @State private var localStoreWarning = false
    @State private var name = ""
    @State private var nric = ""
    @State private var email = ""
    @State private var adult = false
    @State private var consent = false
    @State private var challenge: String?
    @State private var code = ""
    @State private var session: LiveSession?
    @State private var target = ""
    @State private var pairing = ""
    @State private var conversationID = ""
    @State private var key: SymmetricKey?
    @State private var accepted = false
    @State private var lines: [LiveLine] = []
    @State private var message = ""
    @State private var status = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section { StudyToPlayView() }
                if let session {
                    Section("Account") {
                        Text(session.user.fullName).font(.headline)
                        Text(session.user.email).font(.caption)
                        Button("Sign out", role: .destructive) { perform { reset(); let _: LiveOK = try await liveRequest("/v1/auth/logout", [:], token: session.token) } }.disabled(busy)
                    }
                    if service?.capabilities.walletSettlement == true { LivePointsSection(token: session.token) }
                    if service?.capabilities.privateSync == true {
                    Section("Private chat") {
                        Text("Invite a registered user by email. Share the pairing code privately; it contains the encryption key. Keep it to reopen this chat.").font(.caption)
                        TextField("Recipient email", text: $target).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button("Create invitation") { perform {
                            let c: LiveConversation = try await liveRequest("/v1/chat/invite", ["email":target], token:session.token)
                            let k = SymmetricKey(size: .bits256)
                            let secret = k.withUnsafeBytes { Data($0).liveHex }
                            pairing = c.conversationId + "." + secret
                            open(c.conversationId, k)
                        } }.disabled(busy || target.isEmpty)
                        TextField("Pairing code", text: $pairing, axis: .vertical).textInputAutocapitalization(.never).autocorrectionDisabled().font(.caption)
                        Button("Copy private pairing code") { UIPasteboard.general.string = pairing }.disabled(pairing.isEmpty)
                        Button("Join or reopen conversation") { perform {
                            let parts = pairing.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".", omittingEmptySubsequences: false)
                            guard parts.count == 2, let id = UUID(uuidString:String(parts[0]))?.uuidString.lowercased(), let bytes = Data(liveHex:String(parts[1])), bytes.count == 32 else { throw LiveError(text:"Invalid pairing code.") }
                            let _: LiveConversation = try await liveRequest("/v1/chat/join", ["conversationId":id], token:session.token)
                            open(id, SymmetricKey(data:bytes))
                        } }.disabled(busy || pairing.isEmpty)
                    }
                    if !conversationID.isEmpty {
                        Section(accepted ? "Messages" : "Recipient has not joined") {
                            ForEach(lines) { line in
                                VStack(alignment:.leading) { Text(line.own ? "You" : "Contact").font(.caption).foregroundStyle(.secondary); Text(line.text) }
                            }
                            TextField("Message", text:$message, axis:.vertical)
                            Button("Send") { perform {
                                guard let key else { throw LiveError(text:"Pair this chat first.") }
                                let text=message.trimmingCharacters(in:.whitespacesAndNewlines)
                                guard !text.isEmpty, text.utf8.count<=4096 else { throw LiveError(text:"Enter up to 4096 UTF-8 bytes.") }
                                let id=UUID().uuidString.lowercased()
                                let aad=Data((conversationID+"|"+id+"|"+session.user.id).utf8)
                                let sealed=try AES.GCM.seal(Data(text.utf8),using:key,authenticating:aad)
                                guard let combined=sealed.combined else { throw LiveError(text:"Encryption failed.") }
                                let _: LiveOK = try await liveRequest("/v1/chat/"+conversationID+"/messages",["id":id,"ciphertext":combined.liveHex],token:session.token)
                                message=""; await refresh()
                            } }.disabled(busy || !accepted || message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                            Button("Refresh messages") { perform { await refresh() } }.disabled(busy)
                        }
                    }
                    } else { Section { Text("Messaging and points purchases are not yet available.").font(.caption) } }
                } else {
                    Section(registering ? "Register" : "Sign in") {
                        if challenge == nil {
                            Picker("Action", selection: $registering) { Text("Login").tag(false); if service?.capabilities.accountRegistration == true { Text("Register").tag(true) } }.pickerStyle(.segmented).disabled(busy)
                            if registering {
                                TextField("Full name",text:$name).textContentType(.name)
                                SecureField("NRIC (12 digits)",text:$nric).keyboardType(.numberPad)
                            }
                            TextField("Email",text:$email).keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                            if registering {
                                Text("Adults aged 18 or older can register using a verified email address. Your email and name identify your account. NRIC is used for duplicate detection; a keyed digest, not the original number, is stored. Email verification is not NRIC verification.").font(.caption)
                                Toggle("I am 18 or older",isOn:$adult)
                                Toggle("I consent to the account data processing described above",isOn:$consent)
                            }
                            Button("Send login code") { perform {
                                var b:[String:Any]=["email":email]
                                if registering { b["fullName"]=name; b["nric"]=nric; b["adult"]=adult; b["consent"]=consent }
                                let r:LiveChallenge=try await liveRequest(registering ? "/v1/auth/register" : "/v1/auth/login",b)
                                challenge=r.requestId; nric="";status="If eligible, a six-digit code has been sent."
                            } }.disabled(busy || liveURL == nil || service?.capabilities.accountAuthentication != true || email.isEmpty || (registering && (service?.capabilities.accountRegistration != true || !adult || !consent || name.isEmpty || nric.isEmpty)))
                        } else {
                            Text("Check your email for the six-digit login code.")
                            TextField("Login code",text:$code).keyboardType(.numberPad).textContentType(.oneTimeCode)
                            Button("Verify code") { perform {
                                guard let challenge else { return }
                                session=try await liveRequest("/v1/auth/verify",["requestId":challenge,"code":code]) as LiveSession
                                code="";self.challenge=nil;name="";nric="";email="";status=""
                            } }.disabled(busy || code.count != 6)
                            Button("Use another email or request a new code") { challenge=nil;code="";status="" }.disabled(busy)
                        }
                    }
                }
                if serviceError { Section { Text("Unable to check account service availability."); Button("Retry connection") { Task { await refreshService() } } } }
                if let service, !service.capabilities.accountAuthentication { Text("Account authentication is temporarily unavailable.").font(.caption) }
                if let service, service.capabilities.accountAuthentication && !service.capabilities.accountRegistration { Text("New registrations are currently closed. Existing users can sign in.").font(.caption) }
                if localStoreWarning { Text("Local storage unavailable. Online features remain available.").font(.caption) }
                if liveURL == nil { Text("Account service is not configured. Ask the Schoolday administrator.").foregroundStyle(.red) }
                if !status.isEmpty { Text(status).font(.caption).foregroundStyle(.secondary) }
                Section { Text("Schoolday account service. Adult accounts only until guardian authorization and school access are available. Internet required; not an emergency service. Sessions and pairing keys are not saved on this device.").font(.caption);Text("v" + (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.1")).font(.caption) }
            }.navigationTitle("schoolday")
        }
        .task {
            do { try LiveLocalStore.prepare() } catch { localStoreWarning = true }
            await refreshService()
        }
        .task(id: conversationID) {
            guard !conversationID.isEmpty else { return }
            while !Task.isCancelled {
                await refresh()
                do { try await Task.sleep(nanoseconds: 3_000_000_000) } catch { break }
            }
        }
    }
    @MainActor private func refreshService() async {
        guard liveURL != nil else { return }
        serviceError=false
        do {
            service = try await liveRequest("/v1/auth/status")
            if service?.capabilities.accountRegistration != true { registering=false }
        } catch { service=nil; serviceError=true }
    }
    private func perform(_ action: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return };busy=true;status=""
        Task { @MainActor in
            defer { busy=false }
            do { try await action() } catch { status=error.localizedDescription }
        }
    }
    private func open(_ id:String,_ k:SymmetricKey) { conversationID=id;key=k;accepted=false;lines=[] }
    private func reset() { session=nil;challenge=nil;code="";pairing="";target="";key=nil;conversationID="";accepted=false;lines=[];message="";status="";adult=false;consent=false }
    @MainActor private func refresh() async {
        guard service?.capabilities.privateSync == true, let session,let key,!conversationID.isEmpty else { return }
        let id=conversationID
        do {
            let inbox:LiveInbox=try await liveRequest("/v1/chat/"+id+"/messages",token:session.token)
            guard !Task.isCancelled, conversationID==id,self.session?.token==session.token else { return }
            accepted=inbox.accepted
            lines=inbox.messages.map { m in
                let text: String
                do {
                    guard let data=Data(liveHex:m.ciphertext) else { throw LiveError(text:"Invalid data") }
                    let box=try AES.GCM.SealedBox(combined:data)
                    let clear=try AES.GCM.open(box,using:key,authenticating:Data((id+"|"+m.id+"|"+m.sender).utf8))
                    text=String(data:clear,encoding:.utf8) ?? "Invalid message"
                } catch { text="Unable to verify or decrypt message" }
                return LiveLine(id:m.id,own:m.sender==session.user.id,text:text)
            }
        } catch { if !Task.isCancelled { status="Unable to refresh messages. Reconnect or sign in again." } }
    }
}

import SwiftUI
import Network
import ContactsUI
import Contacts
import AVKit
import AVFoundation
import StoreKit
import CryptoKit
import UIKit
import PhotosUI
import UniformTypeIdentifiers
import ImageIO
import UserNotifications
import Security
import LocalAuthentication

private struct LiveUser: Codable { let id: String; let fullName: String; let email: String }
private struct LiveSession: Decodable { let token: String; let user: LiveUser; let welcomePointsGranted: Int?; let expiresAt:Int64?; var recovered:Bool? = nil }
private struct OfflineSessionSnapshot:Codable {let user:LiveUser;let expiresAt:Int64}
private struct LiveChallenge: Decodable { let requestId: String }
private struct LiveCapabilities: Decodable {
    let accountAuthentication: Bool
    let accountRegistration: Bool
    let privateSync: Bool
    let institutionRooms: Bool?
    let offlineRoomMetadata: Bool?
    let walletSettlement: Bool
    let deviceLink: Bool?
}
private struct LiveServiceHealth: Decodable { let database: String; let authentication: String; let email: String }
private struct LiveServiceStatus: Decodable { let mode: String; let capabilities: LiveCapabilities; let serviceHealth: LiveServiceHealth? }
private struct LiveConversation: Decodable { let conversationId: String }
private struct LiveOK: Decodable { let ok: Bool }
private struct LiveEnvelope: Decodable { let id: String; let sender: String; let ciphertext: String; let created: Int64 }
private struct LiveInbox: Decodable { let accepted: Bool; let peerId: String?; let messages: [LiveEnvelope]; let nextAfter:String?; let hasMore:Bool? }
private struct LiveFailure: Decodable { let error: String }
private struct LiveLine: Identifiable { let id: String; let own: Bool; let text: String }
private struct LiveError: LocalizedError { let text: String; var status: Int? = nil; var errorDescription: String? { text } }
private enum LiveSessionStore {
    private static var query: [String:Any] { [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"schoolday.login-session.v1",kSecAttrAccount as String:liveBase] }
    static func save(_ token:String) throws {
        let attributes=query.merging([kSecValueData as String:Data(token.utf8),kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]){_,new in new}
        let result=SecItemAdd(attributes as CFDictionary,nil)
        if result==errSecDuplicateItem {
            guard SecItemUpdate(query as CFDictionary,[kSecValueData as String:Data(token.utf8)] as CFDictionary)==errSecSuccess else {throw LiveError(text:"Unable to save your sign-in securely.")}
        }else if result != errSecSuccess {throw LiveError(text:"Unable to save your sign-in securely.")}
    }
    static func read()->LiveSessionValidation.StoredRead {
        var item:CFTypeRef?
        let status=SecItemCopyMatching(query.merging([kSecReturnData as String:true,kSecMatchLimit as String:kSecMatchLimitOne]){_,new in new} as CFDictionary,&item)
        let token=(item as? Data).flatMap { String(data:$0,encoding:.utf8) }
        return LiveSessionValidation.storedRead(notFound: status == errSecItemNotFound, success: status == errSecSuccess, token: token)
    }
    static func load()->String? {
        if case .saved(let token) = read() { return token }
        return nil
    }
    static func clear(){
        if let token=load(){LiveRoomCache.clear(token:token,revoke:true)}
        let result=SecItemDelete(query as CFDictionary)
        if result==errSecSuccess || result==errSecItemNotFound { LiveBiometricLock.clear() }
    }
}
private let liveNavigationHorizontalInset: CGFloat = 16
private let liveBase = Bundle.main.object(forInfoDictionaryKey: "SchooldayAPIBaseURL") as? String ?? ""
private var liveURL: URL? {
    guard let url = URL(string: liveBase), url.scheme == "https", url.host != nil, url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return nil }
    return url
}
private final class LiveNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
private let liveNetwork = URLSession(configuration: .ephemeral, delegate: LiveNoRedirect(), delegateQueue: nil)
private func liveRequest<T: Decodable>(_ path: String, _ body: [String: Any]? = nil, token: String? = nil, expectedAccount:String? = nil) async throws -> T {
    guard let base = liveURL, let url = URL(string: base.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + path) else { throw LiveError(text: "Account service is not configured.") }
    var req = URLRequest(url: url); req.timeoutInterval = 20
    req.httpMethod = body == nil ? "GET" : "POST"
    if let body { req.httpBody = try JSONSerialization.data(withJSONObject: body); req.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    if let token { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    if let expectedAccount { req.setValue(expectedAccount, forHTTPHeaderField:"X-Schoolday-Expected-Account") }
    let (data, response) = try await liveNetwork.data(for: req)
    guard let response = response as? HTTPURLResponse else { throw LiveError(text: "Service unavailable.") }
    guard (200..<300).contains(response.statusCode) else { throw LiveError(text: (try? JSONDecoder().decode(LiveFailure.self, from: data).error) ?? "Request failed.",status:response.statusCode) }
    return try JSONDecoder().decode(T.self, from: data)
}
// Dedicated bounded metadata transport. Known HTTP failures never become
// offline authorization; only an actual network error can preserve a grant.
private func liveJoinedMetadata(_ known:[String], token:String, account:String) async throws -> [String:Any] {
    guard let base=liveURL,let url=URL(string:base.absoluteString.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+"/v1/rooms/joined-metadata/sync"),!account.isEmpty else {throw LiveError(text:"Metadata unavailable.")}
    var req=URLRequest(url:url);req.timeoutInterval=20;req.cachePolicy = .reloadIgnoringLocalCacheData
    req.httpMethod="POST";req.httpBody=try JSONSerialization.data(withJSONObject:["known":known])
    req.setValue("application/json",forHTTPHeaderField:"Content-Type")
    req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
    req.setValue(account,forHTTPHeaderField:"X-Schoolday-Expected-Account")
    let (bytes,response)=try await liveNetwork.bytes(for:req)
    guard let response=response as? HTTPURLResponse else{throw LiveError(text:"Metadata unavailable.")}
    guard (200..<300).contains(response.statusCode) else{throw LiveError(text:"Room access unavailable.",status:response.statusCode)}
    return try await JoinedMetadataBody.decode(bytes)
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

// The existing private session store remains the only source of account scope.
@MainActor func offerSchooldayAssistant(_ destination: SchooldayAssistantDestination) {
    SchooldayAssistantNavigation.shared.offer(destination,
        scope: LiveSessionStore.load().map(LiveBiometricLock.scope))
}

struct LiveSchooldayView: View {
    @StateObject private var assistantNavigation = SchooldayAssistantNavigation.shared
    @ObservedObject private var pushState=SchooldayPushState.shared
    @State private var showStartupQuiz = true
    @State private var learningBalance: Int?
    @State private var registering = false
    @State private var registrationConsent = false
    @AppStorage("schoolday.auth.language") private var authLanguage="en"
    private func tr(_ key:String)->String{RegistrationPresentation.text(authLanguage,key)}
    @State private var birthYear = ""
    private var birthYears:[String]{RegistrationPresentation.years(nric,valid:registrationNricError)}
    @State private var primaryInstitutionId=""
    @State private var primaryInstitutionSearch=""
    @State private var registrationInstitutions:[PublicInstitution]=(try? JSONDecoder().decode([PublicInstitution].self,from:RegistrationPresentation.featuredJSON)) ?? []
    private var nricError:String?{registrationNricError(nric,birthYear)}
    @State private var service: LiveServiceStatus?
    @State private var serviceError = false
    @State private var sessionRetryNeeded = false
    @State private var startupNetworkAvailable = true
    @State private var checkingService = false
    @State private var localStoreWarning = false
    @State private var name = ""
    @State private var nric = ""
    @State private var email = ""
    @State private var recoveryChallenge = false
    @State private var challenge: String?
    @State private var resendSeconds = 0
    @State private var code = ""
    @State private var session: LiveSession?
    @State private var biometricAccess = BiometricAccessState()
    @State private var biometricContext: LAContext?
    @State private var biometricMessage: String?
    @State private var biometricPreferenceRevision = 0
    @State private var restoring = true
    @State private var page = "Chats"
    @State private var joinedRoomID:String?
    @State private var groupThreadOpen=false
    @State private var menuCategory = "Connect"
    @State private var submenuCategory = "Connect"
    @State private var showSubmenu = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var menuCountSnapshot: MenuNotificationCounts?
    @State private var menuCountToken: String?
    private func submenuLabel(_ m:SchoolModule,available:Bool) -> some View {
        let subtitle=available ? (["Chats":"Conversations","Games":"Play & earn","Calls":"Meetings","Friends":"Your contacts","Institutions":"Find groups","Profile":"Your account","Quiz":"Practice","Rewards":"Points balance","Security":"Account settings","Support":"Help center","Calendar":"Upcoming dates","Courses":"Study topics","Materials":"Study resources","Assignments":"Your tasks"][m.id] ?? "Open") : "In development"
        let count=available && showSubmenu && submenuCategory=="Connect" && scenePhase == .active && session?.token==menuCountToken && (session?.expiresAt ?? 0)>Int64(Date().timeIntervalSince1970*1000) ? menuCountSnapshot?.badge(for:m.id,account:session?.user.id ?? "") : nil
        return HStack(alignment:.center,spacing:10) {
            Image(systemName:ModuleNavigation.icon(m.id)).accessibilityHidden(true)
            Text(ModuleNavigation.label(m.id,"en")).multilineTextAlignment(.leading)
            Spacer(minLength:4)
            Text(subtitle).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.trailing)
            if submenuCategory=="Connect" {
                ZStack(alignment:.trailing) {
                    Color.clear.accessibilityHidden(true)
                    if let count {
                        Text(count).font(.caption2.weight(.semibold)).foregroundStyle(.white)
                            .padding(.horizontal,5).padding(.vertical,3)
                            .background(Color(red:0.80,green:0.06,blue:0.12),in:Capsule())
                            .accessibilityLabel(Text(count+" notifications"))
                    }
                }.frame(width:36,height:24)
            }
        }
        .frame(maxWidth:.infinity,minHeight:44,alignment:.leading)
        .contentShape(Rectangle())
    }
    private func selectSubmenu(_ destination:String){guard LivePilotNavigation.allows(destination) else{return};menuCategory=submenuCategory;joinedRoomID=nil;page=destination;nearbyEnabled=false;showSubmenu=false}
    private func returnToSubmenu(){submenuCategory=menuCategory;joinedRoomID=nil;page="Chats";nearbyEnabled=false;showSubmenu=true}
    @State private var menuOpen = false
    @State private var target = ""
    @State private var pairing = ""
    @State private var conversationID = ""
    @State private var privateSyncCursor=PrivateChatSyncCursor()
    @State private var key: SymmetricKey?
    @State private var accepted = false
    @Environment(\.scenePhase) private var scenePhase
    @State private var peerId: String?
    @State private var nearbyEnabled = false
    @State private var nearbyStatus = "Nearby Wi-Fi off"
    @State private var nearby: NearbyLan?
    @State private var pending: [String: String] = [:]
    @State private var lines: [LiveLine] = []
    @State private var message = ""
    @State private var status = ""
    @State private var busy = false

    private var authReady: Bool {
        guard let service, service.capabilities.accountAuthentication else { return false }
        guard let health = service.serviceHealth else { return true }
        return health.authentication == "ready" && health.database == "ready" && health.email != "not_configured"
    }
    private var serviceDotColor: Color {
        if liveURL == nil || serviceError { return Color(red: 0.86, green: 0.15, blue: 0.15) }
        if checkingService || !authReady || service?.serviceHealth?.email != "configured" { return Color(red: 0.85, green: 0.47, blue: 0.02) }
        return Color(red: 0.09, green: 0.64, blue: 0.29)
    }
    private var serviceDotLabel: String {
        if liveURL == nil || serviceError { return "API unavailable or not configured" }
        if checkingService || service == nil { return "Checking services" }
        if service?.capabilities.accountAuthentication != true { return "Authentication disabled" }
        if service?.serviceHealth == nil { return "API reachable; detailed readiness not verified" }
        if !authReady { return "Required services unavailable" }
        if service?.serviceHealth?.email != "configured" { return "Email configuration unverified" }
        return "API, database and authentication ready; email configured"
    }
    private var biometricScope: String? { session.map { LiveBiometricLock.scope($0.token) } }
    private var biometricEnabled: Bool {
        _ = biometricPreferenceRevision
        return biometricScope.map(LiveBiometricLock.enabled) ?? false
    }

    #if DEBUG
    // Only a hosted test can supply this in-memory driver. Never store or transmit its session.
    @MainActor final class NavigationFixture: ObservableObject {
        @Published var actor = "student"
        var world = WorldTransport()
        var connect: (() -> Void)?
        var games: (() -> Void)?
        var reachedGames = false
        let document: URL?
        init(document: URL?) { self.document = document }
    }
    private var fixture: NavigationFixture?
    init() {}
    init(fixture: NavigationFixture) {
        self.fixture = fixture
        _session = State(initialValue: LiveSession(token: "offline", user: LiveUser(id: "fixture", fullName: "Local", email: "local@example.invalid"), welcomePointsGranted: nil, expiresAt: nil))
    }
    #endif

    var body: some View {
        #if DEBUG
        if fixture != nil {
            navigationShell
        } else {
            liveBody
        }
        #else
        liveBody
        #endif
    }

    private var liveBody: some View {
        Group {
            if biometricEnabled && scenePhase != .active {
                Color(uiColor: .systemBackground).ignoresSafeArea().accessibilityHidden(true)
            } else if let scope = biometricScope, biometricAccess.locked(scope, enabled: biometricEnabled) {
                VStack(spacing: 16) {
                    Text("Schoolday is locked").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Button("Unlock with biometrics") { verifyAppBiometrics() }.buttonStyle(.borderedProminent)
                        .disabled(biometricContext != nil)
                    if let biometricMessage { Text(biometricMessage).font(.footnote).multilineTextAlignment(.center) }
                    Button("Sign out on this device", role: .destructive) { reset() }
                }.padding(24).frame(maxWidth:.infinity,maxHeight:.infinity)
                    .background(Color(uiColor:.systemBackground))
            } else {
                workspace
            }
        }
        .task(id: assistantAttemptKey) { consumeAssistantNavigation() }
        .onChange(of: biometricScope) { old, new in
            if old != nil && old != new { biometricAccess.invalidate();cancelBiometricPrompt() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                assistantNavigation.clear()
                biometricAccess.enterBackground()
                cancelBiometricPrompt()
            } else if phase == .active { biometricAccess.enterForeground() }
        }
        .task {
            SchooldayLiveActivities.shared.prepare()
            do { try LiveLocalStore.prepare() } catch { localStoreWarning = true }
            let monitor = NWPathMonitor()
            defer { monitor.cancel() }
            let stream = AsyncStream<Bool>(bufferingPolicy: .bufferingNewest(1)) { continuation in
                monitor.pathUpdateHandler = { path in continuation.yield(path.status == .satisfied) }
                continuation.onTermination = { _ in monitor.cancel() }
                monitor.start(queue: DispatchQueue(label: "schoolday.startup.network"))
            }
            for await connected in stream {
                guard !Task.isCancelled else { break }
                startupNetworkAvailable = connected
                if !connected { serviceError = true }
            }
        }
        .task(id: "\(scenePhase)-\(startupNetworkAvailable)") {
            guard scenePhase == .active else { return }
            restoreCachedSessionIfNeeded()
            if !startupNetworkAvailable {
                // Keep the existing local-expiry boundary even without HTTP.
                // Do not retire an unexpired saved session just because offline.
                var localFailures = 0
                while !Task.isCancelled {
                    if let current = session, let expiresAt = current.expiresAt {
                        let remaining = expiresAt - Int64(Date().timeIntervalSince1970 * 1000)
                        if remaining <= 0 {
                            if !Task.isCancelled, session?.token == current.token { reset(); restoring = false }
                            break
                        }
                        do { try await Task.sleep(nanoseconds: UInt64(min(remaining, 60_000)) * 1_000_000) } catch { break }
                    } else if restoring {
                        localFailures = min(5, localFailures + 1)
                        do { try await Task.sleep(nanoseconds: LiveSessionValidation.retryDelay(failures: localFailures)) } catch { break }
                        restoreCachedSessionIfNeeded()
                    } else { break }
                }
                return
            }
            var failures = 0
            while !Task.isCancelled {
                await restoreOrValidateSession()
                guard !Task.isCancelled else { break }
                await refreshService()
                guard !Task.isCancelled else { break }
                failures = (restoring || serviceError || sessionRetryNeeded || checkingService) ? min(5, failures + 1) : 0
                do { try await Task.sleep(nanoseconds: LiveSessionValidation.retryDelay(failures: failures)) } catch { break }
            }
        }
    }

    private var assistantAttemptKey: String {
        [
            assistantNavigation.request?.id.uuidString ?? "",
            biometricScope ?? "", String(describing: scenePhase), String(restoring),
            String(busy), String(showStartupQuiz), String(biometricPreferenceRevision)
        ].joined(separator: ":")
    }

    @MainActor private func consumeAssistantNavigation() {
        guard let request = assistantNavigation.request, !restoring else { return }
        guard request.valid(for: biometricScope, now: ProcessInfo.processInfo.systemUptime) else {
            assistantNavigation.clear(request); return
        }
        guard scenePhase == .active, session != nil, !busy, !showStartupQuiz,
              let scope = biometricScope, !biometricAccess.locked(scope, enabled: biometricEnabled) else { return }
        assistantNavigation.clear(request)
        if let expiry = session?.expiresAt, expiry <= Int64(Date().timeIntervalSince1970 * 1000) { return }
        guard LivePilotNavigation.allows(request.destination.rawValue) else { return }
        menuCategory = request.destination.category
        joinedRoomID = nil; nearbyEnabled = false; showSubmenu = false
        page = request.destination.rawValue
    }

    @MainActor private func verifyAppBiometrics(activate: Bool = false, deactivate: Bool = false) {
        guard let scope = biometricScope, let attempt = biometricAccess.begin(scope) else { return }
        let context = LAContext()
        context.localizedFallbackTitle = ""
        biometricContext = context
        biometricMessage = nil
        Task { @MainActor in
            let reason = activate ? "Enable Schoolday app lock." : "Verify your identity for Schoolday."
            let accepted = (try? await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason)) == true
            guard biometricContext === context else { return }
            biometricContext = nil
            let proof = accepted ? LiveBiometricLock.enrollmentProof(context) : nil
            let verified = proof.map { activate || LiveBiometricLock.matchesEnrollment($0, scope: scope) } ?? false
            guard biometricAccess.finish(attempt, current: biometricScope, verified: verified) else {
                biometricMessage = "Biometric verification did not complete or enrollment changed. Use your verified Schoolday sign-in if needed."
                return
            }
            if activate, let proof { LiveBiometricLock.enable(scope, proof: proof) }
            if deactivate { LiveBiometricLock.clear() }
            biometricPreferenceRevision += 1
        }
    }

    private func cancelBiometricPrompt() {
        let context = biometricContext
        biometricContext = nil
        context?.invalidate()
    }

    private func liveGames(_ session: LiveSession) -> some View {
        GamesMenu(token: session.token) { LiveTicTacToeView(token:session.token,balance:$learningBalance) }.id(session.token)
    }

    private func liveChats(_ session: LiveSession) -> some View {
        LiveInstitutionRooms(token:session.token,enabled:service?.capabilities.institutionRooms ?? true,initialRoomID:joinedRoomID,onMore:{submenuCategory="Connect";showSubmenu=true},onThreadChanged:{groupThreadOpen=$0},onChat:{id in guard self.session?.token == session.token, self.session?.user.id == session.user.id else { return };let k=SymmetricKey(size:.bits256);pairing=id+"."+k.withUnsafeBytes{Data($0).liveHex};open(id,k);page="Private"},metadataAccount:session.user.id,metadataExpiry:session.expiresAt ?? 0,metadataEnabled:service?.capabilities.offlineRoomMetadata==true).id([session.user.id,session.token])
    }

    private func registrationIcon(_ symbol:String)->some View {
        Image(systemName:symbol).font(.body).foregroundStyle(.secondary)
            .frame(width:24).accessibilityHidden(true)
    }

    private func toggleCategory(_ name: String) {
        guard !busy else { return }
        if showSubmenu && submenuCategory == name { showSubmenu = false }
        else { submenuCategory = name; showSubmenu = true }
    }

    private var navigationShell: some View {
        NavigationStack {
            Group {
            if let session, page == "Chats" {
                #if DEBUG
                if fixture != nil { Text("Chats").frame(maxWidth: .infinity, maxHeight: .infinity) } else { liveChats(session) }
                #else
                liveChats(session)
                #endif
            } else if let session, page == "Institutions" {
                LiveInstitutionDirectory(token:session.token,enabled:service?.capabilities.institutionRooms == true,onJoined:{id in joinedRoomID=id;menuCategory="Connect";page="Chats"}).id(session.user.id)
            } else if let session, page == "Calls" || page == "Friends" {
                LiveConnectView(mode:page,token:session.token,onBack:{returnToSubmenu()},onPrivate:{page="Private"}).id(session.user.id+page)
            } else if let session, page == "Games" {
                #if DEBUG
                if let fixture {
                    WorldFixtureMenu(fixture: fixture) {
                        Text("Legacy games").frame(maxWidth: .infinity, maxHeight: .infinity)
                            .onAppear { fixture.reachedGames = true }
                    }
                } else { liveGames(session) }
                #else
                liveGames(session)
                #endif
            } else if let session, page=="Notifications" {
                LiveNotificationsView(token:session.token,onBack:{page="Profile"},isCurrentSession:{self.session?.token==session.token}).id(session.user.id)
            } else if let session, liveLearnModules.contains(page) {
                LiveLearningView(module:page,token:session.token,onBack:{returnToSubmenu()},onQuiz:{showStartupQuiz=true}).id(session.user.id+page)
            } else if let session, liveMeModules.contains(page) {
                LiveMeView(module:page,token:session.token,onBack:{returnToSubmenu()}).id(session.user.id+page+session.token)
            } else if let session, liveAwardModules.contains(page) {
                LiveAwardsView(module:page,token:session.token,onBack:{returnToSubmenu()}).id(session.user.id+page)
            } else if session != nil, page == "VersionUpdates" {
                Form {
                    Section {Button("‹ Profile"){page="Profile";menuCategory="Me"};Text("Version updates").font(.title2.bold())}
                    Section {Text("Version "+(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "unavailable")).font(.headline)}
                    Section("What's new"){
                        let raw=Bundle.main.url(forResource:"release-notes",withExtension:"txt").flatMap{try? String(contentsOf:$0,encoding:.utf8)} ?? ""
                        let notes=raw.components(separatedBy:.newlines).map{$0.trimmingCharacters(in:.whitespacesAndNewlines)}.filter{!$0.isEmpty}
                        if notes.isEmpty{Text("Release notes are unavailable for this build.")}
                        else{ForEach(Array(notes.enumerated()),id:\.offset){item in HStack(alignment:.top){Text("•");Text(item.element)}}}
                    }
                }
            } else if session != nil, page == "Credits" {
                Form {
                    Section {Button("‹ Profile"){page="Profile";menuCategory="Me"};Text("Credits").font(.title2.bold())}
                    Section("Schoolday"){
                        Button("Version "+(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "unavailable")){page="VersionUpdates"}
                        Text("Developed by the Schoolday project.")
                        Link("schoolday.my",destination:URL(string:"https://schoolday.my/")!)
                    }
                    Section("Technology"){
                        Text("Swift and SwiftUI (iOS); Kotlin and Jetpack Compose (Android); React, TypeScript and Vite (web); Node.js and PostgreSQL (API).")
                        Text("Thank you to the educators, learners, families, testers and open-source communities supporting Schoolday.")
                    }
                }
            } else if let session, page == "Rankings" {
                LiveLeaderboardSection(token:session.token,onBack:{returnToSubmenu()})
            } else {
            Form {
                if let session {
                    if page == "Profile" {
                    Section {
                        VStack(spacing:9){
                            ProfileAvatarView(token:session.token).id(session.token)
                            Text(session.user.fullName.uppercased()).font(.title2.bold()).multilineTextAlignment(.center)
                            Text(session.user.email).font(.subheadline).foregroundStyle(.secondary).textSelection(.enabled)
                            if let learningBalance{Label(String(learningBalance)+" activity points",systemImage:"star.circle").font(.caption.weight(.semibold)).padding(.horizontal,12).padding(.vertical,7).background(.quaternary,in:Capsule())}
                        }.frame(maxWidth:.infinity).padding(.vertical,16).listRowBackground(Color.clear)
                    }
                    Section("Preferences"){
                        Button{page="Notifications"}label:{HStack{Label("Notifications & permissions",systemImage:"bell");Spacer();Image(systemName:"chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)}}.foregroundStyle(Color.primary)
                        Button{menuCategory="Connect";joinedRoomID=nil;page="Chats"}label:{HStack{Label("Chats",systemImage:"bubble.left.and.bubble.right");Spacer();Image(systemName:"chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)}}.foregroundStyle(Color.primary)
                        Button{menuCategory="Achievements";page="Rankings"}label:{HStack{Label("Rankings",systemImage:"trophy");Spacer();Image(systemName:"chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)}}.foregroundStyle(Color.primary)
                    }
                    Section("Privacy & account"){
                        PrivateProfileControls(token:session.token)
                        if service?.capabilities.deviceLink == true { NativeDeviceLinks(session:session).id([session.user.id,session.token]) }
                        Button(biometricEnabled ? "Turn off biometric app lock" : "Enable biometric app lock") {
                            verifyAppBiometrics(activate: !biometricEnabled, deactivate: biometricEnabled)
                        }.disabled(biometricContext != nil || (!biometricEnabled && !LiveBiometricLock.available()))
                        if !biometricEnabled && !LiveBiometricLock.available() {
                            Text("Set up Face ID or Touch ID in device settings first.").font(.footnote)
                        }
                        if let biometricMessage { Text(biometricMessage).font(.footnote) }
                    }
                    Section("Primary institution"){PrimaryInstitutionSettingView(token:session.token)}
                    Section("About Schoolday"){
                        Button{page="VersionUpdates"}label:{HStack{Label("Version",systemImage:"info.circle");Spacer();Text(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "Unavailable").foregroundStyle(.secondary);Image(systemName:"chevron.right").font(.caption)}}.foregroundStyle(Color.primary)
                        Button{page="Credits"}label:{HStack{Label("Credits",systemImage:"heart");Spacer();Image(systemName:"chevron.right").font(.caption).foregroundStyle(.secondary)}}.foregroundStyle(Color.primary)
                    }
                    }
                    if page == "Private" {
                    if service?.capabilities.privateSync == true || (service == nil && accepted && !conversationID.isEmpty) {
                    Section("Private chat") {
                        Text("Only accepted friends can start a private chat. Share the pairing code privately; it contains the encryption key. Keep it to reopen this chat.").font(.caption)
                        TextField("Recipient email", text: $target).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button("Create invitation") { perform {
                            let c: LiveConversation = try await liveRequest("/v1/chat/invite", ["email":target], token:session.token,expectedAccount:session.user.id)
                            guard self.session?.token == session.token, self.session?.user.id == session.user.id else { return }
                            let k = SymmetricKey(size: .bits256)
                            let secret = k.withUnsafeBytes { Data($0).liveHex }
                            pairing = c.conversationId + "." + secret
                            open(c.conversationId, k)
                        } }.disabled(busy || target.isEmpty)
                        TextField("Pairing code", text: $pairing, axis: .vertical).textInputAutocapitalization(.never).autocorrectionDisabled().font(.caption)
                        PairingScannerButton { value in pairing=value }.disabled(busy)
                        Button("Copy private pairing code") { UIPasteboard.general.string = pairing }.disabled(pairing.isEmpty)
                        Button("Join or reopen conversation") { perform {
                            let parts = pairing.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".", omittingEmptySubsequences: false)
                            guard parts.count == 2, let id = UUID(uuidString:String(parts[0]))?.uuidString.lowercased(), let bytes = Data(liveHex:String(parts[1])), bytes.count == 32 else { throw LiveError(text:"Invalid pairing code.") }
                            let _: LiveConversation = try await liveRequest("/v1/chat/join", ["conversationId":id], token:session.token,expectedAccount:session.user.id)
                            guard self.session?.token == session.token, self.session?.user.id == session.user.id else { return }
                            open(id, SymmetricKey(data:bytes))
                        } }.disabled(busy || pairing.isEmpty)
                    }
                    if !conversationID.isEmpty {
                        Section(accepted ? "Messages" : "Recipient has not joined") {
                            if accepted, peerId != nil {
                                Toggle("Nearby Wi-Fi (foreground)",isOn:$nearbyEnabled)
                                if nearbyEnabled { Text(nearbyStatus).font(.caption) }
                                Text("Keep both chats open on the same Wi-Fi. First pair online. Encrypted pending messages are retained on this device and retried after reopening this chat.").font(.caption)
                            }
                            if !pending.isEmpty { Text("Pending cloud sync: \(pending.count)").font(.caption) }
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
                                guard pending.count<100 else { throw LiveError(text:"Too many pending messages. Reconnect first.") }
                                let cipher=combined.liveHex
                                let current=conversationID
                                try await EncryptedOutbox.put(account:session.user.id,conversation:current,id:id,ciphertext:cipher)
                                guard conversationID==current,self.session?.token==session.token else { return }
                                pending[id]=cipher
                                lines=Array((lines+[LiveLine(id:id,own:true,text:text)]).suffix(500))
                                message=""
                                let sent=await nearby?.send(id:id,ciphertext:cipher) ?? false
                                guard conversationID==current,self.session?.token==session.token else{return}
                                if sent { status="Nearby contact received the message. Cloud sync pending." }
                                else {
                                    do {
                                        let _: LiveOK = try await liveRequest("/v1/chat/"+current+"/messages",["id":id,"ciphertext":cipher],token:session.token,expectedAccount:session.user.id)
                                        try await EncryptedOutbox.remove(account:session.user.id,conversation:current,id:id)
                                        if conversationID==current && self.session?.token==session.token { pending.removeValue(forKey:id);status="Message saved to relay." }
                                    } catch { status="Message pending. Reconnect or keep both nearby chats open." }
                                }
                            } }.disabled(busy || !accepted || message.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                            Button("Refresh messages") { perform { _ = await refresh() } }.disabled(busy)
                        }
                    }
                    } else { Section { Text("Private messaging is not currently available.").font(.caption) } }
                    }
                } else {
                    Section {
                        Text("Schoolday").font(.system(size:42,weight:.black,design:.serif).italic()).minimumScaleFactor(0.65).lineLimit(1).frame(maxWidth:.infinity).foregroundStyle(.primary).padding(.vertical,8).listRowSeparator(.hidden)
                        if challenge == nil {
                            Picker("Action", selection: Binding(get:{registering},set:{registering=$0;registrationConsent=false})) { Text(tr("Login")).tag(false); if service?.capabilities.accountRegistration != false { Text(tr("Register")).tag(true) } }.pickerStyle(.segmented).disabled(busy).listRowSeparator(.hidden)
                            if registering {
                                TextField(tr("Full name"),text:Binding(get:{name},set:{name=$0.uppercased();registrationConsent=false})).textContentType(.name).textInputAutocapitalization(.characters).frame(minHeight:44)
                            }
                            TextField(tr("Email"),text:Binding(get:{email},set:{email=$0;registrationConsent=false})).keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().frame(minHeight:44)
                            if registering {
                                TextField(tr("NRIC (12 digits)"),text:Binding(get:{nric},set:{v in nric=String(v.filter{"0123456789-".contains($0)}.prefix(14));let years=RegistrationPresentation.years(nric,valid:registrationNricError);birthYear=years.count==1 ? years[0] : "";registrationConsent=false})).keyboardType(.numberPad).frame(minHeight:44)
                                if birthYears.count>1{Picker(selection:Binding(get:{birthYear},set:{birthYear=$0;registrationConsent=false})){Text(tr("Not selected")).tag("");ForEach(birthYears,id:\.self){year in Text(year).tag(year)}}label:{Text(tr("Confirm birth year"))}}
                                if nricError==nil{let info=RegistrationPresentation.preview(nric,birthYear);LabeledContent(tr("Birth date"),value:info.date);LabeledContent(tr("Birth state"),value:tr(info.state));LabeledContent(tr("NRIC sex indicator (estimated)"),value:tr(info.sex))}
                                TextField(tr("Search primary institution"),text:$primaryInstitutionSearch).frame(minHeight:44)
                                Picker(selection:Binding(get:{primaryInstitutionId},set:{primaryInstitutionId=$0;registrationConsent=false})){Text(tr("Not selected")).tag("");ForEach(Array(registrationInstitutions.filter{$0.id==primaryInstitutionId || RegistrationInstitutionNames.matches(id:$0.id,name:$0.name,canonicalName:$0.canonicalName,search:primaryInstitutionSearch)}.prefix(100))){Text(RegistrationInstitutionNames.display($0.name)).tag($0.id)}}label:{Text(tr("Institution"))}
                                .task {
                                    let cached=InstitutionDirectoryCache.read()
                                    registrationInstitutions=InstitutionDirectoryCache.searchable(cached?.pack)
                                    if !InstitutionDirectoryCache.fresh(cached),
                                       let (pack,_)=try? await InstitutionDirectoryCache.refresh(cached), !Task.isCancelled {
                                        registrationInstitutions=InstitutionDirectoryCache.searchable(pack)
                                    }
                                }
                                if !nric.isEmpty,let nricError,birthYears.count != 2 || !birthYear.isEmpty{Text(tr(nricError)).font(.caption).foregroundStyle(.red)}
                            }
                            Picker(selection:$authLanguage){ForEach(RegistrationPresentation.languages.map{$0.0},id:\.self){lang in Text(RegistrationPresentation.languages.first{$0.0==lang}?.1 ?? lang).tag(lang)}}label:{Text(tr("Language"))}
                            if registering {
                                LabeledContent { Text(tr("Malaysia")).foregroundStyle(.secondary) } label: { Text(tr("Country")) }
                                VStack(alignment:.leading,spacing:4){
                                    Toggle(isOn:$registrationConsent) {
                                        Text(tr("I agree to registration data processing and the Terms of Service."))
                                            .font(.subheadline).fixedSize(horizontal:false,vertical:true)
                                    }.disabled(busy)
                                    HStack(spacing:12){
                                        Link(tr("Privacy policy"),destination:URL(string:"https://schoolday.my/privacy/")!)
                                        Link(tr("Terms of Service"),destination:URL(string:authLanguage=="ms" ? "https://schoolday.my/terms/#malay" : "https://schoolday.my/terms")!)
                                    }.font(.caption).buttonStyle(.borderless)
                                }
                            }
                            Button {
                                sendLoginCode(registration:registering)
                            } label: {
                                Text(resendSeconds > 0 ? "Request code in \(resendSeconds)s" : registering ? (authLanguage=="en" ? "Registration Code" : tr("Registration code")) : tr("Send login code"))
                                    .frame(maxWidth:.infinity,minHeight:44)
                            }.buttonStyle(.plain).accessibilityLabel(tr(registering ? "Send registration code" : "Send login code")).disabled(restoring || busy || resendSeconds > 0 || liveURL == nil || !authReady || email.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || (registering && (!registrationConsent || nricError != nil || service?.capabilities.accountRegistration != true || name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || nric.isEmpty)))
                            if !registering {
                                Button("Recover account") { sendLoginCode(registration:false,recovery:true) }
                                    .disabled(restoring || busy || resendSeconds > 0 || liveURL == nil || !authReady || email.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                            }
                        } else {
                            Text(recoveryChallenge ? "Verifying this one-time code signs out your previous sessions and cancels earlier sign-in codes." : tr(registering ? "Check your email for the six-digit registration code." : "Check your email for the six-digit login code."))
                            HStack(spacing:12){registrationIcon("number");TextField(recoveryChallenge ? "Recovery code" : tr(registering ? "Registration code" : "Login code"),text:$code).keyboardType(.numberPad).textContentType(.oneTimeCode)}.frame(minHeight:44)
                            Button(tr("Verify code")) { perform {
                                guard let challenge else { return }
                                let verified:LiveSession=try await liveRequest("/v1/auth/verify",["requestId":challenge,"code":code]);try LiveSessionStore.save(verified.token);cacheSession(verified);session=verified
                                recoveryChallenge=false;code="";self.challenge=nil;name="";nric="";email="";birthYear="";primaryInstitutionId="";primaryInstitutionSearch="";status=verified.recovered == true ? "Account recovered. Your previous sessions are signed out." : (verified.welcomePointsGranted == 100 ? "Welcome to Schoolday! You received 100 activity points." : "")
                            } }.disabled(busy || code.count != 6)
                            if !registering{Button(resendSeconds>0 ? "Resend in "+String(resendSeconds)+"s":(recoveryChallenge ? "Resend recovery code" : tr("Resend same code"))){sendLoginCode(registration:false,recovery:recoveryChallenge)}.disabled(busy || resendSeconds>0)}
                            Button(resendSeconds > 0 ? "Change email · resend in \(resendSeconds)s" : "Use another email or request a new code") { recoveryChallenge=false;challenge=nil;code="";status="" }.disabled(busy)
                        }
                    }
                }
                if session == nil && !PracticeVault.pin.isEmpty {
                    Section {
                        DisclosureGroup("Public offline practice on this device") {
                            Text("Anyone using this device can open these downloads. Account downloads stay separate.")
                            OfflinePractice(token:"public-device")
                        }
                    }
                }
                if restoring && session == nil { Section { Text("Checking your saved sign-in…"); Button("Use another account") { assistantNavigation.clear();LiveSessionStore.clear();restoring=false } } }
                if serviceError { Section { Text("Unable to check account service availability."); Button("Retry connection") { Task { await refreshService() } } } }
                if let service, !authReady { Section { Text(service.capabilities.accountAuthentication ? "Authentication dependencies are unavailable." : "Account authentication is temporarily unavailable.").font(.caption); Button("Retry connection") { Task { await refreshService() } }.disabled(checkingService) } }
                if let service, service.capabilities.accountAuthentication && !service.capabilities.accountRegistration { Text("New registrations are currently closed. Existing users can sign in.").font(.caption) }
                if localStoreWarning { Text("Local storage unavailable. Online features remain available.").font(.caption) }
                if liveURL == nil { Text("Account service is not configured. Ask the Schoolday administrator.").foregroundStyle(.red) }
                if !status.isEmpty { Text(status).font(.caption).foregroundStyle(.secondary) }
                if session == nil { Section {
                    HStack(spacing:6){
                        Button { Task { await refreshService() } } label: {
                            HStack(spacing:6){
                                Circle().fill(serviceDotColor).frame(width:8,height:8)
                                Text(tr("Service status")).font(.caption).foregroundStyle(.primary)
                            }.frame(minHeight:44)
                        }.buttonStyle(.borderless).disabled(checkingService).accessibilityLabel(serviceDotLabel + ". Check again")
                        Spacer(minLength:4)
                        Link("Report Issues",destination:URL(string:"mailto:cs@schoolday.my")!).font(.caption.bold()).foregroundStyle(.primary).buttonStyle(.borderless)
                        Spacer(minLength:4)
                        Text("v"+(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "—")).font(.caption).foregroundStyle(.secondary)
                    }
                } } else {
                    Section { Button {
                        Task { await refreshService() }
                    } label: {
                        HStack(spacing: 6) {
                            Circle().fill(serviceDotColor).frame(width: 8, height: 8)
                            Text(tr("Service status")).font(.caption).foregroundStyle(.primary)
                            Spacer();Text("v"+(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? "—")).font(.caption).foregroundStyle(.secondary)
                        }
                    }.buttonStyle(.plain).disabled(checkingService).accessibilityLabel(serviceDotLabel + ". Check again") }
                }
                if let session, page == "Profile" {
                    Section {
                        Button("Sign out", role: .destructive) {
                            perform {
                                do { let _: LiveOK = try await liveRequest("/v1/auth/logout", [:], token: session.token) }
                                catch let e as LiveError where e.status == 401 {}
                                if self.session?.token==session.token { reset() }
                            }
                        }.disabled(busy)
                    }
                }
            }
            }
            }.navigationTitle("").navigationBarTitleDisplayMode(.inline)
            .toolbar(.hidden,for:.navigationBar)
            .accessibilityHidden(showSubmenu)
            .overlay(alignment:.bottom) {
                GeometryReader { geometry in
                    ZStack(alignment:.bottom) {
                        if showSubmenu && session != nil {
                            Color.black.opacity(0.22)
                                .contentShape(Rectangle())
                                .onTapGesture { showSubmenu=false }
                                .accessibilityHidden(true)
                                .transition(.opacity)
                            VStack(alignment:.leading,spacing:8) {
                                HStack {
                                    Text(ModuleNavigation.label(submenuCategory,"en")).font(.title3.bold()).accessibilityAddTraits(.isHeader)
                                    Spacer()
                                    Button { showSubmenu=false } label: {
                                        Text("Close").frame(minWidth:44,minHeight:44).contentShape(Rectangle())
                                    }
                                }
                                ScrollView{
                                    VStack(alignment:.leading,spacing:4){
                                        if submenuCategory=="Achievements"{Button{selectSubmenu("Rankings")}label:{HStack{Label("Top 10 rankings",systemImage:"trophy");Spacer()}.frame(minHeight:44)};Divider()}
                                        ForEach(SchoolModules.destinations(submenuCategory,"",minor:false,age:18).filter{!["Institutions","Private"].contains($0.id) || submenuCategory != "Connect"}){m in
                                            let available=LivePilotNavigation.allows(m.id)
                                            let choose = { selectSubmenu(m.id) }
                                            Button(action: choose) { submenuLabel(m,available:available) }.disabled(!available)
                                                #if DEBUG
                                                .onAppear { if available && m.id == "Games" { fixture?.games = choose } }
                                                #endif
                                            Divider()
                                        }
                                    }.buttonStyle(.borderless)
                                }
                                .id(submenuCategory)
                            }
                            .padding(.horizontal,20).padding(.top,10).padding(.bottom,8)
                            .frame(maxWidth:.infinity)
                            .frame(maxHeight:min(geometry.size.height * 0.68,CGFloat(84 + 50 * (SchoolModules.destinations(submenuCategory,"",minor:false,age:18).filter{!["Institutions","Private"].contains($0.id) || submenuCategory != "Connect"}.count + (submenuCategory=="Achievements" ? 1:0)))))
                            .foregroundStyle(Color.primary).tint(Color.primary)
                            .background {
                                RoundedRectangle(cornerRadius:24)
                                    .fill(Color(uiColor:.secondarySystemGroupedBackground))
                                    .shadow(color:.black.opacity(0.12),radius:12,y:-4)
                            }
                            .padding(.horizontal,liveNavigationHorizontalInset)
                            .padding(.bottom,6)
                            .accessibilityAction(.escape){showSubmenu=false}
                            .transition(.offset(y:geometry.size.height))
                        }
                    }
                    .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.bottom)
                    .clipped()
                    .animation(reduceMotion ? nil : .easeInOut(duration:0.24),value:showSubmenu)
                    .allowsHitTesting(showSubmenu)
                }
            }
            .safeAreaInset(edge:.bottom,spacing:0){
                if session != nil && (!(page=="Chats" && groupThreadOpen) || showSubmenu) {
                    HStack(spacing:0){
                        ForEach(SchoolModules.categories,id:\.self){name in
                            let selected = (showSubmenu ? submenuCategory : menuCategory) == name
                            let toggle = { toggleCategory(name) }
                            Button(action: toggle) {
                                VStack(spacing:3){Image(systemName:["Connect":"bubble.left.and.bubble.right","Learn":"book","Campus":"building.2","Achievements":"rosette","Me":"person.crop.circle"][name] ?? "square.grid.2x2").font(.title2.weight(selected ? .bold : .regular));Text(ModuleNavigation.label(name,"en")).font(.caption2.weight(selected ? .semibold : .regular)).multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true)}
                                    .frame(maxWidth:.infinity,minHeight:46).foregroundStyle(Color.primary).contentShape(Rectangle())
                            }.buttonStyle(.plain).disabled(busy).accessibilityLabel(ModuleNavigation.label(name,"en")).accessibilityAddTraits(selected ? .isSelected:[])
                            #if DEBUG
                            .onAppear { if name == "Connect" { fixture?.connect = toggle } }
                            #endif
                        }
                    }.padding(.vertical,7).padding(.horizontal,8)
                    .modifier(SchooldayNavigationChrome())
                    .padding(.horizontal,liveNavigationHorizontalInset).padding(.bottom,5)
                }
            }
        }
    }

    private var workspace: some View {
        navigationShell
        .sheet(isPresented: $showStartupQuiz) {
            StartupQuizSheet(token: session?.token, showing: $showStartupQuiz, balance: $learningBalance)
                .id(session?.token)
        }
        .task(id:[session?.token ?? "",session?.user.id ?? "",String(showSubmenu),submenuCategory,String(describing:scenePhase)]) {
            menuCountSnapshot=nil;menuCountToken=nil
            guard showSubmenu,submenuCategory=="Connect",scenePhase == .active,let owner=session,
                  let expires=owner.expiresAt,expires>Int64(Date().timeIntervalSince1970*1000) else{return}
            while !Task.isCancelled {
                do {
                    let data:MenuNotificationCounts=try await liveRequest("/v1/auth/notifications/menu-counts",token:owner.token,expectedAccount:owner.user.id)
                    guard !Task.isCancelled,self.session?.token==owner.token,self.session?.user.id==owner.user.id,showSubmenu,submenuCategory=="Connect",scenePhase == .active else{return}
                    menuCountToken=owner.token
                    menuCountSnapshot=data.accountId==owner.user.id && expires>Int64(Date().timeIntervalSince1970*1000) ? data:nil
                } catch {
                    guard !Task.isCancelled,self.session?.token==owner.token else{return}
                    menuCountSnapshot=nil;menuCountToken=nil
                }
                do{try await Task.sleep(nanoseconds:30_000_000_000)}catch{return}
                guard expires>Int64(Date().timeIntervalSince1970*1000) else{menuCountSnapshot=nil;menuCountToken=nil;return}
            }
        }
        .onChange(of:showSubmenu){_,open in if !open{menuCountSnapshot=nil;menuCountToken=nil}}
        .task(id:page == "Profile" ? session?.token : nil) {
            if page=="Profile",let session {do {let v:LiveActivityPoints=try await liveRequest("/v1/auth/activity-points",token:session.token);if !Task.isCancelled {learningBalance=v.balance}}catch{}}
        }
        .task(id:session?.token){guard let token=session?.token else{return};while !Task.isCancelled{await syncLiveJoins(token);do{try await Task.sleep(nanoseconds:10_000_000_000)}catch{return}}}
        .onChange(of: session?.token) { old, new in
            if old != nil && old != new { SchooldayLiveActivities.shared.endAll();privateSyncCursor.reset() }
            learningBalance = nil; showStartupQuiz = true; updateNearby()
        }
        .onOpenURL { url in
            guard session != nil, url.scheme == "schoolday", url.host == "activity", url.pathComponents.count == 2 else { return }
            switch url.lastPathComponent {
            case "focus", "assessment":
                if page != "Quiz" { page="Quiz";menuCategory="Learn";showSubmenu=false }
            case "quiz":
                if page != "Quiz" { showStartupQuiz=true }
            case "upload":
                if page != "Chats" { page="Chats";menuCategory="Connect";showSubmenu=false }
            default: break
            }
        }
        .onChange(of: scenePhase) { _, phase in updateNearby(); if phase == .active { SchooldayLiveActivities.shared.reconcile() } }
        .task(id: (session?.token ?? "")+String(describing:scenePhase)) {
            guard scenePhase == .active,let session,UserDefaults.standard.string(forKey:"schoolday.push.disabled") != notificationSessionKey(session.token) else{return}
            let settings=await UNUserNotificationCenter.current().notificationSettings()
            guard !Task.isCancelled,self.session?.token==session.token else{return}
            let access=NotificationPermissionAccess(settings.authorizationStatus)
            guard access.canRegister else{
                guard access == .settingsRequired else{return}
                SchooldayPushState.shared.reset()
                let _:LiveOK?=try? await liveRequest("/v1/auth/notifications/disable",[:],token:session.token)
                return
            }
            UserDefaults.standard.set(notificationSessionKey(session.token),forKey:"schoolday.push.session")
            UIApplication.shared.registerForRemoteNotifications()
            while !Task.isCancelled {
                if !pushState.token.isEmpty {await refreshAuthorizedPush(session:session)}
                do{try await Task.sleep(nanoseconds:300_000_000_000)}catch{return}
                guard UserDefaults.standard.string(forKey:"schoolday.push.session")==notificationSessionKey(session.token) else{return}
            }
        }
        .task(id:pushState.token) {
            guard let session,!pushState.token.isEmpty,UserDefaults.standard.string(forKey:"schoolday.push.session")==notificationSessionKey(session.token) else{return}
            await refreshAuthorizedPush(session:session)
        }
        .onChange(of: nearbyEnabled) { _, _ in updateNearby() }
        .onChange(of: peerId) { _, _ in updateNearby() }
        .onDisappear { nearby?.stop();nearby=nil }
        .task(id: conversationID) {
            guard !conversationID.isEmpty, let session else { return }
            let current=conversationID
            do {
                let saved=try await EncryptedOutbox.load(account:session.user.id,conversation:current)
                if conversationID==current,self.session?.token==session.token { pending.merge(saved){ existing,_ in existing } }
            } catch { localStoreWarning=true }
            var burst=0
            while !Task.isCancelled {
                let more=await refresh()
                burst=more && burst<3 ? burst+1 : 0
                do { try await Task.sleep(nanoseconds: burst>0 ? 250_000_000 : 3_000_000_000) } catch { break }
            }
        }
    }
    @MainActor private func refreshAuthorizedPush(session expected: LiveSession) async {
        let key = notificationSessionKey(expected.token)
        func current() -> Bool { !Task.isCancelled && session?.token == expected.token }
        func enabled() -> Bool {
            current() && UserDefaults.standard.string(forKey:"schoolday.push.session") == key &&
                UserDefaults.standard.string(forKey:"schoolday.push.disabled") != key
        }
        guard enabled(), !pushState.token.isEmpty else{return}
        let settings=await UNUserNotificationCenter.current().notificationSettings()
        guard enabled(), NotificationPermissionAccess(settings.authorizationStatus).canRegister, !pushState.token.isEmpty else{return}
        let token=pushState.token
        let _:LiveOK?=try? await liveRequest("/v1/auth/notifications/register",["platform":"ios","token":token,"institutionNamesDefault":true],token:expected.token)
        guard current() else{return}
        let latest=await UNUserNotificationCenter.current().notificationSettings()
        guard current() else{return}
        if !enabled() || !NotificationPermissionAccess(latest.authorizationStatus).canRegister {
            let _:LiveOK?=try? await liveRequest("/v1/auth/notifications/disable",[:],token:expected.token)
        }
    }
    @MainActor private func refreshService() async {
        guard liveURL != nil, !checkingService else { return }
        checkingService=true
        defer { checkingService=false }
        do {
            let next: LiveServiceStatus = try await liveRequest("/v1/auth/status")
            guard !Task.isCancelled else { return }
            service = next
            serviceError=false
            if service?.capabilities.accountRegistration != true { registering=false }
            if service?.capabilities.privateSync != true { nearbyEnabled=false;updateNearby() }
        } catch { if !Task.isCancelled { serviceError=true } }
    }
    private func perform(_ action: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return };busy=true;status=""
        Task { @MainActor in
            defer { busy=false }
            do { try await action() } catch { status=error.localizedDescription }
        }
    }
    @MainActor private func updateNearby() {
        nearby?.stop();nearby=nil
        guard nearbyEnabled, scenePhase == .active, accepted, let session, let key, let peerId, !conversationID.isEmpty else { return }
        let current=conversationID
        nearbyStatus="Looking for paired contact…"
        let transport=NearbyLan(conversation:current,ownId:session.user.id,peerId:peerId,key:key,received:{ id,text in
            guard conversationID==current,nearbyEnabled,self.session?.token==session.token,!lines.contains(where:{$0.id==id}) else { return }
            lines=Array((lines+[LiveLine(id:id,own:false,text:text)]).suffix(500))
        },state:{ value in if conversationID==current && nearbyEnabled { nearbyStatus=value } })
        nearby=transport;transport.start()
    }
    private func open(_ id:String,_ k:SymmetricKey) { privateSyncCursor.reset();nearby?.stop();nearby=nil;nearbyEnabled=false;peerId=nil;pending=[:];conversationID=id;key=k;accepted=false;lines=[] }
    private func cacheSession(_ value:LiveSession){
        guard let expiry=value.expiresAt,expiry>Int64(Date().timeIntervalSince1970*1000) else{return}
        try? LiveRoomCache.save(OfflineSessionSnapshot(user:value.user,expiresAt:expiry),token:value.token,key:"session")
    }
    @MainActor private func restoreCachedSessionIfNeeded() {
        try? LiveRoomCache.protectOldScores()
        guard !Task.isCancelled, session == nil, restoring else { return }
        let token: String
        switch LiveSessionStore.read() {
        case .saved(let saved): token = saved
        case .missing: restoring = false; sessionRetryNeeded = false; return
        case .unavailable: sessionRetryNeeded = true; return
        }
        // A locally authenticated, unexpired snapshot may open even when the
        // path is offline. An expired snapshot is never installed.
        if let cached = LiveRoomCache.load(OfflineSessionSnapshot.self, token: token, key: "session"),
           cached.expiresAt > Int64(Date().timeIntervalSince1970*1000) {
            session = LiveSession(token: token, user: cached.user, welcomePointsGranted: nil, expiresAt: cached.expiresAt)
            restoring = false
        }
    }
    @MainActor private func restoreOrValidateSession() async {
        guard !Task.isCancelled else { return }
        let now = { Int64(Date().timeIntervalSince1970 * 1000) }
        let token: String
        let mode: LiveSessionValidation.Mode
        if let current = session {
            token = current.token
            mode = .active
        } else if restoring {
            switch LiveSessionStore.read() {
            case .saved(let saved): token = saved
            case .missing: restoring = false; sessionRetryNeeded = false; return
            case .unavailable: sessionRetryNeeded = true; return
            }
            mode = .restoring
        } else { sessionRetryNeeded = false; return }
        do {
            let fresh: LiveSession = try await liveRequest("/v1/auth/session", token: token)
            guard LiveSessionValidation.matchesResponse(expectedToken: token, expectedAccount: session?.user.id,
                token: fresh.token, account: fresh.user.id, expiresAt: fresh.expiresAt, now: now()) else {
                throw LiveError(text: "Invalid session response")
            }
            guard LiveSessionValidation.canApply(mode: mode, expectedToken: token,
                currentToken: session?.token, restoring: restoring,
                storedToken: session == nil && restoring ? LiveSessionStore.load() : nil, cancelled: Task.isCancelled) else { return }
            cacheSession(fresh)
            session = fresh
            restoring = false
            sessionRetryNeeded = false
        } catch is CancellationError {
            return
        } catch {
            let decision = LiveSessionValidation.failure(mode: mode, expectedToken: token,
                currentToken: session?.token, restoring: restoring,
                storedToken: session == nil && restoring ? LiveSessionStore.load() : nil, cancelled: Task.isCancelled,
                status: (error as? LiveError)?.status, expiresAt: session?.expiresAt, now: now())
            if decision == .retry { sessionRetryNeeded = true }
            if decision == .retire {
                sessionRetryNeeded = false
                if session == nil { LiveRoomCache.clear(token: token, revoke: true) }
                reset()
                restoring = false
            }
        }
    }
    private func sendLoginCode(registration:Bool,recovery:Bool=false) {
        guard resendSeconds == 0, !registration || (registrationConsent && nricError == nil) else { return }
        perform {
            var b:[String:Any]=["email":email]
            if registration { b["fullName"]=name; b["nric"]=nric; b["birthYear"]=Int(birthYear)!; b["primaryInstitutionId"]=primaryInstitutionId; b["consent"]=registrationConsent }
            let r:LiveChallenge=try await liveRequest(recovery ? "/v1/auth/recover" : (registration ? "/v1/auth/register" : "/v1/auth/login"),b)
            recoveryChallenge=recovery; challenge=r.requestId; code=""; nric=""; resendSeconds=60; status=recovery ? "If eligible, a recovery code has been sent. Check your email." : "If eligible, a six-digit code has been sent. Check spam or junk mail. If you are new to Schoolday, choose Register."
            Task { @MainActor in
                while resendSeconds > 0 {
                    do { try await Task.sleep(nanoseconds: 1_000_000_000) } catch { return }
                    resendSeconds -= 1
                }
            }
        }
    }
    private func reset() { privateSyncCursor.reset();assistantNavigation.clear();biometricAccess.invalidate();cancelBiometricPrompt();biometricMessage=nil;biometricPreferenceRevision += 1;SchooldayLiveActivities.shared.endAll();if let token=session?.token{LiveRoomCache.clear(token:token,revoke:true)};showSubmenu=false;SchooldayPushState.shared.reset();LiveSessionStore.clear();joinedRoomID=nil;page="Chats";menuCategory="Connect";nearby?.stop();nearby=nil;nearbyEnabled=false;peerId=nil;pending=[:];session=nil;challenge=nil;code="";pairing="";target="";key=nil;conversationID="";accepted=false;lines=[];message="";status="" }
    @MainActor private func refresh() async -> Bool {
        guard service?.capabilities.privateSync == true || (service == nil && accepted), let session,let key,!conversationID.isEmpty,
              let attempt=privateSyncCursor.begin() else { return false }
        let id=conversationID,path="/v1/chat/"+id+"/messages"
        func current()->Bool{!Task.isCancelled && conversationID==id && self.session?.token==session.token && self.session?.user.id==session.user.id && privateSyncCursor.current(attempt)}
        defer{privateSyncCursor.finish(attempt)}
        do {
            let inbox:LiveInbox=try await liveRequest(path+attempt.suffix,token:session.token,expectedAccount:session.user.id)
            guard current(),let catchUp=privateSyncCursor.accept(attempt,accepted:inbox.accepted,next:inbox.nextAfter,more:inbox.hasMore==true) else{return false}
            accepted=inbox.accepted
            peerId=inbox.accepted ? inbox.peerId : nil
            if !accepted { nearbyEnabled=false;updateNearby();lines=[];return false }
            let incoming=inbox.messages.map { m in
                let text: String
                do {
                    guard let data=Data(liveHex:m.ciphertext) else { throw LiveError(text:"Invalid data") }
                    let box=try AES.GCM.SealedBox(combined:data)
                    let clear=try AES.GCM.open(box,using:key,authenticating:Data((id+"|"+m.id+"|"+m.sender).utf8))
                    text=String(data:clear,encoding:.utf8) ?? "Invalid message"
                } catch { text="Unable to verify or decrypt message" }
                return LiveLine(id:m.id,own:m.sender==session.user.id,text:text)
            }
            guard current() else{return false}
            var seen=Set<String>();lines=Array((lines+incoming).filter{seen.insert($0.id).inserted}.suffix(500))
            for (messageId,ciphertext) in pending.filter({privateSyncCursor.mayRetry($0.key)}).prefix(10) {
                guard current() else{break}
                do{
                    let _: LiveOK = try await liveRequest(path,["id":messageId,"ciphertext":ciphertext],token:session.token,expectedAccount:session.user.id)
                }catch let failure as LiveError where current() && failure.status==409 && failure.text=="Message ID conflict"{
                    privateSyncCursor.retainConflict(messageId)
                    status="A pending message conflicts with a server record. Reopen this chat to retry."
                    continue
                }
                try await EncryptedOutbox.remove(account:session.user.id,conversation:id,id:messageId)
                if current(){pending.removeValue(forKey:messageId)}
            }
            return catchUp
        } catch {
            if current(){
                if let failure=error as? LiveError,let code=failure.status{
                    if code==400 && attempt.suffix.hasPrefix("?after="){privateSyncCursor.reset()}
                    if [401,403,404,409].contains(code){privateSyncCursor.reset();accepted=false;peerId=nil;nearbyEnabled=false;updateNearby();lines=[]}
                }
                status="Unable to refresh messages. Reconnect or sign in again."
            }
            return false
        }
    }
}

private struct StartupQuizOption: Codable, Identifiable { let id:String; let text:String }
private struct StartupQuizImage: Decodable { let data:String; let alt:String }
private struct StartupQuizQuestion: Decodable {
    let id:String
    let subject:String
    let prompt:String
    let options:[StartupQuizOption]
    let image:StartupQuizImage?
    let slot:Int?
    let bankVersion:Int?
    let settled:Bool?
    let balance:Int?
    let correctAnswer:String?
    let explanation:String?
    func valid(forScoring:Bool) -> Bool {
        let ids=Set(options.map(\.id))
        guard !id.isEmpty, !prompt.isEmpty, options.count >= 2, ids.count == options.count, options.allSatisfy({!$0.id.isEmpty && !$0.text.isEmpty}) else { return false }
        if forScoring { return slot != nil && bankVersion != nil && balance != nil && settled != nil }
        return correctAnswer.map{ids.contains($0)} == true
    }
}
private struct StartupQuizPack: Decodable { let questions:[StartupQuizQuestion] }
private struct StartupQuizResult: Decodable {
    let correct:Bool
    let delta:Int
    let correctAnswer:String?
    let explanation:String?
    let balance:Int
    let alreadySettled:Bool
}
private struct StartupQuizSheet: View {
    let token:String?
    @Binding var showing:Bool
    @Binding var balance:Int?
    @State private var question:StartupQuizQuestion?
    @State private var selected:String?
    @State private var result:String?
    @State private var detail=""
    @State private var error=""
    @State private var busy=false
    @State private var retry=0
    @State private var activityOwner=UUID()
    var body:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:16) {
                HStack {
                    Text("Quick quiz").font(.title2.bold())
                    Spacer()
                    Text(token == nil ? "Practice" : "Learning points").font(.caption).foregroundStyle(.secondary)
                }
                Text(token == nil ? "Practice mode · Sign in to earn points" : "Correct +1 · Incorrect −1 · Skip 0").font(.subheadline).foregroundStyle(.secondary)
                if let question {
                    if question.settled == true {
                        Text("Points already recorded for this interval. Try again in a few minutes.")
                    } else {
                        Text(question.subject.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        Text(question.prompt).font(.title2.weight(.semibold)).fixedSize(horizontal:false,vertical:true)
                        if let image=question.image {
                            if image.data.hasPrefix("data:image/png;base64,"),image.data.count <= 400000,
                               let data=Data(base64Encoded:String(image.data.dropFirst("data:image/png;base64,".count))),let picture=UIImage(data:data) {
                                Image(uiImage:picture).resizable().scaledToFit().frame(maxWidth:.infinity,maxHeight:220).accessibilityLabel(image.alt)
                            }else{Text(image.alt).font(.caption)}
                        }
                        ForEach(Array(question.options.enumerated()),id: \.element.id) { index,choice in
                            Button { selected=choice.id } label: {
                                HStack(spacing:14) {
                                    Text(String(Array("ABCDEF")[index % 6])).font(.headline)
                                        .frame(width:32,height:32).background(Color.primary.opacity(0.08),in:RoundedRectangle(cornerRadius:8))
                                    Text(choice.text).font(.body).multilineTextAlignment(.leading).frame(maxWidth:.infinity,alignment:.leading)
                                    Image(systemName:selected == choice.id ? "largecircle.fill.circle" : "circle")
                                }.padding(14).frame(minHeight:58)
                                 .background(selected == choice.id ? Color.primary.opacity(0.12) : Color.clear,in:RoundedRectangle(cornerRadius:12))
                                 .overlay(RoundedRectangle(cornerRadius:12).strokeBorder(selected == choice.id ? Color.primary : Color.secondary.opacity(0.35),lineWidth:selected == choice.id ? 2 : 1))
                                 .contentShape(Rectangle())
                            }.buttonStyle(.plain).disabled(busy || result != nil)
                             .accessibilityAddTraits(selected == choice.id ? .isSelected : [])
                        }
                    }
                }else if error.isEmpty { ProgressView("Downloading question…").frame(maxWidth:.infinity) }
                if let result {
                    VStack(alignment:.leading,spacing:6){Text(result).font(.headline);if !detail.isEmpty{Text(detail).font(.subheadline)}}
                        .frame(maxWidth:.infinity,alignment:.leading).padding(14).background(Color.secondary.opacity(0.10),in:RoundedRectangle(cornerRadius:12))
                }
                if !error.isEmpty {Text(error).foregroundStyle(.red);Button(question == nil ? "Retry download" : "Load question again"){retry += 1}.disabled(busy)}
            }.padding(24).frame(maxWidth:560).frame(maxWidth:.infinity)
        }
        .safeAreaInset(edge:.bottom){
            VStack(spacing:10){
                if let q=question,q.settled != true,result == nil {
                    Button { answer(q) } label: {Text(busy ? "Checking…" : "Submit answer").font(.headline).frame(maxWidth:.infinity,minHeight:44)}
                        .buttonStyle(.borderedProminent).tint(.primary).disabled(busy || selected == nil)
                }
                Button { showing=false } label:{Text(result == nil && question?.settled != true ? "Skip" : "Continue").frame(maxWidth:.infinity,minHeight:44)}
                    .buttonStyle(.bordered).tint(.primary).disabled(busy)
            }.padding(.horizontal,24).padding(.vertical,10).frame(maxWidth:560).frame(maxWidth:.infinity).background(.regularMaterial)
        }
        .interactiveDismissDisabled(busy)
        .onChange(of: question?.id) { _, _ in updateActivity() }
        .onChange(of: result) { _, _ in updateActivity() }
        .onDisappear { SchooldayLiveActivities.shared.finish(.quiz, owner: activityOwner) }
        .task(id:retry){
            error="";question=nil;selected=nil;result=nil;detail=""
            do{
                if let token {
                    let q:StartupQuizQuestion=try await liveRequest("/v1/auth/startup-quiz/v2",[:],token:token)
                    guard !Task.isCancelled else{return}
                    guard q.valid(forScoring:true) else{throw LiveError(text:"Invalid scored question")}
                    question=q;balance=q.balance
                }else{
                    let pack:StartupQuizPack=try await liveRequest("/v1/quiz/quick-practice")
                    guard !Task.isCancelled else{return}
                    guard let q=pack.questions.filter({$0.valid(forScoring:false)}).randomElement() else {throw LiveError(text:"No valid practice questions available")}
                    question=q
                }
            }catch{if !Task.isCancelled{self.error="Unable to download the quiz. Retry or skip."}}
        }
    }
    @MainActor private func updateActivity() {
        let activities=SchooldayLiveActivities.shared
        if token != nil, question?.settled != true, question != nil, result == nil {
            activities.show(.quiz, owner: activityOwner, state: .init(completed: 0, total: 1, status: "Question ready"))
        } else { activities.finish(.quiz, owner: activityOwner) }
    }
    private func answer(_ q:StartupQuizQuestion){
        guard let selected,!busy,result == nil,q.settled != true else{return}
        busy=true;error=""
        Task { @MainActor in
            defer{busy=false}
            if let token,let slot=q.slot,let version=q.bankVersion{
                do{
                    let r:StartupQuizResult=try await liveRequest("/v1/auth/startup-quiz/v2/answer",["slot":slot,"bankVersion":version,"questionId":q.id,"answer":selected],token:token)
                    balance=r.balance
                    result=r.alreadySettled ? "Points already recorded." : r.correct ? "Correct! +1 point" : "Incorrect. −1 point"
                    detail=r.alreadySettled ? "" : "Correct answer: "+(r.correctAnswer ?? "")+" · "+(r.explanation ?? "")
                }catch let e as LiveError where e.status == 400 {
                    self.error="This question is no longer valid. Load a new question; no new score was recorded."
                    question=nil;self.selected=nil
                }catch{self.error="Score not confirmed. Retry the answer or reload the question to check its status."}
            }else if token == nil,let correct=q.correctAnswer{
                result=selected == correct ? "Correct!" : "Incorrect."
                detail="Correct answer: "+(q.options.first{$0.id == correct}?.text ?? "")+" · "+(q.explanation ?? "")
            }else{question=nil;self.selected=nil;error="The quiz changed while signing in. Load a new question."}
        }
    }
}

// Require a complete partition of known and new revisions before replacing any rows.
func reconcileSubgroups<T>(known:[String:T], order:[String], removed:[String], changes:[(String,T)]) throws -> [String:T] {
    let wanted = Set(order)
    let previous = Set(known.keys)
    let revisions = Set(changes.map { $0.0 })
    guard order.count <= 200, wanted.count == order.count,
          Set(removed).count == removed.count, Set(removed) == previous.subtracting(wanted),
          revisions.count == changes.count, revisions == wanted.subtracting(previous)
    else { throw URLError(.cannotParseResponse) }
    var next = known.filter { wanted.contains($0.key) }
    for (revision, group) in changes { next[revision] = group }
    return next
}

func canDiscoverGroup(joined:Bool, closed:Bool, restricted:Bool, invited:Bool) -> Bool {
    !joined && !closed && (!restricted || invited)
}

func subgroupMatch(_ name:String,_ kind:String,_ session:String,_ query:String) -> Bool {
    (name+" "+kind+" "+session).localizedCaseInsensitiveContains(query.trimmingCharacters(in:.whitespacesAndNewlines))
}

func subgroupJoin(_ id:String) -> [String:String] { ["action":"join","id":id] }

func matchesSubgroupKind(id:String, kind:String, query:String) -> Bool {
    let term = query.trimmingCharacters(in:.whitespacesAndNewlines)
    return id.hasPrefix("subgroup-") && !term.isEmpty && kind.localizedCaseInsensitiveContains(term)
}

private struct InstitutionRoomRecord: Codable, Identifiable {
    let id:String; let name:String; let kind:String; let institutionId:String; let institutionName:String
    let institutionKind:String; let logoKey:String?; let role:String; let canPost:Bool
    let lastMessage:InstitutionRoomMessage?
    var logoChannel:String { liveInstitutionLogoChannel(institutionId) }
}
private struct InstitutionRoomListResponse:Decodable {let rooms:[InstitutionRoomRecord]}
private struct InstitutionRoomMessage:Codable,Identifiable {
    let id:String;let senderName:String;let own:Bool;let text:String;let created:Int64
    struct Reaction:Codable,Identifiable{let emoji:String;let count:Int;let mine:Bool;var id:String{emoji}}
    let reactions:[Reaction]?
}
private struct InstitutionRoomHistory:Decodable {let messages:[InstitutionRoomMessage];let messageActions:Bool?}
private struct GroupPhotoList:Decodable {struct Photo:Decodable{let id:String;let contentType:String};let testSendEnabled:Bool;let production:Bool?;let reason:String?;let videoSendEnabled:Bool?;let photos:[Photo]}
private struct GroupPhotoUpload:Decodable {let id:String}
private struct GroupPhotoDownload:Decodable {let url:URL}

// Display only. Keep canonical names/IDs unchanged for search and API operations.
private func liveInstitutionDisplayName(_ rawName:String)->String {
    let name=RegistrationInstitutionNames.display(rawName)
    guard let range=name.range(of:#"\s+\(([A-Za-z0-9]{2,12})\)\s*$"#,options:.regularExpression) else{return name}
    let suffix=String(name[range]).trimmingCharacters(in:.whitespacesAndNewlines)
    let short=String(suffix.dropFirst().dropLast()).uppercased()
    let base=String(name[..<range.lowerBound]).trimmingCharacters(in:.whitespacesAndNewlines)
    let initials=base.components(separatedBy:CharacterSet.alphanumerics.inverted).compactMap{$0.first}.map{String($0)}.joined().uppercased()
    let known:Set<String>=["UITM","UTEM","UNIMAP","UNISZA","UNIMAS","UMK","UPNM","UPSI","USIM","UUM","UMS","UTHM","UMT","UTAR","IIUM","UIAM","MMU"]
    return short==initials || known.contains(short) ? base:name
}
private struct LiveInstitutionRooms:View {
    let token:String
    let enabled:Bool
    let initialRoomID:String?
    let onMore:()->Void
    let onThreadChanged:(Bool)->Void
    let onChat:(String)->Void
    var metadataAccount:String=""
    var metadataExpiry:Int64=0
    var metadataEnabled:Bool=false
    @Environment(\.scenePhase) private var metadataPhase
    @State private var grantInstance=UUID().uuidString
    @State private var metadataSession:JoinedRoomMetadataSession?
    @State private var metadataRows:[JoinedRoomMetadata]=[]
    @State private var liveAvailable=false
    @State private var metadataDenied=false
    @State private var knownLiveIDs:Set<String>?
    @State private var metadataRefresh=0
    @State private var rooms:[InstitutionRoomRecord]=[]
    @State private var selected:String?
    @State private var groupQuery:String?
    @State private var search=""
    @State private var loading=true
    @State private var error=""
    @State private var directory:PublicInstitutionPack?
    @State private var directoryError=""
    @State private var pendingJoins:[String]=[]
    @State private var joinError=""
    @State private var refreshID=0
    @State private var refreshingRooms=false
    @State private var refreshingDirectory=false
    @FocusState private var searchFocused:Bool
    private var matches:[PublicInstitution] {
        let q=search.trimmingCharacters(in:.whitespacesAndNewlines)
        guard q.count>=2 else{return []}
        let joined=Set(rooms.filter{$0.id.hasPrefix("community-")}.map(\.institutionId))
        return Array(InstitutionDirectoryCache.searchable(directory).lazy.filter{item in
            let searchableText = [item.name,item.canonicalName ?? "",item.state ?? "",item.code ?? ""].joined(separator:" ")
            return !joined.contains(item.id) && (RegistrationInstitutionNames.matches(id:item.id,name:item.name,canonicalName:item.canonicalName,search:q) || searchableText.localizedCaseInsensitiveContains(q))
        }.prefix(250))
    }
    private var visible:[InstitutionRoomRecord] {
        rooms.filter { r in
            (r.name+" "+r.institutionName+" "+r.role).localizedCaseInsensitiveContains(search.trimmingCharacters(in:.whitespacesAndNewlines)) ||
                matchesSubgroupKind(id:r.id,kind:r.kind,query:search) ||
                RegistrationInstitutionNames.matches(id:r.institutionId,name:r.institutionName,canonicalName:nil,search:search)
        }
    }
    private var current:InstitutionRoomRecord? { rooms.first{$0.id==selected} }
    private var grantEnabled:Bool{enabled&&metadataEnabled}
    private var grantOwner:JoinedMetadataOwner{.init(base:liveBase,account:metadataAccount,sessionExpiry:metadataExpiry,instance:grantInstance)}
    private var grantTaskID:String{"\(token)-\(metadataExpiry)-\(grantEnabled)-\(metadataPhase)-\(metadataDenied)-\(metadataRefresh)"}
    @MainActor private func retireMetadata(){
        metadataSession?.retire();metadataRows=[];metadataRefresh+=1
    }
    @MainActor private func accessLost(){
        guard grantEnabled else{return}
        metadataDenied=true;retireMetadata();rooms=[];selected=nil;groupQuery=nil;liveAvailable=false
        refreshID+=1
    }
    @MainActor private func transportLost(){
        guard grantEnabled else{return}
        rooms=[];selected=nil;groupQuery=nil;liveAvailable=false
    }
    @MainActor private func runMetadata() async {
        guard grantEnabled,metadataPhase == .active,!metadataDenied,!metadataAccount.isEmpty,metadataExpiry>JoinedMetadataClock.now().wall else{metadataSession?.retire();metadataRows=[];return}
        if metadataSession==nil{metadataSession=JoinedRoomMetadataSession(storage:DeviceJoinedMetadataStorage())}
        guard let cache=metadataSession else{return}
        let owner=grantOwner
        while !Task.isCancelled,metadataPhase == .active,!metadataDenied,owner.sessionExpiry>JoinedMetadataClock.now().wall {
            if let request=cache.begin(owner,.now()){
                do {
                    let wire=try await liveJoinedMetadata(request.known,token:token,account:metadataAccount)
                    guard !Task.isCancelled,metadataPhase == .active,!metadataDenied else{return}
                    cache.accept(request,wire,owner,.now())
                }catch{
                    if Task.isCancelled{return}
                    if let e=error as? LiveError,[401,403,409].contains(e.status ?? 0){metadataDenied=true;retireMetadata();return}
                    if error is URLError{cache.transportFailure(request,owner,.now())}
                    else{cache.retire();metadataRows=[]}
                }
            }
            do{try await Task.sleep(nanoseconds:45_000_000_000)}catch{return}
        }
        cache.retire();metadataRows=[]
    }
    @MainActor private func checkMetadata() async {
        let owner=grantOwner
        while !Task.isCancelled,grantEnabled,metadataPhase == .active,!metadataDenied {
            if let cache=metadataSession{
                let rows=cache.visible(owner,.now())
                if let ids=knownLiveIDs,rows.contains(where:{!ids.contains($0.id)}){retireMetadata()}
                else{metadataRows=rows}
            }else{metadataRows=[]}
            do{try await Task.sleep(nanoseconds:1_000_000_000)}catch{return}
        }
    }
    var body:some View {
        Group {
        if grantEnabled && (metadataPhase != .active || !liveAvailable) {
            OfflineJoinedRoomsView(rows:metadataPhase == .active && !metadataDenied ? metadataRows:[])
        }else{
        GeometryReader { geo in
            let wide=geo.size.width>=768
            HStack(spacing:0){
                if wide || current==nil { sidebar.frame(width:wide ? min(max(geo.size.width*0.30,250),390):geo.size.width) }
                if wide { Divider() }
                if let current, let groupQuery, current.id.hasPrefix("community-") {
                    LiveSubgroupsView(roomID:current.id,token:token,initialSearch:groupQuery,onBack:{self.groupQuery=nil;selected=nil},onAccessLost:accessLost).id([current.id,token,groupQuery])
                } else if let current { LiveInstitutionThread(room:current,token:token,back:{selected=nil},onChat:onChat,metadataOnly:grantEnabled,onAccessLost:accessLost,onTransportLost:transportLost).id([current.id,token]) }
                else if wide { Text("Select a school or university room").foregroundStyle(.secondary).frame(maxWidth:.infinity,maxHeight:.infinity) }
            }
        }
        }
        }.onChange(of:current?.id,initial:true){_,value in onThreadChanged(value != nil)}
        .onChange(of:metadataPhase,initial:true){_,phase in
            if grantEnabled && phase != .active {retireMetadata();rooms=[];selected=nil;groupQuery=nil;liveAvailable=false;knownLiveIDs=nil}
        }
        .onChange(of:grantEnabled){_,value in
            retireMetadata();metadataDenied=false;knownLiveIDs=nil
            if value{rooms=[];selected=nil;groupQuery=nil;liveAvailable=false;LiveRoomCache.remove(token:token,key:"rooms")}
        }
        .onDisappear{onThreadChanged(false);metadataSession?.retire();metadataRows=[]}
        .task(id:grantTaskID){await runMetadata()}
        .task(id:grantTaskID){await checkMetadata()}
        .task(id:token){while !Task.isCancelled{await loadDirectory();do{try await Task.sleep(nanoseconds:30_000_000_000)}catch{return}}}
        .task(id:"\(token)-\(enabled)-\(refreshID)-\(grantEnabled ? String(describing:metadataPhase):"ordinary")-\(grantEnabled)"){
            if refreshID==0{selected=initialRoomID}
            if !enabled { rooms=[];selected=nil;loading=false;LiveRoomCache.remove(token:token,key:"rooms");return }
            if grantEnabled {
                LiveRoomCache.remove(token:token,key:"rooms")
                guard metadataPhase == .active else{rooms=[];selected=nil;loading=false;return}
            }else if let saved=LiveRoomCache.load([InstitutionRoomRecord].self,token:token,key:"rooms"){rooms=saved}
            loading=rooms.isEmpty
            while !Task.isCancelled {
                pendingJoins=LiveJoinQueue.pending(token)
                await reloadRooms()
                do { try await Task.sleep(nanoseconds:self.error.isEmpty ? 20_000_000_000 : 5_000_000_000) } catch { return }
            }
        }
    }
    @MainActor private func discardRoomAccess(status:Int?){
        if status==401{
            rooms=[];selected=nil
            LiveRoomCache.clear(token:token,revoke:true)
            return
        }
        var ids=Set(rooms.map(\.id))
        ids.formUnion(knownLiveIDs ?? [])
        ids.formUnion(metadataRows.map(\.id))
        if let cached=LiveRoomCache.load([InstitutionRoomRecord].self,token:token,key:"rooms",maxAge:.infinity){
            ids.formUnion(cached.map(\.id))
        }
        LiveRoomCache.removeRoomAccess(token:token,ids:ids)
        rooms=[];selected=nil
    }
    @MainActor private func reloadRooms() async {
        guard enabled,!refreshingRooms,(!grantEnabled || metadataPhase == .active) else{return}
        refreshingRooms=true;defer{refreshingRooms=false;loading=false}
        do {
            let result:InstitutionRoomListResponse=try await liveRequest("/v1/rooms/list",token:token,expectedAccount:grantEnabled ? metadataAccount:nil)
            guard !Task.isCancelled,(!grantEnabled || metadataPhase == .active) else{return}
            let removed=Set(rooms.map(\.id)).subtracting(result.rooms.map(\.id))
            for id in removed{
                LiveRoomCache.remove(token:token,key:"messages/"+id)
                LiveMediaOutbox.device.clearRoom(token,id)
            }
            if grantEnabled {
                let ids=Set(result.rooms.map(\.id))
                if knownLiveIDs?.contains(where:{!ids.contains($0)})==true || metadataRows.contains(where:{!ids.contains($0.id)}){retireMetadata()}
                knownLiveIDs=ids;metadataDenied=false;liveAvailable=true
            }
            rooms=result.rooms;error=""
            if !grantEnabled{try? LiveRoomCache.save(rooms,token:token,key:"rooms")}
            if let selected,!rooms.contains(where:{$0.id==selected}){self.selected=nil}
        } catch {
            if Task.isCancelled{return}
            if grantEnabled {
                if let e=error as? LiveError,[401,403,404].contains(e.status ?? 0){discardRoomAccess(status:e.status)}
                transportLost()
                if !(error is URLError){metadataDenied=true;retireMetadata()}
                self.error=""
            }else if let e=error as? LiveError,e.status==401 || e.status==403{discardRoomAccess(status:e.status);self.error="Access unavailable. Sign in again."}
            else{self.error=""}
        }
    }
    @MainActor private func refreshList() async {
        await reloadRooms()
        await loadDirectory(force:true)
    }
    private var sidebar:some View {
        VStack(alignment:.leading,spacing:10){
            HStack{
                Image(systemName:"magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                TextField("Search groups or institutions",text:$search).focused($searchFocused).accessibilityLabel("Search groups or institutions")
                if !search.isEmpty{
                    Button{search=""}label:{
                        Image(systemName:"xmark.circle.fill")
                            .frame(minWidth:44,minHeight:44)
                            .contentShape(Rectangle())
                    }.accessibilityLabel("Clear search")
                }
            }.padding(10).background(.quaternary,in:RoundedRectangle(cornerRadius:12)).padding(.horizontal,12)
            if !enabled { Text("Institution rooms are not currently enabled.").foregroundStyle(.secondary).padding(16) }
            else if loading { ProgressView().padding(16) }
            else if !error.isEmpty { Text(error).padding(16) }
            else if rooms.isEmpty { Text("No joined groups yet. Search for a school or university to join.").foregroundStyle(.secondary).padding(16) }
            ScrollView{
                LazyVStack(alignment:.leading,spacing:2){
                    ForEach(visible.sorted{a,b in
                        let left=a.lastMessage?.created ?? 0,right=b.lastMessage?.created ?? 0
                        if left != right{return left>right}
                        if a.institutionName != b.institutionName{return a.institutionName<b.institutionName}
                        if a.name != b.name{return a.name<b.name}
                        return a.id<b.id
                    }){r in
                        Button {groupQuery=nil;selected=r.id} label:{
                            HStack(spacing:12){
                                GroupAvatar(channel:r.logoChannel,title:liveInstitutionDisplayName(r.institutionName),size:48)
                                VStack(alignment:.leading,spacing:4){
                                    Text(r.id.hasPrefix("community-") ? liveInstitutionDisplayName(r.name).uppercased() : r.name).font(.subheadline.bold())
                                    Text((!r.id.hasPrefix("community-") && r.name != r.institutionName ? liveInstitutionDisplayName(r.institutionName)+" · " : "") + (r.lastMessage.map{($0.own ? "You":$0.senderName)+": "+$0.text} ?? (r.role+" · "+(r.canPost ? "Group room":"Read only")))).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                }
                                Spacer(minLength:4)
                                if let last=r.lastMessage{Text(Date(timeIntervalSince1970:Double(last.created)/1000).formatted(date:.abbreviated,time:.shortened)).font(.caption2).foregroundStyle(.secondary).lineLimit(2)}
                                else{Image(systemName:"chevron.right").font(.caption).foregroundStyle(.secondary)}
                            }.padding(10).frame(minHeight:68).background(selected==r.id ? Color.primary.opacity(0.10):Color.clear,in:RoundedRectangle(cornerRadius:12))
                        }.buttonStyle(.plain).accessibilityAddTraits(selected==r.id ? .isSelected:[])
                        Divider().padding(.leading,70)
                    }
                    if !search.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && enabled {
                            ForEach(rooms.filter{$0.id.hasPrefix("community-")}){room in
                                Button("Search groups in "+room.institutionName){
                                    groupQuery=search.trimmingCharacters(in:.whitespacesAndNewlines)
                                    selected=room.id
                                }.padding(10)
                            }
                    }
                    if search.trimmingCharacters(in:.whitespacesAndNewlines).count>=2 {
                        Text("Find a group").font(.caption.bold()).foregroundStyle(.secondary).padding(10).accessibilityAddTraits(.isHeader)
                        if !joinError.isEmpty{Text(joinError).font(.caption).padding(8)}
                        if !directoryError.isEmpty{Text(directoryError).font(.caption)}
                        else if directory==nil{ProgressView("Loading institutions…")}
                        else if matches.isEmpty{Text("No new matching institutions.").font(.caption).padding(8)}
                        
                        ForEach(matches){item in
                            Button{Task{await join(item)}}label:{
                                HStack{LiveInstitutionDirectoryRow(item:item);Spacer();Text(pendingJoins.contains(item.id) ? "Requested" : "Join").font(.caption)}
                                    .padding(10)
                            }.disabled(!enabled || pendingJoins.contains(item.id))
                        }
                        Text("Membership does not verify affiliation.").font(.caption2).foregroundStyle(.secondary).padding(8)
                    }
                }.padding(.horizontal,8)
            }.refreshable { await refreshList() }
        }.padding(.top,8)
    }
    @MainActor private func loadDirectory(force:Bool=false) async {
        guard !refreshingDirectory else{return}
        refreshingDirectory=true;defer{refreshingDirectory=false}
        directoryError=""
        let cached=InstitutionDirectoryCache.read()
        if let cached{directory=cached.pack}
        if !force && InstitutionDirectoryCache.fresh(cached){return}
        do{let (p,saved)=try await InstitutionDirectoryCache.refresh(cached);if !Task.isCancelled{directory=p;if !saved{directoryError="Catalogue available for this session; local save failed."}}}
        catch{if !Task.isCancelled{directoryError=cached == nil ? "Directory update unavailable. Searching saved institutions." : ""}}
    }
    @MainActor private func join(_ item:PublicInstitution) async {
        guard enabled,!pendingJoins.contains(item.id) else{return}
        do{try LiveJoinQueue.add(item.id,token:token);pendingJoins=LiveJoinQueue.pending(token);joinError="";searchFocused=false}
        catch{joinError="Unable to save group request on this device."}

    }
}
private struct LiveInstitutionThread:View {
    let room:InstitutionRoomRecord
    let token:String
    let back:(()->Void)?
    let onChat:(String)->Void
    var metadataOnly:Bool=false
    var onAccessLost:()->Void={}
    var onTransportLost:()->Void={}
    @State private var messages:[InstitutionRoomMessage]=[]
    @State private var profileMessage:InstitutionRoomMessage?
    @State private var messageSearch=""
    @State private var showMessageSearch=false
    @State private var hiddenMessageIDs:Set<String>=[]
    @State private var actionsReady=false
    @State private var deleteTarget:InstitutionRoomMessage?
    @State private var confirmMessageDelete=false
    private var visibleMessages:[InstitutionRoomMessage]{messages.filter{!hiddenMessageIDs.contains($0.id) && (messageSearch.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || ($0.senderName+" "+$0.text).localizedCaseInsensitiveContains(messageSearch.trimmingCharacters(in:.whitespacesAndNewlines)))}}
    private func quote(_ m:InstitutionRoomMessage){let excerpt=String(m.text.prefix(350)).replacingOccurrences(of:"\n",with:" ");draft="> "+String(m.senderName.prefix(100))+": "+excerpt+"\n\n"+draft}
    @State private var draft=""
    @State private var status=""
    @State private var loaded=false
    @State private var online=false
    @State private var accessDenied=false
    @State private var busy=false
    @State private var historyFence=RoomHistoryFence()
    @State private var retryID=""
    @State private var retryText=""
    @State private var showSubgroups=false
    @State private var showMembers=false
    @State private var showSafety=false
    @State private var showRoomPrivacy=false
    @State private var unavailable=""
    @State private var showUnavailable=false
    @Environment(\.openURL) private var openCameraSettings
    @State private var showCamera=false
    @State private var cameraSettingsSuggested=false
    @State private var cameraRequest:Task<Void,Never>?
    @State private var showPhotos=false
    @State private var photoItem:PhotosPickerItem?
    @State private var attachmentRevision=UUID()
    @State private var photoLoading=false
    @State private var showDocuments=false
    @State private var cameraPickerRevision:UUID?
    @State private var documentPickerRevision:UUID?
    @State private var photosPickerRevision:UUID?
    @State private var previewImage:UIImage?
    @State private var previewVideo:Data?
    @State private var previewVideoType="video/mp4"
    @State private var mediaQueue:[LiveMediaOutbox.Entry]=[]
    @State private var syncingMediaID:String?
    @State private var mediaUploadOwner:UUID?
    @State private var mediaUploadObserver:MediaUploadObserver?
    @State private var mediaUploadProgress:MediaUploadProgress?
    @State private var videoSendEnabled=false
    @State private var photoTypes:[String:String]=[:]
    @State private var attachmentLabel=""
    @State private var attachmentError=""
    @State private var photoTestEnabled=false
    @State private var photoProduction=false
    @State private var photoAvailability="Checking photo service…"
    @State private var photoIDs:Set<String>=[]
    @State private var attachmentMenu=false
    @State private var activityCreator:SchooldayActivityKind?
    @State private var polls:[String:LiveRoomPoll]=[:]
    @State private var pollsReady=false
    private var pollsPath:String{"/v1/rooms/"+room.id+"/polls"}
    private var photosPath:String{"/v1/rooms/"+room.id+"/photos"}
    private func chooseAttachment(_ feature:String){
        guard !busy,!accessDenied,room.canPost,cameraRequest==nil,!showCamera,!showPhotos,!showDocuments else{return}
        if ["Camera","Photos","Videos","Documents"].contains(feature){invalidatePhotoSelection()}
        attachmentError=""
        cameraSettingsSuggested=false
        switch feature {
        case "Camera":
            openChatCamera()
        case "Photos","Videos":photosPickerRevision=attachmentRevision;showPhotos=true
        case "Documents":documentPickerRevision=attachmentRevision;showDocuments=true
        case "Poll":if pollsReady{activityCreator = .poll}else{attachmentError="Live polls require the updated service. Refresh this chat to retry."}
        case "Location":draft += (draft.isEmpty ? "":"\n\n")+"Location: ";attachmentError="Enter a place or map link, then send. Share only what you intend to disclose."
        case "Contact":draft += (draft.isEmpty ? "":"\n\n")+"Contact\nName: \nEmail or phone: ";attachmentError="Enter contact details with permission, then send."
        case "Event":activityCreator = .event
        case "Quiz":if pollsReady{activityCreator = .quiz}else{attachmentError="Live quizzes require the updated service. Refresh this chat to retry."}
        default:placeholder(feature)
        }
    }
    @MainActor private func openChatCamera() {
        guard cameraRequest == nil, !showCamera, !busy, !accessDenied, room.canPost else { return }
        let state = ChatCameraAccess(available: UIImagePickerController.isSourceTypeAvailable(.camera),
                                     authorization: AVCaptureDevice.authorizationStatus(for: .video))
        switch state {
        case .present:
            cameraPickerRevision=attachmentRevision;showCamera = true
        case .ask:
            let revision=attachmentRevision
            cameraRequest = Task { @MainActor in
                _ = await AVCaptureDevice.requestAccess(for: .video)
                guard !Task.isCancelled,attachmentRevision==revision else { return }
                cameraRequest = nil
                guard !busy, !accessDenied, room.canPost else { return }
                let resolved = ChatCameraAccess(available: UIImagePickerController.isSourceTypeAvailable(.camera),
                                                authorization: AVCaptureDevice.authorizationStatus(for: .video))
                if resolved == .present { cameraPickerRevision=revision;showCamera = true }
                else { showCameraNotice(resolved) }
            }
        default:
            showCameraNotice(state)
        }
    }

    private func showCameraNotice(_ access: ChatCameraAccess) {
        cameraSettingsSuggested = access == .settings
        switch access {
        case .settings: attachmentError = "Camera access is off. Open Settings or choose Photos instead."
        case .restricted: attachmentError = "Camera access is restricted on this device. You can choose Photos instead."
        case .unavailable: attachmentError = "Camera is unavailable on this device."
        case .ask: attachmentError = "Camera access wasn’t granted. You can choose Photos instead."
        case .present: break
        }
    }

    private func placeholder(_ feature:String){unavailable=feature;showUnavailable=true}
    private var hasMedia:Bool{previewImage != nil || previewVideo != nil}
    private var hasText:Bool{!draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty}
    private var path:String { "/v1/rooms/"+room.id+"/messages" }
    var body:some View {
        if let message=profileMessage{
            RoomSenderProfileView(path:path+"/"+message.id+"/profile",token:token,onBack:{profileMessage=nil},onChat:onChat).id(message.id)
        }else if showSubgroups{LiveSubgroupsView(roomID:room.id,token:token,onBack:{showSubgroups=false},onAccessLost:onAccessLost).id([room.id,token])}
        else{chatBody}
    }
    private var chatBody:some View {
        VStack(spacing:0){
            HStack(spacing:3){
                if let back{Button(action:back){Image(systemName:"chevron.left").font(.title3.weight(.semibold)).frame(width:44,height:44)}.accessibilityLabel("Back to chats")}
                GroupAvatar(channel:room.logoChannel,title:liveInstitutionDisplayName(room.institutionName),size:36)
                VStack(alignment:.leading,spacing:2){
                    Text(room.id.hasPrefix("community-") ? liveInstitutionDisplayName(room.name).uppercased() : room.name)
                        .font(.headline)
                        .lineLimit(nil)
                        .fixedSize(horizontal:false,vertical:true)
                        .accessibilityAddTraits(.isHeader)
                    Text("Group chat").font(.caption).foregroundStyle(.secondary)
                }.frame(maxWidth:.infinity,alignment:.leading)
                Spacer(minLength:4)
                Button{placeholder("Voice calls")}label:{Image(systemName:"phone").frame(width:44,height:44)}.accessibilityLabel("Voice call")
                Button{placeholder("Video calls")}label:{Image(systemName:"video").frame(width:44,height:44)}.accessibilityLabel("Video call")
                Menu{
                    if room.id.hasPrefix("community-"){Button("Groups",systemImage:"person.3"){showSubgroups=true}}
                    if room.id.hasPrefix("community-"){Button("Members & admins",systemImage:"person.2"){showMembers=true}}
                    if loaded && !room.id.hasPrefix("community-"){Button("Room safety",systemImage:"shield"){showSafety=true}}
                    Button("Room privacy",systemImage:"info.circle"){showRoomPrivacy=true}
                    Button("Search messages",systemImage:"magnifyingglass"){showMessageSearch.toggle();if !showMessageSearch{messageSearch=""}}
                    Button("Mute notifications",systemImage:"bell.slash"){placeholder("Mute notifications")}
                }label:{Image(systemName:"ellipsis").rotationEffect(.degrees(90)).frame(width:44,height:44)}.accessibilityLabel("Chat menu")
            }.padding(.horizontal,5).padding(.vertical,4).foregroundStyle(Color.primary).tint(Color.primary).background(Color(uiColor:.systemBackground))
            Divider()
            if showMessageSearch{
                HStack{
                    Image(systemName:"magnifyingglass").accessibilityHidden(true)
                    TextField("Search recent messages",text:$messageSearch).accessibilityLabel("Search recent messages")
                    Button{showMessageSearch=false;messageSearch=""}label:{
                        Image(systemName:"xmark.circle.fill")
                            .frame(minWidth:44,minHeight:44)
                            .contentShape(Rectangle())
                    }.accessibilityLabel("Close search")
                }.padding(.horizontal,12).padding(.vertical,4).background(Color(uiColor:.systemBackground))
            }
            if !hiddenMessageIDs.isEmpty{Button("Restore hidden messages"){hiddenMessageIDs.removeAll()}.font(.caption).padding(6)}
            ScrollViewReader{proxy in
                ScrollView{
                    LazyVStack(spacing:7){
                        if loaded && online && messages.isEmpty { Text("No messages yet.").foregroundStyle(.secondary).padding() }
                        if !loaded && status.isEmpty {ProgressView("Loading conversation…").padding()}
                        if !messageSearch.isEmpty && visibleMessages.isEmpty{Text("No matching recent messages.").font(.caption).foregroundStyle(.secondary)}
                        ForEach(Array(visibleMessages.enumerated()),id:\.element.id){index,m in
                            let day=Date(timeIntervalSince1970:Double(m.created)/1000)
                            if index==0 || !Calendar.current.isDate(day,inSameDayAs:Date(timeIntervalSince1970:Double(visibleMessages[index-1].created)/1000)){
                                Text(day.formatted(date:.abbreviated,time:.omitted)).font(.caption.weight(.medium)).foregroundStyle(Color(white:0.30)).padding(.horizontal,12).padding(.vertical,5).background(Color.white.opacity(0.85),in:Capsule()).frame(maxWidth:.infinity)
                            }
                            HStack(alignment:.bottom,spacing:6){
                                if m.own{Spacer(minLength:42)}
                                else{
                                    RoomVoterAvatar(voter:RoomPollVoter(id:m.id,name:m.senderName),path:"/v1/rooms/"+room.id+"/messages/"+m.id+"/avatar",token:token,size:30).accessibilityHidden(true)
                                }
                                if photoIDs.contains(m.id) && (photoTypes[m.id] ?? "image/jpeg").hasPrefix("image/"){
                                    VStack(alignment:.leading,spacing:4){
                                        if !m.own{Button{profileMessage=m}label:{Text(m.senderName).font(.caption.weight(.semibold)).foregroundStyle(Color(red:0.34,green:0.16,blue:0.56))}.buttonStyle(.plain).accessibilityLabel("Open public profile of "+m.senderName)}
                                        GroupPhotoPreview(token:token,path:photosPath+"/"+m.id,contentType:photoTypes[m.id] ?? "image/jpeg",created:m.created)
                                        if m.text.hasPrefix("Photo · "){Text(String(m.text.dropFirst("Photo · ".count))).font(.body).foregroundStyle(.black).textSelection(.enabled)}
                                    }.frame(maxWidth:280,alignment:m.own ? .trailing:.leading)
                                }else{
                                VStack(alignment:.leading,spacing:3){
                                    if !m.own{Button{profileMessage=m}label:{Text(m.senderName).font(.caption.weight(.semibold)).foregroundStyle(Color(red:0.34,green:0.16,blue:0.56))}.buttonStyle(.plain).accessibilityLabel("Open public profile of "+m.senderName)}
                                    if photoIDs.contains(m.id){GroupPhotoPreview(token:token,path:photosPath+"/"+m.id,contentType:photoTypes[m.id] ?? "image/jpeg")}
                                    if let poll=polls[m.id]{LiveRoomPollCard(poll:poll,canVote:room.canPost && online,token:token,path:pollsPath+"/"+poll.id,onVote:{choices in try await votePoll(poll,choices)})}else{Text(m.text).font(.body).foregroundStyle(.black).textSelection(.enabled)}
                                    HStack{Spacer(minLength:12);Text(Date(timeIntervalSince1970:Double(m.created)/1000),style:.time).font(.caption2).foregroundStyle(Color(white:0.35))}
                                }.padding(.horizontal,11).padding(.vertical,7)
                                    .frame(minWidth:86,maxWidth:300,alignment:.leading).fixedSize(horizontal:false,vertical:true)
                                    .background(m.own ? Color(red:0.85,green:0.97,blue:0.79):Color.white,in:RoundedRectangle(cornerRadius:12))
                                    .shadow(color:.black.opacity(0.05),radius:1,y:1)
                                }
                                if !m.own{Spacer(minLength:32)}
                            }.id(m.id).contextMenu{
                                if actionsReady && online && room.canPost{Menu("React",systemImage:"face.smiling"){ForEach(["👍","❤️","😂","😮","😢","🙏","🔥","🎉","😍","👏","😡","💯"],id:\.self){e in Button(e){messageAction(m,"react",emoji:m.reactions?.contains(where:{$0.mine && $0.emoji==e})==true ? nil:e)}}}}
                                if room.canPost{Button("Reply with quote",systemImage:"arrowshape.turn.up.left"){quote(m)}}
                                Button("Copy text",systemImage:"doc.on.doc"){UIPasteboard.general.string=m.text}
                                if !photoIDs.contains(m.id) && polls[m.id]==nil{ShareLink(item:m.text){Label("Share text",systemImage:"square.and.arrow.up")}}
                                if actionsReady && online{Button(role:.destructive){messageAction(m,"deleteForMe")}label:{Label("Delete for me",systemImage:"trash")};if m.own{Button(role:.destructive){deleteTarget=m;confirmMessageDelete=true}label:{Label("Delete for everyone",systemImage:"trash")}}}else{Button("Hide in this view",systemImage:"eye.slash"){hiddenMessageIDs.insert(m.id)}}
                            }
                            if let reactions=m.reactions,!reactions.isEmpty{
                                HStack(spacing:6){ForEach(reactions){r in Button{messageAction(m,"react",emoji:r.mine ? nil:r.emoji)}label:{Text(r.emoji+" "+String(r.count)).font(.caption).padding(4).background(Color(uiColor:.systemBackground),in:Capsule())}.buttonStyle(.plain).disabled(!actionsReady || !online || !room.canPost || busy)}}
                                .frame(maxWidth:.infinity,alignment:m.own ? .trailing:.leading).padding(.horizontal,12)
                            }
                        }
                        if !accessDenied{
                            ForEach(mediaQueue.filter{entry in !messages.contains{$0.id==entry.id}}){entry in
                                HStack{Spacer(minLength:42);VStack(alignment:.leading,spacing:6){
                                    if entry.isVideo{QueuedVideoPreview(entry:entry,token:token,room:room.id)}
                                    else if entry.type=="application/pdf"{Label("PDF document",systemImage:"doc.fill").foregroundStyle(.black)}
                                    else if let bytes=try? LiveMediaOutbox.device.payload(entry,token,room.id),let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:260).clipShape(RoundedRectangle(cornerRadius:12))}
                                    if !entry.caption.isEmpty{Text(entry.caption).foregroundStyle(.black)}
                                    HStack(spacing:5){
                                        if syncingMediaID==entry.id{
                                            if let progress=mediaUploadProgress {
                                                VStack(alignment:.leading,spacing:2){
                                                    ProgressView(value:progress.fraction).accessibilityLabel(progress.label)
                                                    Text(progress.label).font(.caption2)
                                                }
                                            }else{ProgressView().controlSize(.small).accessibilityLabel("Processing attachment")}
                                        }
                                        else{
                                            Image(systemName:entry.failure != nil ? "exclamationmark.circle":entry.accepted ? "checkmark":"clock").accessibilityHidden(true)
                                            Text(entry.failure ?? (entry.accepted ? "Sent" : "Pending delivery")).font(.caption2)
                                        }
                                        if syncingMediaID != entry.id && !entry.accepted{
                                            Button{do{try LiveMediaOutbox.device.remove(entry,token,room.id);mediaQueue=LiveMediaOutbox.device.load(token,room.id)}catch{attachmentError="Could not cancel attachment."}}label:{Image(systemName:"xmark.circle.fill").frame(minWidth:44,minHeight:44)}.accessibilityLabel("Cancel pending attachment").buttonStyle(.plain)
                                        }
                                    }.foregroundStyle(Color(white:0.30))
                                }.padding(entry.isVideo ? 10:0).frame(maxWidth:280,alignment:.trailing).background(entry.isVideo ? Color(red:0.85,green:0.97,blue:0.79):Color.clear,in:RoundedRectangle(cornerRadius:12))}.id(entry.id)
                            }
                        }
                    }.padding(10)
                }
                .background(Color(red:0.94,green:0.92,blue:0.88))
                .onChange(of:mediaQueue.last?.id){_,id in if let id{proxy.scrollTo(id,anchor:.bottom)}}
                .onChange(of:messages.last?.id){old,new in
                    if messageSearch.isEmpty,let new,old == nil || messages.last?.own == true {proxy.scrollTo(new,anchor:.bottom)}
                }
            }
            if !status.isEmpty{Text(status).font(.caption).foregroundStyle(.secondary).padding(8)}
            if room.canPost{
                if !attachmentLabel.isEmpty {
                    HStack(alignment:.top){
                        Spacer()
                        ZStack(alignment:.topTrailing){
                            if let previewImage{Image(uiImage:previewImage).resizable().scaledToFit().frame(maxHeight:160).clipShape(RoundedRectangle(cornerRadius:12))}
                            else{Image(systemName:previewVideoType=="application/pdf" ? "doc.fill":"video.fill").font(.system(size:36)).frame(width:100,height:90).background(.quaternary,in:RoundedRectangle(cornerRadius:12))}
                            Button{clearAttachment()}label:{Image(systemName:"xmark.circle.fill").font(.title2).symbolRenderingMode(.palette).foregroundStyle(.white,.black.opacity(0.65)).frame(width:44,height:44)}.disabled(busy).accessibilityLabel("Cancel attachment")
                        }
                        Spacer()
                    }.padding(6).frame(maxWidth:.infinity).background(Color(red:0.94,green:0.92,blue:0.88))
                }
                if !attachmentError.isEmpty{Text(attachmentError).font(.caption).foregroundStyle(.secondary)}
                if (!attachmentLabel.isEmpty || mediaQueue.contains(where:{!$0.accepted && $0.failure==nil})) && !photoTestEnabled {
                    Text(online ? photoAvailability : "Offline · queued attachments retry when connected.").font(.caption).foregroundStyle(.secondary)
                }
                if cameraSettingsSuggested {
                    Button("Open Camera Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openCameraSettings(url) }
                    }.frame(minHeight:44)
                }
                HStack(alignment:.center,spacing:4){
                    Button{attachmentMenu.toggle()}label:{Image(systemName:attachmentMenu ? "keyboard":"plus").font(.title2).frame(width:44,height:44)}.accessibilityLabel("Add attachment").disabled(busy)
                    HStack(spacing:0){
                        TextField("Write a message…",text:$draft,axis:.vertical).accessibilityLabel("Room message").lineLimit(1...4).padding(.leading,12).padding(.vertical,10).disabled(accessDenied || busy)
                        Button{placeholder("Stickers")}label:{Image(systemName:"face.smiling").frame(width:44,height:44)}.accessibilityLabel("Stickers")
                    }.background(Color(uiColor:.systemBackground),in:Capsule())
                    Button{chooseAttachment("Camera")}label:{Image(systemName:"camera").font(.title3).frame(width:44,height:44)}.accessibilityLabel("Camera").disabled(busy || accessDenied || cameraRequest != nil)
                    if hasText || hasMedia{
                        Button{if hasMedia{enqueueMedia()}else{Task{await send()}}}label:{Image(systemName:"paperplane.fill").font(.headline).foregroundStyle(.white).frame(width:46,height:46).background(Color(red:0.07,green:0.61,blue:0.38),in:Circle())}
                            .buttonStyle(.plain).accessibilityLabel("Send").disabled(accessDenied || busy || photoLoading || (!hasMedia && (!online || !attachmentLabel.isEmpty))).opacity(accessDenied || busy || (!hasMedia && (!online || !attachmentLabel.isEmpty)) ? 0.45 : 1)
                    }else{
                        Button{placeholder("Voice messages")}label:{Image(systemName:"mic.fill").font(.headline).foregroundStyle(.white).frame(width:46,height:46).background(Color(red:0.07,green:0.61,blue:0.38),in:Circle())}.buttonStyle(.plain).accessibilityLabel("Voice message")
                    }
                }.padding(8).tint(.primary).background(Color(red:0.94,green:0.92,blue:0.88))
                if attachmentMenu{
                    SchooldayAttachmentGrid{feature in attachmentMenu=false;chooseAttachment(feature)}
                }
            }else{Text("Read-only room").font(.caption).padding(12)}
        }.frame(maxWidth:.infinity,maxHeight:.infinity)
        .sheet(item:$activityCreator){kind in
            if kind == .quiz {
                RoomQuizCreator(token:token,path:pollsPath,onPublish:{payload in
                    let _:LiveOK=try await liveRequest(pollsPath,payload,token:token)
                    activityCreator=nil;try? await refresh()
                })
            }else{
                SchooldayActivityCreator(kind:kind,onPoll:{question,options,multiple,ends,id,anonymous in try await createPoll(question,options,multiple,ends,id,anonymous)},onDraft:{value in
                    draft=draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? value : draft+"\n\n"+value
                    activityCreator=nil;attachmentError="Event draft added. Send as text; RSVP is not available yet."
                })
            }
        }
        .alert(unavailable,isPresented:$showUnavailable){Button("OK",role:.cancel){}} message:{Text("This feature is not available yet.")}
        .sheet(isPresented:$showMembers){CommunityMembersView(roomID:room.id,token:token)}
        .alert("Room privacy",isPresented:$showRoomPrivacy){Button("Close",role:.cancel){}} message:{Text("Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.")}
        .onChange(of: token){ _, _ in historyFence.invalidate(); showSafety=false; showRoomPrivacy=false; cancelAttachmentPickers(); retireMediaProgress() }
        .onChange(of: room.id){ _, _ in historyFence.invalidate(); showSafety=false; showRoomPrivacy=false; cancelAttachmentPickers(); retireMediaProgress() }
        .sheet(isPresented:$showSafety){RoomSafetyView(room:room,token:token,messages:visibleMessages).id(room.id+room.role)}
        .onDisappear { historyFence.invalidate(); cancelAttachmentPickers(); retireMediaProgress() }
        .onChange(of: room.canPost) { _, allowed in if !allowed { cancelAttachmentPickers(); retireMediaProgress() } }
        .onChange(of: accessDenied) { _, denied in
            if denied { cancelAttachmentPickers(); retireMediaProgress() }
        }
        .sheet(isPresented:$showCamera){
            let revision=cameraPickerRevision
            SchooldayChatCamera{image in
            guard let revision, cameraPickerRevision==revision,attachmentRevision==revision else{return}
            cameraPickerRevision=nil;showCamera=false
            if let image, !busy, !accessDenied, room.canPost {
                let ratio=min(1,1024/max(image.size.width,image.size.height,1))
                let size=CGSize(width:image.size.width*ratio,height:image.size.height*ratio)
                let format=UIGraphicsImageRendererFormat();format.scale=1
                let rendered=UIGraphicsImageRenderer(size:size,format:format).image{_ in image.draw(in:CGRect(origin:.zero,size:size))}
                guard let bytes=rendered.jpegData(compressionQuality:0.8), !bytes.isEmpty, bytes.count<=10*1024*1024 else{attachmentError="Unable to preview camera photo.";return}
                previewImage=rendered;previewVideo=nil;attachmentLabel="Camera photo";attachmentError=""
            }
        }.ignoresSafeArea()}
        .photosPicker(isPresented:$showPhotos,selection:photoSelectionBinding,matching:.any(of:[.images,.videos]))
        .task(id:photoItem){
            guard let item=photoItem,!busy,!accessDenied,room.canPost else{return}
            let revision=attachmentRevision
            photoLoading=true
            defer{if attachmentRevision==revision{photoLoading=false}}
            do{
                if item.supportedContentTypes.contains(where:{$0.conforms(to:.movie)}){
                    guard let bytes=try await item.loadTransferable(type:Data.self),!bytes.isEmpty,bytes.count<=10*1024*1024 else{throw LiveError(text:"Select a video up to 10 MB.")}
                    guard !Task.isCancelled,attachmentRevision==revision,!busy,!accessDenied,room.canPost else{return}
                    let type=item.supportedContentTypes.contains(.mpeg4Movie) ? "video/mp4":"video/quicktime"
                    guard item.supportedContentTypes.contains(.mpeg4Movie)||item.supportedContentTypes.contains(.quickTimeMovie), RoomAttachmentValidation.valid(bytes,type:type) else{throw LiveError(text:"Choose an MP4 or MOV video.")}
                    previewImage=nil;previewVideo=bytes;previewVideoType=type;attachmentLabel="Video · "+String((bytes.count+1023)/1024)+" KB";attachmentError="";return
                }
                guard let data=try await item.loadTransferable(type:Data.self),!data.isEmpty,data.count<=32*1024*1024,
                      let source=CGImageSourceCreateWithData(data as CFData,nil),
                      let thumbnail=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:1024,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary)
                else{throw LiveError(text:"Select a supported photo up to 32 MB.")}
                guard !Task.isCancelled,attachmentRevision==revision,!busy,!accessDenied,room.canPost else{return}
                let image=UIImage(cgImage:thumbnail)
                guard let bytes=image.jpegData(compressionQuality:0.8),!bytes.isEmpty,bytes.count<=10*1024*1024 else{throw LiveError(text:"Photo is too large.")}
                previewVideo=nil;previewImage=image;attachmentLabel="Photo · "+String((bytes.count+1023)/1024)+" KB";attachmentError=""
            }catch{if !Task.isCancelled,attachmentRevision==revision,!accessDenied,room.canPost{attachmentError="Unable to preview media. Select a supported photo up to 32 MB or video up to 10 MB."}}
        }
        .fileImporter(isPresented:$showDocuments,allowedContentTypes:[.pdf,.movie]){[revision=documentPickerRevision] result in
            guard let revision,documentPickerRevision==revision,attachmentRevision==revision else{return}
            documentPickerRevision=nil
            guard !busy,!accessDenied,room.canPost else{return}
            do{
                let url=try result.get()
                let scoped=url.startAccessingSecurityScopedResource()
                defer{if scoped{url.stopAccessingSecurityScopedResource()}}
                let values=try url.resourceValues(forKeys:[.fileSizeKey,.contentTypeKey,.isRegularFileKey])
                guard values.isRegularFile==true,let size=values.fileSize,size>0,size<=10*1024*1024,let type=values.contentType,type.conforms(to:.pdf)||type.conforms(to:.movie) else{throw LiveError(text:"Unsupported file or size.")}
                let mime:String
                if type.conforms(to:.movie){
                    guard ["mp4","mov"].contains(url.pathExtension.lowercased()) else{throw LiveError(text:"Choose an MP4 or MOV video.")}
                    mime=url.pathExtension.lowercased()=="mov" ? "video/quicktime":"video/mp4"
                }else{mime="application/pdf"}
                let handle=try FileHandle(forReadingFrom:url)
                defer{try? handle.close()}
                var bytes=Data()
                while let chunk=try handle.read(upToCount:16*1024),!chunk.isEmpty {
                    guard bytes.count+chunk.count<=10*1024*1024 else{throw LiveError(text:"File is too large.")}
                    bytes.append(chunk)
                }
                guard RoomAttachmentValidation.valid(bytes,type:mime) else{throw LiveError(text:"Unsupported file content.")}
                // Commit the replacement only after all validation and reading succeeds.
                previewImage=nil;previewVideo=bytes;previewVideoType=mime
                attachmentLabel=(mime=="application/pdf" ? "PDF document":"Video")+" · "+String((bytes.count+1023)/1024)+" KB";attachmentError=""
            }catch{if (error as NSError).code != NSUserCancelledError {attachmentError="Unable to select file. Choose a PDF or video up to 10 MB."}}

        }
        .confirmationDialog("Delete this message for everyone?",isPresented:$confirmMessageDelete,titleVisibility:.visible){
            Button("Delete for everyone",role:.destructive){if let m=deleteTarget{messageAction(m,"deleteForEveryone")};deleteTarget=nil}
            Button("Cancel",role:.cancel){deleteTarget=nil}
        }
        .task(id:room.id){
            mediaQueue=LiveMediaOutbox.device.load(token,room.id)
            if !metadataOnly,let cached=LiveRoomCache.load([InstitutionRoomMessage].self,token:token,key:"messages/"+room.id){messages=cached;loaded=true;status=""}
            while !Task.isCancelled{
                do {if !busy {try await refresh();await syncQueuedMedia()}}catch{
                    if Task.isCancelled{return}
                    online=false;photoTestEnabled=false;videoSendEnabled=false;pollsReady=false
                    if let e=error as? LiveError,[401,403,404].contains(e.status ?? 0){
                        showSafety=false;messages=[];loaded=false;accessDenied=true;polls=[:];photoIDs=[];photoTypes=[:];mediaQueue=[];LiveMediaOutbox.device.clearRoom(token,room.id)
                        LiveRoomCache.remove(token:token,key:"messages/"+room.id)
                        status="Chat access unavailable. Check your membership or sign in again.";onAccessLost()
                    }else{
                        if metadataOnly{messages=[];loaded=false;onTransportLost()}
                        status=""
                    }
                }
                do{try await Task.sleep(nanoseconds:8_000_000_000)}catch{return}
            }
        }
    }
    @MainActor private func messageAction(_ message:InstitutionRoomMessage,_ action:String,emoji:String?=nil){
        guard online && actionsReady && !busy else{return}
        let write=historyFence.begin();busy=true
        Task{defer{busy=false};do{
            var payload:[String:Any]=["action":action]
            if action=="react"{payload["emoji"]=emoji.map{ $0 as Any } ?? NSNull()}
            let _:LiveOK=try await liveRequest(path+"/"+message.id+"/actions",payload,token:token)
            guard !Task.isCancelled,historyFence.accepts(write) else{return}
            if action.hasPrefix("delete"){messages.removeAll{$0.id==message.id};try? LiveRoomCache.save(messages,token:token,key:"messages/"+room.id)}
            do{try await refresh()}catch{if !Task.isCancelled{status="Message action accepted. Refreshing conversation…"}}
        }catch{if !Task.isCancelled,historyFence.accepts(write){status=error.localizedDescription}}}
    }
    @MainActor private func refresh() async throws {
        let read=historyFence.begin()
        let result:InstitutionRoomHistory
        do{result=try await liveRequest(path,token:token)}
        catch{guard !Task.isCancelled,historyFence.accepts(read) else{return};throw error}
        guard !Task.isCancelled,historyFence.accepts(read) else{return}
        messages=result.messages;actionsReady=result.messageActions==true;loaded=true;online=true;accessDenied=false;status=""
        // Cached rows and other senders cannot acknowledge an uncertain POST.
        if !retryID.isEmpty,messages.contains(where:{$0.own && $0.id==retryID && $0.text==retryText}){acknowledgeText(retryID)}
        try? LiveRoomCache.save(messages,token:token,key:"messages/"+room.id)
        if let response:LiveRoomPollList=try? await liveRequest(pollsPath,token:token),!Task.isCancelled{polls=Dictionary(uniqueKeysWithValues:response.polls.map{($0.id,$0)});pollsReady=true}else{polls=[:];pollsReady=false}
        await refreshPhotoAvailability()
        for entry in mediaQueue where messages.contains(where:{$0.id==entry.id}) && photoIDs.contains(entry.id){try? LiveMediaOutbox.device.remove(entry,token,room.id)}
        mediaQueue=LiveMediaOutbox.device.load(token,room.id)
    }
    @MainActor private func refreshPhotoAvailability() async{
        do{
            let photos:GroupPhotoList=try await liveRequest(photosPath,token:token)
            guard !Task.isCancelled else{return}
            photoTestEnabled=photos.testSendEnabled;photoProduction=photos.production==true;videoSendEnabled=photos.videoSendEnabled==true;photoIDs=Set(photos.photos.map(\.id));photoTypes=Dictionary(photos.photos.map{($0.id,$0.contentType)},uniquingKeysWith:{first,_ in first})
            switch photos.reason{
            case "storage_unavailable":photoAvailability="Private photo storage is unavailable. Please retry later."
            case "uploads_disabled":photoAvailability="Photo uploads are paused by Schoolday."
            case "photo_delivery_disabled":photoAvailability="Photo delivery has not been enabled for this group."
            case "read_only":photoAvailability="You do not have permission to post in this group."
            case "ready":photoAvailability=""
            default:photoAvailability=photos.testSendEnabled ? "" : "Photo service is not available for this group. Please retry."
            }
        }catch{
            guard !Task.isCancelled else{return}
            photoTestEnabled=false;photoProduction=false;videoSendEnabled=false
            photoAvailability=(error as? LiveError)?.status==503 ? "Photo service is temporarily unavailable. Please retry." : "Could not check photo availability. Check your connection and retry."
        }
    }
    @MainActor private func createPoll(_ question:String,_ options:[String],_ multiple:Bool,_ ends:Int64?,_ id:String,_ anonymous:Bool) async throws{
        var payload:[String:Any]=["id":id,"question":question,"options":options,"multiple":multiple,"anonymous":anonymous]
        if let ends{payload["ends"]=ends}
        let _:LiveOK=try await liveRequest(pollsPath,payload,token:token)
        activityCreator=nil
        try? await refresh()
    }
    @MainActor private func votePoll(_ poll:LiveRoomPoll,_ choices:[Int]) async throws{
        let _:LiveOK=try await liveRequest(pollsPath+"/"+poll.id+"/vote",["choices":choices,"quiz":poll.isQuiz,"visible":poll.anonymous == false],token:token)
        try await refresh()
    }
    private func cancelAttachmentPickers(){cameraRequest?.cancel();cameraRequest=nil;showCamera=false;showPhotos=false;showDocuments=false;cameraSettingsSuggested=false;clearAttachment()}
    private var photoSelectionBinding:Binding<PhotosPickerItem?>{
        let revision=photosPickerRevision
        return Binding(get:{photoItem},set:{item in
            guard let revision,photosPickerRevision==revision,attachmentRevision==revision,!busy,!accessDenied,room.canPost else{return}
            photosPickerRevision=nil;photoItem=item
        })
    }
    private func invalidatePhotoSelection(){attachmentRevision=UUID();cameraPickerRevision=nil;documentPickerRevision=nil;photosPickerRevision=nil;photoItem=nil;photoLoading=false}
    private func clearAttachment(){invalidatePhotoSelection();previewImage=nil;previewVideo=nil;attachmentLabel="";attachmentError=""}

    @MainActor private func enqueueMedia(){
        guard !busy,!photoLoading,!accessDenied,room.canPost else{return}
        let caption=draft.trimmingCharacters(in:.whitespacesAndNewlines)
        guard caption.utf8.count<=4000 else{attachmentError="Caption is too long.";return}
        guard let bytes=previewVideo ?? previewImage?.jpegData(compressionQuality:0.8) else{return}
        do{
            _=try LiveMediaOutbox.device.enqueue(bytes,type:previewVideo != nil ? previewVideoType:"image/jpeg",caption:caption,token:token,room:room.id)
            mediaQueue=LiveMediaOutbox.device.load(token,room.id)
            clearAttachment();draft=""
        }catch{attachmentError="Unable to save media. Maximum five queued items per group, 10 MB each. Check device storage."}
    }
    @MainActor private func retireMediaProgress(){
        mediaUploadObserver?.finish();mediaUploadObserver=nil;mediaUploadProgress=nil
        if let owner=mediaUploadOwner{SchooldayLiveActivities.shared.finish(.upload,owner:owner)}
        mediaUploadOwner=nil;syncingMediaID=nil
    }
    @MainActor private func syncQueuedMedia() async{
        guard !busy,online,!accessDenied,room.canPost,syncingMediaID==nil,photoTestEnabled,
              var entry=mediaQueue.first(where:{!$0.accepted && $0.failure==nil && $0.nextAttempt<=Date() && (!$0.isVideo || videoSendEnabled)}) else{return}
        let activityOwner=UUID()
        let entryID=entry.id
        var persisted=entry
        func persist() throws {
            try LiveMediaOutbox.device.save(entry,token,room.id,replacing:persisted)
            persisted=entry
        }
        mediaUploadOwner=activityOwner;syncingMediaID=entryID
        SchooldayLiveActivities.shared.show(.upload,owner:activityOwner,state:.init(status:entry.uploadID==nil ? "Uploading":"Validating"))
        defer{if mediaUploadOwner==activityOwner{retireMediaProgress();mediaQueue=LiveMediaOutbox.device.load(token,room.id)}}
        func ensureCurrent() throws {
            try Task.checkCancellation()
            guard mediaUploadOwner==activityOwner,syncingMediaID==entryID,!accessDenied,room.canPost,
                  LiveMediaOutbox.device.isCurrent(persisted,token,room.id) else{throw CancellationError()}
        }
        do{
            if entry.uploadID==nil{
                let bytes=try LiveMediaOutbox.device.payload(entry,token,room.id)
                guard !bytes.isEmpty,bytes.count<=10*1024*1024,let base=liveURL,let url=URL(string:base.absoluteString.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+"/v1/storage/upload") else{throw LiveError(text:"Unable to prepare media.",status:400)}
                var request=URLRequest(url:url);request.httpMethod="POST";request.timeoutInterval=90
                request.setValue(entry.type,forHTTPHeaderField:"Content-Type")
                request.setValue(String(bytes.count),forHTTPHeaderField:"Content-Length")
                request.setValue(entry.type=="video/quicktime" ? "video.mov":entry.isVideo ? "video.mp4":entry.type=="application/pdf" ? "document.pdf":"photo.jpg",forHTTPHeaderField:"X-Schoolday-Filename")
                request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
                let observer=MediaUploadObserver(total:bytes.count){progress in
                    guard mediaUploadOwner==activityOwner,syncingMediaID==entryID,!accessDenied,room.canPost else{return}
                    mediaUploadProgress=progress
                    let state=progress.sent==progress.total
                        ? SchooldayActivityAttributes.ContentState(status:"Confirming upload")
                        : .init(completed:progress.percent,total:100,status:"Uploading")
                    SchooldayLiveActivities.shared.updateExisting(.upload,owner:activityOwner,state:state)
                }
                mediaUploadObserver=observer
                try ensureCurrent()
                let (data,response)=try await liveNetwork.upload(for:request,from:bytes,delegate:observer)
                observer.finish()
                try ensureCurrent();mediaUploadObserver=nil;mediaUploadProgress=nil
                guard let http=response as? HTTPURLResponse,(200..<300).contains(http.statusCode) else{throw LiveError(text:"Media upload unavailable.",status:(response as? HTTPURLResponse)?.statusCode)}
                entry.uploadID=try JSONDecoder().decode(GroupPhotoUpload.self,from:data).id
                try persist()
            }
            try ensureCurrent()
            guard let fileID=entry.uploadID else{return}
            SchooldayLiveActivities.shared.updateExisting(.upload,owner:activityOwner,state:.init(status:"Validating"))
            struct Scan:Decodable{let state:String;let scanStatus:String}
            let file:Scan=try await liveRequest("/v1/storage/files/"+fileID,token:token)
            try ensureCurrent()
            if file.scanStatus=="rejected"{throw LiveError(text:"Media rejected by validation.",status:422)}
            // A failed or deleted storage reservation can never become a delivered photo.
            if ["failed","deleting","deleted"].contains(file.state){throw LiveError(text:"Stored attachment unavailable.",status:410)}
            guard file.state=="quarantined",file.scanStatus=="clean" else{entry.nextAttempt=Date().addingTimeInterval(15);try persist();return}
            SchooldayLiveActivities.shared.updateExisting(.upload,owner:activityOwner,state:.init(status:"Sending"))
            let _:LiveOK=try await liveRequest(photosPath,["id":entry.id,"fileId":fileID,"text":entry.caption],token:token)
            try ensureCurrent();entry.accepted=true;try persist()
            try? await refresh()
        }catch{
            if error is CancellationError || Task.isCancelled || mediaUploadOwner != activityOwner || accessDenied || !room.canPost{return}
            if let status=(error as? LiveError)?.status,[400,404,410,411,413,415,422].contains(status){
                switch status {
                case 404,410: entry.failure="Stored attachment unavailable · cancel and select again"
                case 411: entry.failure="Upload length was not accepted · cancel and try again"
                case 413: entry.failure="Photo or storage limit reached · cancel and check storage"
                default: entry.failure="Media rejected · cancel and select another file"
                }
            }
            else{entry.nextAttempt=Date().addingTimeInterval(30)}
            try? persist()
        }
    }
    @MainActor private func acknowledgeText(_ id:String) {
        guard !id.isEmpty,id==retryID else{return}
        if draft.trimmingCharacters(in:.whitespacesAndNewlines)==retryText{draft=""}
        retryID="";retryText=""
    }
    @MainActor private func send() async {
        guard !busy,online,room.canPost else{return}
        let text=draft.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !text.isEmpty,text.utf8.count<=4096 else{status="Enter up to 4096 UTF-8 bytes.";return}
        if retryText != text || retryID.isEmpty {retryID=UUID().uuidString.lowercased();retryText=text}
        let id=retryID
        let write=historyFence.begin();busy=true;defer{busy=false}
        do {
            let result:LiveOK=try await liveRequest(path,["id":id,"text":text],token:token)
            guard !Task.isCancelled,historyFence.accepts(write) else{return}
            guard result.ok else{throw LiveError(text:"Delivery not confirmed.")}
            acknowledgeText(id)
            do {try await refresh()} catch {status="Message accepted by server. Refreshing conversation…"}
        } catch {if !Task.isCancelled,historyFence.accepts(write),retryID==id{status="Delivery not confirmed. Retry the same message."}}
    }
}

struct PublicInstitution:Codable,Identifiable {let id:String;let name:String;let kind:String;let level:String;let featured:Bool;let state:String?;let code:String?;let canonicalName:String?}
struct PublicInstitutionPack:Codable {
    let schemaVersion:Int;let country:String;let version:String;let institutions:[PublicInstitution];let coverage:String
    var valid:Bool {
        schemaVersion==1 && country=="MY" && version.range(of:"^[a-f0-9]{16}$",options:.regularExpression) != nil &&
        ["featured-only","bundled-snapshot","imported-snapshot"].contains(coverage) && (1...31000).contains(institutions.count) &&
        Set(institutions.map(\.id)).count==institutions.count && institutions.allSatisfy{item in
            item.id.range(of:"^[a-zA-Z0-9_-]{1,100}$",options:.regularExpression) != nil && !item.name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && item.name.utf16.count<=160 && [item.state,item.code,item.canonicalName].allSatisfy{$0.map{$0.utf16.count<=160} ?? true} &&
            ["school","university","college","kindergarten"].contains(item.kind) && ["primary","secondary","higher","preschool","other"].contains(item.level)
        }
    }
}
struct InstitutionDirectorySnapshot:Codable {
    let pack:PublicInstitutionPack;let checkedAt:Date;let commitId:UUID?
    init(pack:PublicInstitutionPack,checkedAt:Date,commitId:UUID?=nil){self.pack=pack;self.checkedAt=checkedAt;self.commitId=commitId}
}
private struct InstitutionDirectoryUnchanged:Decodable {let unchanged:Bool;let version:String}
enum InstitutionDirectoryCache {
    // Search only. No synthetic server version or freshness timestamp.
    private static let bundled = RegistrationPresentation.bundledInstitutions()
    private static let cacheLock=NSLock()
    static func searchable(_ pack:PublicInstitutionPack?) -> [PublicInstitution] {
        guard let pack else { return bundled }
        if pack.coverage != "featured-only" { return pack.institutions }
        let ids = Set(pack.institutions.map(\.id))
        return pack.institutions + bundled.filter { !ids.contains($0.id) }
    }
    static func location() throws -> URL {
        let folder=try FileManager.default.url(for:.cachesDirectory,in:.userDomainMask,appropriateFor:nil,create:true)
        let scope=SHA256.hash(data:Data(liveBase.utf8)).prefix(8).map{String(format:"%02x",$0)}.joined()
        return folder.appendingPathComponent("institutions-my-"+scope+".json")
    }
    static func read() -> InstitutionDirectorySnapshot? {
        guard let url=try? location() else{return nil}
        return read(from:url)
    }
    static func read(from url:URL) -> InstitutionDirectorySnapshot? {
        cacheLock.lock();defer{cacheLock.unlock()}
        return readLocked(from:url)
    }
    private static func encode(_ snapshot:InstitutionDirectorySnapshot) throws -> Data {
        let encoder=JSONEncoder();encoder.outputFormatting=[.sortedKeys]
        let data=try encoder.encode(snapshot)
        guard data.count<=20*1024*1024 else{throw LiveError(text:"Catalogue too large.")}
        return data
    }
    private static func readLocked(from url:URL) -> InstitutionDirectorySnapshot? {
        guard let data=try? Data(contentsOf:url) else{return nil}
        guard data.count<=20*1024*1024,let snapshot=try? JSONDecoder().decode(InstitutionDirectorySnapshot.self,from:data),snapshot.pack.valid,snapshot.checkedAt.timeIntervalSinceReferenceDate.isFinite else{try? FileManager.default.removeItem(at:url);return nil}
        // Codable projects documented fields. Rewrite legacy raw cache bytes,
        // not merely the in-memory value, preserving its revision and freshness.
        do{let clean=try encode(snapshot);if clean != data{try clean.write(to:url,options:.atomic)}}catch{try? FileManager.default.removeItem(at:url)}
        return snapshot
    }
    static func commit(_ next:PublicInstitutionPack,observed:InstitutionDirectorySnapshot?,to url:URL,now:Date=Date()) throws -> (PublicInstitutionPack,Bool) {
        guard next.valid,now.timeIntervalSinceReferenceDate.isFinite else{throw LiveError(text:"Invalid catalogue.")}
        cacheLock.lock();defer{cacheLock.unlock()}
        let current=readLocked(from:url)
        let stale:Bool
        if let current {stale=observed?.pack.version != current.pack.version || observed?.checkedAt != current.checkedAt || observed?.commitId != current.commitId}
        else{stale=observed != nil}
        let downgrade=current != nil && current?.pack.coverage != "featured-only" && next.coverage=="featured-only"
        let promotion=current?.pack.coverage=="featured-only" && next.coverage != "featured-only"
        if downgrade || (stale && !promotion){return(current?.pack ?? next,current != nil)}
        let snapshot=InstitutionDirectorySnapshot(pack:next,checkedAt:now,commitId:UUID())
        do{try encode(snapshot).write(to:url,options:.atomic);return(next,true)}catch{return(next,false)}
    }
    static func refresh(_ cached:InstitutionDirectorySnapshot?) async throws -> (PublicInstitutionPack,Bool) {
        guard let base=liveURL,let url=URL(string:base.absoluteString.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+"/v1/institutions/MY"+(cached.map{"?version="+$0.pack.version} ?? "")) else{throw LiveError(text:"Account service is not configured.")}
        var request=URLRequest(url:url);request.timeoutInterval=20
        let (data,response)=try await liveNetwork.data(for:request)
        guard let response=response as? HTTPURLResponse,response.statusCode==200,data.count<=20*1024*1024 else{throw LiveError(text:"Directory update unavailable.")}
        let next:PublicInstitutionPack
        if let cached,let same=try? JSONDecoder().decode(InstitutionDirectoryUnchanged.self,from:data),same.unchanged,same.version==cached.pack.version{next=cached.pack}
        else{next=try JSONDecoder().decode(PublicInstitutionPack.self,from:data)}
        guard next.valid,cached==nil || cached?.pack.coverage=="featured-only" || next.coverage != "featured-only" else{throw LiveError(text:"Invalid or incomplete catalogue.")}
        try Task.checkCancellation()
        do{return try commit(next,observed:cached,to:location())}
        catch{return(next,false)}
    }
    static func fresh(_ cached:InstitutionDirectorySnapshot?) -> Bool {
        guard let cached else{return false};let age=Date().timeIntervalSince(cached.checkedAt);return age>=0 && age<86400
    }
}
private struct CommunityJoinResult:Decodable {let roomId:String;let role:String}
@MainActor private func syncLiveJoins(_ token:String) async {
    for id in LiveJoinQueue.pending(token) {
        if Task.isCancelled{return}
        do {
            let _:CommunityJoinResult=try await liveRequest("/v1/rooms/community/join",["institutionId":id],token:token)
            if Task.isCancelled{return};try LiveJoinQueue.remove(id,token:token)
        }catch let e as LiveError{
            if [400,403,404,409,422].contains(e.status ?? 0){continue}else{return}
        }catch{return}
    }
}
private struct LiveInstitutionDirectory: View {
    let token:String
    let enabled:Bool
    let onJoined:(String)->Void
    @State private var pendingJoins:[String]=[]
    @State private var joinError = ""
    @MainActor private func join(_ item:PublicInstitution) async {
        guard enabled,!pendingJoins.contains(item.id) else{return}
        do{try LiveJoinQueue.add(item.id,token:token);pendingJoins=LiveJoinQueue.pending(token);joinError=""}
        catch{joinError="Unable to save group request on this device."}

    }
    @State private var joinedGroups:[InstitutionRoomRecord]=[]
    @State private var membershipError=""
    @State private var pack: PublicInstitutionPack?
    @State private var search = ""
    @State private var loadError = ""
    @State private var retry = 0

    private var filteredInstitutions: [PublicInstitution] {
        let query=search.trimmingCharacters(in:.whitespacesAndNewlines)
        guard query.count>=2 else {return []}
        return InstitutionDirectoryCache.searchable(pack).filter { item in
            let searchableText = [item.name,item.canonicalName ?? "",item.state ?? "",item.code ?? ""].joined(separator:" ")
            return RegistrationInstitutionNames.matches(id:item.id,name:item.name,canonicalName:item.canonicalName,search:query) || searchableText.localizedCaseInsensitiveContains(query)
        }
    }

    private var coverageText: String? {
        guard let pack, pack.coverage != "featured-only" else {
            return "Bundled directory"
        }
        return "Imported directory · \(pack.institutions.count) institutions"
    }

    var body: some View {
        List {
            Section("My groups") {
                if !membershipError.isEmpty { Text(membershipError).foregroundStyle(.secondary) }
                else if joinedGroups.isEmpty { Text("No joined groups yet.").foregroundStyle(.secondary) }
                ForEach(joinedGroups){room in Button{onJoined(room.id)} label:{HStack{GroupAvatar(channel:room.logoChannel,title:liveInstitutionDisplayName(room.institutionName),size:36);Text(room.id.hasPrefix("community-") ? liveInstitutionDisplayName(room.name).uppercased() : room.name);Spacer();Text("Open").font(.caption)}}}
            }
            directoryStatus
            ForEach(Array(filteredInstitutions.prefix(250))) { item in
                Button {Task {await join(item)}} label: {
                    HStack {LiveInstitutionDirectoryRow(item:item);Spacer();Text(pendingJoins.contains(item.id) ? "Requested" : "Join").font(.caption)}
                }.disabled(!enabled || pendingJoins.contains(item.id))
            }
        }
        .searchable(text: $search, prompt: "Search schools and universities")
        .task(id: retry) {
            await loadDirectory()
        }
        .task(id: enabled) { while !Task.isCancelled{pendingJoins=LiveJoinQueue.pending(token);await loadMemberships();do{try await Task.sleep(nanoseconds:10_000_000_000)}catch{return}} }
        .refreshable { await loadMemberships(); await loadDirectory(force:true) }
    }

    private var directoryStatus: some View {
        Section("Find a group") {
            if search.trimmingCharacters(in:.whitespacesAndNewlines).count<2 {Text("Enter at least 2 characters to find a group.").font(.caption)}
            if !enabled {Text("Group joining is unavailable. The API must enable institution rooms.").foregroundStyle(.secondary)}
            if !joinError.isEmpty {Text(joinError).foregroundStyle(.secondary)}
            Text("Join a school or university community chat. Membership does not verify affiliation.")
                .font(.caption)
            if let coverageText {
                Text(coverageText)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if pack == nil && loadError.isEmpty {
                ProgressView("Downloading directory…")
            }
            if !loadError.isEmpty {
                Text(loadError).foregroundStyle(.secondary)
                
            }
        }
    }

    @MainActor private func loadMemberships() async {
        guard enabled else {joinedGroups=[];membershipError="Group service unavailable.";return}
        membershipError=""
        do {let result:InstitutionRoomListResponse=try await liveRequest("/v1/rooms/list",token:token);if !Task.isCancelled {joinedGroups=result.rooms}}
        catch {if !Task.isCancelled {membershipError=""}}
    }
    @MainActor private func loadDirectory(force:Bool=false) async {
        loadError=""
        let cached=InstitutionDirectoryCache.read()
        if let cached{pack=cached.pack}
        if !force && InstitutionDirectoryCache.fresh(cached){return}
        do{let (p,saved)=try await InstitutionDirectoryCache.refresh(cached);if !Task.isCancelled{pack=p;if !saved{loadError="Catalogue available for this session; local save failed."}}}
        catch{if !Task.isCancelled{loadError=cached == nil ? "Directory update unavailable. Searching saved institutions." : ""}}
    }
}

private struct LiveInstitutionDirectoryRow: View {
    let item: PublicInstitution

    private var subtitle: String {
        let prefix = item.featured ? "Featured · " : ""
        let kind = item.kind.capitalized
        let state = item.state.map { " · " + $0 } ?? ""
        return prefix + kind + state
    }

    var body: some View {
        HStack(spacing:12) {
            GroupAvatar(channel:liveInstitutionLogoChannel(item.id),title:liveInstitutionDisplayName(item.name),size:40)
            VStack(alignment: .leading, spacing: 4) {
                Text(liveInstitutionDisplayName(item.name).uppercased()).font(.headline)
                Text(subtitle).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

private struct CommunityMemberRecord:Decodable,Identifiable {let id:String;let name:String;let role:String}
private struct CommunityRosterResponse:Decodable {let members:[CommunityMemberRecord];let ownId:String}
private struct CommunityActionResponse:Decodable {let removed:Bool;let votes:Int?}
private struct CommunityMembersView:View {
    let roomID:String
    let token:String
    @Environment(\.dismiss) private var dismiss
    @State private var roster:CommunityRosterResponse?
    @State private var status=""
    @State private var busy=false
    @State private var target:CommunityMemberRecord?
    private var path:String {"/v1/rooms/"+roomID+"/community"}
    private var admin:Bool {guard let roster else{return false};return roster.members.contains{$0.id==roster.ownId && $0.role=="administrator"}}
    var body:some View {
        NavigationStack {
            List {
                if !status.isEmpty {Text(status).font(.caption)}
                if let roster {
                    ForEach(roster.members){m in
                        HStack {VStack(alignment:.leading){Text(m.name);Text((m.role=="administrator" ? "Admin":"Member")+(m.id==roster.ownId ? " · You":"")).font(.caption).foregroundStyle(.secondary)};Spacer()
                            if admin && m.role=="administrator" {Button(m.id==roster.ownId ? "Resign":"Vote to remove"){target=m}.disabled(busy)}
                        }
                    }
                }
                Button("Refresh"){Task{await refresh()}}.disabled(busy)
            }.navigationTitle("Members & admins").toolbar {ToolbarItem(placement:.cancellationAction){Button("Done"){dismiss()}}}
            .task{await refresh()}
            .confirmationDialog("Confirm administrator action",isPresented:Binding(get:{target != nil},set:{if !$0 {target=nil}}),titleVisibility:.visible){
                if let m=target {Button(m.id==roster?.ownId ? "Resign":"Vote to remove",role:.destructive){Task{await act(m)}}}
                Button("Cancel",role:.cancel){target=nil}
            }
        }
    }
    @MainActor private func refresh() async {do{let v:CommunityRosterResponse=try await liveRequest(path,token:token);if !Task.isCancelled {roster=v}}catch{if !Task.isCancelled {roster=nil;status="Unable to load group members."}}}
    @MainActor private func act(_ m:CommunityMemberRecord) async {
        guard !busy else{return};busy=true;defer{busy=false}
        do {let v:CommunityActionResponse=try await liveRequest(path,["action":m.id==roster?.ownId ? "resign":"removeVote","targetId":m.id],token:token);status=v.removed ? "Administrator role updated.":"Removal votes: \(v.votes ?? 0)/4";await refresh()}
        catch{status="Action unavailable. Refresh members and try again."}
    }
}

private struct LiveTicGame:Decodable,Identifiable {
    let id:String;let board:[String];let turn:String;let result:String?;let revision:Int;let ready:Bool;let mark:String
}
private struct LiveTicList:Decodable {let games:[LiveTicGame];let balance:Int;let newGamesAllowed:Bool?}
private struct LiveTicResponse:Decodable {let game:LiveTicGame;let balance:Int}
private struct LiveTicTacToeView:View {
    let token:String
    @Binding var balance:Int?
    @State private var games:[LiveTicGame]=[]
    @State private var selected=""
    @State private var code=""
    @State private var pendingCreate=""
    @State private var busy=false
    @State private var newGamesAllowed=false
    @State private var status=""
    private let root="/v1/auth/games/tic"
    private var game:LiveTicGame? {games.first{$0.id==selected}}
    private func winningSquares(_ game:LiveTicGame)->Set<Int>{
        guard game.board.count==9,let result=game.result,result != "draw" else{return []}
        let lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]
        return Set(lines.filter{line in line.allSatisfy{game.board[$0]==result}}.flatMap{$0})
    }
    var body:some View {
        Form {
            Section(newGamesAllowed ? "Tic-tac-toe":"Existing Tic-tac-toe games") {
                HStack(spacing:14){Image(systemName:"gamecontroller.fill").font(.system(size:32)).foregroundStyle(.white);VStack(alignment:.leading,spacing:5){Text(newGamesAllowed ? "Tic-tac-toe":"Existing Tic-tac-toe games").font(.title2.bold());Text(newGamesAllowed ? "Challenge a friend":"Finish matches or review results").font(.subheadline)};Spacer();if let balance{VStack{Text("\(balance)").font(.title2.bold()).monospacedDigit();Text("Activity pts").font(.caption2)}}}.foregroundStyle(.white).padding(16).frame(maxWidth:.infinity).background(Color(red:0.12,green:0.20,blue:0.36).gradient,in:RoundedRectangle(cornerRadius:18))
                HStack{Label("Win +1",systemImage:"trophy.fill").foregroundStyle(.green);Spacer();Text("Draw 0");Spacer();Text("Lose −1").foregroundStyle(.red)}.font(.caption.weight(.semibold))
                Text("Activity points only. Purchased credits are never used.").font(.caption).foregroundStyle(.secondary)
                if newGamesAllowed {Button("Create game"){if pendingCreate.isEmpty{pendingCreate=UUID().uuidString.lowercased()};Task{await act("create",id:pendingCreate)}}.disabled(busy)}
                TextField("Invitation code",text:$code).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Join existing game"){Task{await act("join",id:code.trimmingCharacters(in:.whitespacesAndNewlines).lowercased())}}.disabled(busy || code.isEmpty)
                Picker("My games",selection:$selected){Text("Select a game").tag("");ForEach(games){g in Text((g.result != nil ? "Completed":g.ready ? "In progress":"Waiting")+" · "+String(g.id.prefix(8))).tag(g.id)}}
            }
            if let game {
                Section("You are "+game.mark){
                    if !game.ready {Text("Share this code with another registered player.");Text(game.id).textSelection(.enabled);Button("Copy code"){UIPasteboard.general.string=game.id};ShareLink(item:game.id){Label("Share invitation",systemImage:"square.and.arrow.up")}}
                    else {Text(game.result.map{$0=="draw" ? "Draw · 0 points":$0==game.mark ? "You won · +1 point":"You lost · −1 point"} ?? (game.turn==game.mark ? "Your turn":"Opponent’s turn"))}
                    LazyVGrid(columns:Array(repeating:GridItem(.flexible()),count:3),spacing:8){
                        ForEach(0..<game.board.count,id:\.self){i in
                            Button {Task{await act("move",id:game.id,index:i,revision:game.revision)}} label:{
                                ZStack{
                                    RoundedRectangle(cornerRadius:14).fill(winningSquares(game).contains(i) ? Color.green.opacity(0.2):Color(uiColor:.secondarySystemBackground))
                                    RoundedRectangle(cornerRadius:14).strokeBorder(Color.primary.opacity(0.14),lineWidth:1)
                                    if game.board[i]=="X"{Image(systemName:"xmark").font(.system(size:40,weight:.heavy,design:.rounded)).foregroundStyle(Color.blue)}
                                    else if game.board[i]=="O"{Image(systemName:"circle").font(.system(size:40,weight:.heavy,design:.rounded)).foregroundStyle(Color.orange)}
                                    else{Circle().fill(Color.secondary.opacity(0.14)).frame(width:7,height:7)}
                                }.aspectRatio(1,contentMode:.fit)
                            }.buttonStyle(.plain).disabled(busy || !game.ready || game.result != nil || game.turn != game.mark || !game.board[i].isEmpty).accessibilityLabel("Square \(i+1), "+(game.board[i].isEmpty ? "empty":game.board[i]))
                        }
                    }
                }
            }
            if !status.isEmpty{Text(status).foregroundStyle(.secondary)}
        }.task(id:token){while !Task.isCancelled {if !busy{await refresh()};do{try await Task.sleep(nanoseconds:4_000_000_000)}catch{return}}}
    }
    @MainActor private func refresh() async {do{let r:LiveTicList=try await liveRequest(root+"/list",token:token);if !Task.isCancelled && !busy{games=r.games;balance=r.balance;newGamesAllowed=LiveGameCutoverPolicy.allowsNewLegacyGame(cutover:SchooldayWorldBundle.cutoverDocument != nil,capability:r.newGamesAllowed)}}catch{if !Task.isCancelled{newGamesAllowed=false;status=error.localizedDescription}}}
    @MainActor private func act(_ action:String,id:String,index:Int?=nil,revision:Int?=nil) async {
        guard !busy,action != "create" || newGamesAllowed else{return};busy=true;status="";defer{busy=false}
        var payload:[String:Any]=["id":id];if let index,let revision{payload["index"]=index;payload["revision"]=revision}
        do{let r:LiveTicResponse=try await liveRequest(root+"/"+action,payload,token:token);games=[r.game]+games.filter{$0.id != r.game.id};selected=r.game.id;balance=r.balance;if action=="create"{pendingCreate=""}}
        catch{status=error.localizedDescription}
    }
}

private struct LiveActivityPoints:Decodable {let balance:Int}

private let liveAwardModules:Set<String>=["Rewards","Certificates","Portfolio","Career"]
private struct LiveAwardRecord:Codable,Identifiable {
    let id:String
    let kind:String
    var title:String
    var organization:String
    var details:String
    var status:String
}
private struct LiveAwardRecords:Decodable {let records:[LiveAwardRecord]}
private struct LiveAwardSaved:Decodable {let record:LiveAwardRecord}
private struct LiveAwardWallet:Decodable {
    struct Entry:Decodable,Identifiable {
        let kind:String;let id:String;let delta:Int;let created:Int64
        var historyKey:String {kind+":"+id}
        var label:String {kind=="welcome" ? "Welcome points":kind=="quiz" ? "Startup quiz":"Tic-Tac-Toe"}
    }
    let balance:Int;let history:[Entry]
}
private struct LiveAwardsView:View {
    let module:String
    let token:String
    let onBack:()->Void
    @State private var wallet:LiveAwardWallet?
    @State private var records:[LiveAwardRecord]=[]
    @State private var draft:LiveAwardRecord?
    @State private var error=""
    @State private var loading=true
    @State private var busy=false
    @State private var deleteRecord:LiveAwardRecord?
    @State private var historyFilter="All"
    private let root="/v1/auth/awards"
    private var kind:String? {["Certificates":"credentials","Portfolio":"portfolio","Career":"career"][module]}
    private var options:[String] {
        switch kind {case "credentials":return ["recorded"];case "portfolio":return ["planned","in_progress","completed"];default:return ["planned","applied","interview","offer","closed"]}
    }
    private var title:String {module=="Rewards" ? "Wallet":module=="Certificates" ? "Credentials":module}
    var body:some View {
        Form {
            Section {Button("‹ Awards",action:onBack).disabled(busy);Text(title).font(.title2.bold())}
            if !error.isEmpty {Section{Text(error).foregroundStyle(.red)}}
            if loading {Section{ProgressView()}}
            else if let kind {
                Section {
                    Text(kind=="credentials" ? "Private, self-reported qualifications and certificates. Not institution verified.":kind=="portfolio" ? "Private projects and achievements.":"Private career goals and application tracker.").font(.caption)
                    Button("Add record"){draft=LiveAwardRecord(id:UUID().uuidString.lowercased(),kind:kind,title:"",organization:"",details:"",status:options[0])}.disabled(busy)
                }
                if let value=draft {
                    Section("Edit record") {
                        TextField(kind=="career" ? "Role or goal":"Title",text:Binding(get:{draft?.title ?? ""},set:{draft?.title=String($0.prefix(160))}))
                        TextField(kind=="credentials" ? "Issuer":kind=="career" ? "Employer":"Organization",text:Binding(get:{draft?.organization ?? ""},set:{draft?.organization=String($0.prefix(160))}))
                        TextField("Details",text:Binding(get:{draft?.details ?? ""},set:{draft?.details=String($0.prefix(2000))}),axis:.vertical)
                        Picker("Status",selection:Binding(get:{draft?.status ?? options[0]},set:{draft?.status=$0})){ForEach(options,id:\.self){s in Text(s.replacingOccurrences(of:"_",with:" ")).tag(s)}}
                        Button("Save"){if let current=draft {Task{await save(current)}}}.disabled(busy || value.title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                        Button("Cancel",role:.cancel){draft=nil}.disabled(busy)
                    }
                }
                Section("Saved records"){
                    if records.isEmpty {Text("No records yet.")}
                    ForEach(records){record in
                        VStack(alignment:.leading,spacing:6){
                            Text(record.title).font(.headline)
                            Text(record.organization);Text(record.details)
                            Text(record.status.replacingOccurrences(of:"_",with:" ")).font(.caption)
                            HStack{Button("Edit"){draft=record}.buttonStyle(.borderless);Button("Delete",role:.destructive){deleteRecord=record}.buttonStyle(.borderless)}.disabled(busy)
                        }
                    }
                }
            } else if let wallet {
                Section("Activity points"){
                    Text("\(wallet.balance) points").font(.largeTitle.bold())
                    Text("Non-cash, not redeemable.").font(.caption)
                }
                LivePaymentSections(token:token)
                Section("Recent activity"){
                    HStack{
                        VStack(alignment:.leading){Text("Earned").font(.caption).foregroundStyle(.secondary);Text("+"+String(wallet.history.filter{$0.delta>0}.reduce(0){$0+$1.delta})).font(.title2.bold()).foregroundStyle(.green)}
                        Spacer()
                        VStack(alignment:.trailing){Text("Spent / lost").font(.caption).foregroundStyle(.secondary);Text(String(wallet.history.filter{$0.delta<0}.reduce(0){$0+$1.delta})).font(.title2.bold()).foregroundStyle(.red)}
                    }.padding(.vertical,5)
                    Text("Totals from recent activity only").font(.caption2).foregroundStyle(.secondary)
                    Picker("Activity filter",selection:$historyFilter){ForEach(["All","Earned","Spent / lost"],id:\.self){Text($0)}}.pickerStyle(.segmented)
                    let filtered=wallet.history.filter{historyFilter=="All" || (historyFilter=="Earned" ? $0.delta>0:$0.delta<0)}
                    let days=Dictionary(grouping:filtered){Calendar.current.startOfDay(for:Date(timeIntervalSince1970:Double($0.created)/1000))}
                    if filtered.isEmpty{Text("No matching activity.").foregroundStyle(.secondary)}
                    ForEach(days.keys.sorted(by:>),id:\.self){day in
                        Text(day.formatted(date:.abbreviated,time:.omitted)).font(.caption.weight(.semibold)).foregroundStyle(.secondary).accessibilityAddTraits(.isHeader)
                        ForEach((days[day] ?? []).sorted{$0.created>$1.created},id:\.historyKey){r in
                            HStack(spacing:12){
                                Image(systemName:r.kind=="quiz" ? "questionmark.circle.fill":r.kind=="welcome" ? "gift.fill":"gamecontroller.fill").font(.title3).foregroundStyle(Color.primary).frame(width:40,height:40).background(.quaternary,in:RoundedRectangle(cornerRadius:12))
                                VStack(alignment:.leading,spacing:4){Text(r.label).font(.subheadline.weight(.medium));Text(Date(timeIntervalSince1970:Double(r.created)/1000).formatted(date:.omitted,time:.shortened)).font(.caption).foregroundStyle(.secondary)}
                                Spacer()
                                Text((r.delta>0 ? "+":"")+String(r.delta)+" pts").font(.headline.monospacedDigit()).foregroundStyle(r.delta>0 ? Color.green:r.delta<0 ? Color.red:Color.secondary)
                            }.padding(.vertical,3)
                        }
                    }
                }
            }
            Section{Button("Refresh"){Task{await load()}}.disabled(busy || loading)}
        }
        .task(id:token+module){await load()}
        .alert("Delete private record?",isPresented:Binding(get:{deleteRecord != nil},set:{if !$0{deleteRecord=nil}}),presenting:deleteRecord){r in
            Button("Delete",role:.destructive){Task{await remove(r)}}
            Button("Cancel",role:.cancel){}
        }
    }
    @MainActor private func load() async {
        loading=true;error="";defer{loading=false}
        do {if let kind {let result:LiveAwardRecords=try await liveRequest(root+"/records",token:token);records=result.records.filter{$0.kind==kind}}else{wallet=try await liveRequest(root+"/wallet",token:token)}}
        catch {if !Task.isCancelled {self.error=error.localizedDescription}}
    }
    @MainActor private func save(_ value:LiveAwardRecord) async {
        guard !busy else{return};busy=true;error="";defer{busy=false}
        do{let r:LiveAwardSaved=try await liveRequest(root+"/save",["id":value.id,"kind":value.kind,"title":value.title,"organization":value.organization,"details":value.details,"status":value.status],token:token);records=[r.record]+records.filter{$0.id != r.record.id};draft=nil}
        catch{self.error=error.localizedDescription}
    }
    @MainActor private func remove(_ value:LiveAwardRecord) async {
        guard !busy else{return};busy=true;error="";defer{busy=false}
        do{let _:LiveOK=try await liveRequest(root+"/delete",["id":value.id],token:token);records.removeAll{$0.id==value.id};if draft?.id==value.id{draft=nil}}
        catch{self.error=error.localizedDescription}
    }
}

private let liveMeModules:Set<String>=["FamilyControls","Security","Support"]
private struct LiveFamilyLink:Decodable,Identifiable {
    let id:String;let outgoing:Bool;let contact:String;let name:String;let status:String;let expiresAt:Int64;let institutions:[String]
}
private struct LiveFamilyList:Decodable {let links:[LiveFamilyLink]}
private struct LiveSecurityState:Decodable {
    struct Session:Decodable {let expiresAt:Int64;let current:Bool}
    let sessions:[Session];let sessionDays:Int
}
private struct LiveSupportTicket:Decodable,Identifiable {let id:String;let category:String;let subject:String;let details:String;let status:String;let created:Int64}
private struct LiveSupportList:Decodable {let requests:[LiveSupportTicket];let diagnosticsAvailable:Bool?}
private struct LiveSupportCreated:Decodable {let reference:String}
private enum LivePrivacyKind:String, Decodable {
    case export, delete
    var label:String {self == .delete ? "Request account deletion" : "Request data export"}
    var explanation:String {
        self == .delete ? "Schoolday will review the request. This does not immediately delete your account." : "Schoolday will review the request and contact you to arrange secure delivery."
    }
}
private struct LivePrivacyRequest:Decodable,Identifiable {
    let reference:String;let kind:LivePrivacyKind;let status:String;let created:Int64
    var id:String {reference}
    var statusLabel:String {
        switch status {case "submitted":return "Submitted";case "in_review":return "In review";case "closed":return "Closed";default:return "Unknown status"}
    }
}
private struct LivePrivacyRequests:Decodable {let requests:[LivePrivacyRequest]}
private struct LivePrivacySubmitted:Decodable {let request:LivePrivacyRequest;let alreadyOpen:Bool}
private struct LiveRevoked:Decodable {let revoked:Int}
private struct LiveMeView:View {
    let module:String
    let token:String
    let onBack:()->Void
    @State private var family:[LiveFamilyLink]=[]
    @State private var security:LiveSecurityState?
    @State private var tickets:[LiveSupportTicket]=[]
    @State private var email=""
    @State private var category="technical"
    @State private var subject=""
    @State private var details=""
    @State private var ticketId=""
    @State private var diagnosticsAvailable=false
    @State private var diagnosticArea=""
    @State private var diagnosticSymptom=""
    @State private var diagnosticConsent=false
    @State private var diagnosticId=""
    @State private var loading=true
    @State private var busy=false
    @State private var error=""
    @State private var notice=""
    @State private var confirmRevoke=false
    @State private var privacy:LivePrivacyRequests?
    @State private var privacyKind:LivePrivacyKind = .export
    @State private var confirmPrivacy=false
    private let root="/v1/auth/me"
    private let categories=["technical","safety","account","privacy","feedback"]
    private let diagnosticAreas=[("startup","Startup"),("sign_in","Sign-in"),("navigation","Navigation"),("notifications","Notifications"),("other","Other")]
    private let diagnosticSymptoms=[("not_loading","Does not load"),("slow","Slow or unresponsive"),("unexpected","Unexpected behaviour"),("unavailable","Unavailable")]
    private var diagnosticComplete:Bool {diagnosticAreas.contains{$0.0==diagnosticArea} && diagnosticSymptoms.contains{$0.0==diagnosticSymptom}}
    private func resetDiagnosticSelection(){diagnosticConsent=false;diagnosticId=""}
    private func clearDiagnostic(){diagnosticArea="";diagnosticSymptom="";resetDiagnosticSelection()}
    private var title:String {module=="FamilyControls" ? "Family":module=="Security" ? "Settings":"Help & safety"}
    private func date(_ n:Int64)->String{Date(timeIntervalSince1970:Double(n)/1000).formatted()}
    var body:some View {
        Form {
            Section{Button("‹ Me",action:onBack).disabled(busy);Text(title).font(.title2.bold())}
            if !error.isEmpty{Section{Text(error).foregroundStyle(.red)}}
            if !notice.isEmpty{Section{Text(notice)}}
            if module=="FamilyControls" {
                Section("Invite family") {
                    Text("Invite another adult to share joined institution names for 30 days. They must accept in Schoolday. No messages, grades, points or device control are shared. No email is sent.").font(.caption)
                    TextField("Family member email",text:$email).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Send request"){perform {let _:LiveOK=try await liveRequest(root+"/family/invite",["email":email],token:token);email="";notice="Request saved. Ask your family member to open Family in Schoolday."}}.disabled(busy || email.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                }
                Section("Family requests") {
                    if loading{ProgressView()}else if family.isEmpty{Text("No family requests yet.")}
                    ForEach(family){r in
                        VStack(alignment:.leading,spacing:8){
                            Text(r.name.isEmpty ? r.contact:r.name).font(.headline)
                            Text((r.outgoing ? "Sent":"Received")+" · "+r.status)
                            if ["pending","accepted"].contains(r.status){Text("Expires "+date(r.expiresAt)).font(.caption)}
                            if !r.outgoing && r.status=="pending" {
                                Text("Accepting shares your joined institution names with "+r.contact+" for 30 days.").font(.caption)
                                HStack{Button("Accept sharing"){respond(r,"accept")}.buttonStyle(.borderless);Button("Decline"){respond(r,"decline")}.buttonStyle(.borderless)}.disabled(busy)
                            }
                            if r.outgoing && r.status=="accepted"{
                                Text("Shared institutions").font(.headline)
                                if r.institutions.isEmpty{Text("No active memberships shared.")}
                                ForEach(r.institutions,id:\.self){name in Text(name)}
                            }
                            if ["pending","accepted"].contains(r.status){Button(r.status=="accepted" ? "Stop sharing":"Cancel request",role:.destructive){respond(r,"revoke")}.buttonStyle(.borderless).disabled(busy)}
                        }
                    }
                }
            } else if module=="Security" {
                Section("Account security"){Text("Login sessions last 30 days after verification. Never share your login code.")}
                Section("Active sessions"){
                    if loading{ProgressView()}else if let security {
                        Text("\(security.sessions.count) active sessions")
                        ForEach(Array(security.sessions.enumerated()),id:\.offset){entry in Text((entry.element.current ? "This session":"Other session")+" · Expires "+date(entry.element.expiresAt))}
                        Button("Sign out other sessions",role:.destructive){confirmRevoke=true}.disabled(busy || !security.sessions.contains(where:{!$0.current}))
                    }
                }
                Section("Privacy and account data") {
                    Text("Schoolday reviews these requests. Submitting a request does not immediately delete your account or download your data.").font(.caption)
                    if let privacy {
                        Button(LivePrivacyKind.export.label){privacyKind = .export;confirmPrivacy=true}.disabled(busy)
                        Button(LivePrivacyKind.delete.label,role:.destructive){privacyKind = .delete;confirmPrivacy=true}.disabled(busy)
                        ForEach(privacy.requests){r in
                            VStack(alignment:.leading,spacing:6){
                                Text(r.kind.label+" · "+r.statusLabel+" · "+date(r.created))
                                Text("Reference: "+r.reference).font(.caption)
                            }
                        }
                    } else if !loading {
                        Link("In-app requests unavailable. Contact support.",destination:URL(string:"mailto:cs@schoolday.my")!)
                    }
                    Link("Privacy policy",destination:URL(string:"https://schoolday.my/privacy/")!)
                    LiveBasicProfileCopy(token:token).id(token)
                }
                .alert(privacyKind.label+"?",isPresented:$confirmPrivacy) {
                    Button("Submit request",role:privacyKind == .delete ? .destructive : nil){submitPrivacy(privacyKind)}
                    Button("Cancel",role:.cancel){}
                } message: {Text(privacyKind.explanation)}
            } else {
                Section("Support"){
                    Link("Contact cs@schoolday.my",destination:URL(string:"mailto:cs@schoolday.my")!)
                    Text("For immediate danger, contact local emergency services. Do not include passwords, login codes, NRIC or private messages. Requests are stored privately for review; this is not a live emergency or moderation service.").font(.caption)
                }
                if diagnosticsAvailable && !loading {
                    Section("Private technical diagnostic"){
                        Text("Choose labels yourself. No logs, messages, device identifiers or attachments are collected.").font(.caption)
                        Picker("Area",selection:Binding(get:{diagnosticArea},set:{diagnosticArea=$0;resetDiagnosticSelection()})){
                            Text("Choose an area").tag("")
                            ForEach(Array(diagnosticAreas.enumerated()),id:\.offset){entry in Text(entry.element.1).tag(entry.element.0)}
                        }.disabled(busy)
                        Picker("Symptom",selection:Binding(get:{diagnosticSymptom},set:{diagnosticSymptom=$0;resetDiagnosticSelection()})){
                            Text("Choose a symptom").tag("")
                            ForEach(Array(diagnosticSymptoms.enumerated()),id:\.offset){entry in Text(entry.element.1).tag(entry.element.0)}
                        }.disabled(busy)
                        Text("Preview: Platform: iOS; Area: "+(diagnosticAreas.first{$0.0==diagnosticArea}?.1 ?? "Not selected")+"; Symptom: "+(diagnosticSymptoms.first{$0.0==diagnosticSymptom}?.1 ?? "Not selected")+".")
                        Toggle("Send these diagnostic labels to Schoolday support",isOn:$diagnosticConsent).disabled(busy || !diagnosticComplete)
                        Button("Submit private diagnostic"){
                            guard !busy, !loading, diagnosticsAvailable, diagnosticComplete, diagnosticConsent else{return}
                            if diagnosticId.isEmpty{diagnosticId=UUID().uuidString.lowercased()}
                            let request:[String:Any]=["id":diagnosticId,"diagnostic":["platform":"ios","area":diagnosticArea,"symptom":diagnosticSymptom,"consent":true]]
                            perform{let r:LiveSupportCreated=try await liveRequest(root+"/support/create",request,token:token);clearDiagnostic();notice="Private diagnostic submitted. Reference: "+r.reference}
                        }.disabled(busy || !diagnosticComplete || !diagnosticConsent)
                    }
                }
                Section("New request"){
                    Picker("Category",selection:$category){ForEach(categories,id:\.self){c in Text(c).tag(c)}}
                    TextField("Subject",text:$subject)
                    TextField("Description",text:$details,axis:.vertical)
                    Button("Submit request"){
                        if ticketId.isEmpty{ticketId=UUID().uuidString.lowercased()}
                        perform{let r:LiveSupportCreated=try await liveRequest(root+"/support/create",["id":ticketId,"category":category,"subject":subject,"details":details],token:token);notice="Request recorded. Reference: "+r.reference;subject="";details="";ticketId=""}
                    }.disabled(busy || subject.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || details.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || subject.count>160 || details.count>2000)
                }
                Section("My requests"){
                    if loading{ProgressView()}else if tickets.isEmpty{Text("No support requests yet.")}
                    ForEach(tickets){r in VStack(alignment:.leading,spacing:6){Text(r.subject).font(.headline);Text(r.category+" · "+r.status+" · "+date(r.created));Text(r.details);Text("Reference: "+r.id).font(.caption)}}
                }
            }
            Section{Button("Refresh"){Task{await load()}}.disabled(busy || loading)}
        }
        .task(id:token+module){await load()}
        .alert("Sign out every other session?",isPresented:$confirmRevoke){Button("Sign out others",role:.destructive){perform{let r:LiveRevoked=try await liveRequest(root+"/sessions/revoke-others",[:],token:token);notice="Revoked \(r.revoked) other sessions."}};Button("Cancel",role:.cancel){}}
    }
    @MainActor private func load() async {
        loading=true;error="";defer{loading=false}
        do{
            if module=="FamilyControls"{let r:LiveFamilyList=try await liveRequest(root+"/family",token:token);family=r.links}
            else if module=="Security"{
                security=nil;privacy=nil
                security=try await liveRequest(root+"/settings",token:token)
                privacy=try? await liveRequest(root+"/privacy/requests",token:token)
            }
            else{
                diagnosticsAvailable=false
                let r:LiveSupportList=try await liveRequest(root+"/support",token:token)
                guard !Task.isCancelled else{return}
                tickets=r.requests;diagnosticsAvailable=r.diagnosticsAvailable==true
                if !diagnosticsAvailable{clearDiagnostic()}
            }
        }catch{if !Task.isCancelled{diagnosticsAvailable=false;clearDiagnostic();self.error=error.localizedDescription}}
    }
    @MainActor private func perform(_ action:@escaping @MainActor () async throws->Void){
        guard !busy else{return};busy=true;error="";notice=""
        Task{defer{busy=false};do{try await action();await load()}catch{self.error=error.localizedDescription}}
    }
    @MainActor private func submitPrivacy(_ kind:LivePrivacyKind){
        perform{
            let r:LivePrivacySubmitted=try await liveRequest(root+"/privacy/requests",["kind":kind.rawValue,"confirmed":true],token:token)
            notice=(r.alreadyOpen ? "A request is already open." : "Request submitted for review.")+" Reference: "+r.request.reference
        }
    }
    @MainActor private func respond(_ r:LiveFamilyLink,_ action:String){
        perform{let _:LiveOK=try await liveRequest(root+"/family/respond",["id":r.id,"action":action],token:token);if action=="accept"{notice="Sharing enabled for 30 days."}}
    }
}

private struct LiveBasicProfileCopy:View {
    struct Capability:Decodable {let available:Bool}
    struct Challenge:Decodable {let requestId:String;let expiresAt:Int64}
    struct Profile:Decodable {let accountId:String;let fullName:String;let email:String;let created:Int64}
    struct CopyResult:Decodable {let profile:Profile}
    let token:String
    @Environment(\.scenePhase) private var phase
    @State private var available=false
    @State private var confirm=false
    @State private var challenge:Challenge?
    @State private var profile:Profile?
    @State private var code=""
    @State private var error=""
    @State private var busy=false
    @State private var epoch=0
    private let path="/v1/auth/me/privacy/profile-copy"
    private func date(_ value:Int64)->String {Date(timeIntervalSince1970:Double(value)/1000).formatted()}
    var body:some View {
        Group {
            if available {
                Text("Basic profile copy").font(.headline)
                Text("View your account ID, name, registered email and creation date. For a broader export, submit a request for review.").font(.caption)
                if !error.isEmpty{Text(error).foregroundStyle(.red)}
                if let challenge {
                    Text("Use the code sent to your registered email before "+date(challenge.expiresAt)+".").font(.caption)
                    TextField("Profile copy code",text:$code).keyboardType(.numberPad)
                        .onChange(of:code){_,value in
                            let clean=String(value.filter{"0123456789".contains($0)}.prefix(6))
                            if code != clean{code=clean}
                        }
                    Button("View basic profile"){verify(challenge)}.disabled(busy || code.count != 6)
                    Button("Cancel",role:.cancel){clear()}.disabled(busy)
                } else if let profile {
                    LabeledContent("Account ID",value:profile.accountId)
                    LabeledContent("Full name",value:profile.fullName)
                    LabeledContent("Registered email",value:profile.email)
                    LabeledContent("Created",value:date(profile.created))
                    Button("Hide profile copy"){clear()}
                } else {
                    Button("Send verification code"){confirm=true}.disabled(busy)
                }
            }
        }
        .task(id:token){
            let result:Capability?=try? await liveRequest(path,token:token)
            if !Task.isCancelled{available=result?.available ?? false}
        }
        .onChange(of:phase){_,value in if value != .active{clear()}}
        .onDisappear{clear()}
        .confirmationDialog("Send verification code?",isPresented:$confirm,titleVisibility:.visible) {
            Button("Send code"){start()}
            Button("Cancel",role:.cancel){}
        } message: {Text("A one-time code will be sent to the email registered to this account.")}
    }
    @MainActor private func clear(){epoch+=1;challenge=nil;profile=nil;code="";error="";confirm=false}
    @MainActor private func start(){
        guard !busy else{return};busy=true;error=""
        let requestEpoch=epoch
        Task {
            defer{busy=false}
            do{
                let result:Challenge=try await liveRequest(path+"/start",["confirmed":true],token:token)
                if requestEpoch==epoch{challenge=result}
            }catch{if requestEpoch==epoch{self.error=error.localizedDescription}}
        }
    }
    @MainActor private func verify(_ request:Challenge){
        guard !busy,code.count==6 else{return}
        busy=true;error="";let requestEpoch=epoch, entered=code
        Task {
            defer{busy=false}
            do{
                let result:CopyResult=try await liveRequest(path+"/verify",["requestId":request.requestId,"code":entered],token:token)
                if requestEpoch==epoch{clear();profile=result.profile}
            }catch{if requestEpoch==epoch{code="";self.error=error.localizedDescription}}
        }
    }
}

private let liveLearnModules:Set<String>=["Quiz","Courses","Materials","Assignments","Grades","Research"]
private struct LiveRankMember:Codable,Identifiable {
    struct PrimaryInstitution:Codable{let id:String;let name:String}
    let id:String;let fullName:String;let points:Int;let rank:Int;let institutions:[String];let publicProfile:Bool?;let primaryInstitution:PrimaryInstitution?
}
private struct LiveRankings:Codable {let leaders:[LiveRankMember];let enabled:Bool;let automatic:Bool?}
private struct LiveRankProfile:Decodable {let profile:LiveRankMember}
private struct RoomSenderProfile:Decodable {let fullName:String;let rank:Int?;let points:Int?;let publicProfile:Bool}
private struct RoomSenderProfileResponse:Decodable {let profile:RoomSenderProfile}
private struct SchooldayPublicProfileContent:View{
    let name:String;let rank:Int?;let points:Int?;let visible:Bool
    var friendActions:AnyView?=nil
    var initials:String{name.split(whereSeparator:{$0.isWhitespace}).prefix(2).map{String($0.prefix(1))}.joined().uppercased()}
    var body:some View{
        ScrollView{
            VStack(alignment:.leading,spacing:16){
                VStack(alignment:.leading,spacing:0){
                    RoundedRectangle(cornerRadius:12).fill(Color(uiColor:.systemGray4)).frame(height:158)
                    ZStack{Circle().fill(Color(uiColor:.systemBackground)).frame(width:112,height:112);Circle().fill(Color(uiColor:.systemGray5)).frame(width:102,height:102);Text(initials).font(.system(size:34,weight:.bold)).foregroundStyle(Color.primary)}
                        .padding(.leading,14).padding(.top,-55).accessibilityHidden(true)
                    Text(name).font(.title2.bold()).padding(.horizontal,14).padding(.top,8)
                    Text("Schoolday member").font(.subheadline).foregroundStyle(.secondary).padding(.horizontal,14).padding(.bottom,16)
                    if let friendActions{friendActions.padding(.horizontal,14).padding(.bottom,16)}
                }
                Divider()
                VStack(alignment:.leading,spacing:14){
                    Text("Details").font(.title3.bold())
                    if visible,let rank,let points{
                        Label("Rank "+String(rank),systemImage:"rosette")
                        Label(String(points)+" activity points",systemImage:"star")
                    }else{Label("Other profile details are private.",systemImage:"lock")}
                }.frame(maxWidth:.infinity,alignment:.leading).padding(.horizontal,16)
                Divider()
            }.padding(.bottom,24)
        }.background(Color(uiColor:.systemBackground))
    }
}
private struct RoomSenderProfileView:View {
    let path:String
    let token:String
    let onBack:()->Void
    let onChat:(String)->Void
    @State private var profile:RoomSenderProfile?
    private struct Friend:Decodable{let state:String;let chatEnabled:Bool;let conversationId:String?;let reported:Bool?}
    @State private var friend:Friend?
    @State private var friendBusy=false
    @State private var friendError=""
    private var friendPath:String{String(path.dropLast("/profile".count))+"/friend"}
    @MainActor private func refreshFriend() async{do{friend=try await liveRequest(friendPath,token:token);friendError=""}catch{if !Task.isCancelled{friend=nil;friendError="Friend status unavailable."}}}
    @MainActor private func friendAction(_ action:String) async{guard !friendBusy else{return};friendBusy=true;defer{friendBusy=false};do{let result:Friend=try await liveRequest(friendPath,["action":action],token:token);friend=result;friendError=result.reported==true ? "Safety report submitted." : "";if let id=result.conversationId{onChat(id)}}catch{friendError=error.localizedDescription}}
    @ViewBuilder private var actions:some View{
        VStack(alignment:.leading,spacing:8){
            if let friend{
                switch friend.state{
                case "none":Button{Task{await friendAction("add")}}label:{Label("Add friend",systemImage:"person.badge.plus")}.buttonStyle(.borderedProminent)
                case "incoming":HStack{Button("Accept friend"){Task{await friendAction("accept")}}.buttonStyle(.borderedProminent);Button("Decline"){Task{await friendAction("decline")}}.buttonStyle(.bordered)}
                case "outgoing":HStack{Text("Friend request sent").foregroundStyle(.secondary);Button("Cancel"){Task{await friendAction("remove")}}}
                case "accepted":HStack{Label("Friends",systemImage:"checkmark.circle");Button("Message"){Task{await friendAction("chat")}}.buttonStyle(.borderedProminent).disabled(!friend.chatEnabled);Menu("More"){Button("Remove friend",role:.destructive){Task{await friendAction("remove")}};Button("Block",role:.destructive){Task{await friendAction("block")}}}}
                default:Text("Friend requests unavailable for this account.").font(.caption).foregroundStyle(.secondary)
                }
            }
            if !friendError.isEmpty{Text(friendError).font(.caption).foregroundStyle(.secondary)}
            if friend != nil{HStack{Button("Report"){Task{await friendAction("report")}};if friend?.state != "accepted"{Button("Block"){Task{await friendAction("block")}}}}.font(.caption)}
            Button("Refresh friend status"){Task{await refreshFriend()}}.font(.caption)
        }.disabled(friendBusy)
    }
    @State private var status="Loading profile…"
    var body:some View{
        VStack(spacing:0){
            HStack{Button(action:onBack){Image(systemName:"chevron.left").font(.title3.weight(.semibold)).frame(width:44,height:44)}.accessibilityLabel("Back to chat");Text("Public profile").font(.headline);Spacer()}.padding(.horizontal,8).foregroundStyle(Color.primary).tint(Color.primary).background(Color(uiColor:.systemBackground))
            Divider()
            if let profile{SchooldayPublicProfileContent(name:profile.fullName,rank:profile.rank,points:profile.points,visible:profile.publicProfile,friendActions:AnyView(actions))}
            else{VStack{Text(status);Spacer()}.padding().frame(maxWidth:.infinity)}
        }.frame(maxWidth:.infinity,maxHeight:.infinity).task(id:path){
            profile=nil;status="Loading profile…"
            do{let response:RoomSenderProfileResponse=try await liveRequest(path,token:token);if !Task.isCancelled{profile=response.profile;status=""}}
            catch{if !Task.isCancelled{status="Public profile unavailable."}}
            if profile != nil{await refreshFriend()}
        }
    }
}
private struct LiveLeaderboardSection:View {
    let token:String
    let onBack:()->Void
    @Environment(\.dynamicTypeSize) private var rankingTextSize
    @State private var data:LiveRankings?
    @State private var profile:LiveRankMember?
    @State private var error=""
    @State private var busy=false
    private let root="/v1/auth/awards/leaderboard"
    var body:some View{
        VStack(spacing:0){
            HStack{Button{if profile != nil{profile=nil}else{onBack()}}label:{Image(systemName:"chevron.left").font(.title3.weight(.semibold)).frame(width:44,height:44)}.accessibilityLabel(profile == nil ? "Back to Awards":"Back to rankings");Text(profile.map{$0.publicProfile == true ? "Public profile":"Ranking details"} ?? "Top 10 rankings").font(.headline).accessibilityAddTraits(.isHeader);Spacer()}.padding(.horizontal,8).foregroundStyle(Color.primary).tint(Color.primary).background(Color(uiColor:.systemBackground))
            Divider()
            if let r=profile{
                if r.publicProfile == true{SchooldayPublicProfileContent(name:r.fullName,rank:r.rank,points:r.points,visible:true)}
                else{Form{Section{Text(r.fullName).font(.title2.bold());Text("Rank "+String(r.rank)+" · "+String(r.points)+" activity points")}}}
            }else{Form{
            Section{
            if !error.isEmpty{Text(error).foregroundStyle(.red)}
            if let data{
                if data.automatic != true {Text("Automatic rankings require the updated API.")}
                else if data.leaders.isEmpty{Text("No ranked members yet.")}
                else {
                    ForEach(data.leaders){r in
                        Button{profile=r;perform{let response:LiveRankProfile=try await liveRequest(root+"/profile/"+r.id,token:token);if profile?.id==r.id{profile=response.profile}}}label:{
                            rankingRow(r)
                        }.accessibilityLabel(rankingLabel(r))
                    }
                }
            }else{Text("Rankings will appear after the first sync.").foregroundStyle(.secondary)}
            }
            }}
        }
         .task(id:token){data=LiveRoomCache.load(LiveRankings.self,token:token,key:"rankings");while !Task.isCancelled{await load();do{try await Task.sleep(nanoseconds:20_000_000_000)}catch{return}}}
    }
    @ViewBuilder private func rankingRow(_ member: LiveRankMember) -> some View {
        let rank = "Rank \(member.rank)"
        let points = "\(member.points.formatted()) points"
        Group {
            if rankingTextSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 6) {
                    Text(member.fullName).font(.headline)
                    Text(rank).font(.subheadline)
                    rankingLogo(member)
                    Text(points).font(.subheadline.monospacedDigit())
                }.frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 10) {
                    Text(String(member.rank)).font(.headline.monospacedDigit()).frame(minWidth: 24, alignment: .leading)
                    Text(member.fullName).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, alignment: .leading)
                    rankingLogo(member).frame(width: 42)
                    Text("\(member.points.formatted()) pts").font(.subheadline.bold().monospacedDigit())
                        .multilineTextAlignment(.trailing)
                }
            }
        }
        .foregroundStyle(Color.primary)
        .padding(.vertical, 4)
    }

    private func rankingLabel(_ member: LiveRankMember) -> String {
        var parts = ["Rank \(member.rank)", member.fullName]
        if let school = member.primaryInstitution { parts.append(liveInstitutionDisplayName(school.name)) }
        parts.append("\(member.points.formatted()) points")
        return parts.joined(separator: ", ")
    }

    @ViewBuilder private func rankingLogo(_ member: LiveRankMember) -> some View {
        if let institution = member.primaryInstitution {
            GroupAvatar(channel: liveInstitutionLogoChannel(institution.id),
                        title: liveInstitutionDisplayName(institution.name), size: 36)
                .accessibilityHidden(true)
        }
    }

    @MainActor private func load() async {error="";do{let next:LiveRankings=try await liveRequest(root,token:token);guard !Task.isCancelled else{return};data=next;try? LiveRoomCache.save(next,token:token,key:"rankings");if let current=profile{profile=next.leaders.first{$0.id==current.id}}}catch{if !Task.isCancelled,let e=error as? LiveError,[401,403].contains(e.status ?? 0){data=nil;profile=nil;LiveRoomCache.remove(token:token,key:"rankings")}}}
    @MainActor private func perform(_ action:@escaping @MainActor () async throws->Void){guard !busy else{return};busy=true;error="";Task{defer{busy=false};do{try await action()}catch{if let e=error as? LiveError,[401,403].contains(e.status ?? 0){data=nil;profile=nil;LiveRoomCache.remove(token:token,key:"rankings")}}}}
}
private struct LearningItem:Codable,Identifiable {
    let id:String;let kind:String
    var title:String;var subject:String;var notes:String;var link:String;var dueDate:String;var status:String
}
private struct LearningItems:Decodable {let records:[LearningItem]}
private struct LearningSaved:Decodable {let record:LearningItem}
private struct LearningProgress:Codable {
    struct Count:Codable {let kind:String;let total:Int;let done:Int}
    struct Attempt:Codable {let slot:String;let correct:Bool;let delta:Int;let created:Int64}
    let attempts:Int;let correct:Int;let quizPoints:Int;let counts:[Count];let history:[Attempt]
}
private struct LiveLearningView:View {
    let module:String;let token:String;let onBack:()->Void;let onQuiz:()->Void
    @State private var records:[LearningItem]=[]
    @State private var progress:LearningProgress?
    @State private var draft:LearningItem?
    @State private var deleting:LearningItem?
    @State private var loading=true
    @State private var busy=false
    @State private var error=""
    private let root="/v1/auth/learn"
    private var kind:String? {["Courses":"courses","Materials":"resources","Assignments":"tasks","Research":"research"][module]}
    private var title:String {["Quiz":"Assessments","Materials":"Resources","Assignments":"Tasks","Grades":"Progress"][module] ?? module}
    private var options:[String]{switch kind{case "courses":return ["planned","studying","completed"];case "resources":return ["saved","reviewed"];case "tasks":return ["pending","in_progress","completed"];default:return ["idea","researching","completed"]}}
    private func field(_ key:WritableKeyPath<LearningItem,String>,_ limit:Int)->Binding<String>{Binding(get:{draft?[keyPath:key] ?? ""},set:{draft?[keyPath:key]=String($0.prefix(limit))})}
    var body:some View{
        if module=="Quiz"{AssessmentDashboard(token:token,onBack:onBack)}else{Form{
            Section{Button("‹ Learn",action:onBack);Text(title).font(.title2.bold())}
            if !error.isEmpty{Section{Text(error).foregroundStyle(.red)}}
            if loading{Section{ProgressView()}}
            else if let kind{
                Section{Text("Private personal learning records, not official school records.").font(.caption);Button("Add record"){draft=LearningItem(id:UUID().uuidString.lowercased(),kind:kind,title:"",subject:"",notes:"",link:"",dueDate:"",status:options[0])}.disabled(busy)}
                if let d=draft{
                    Section("Edit record"){
                        TextField("Title",text:field(\.title,160))
                        TextField("Subject",text:field(\.subject,160))
                        TextField("Notes",text:field(\.notes,4000),axis:.vertical)
                        TextField("HTTPS resource or reference",text:field(\.link,2048)).keyboardType(.URL).textInputAutocapitalization(.never)
                        TextField("Due date (YYYY-MM-DD)",text:field(\.dueDate,10))
                        Picker("Status",selection:field(\.status,20)){ForEach(options,id:\.self){v in Text(v.replacingOccurrences(of:"_",with:" ")).tag(v)}}
                        Button("Save"){save(d)}.disabled(busy || d.title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                        Button("Cancel",role:.cancel){draft=nil}.disabled(busy)
                    }
                }
                Section("Saved records"){
                    if records.isEmpty{Text("No records yet.")}
                    ForEach(records){r in VStack(alignment:.leading,spacing:6){
                        Text(r.title).font(.headline);Text(r.subject+" · "+r.status.replacingOccurrences(of:"_",with:" "));if !r.dueDate.isEmpty{Text("Due "+r.dueDate)};Text(r.notes)
                        if let url=URL(string:r.link),url.scheme=="https"{Link("Open external resource",destination:url)}
                        HStack{Button("Edit"){draft=r}.buttonStyle(.borderless);Button("Delete",role:.destructive){deleting=r}.buttonStyle(.borderless)}.disabled(busy)
                    }}
                }
            }else if let progress{
                Section("Quiz performance"){
                    Text(String(progress.correct)+" correct out of "+String(progress.attempts)+" attempts · "+String(progress.quizPoints)+" quiz points")
                    if progress.attempts>0{Text("Accuracy: "+String(Int(100*Double(progress.correct)/Double(progress.attempts)))+"%")}
                }
                if module=="Grades"{Section("Completion"){ForEach(progress.counts,id:\.kind){r in VStack(alignment:.leading){Text(r.kind+": "+String(r.done)+"/"+String(r.total));ProgressView(value:Double(r.done),total:Double(max(1,r.total)))}}}}
                Section("Recent quiz attempts"){if progress.history.isEmpty{Text("No attempts yet.")};ForEach(progress.history,id:\.slot){r in VStack(alignment:.leading){Text((r.correct ? "Correct":"Incorrect")+" · "+String(r.delta)+" point");Text(Date(timeIntervalSince1970:Double(r.created)/1000).formatted()).font(.caption)}}}
            }
            Section{Button("Refresh"){Task{await load()}}.disabled(busy || loading)}
        }
        .task(id:token+module){await load()}
        .alert("Delete private record?",isPresented:Binding(get:{deleting != nil},set:{if !$0{deleting=nil}}),presenting:deleting){r in Button("Delete",role:.destructive){perform{let _:LiveOK=try await liveRequest(root+"/delete",["id":r.id],token:token);draft=nil;await load()}};Button("Cancel",role:.cancel){}}
    }
    }
    @MainActor private func load() async{
        loading=true;error="";defer{loading=false}
        do{if let kind{let v:LearningItems=try await liveRequest(root+"/records",token:token);records=v.records.filter{$0.kind==kind}}else{progress=try await liveRequest(root+"/progress",token:token)}}catch{if !Task.isCancelled{self.error=error.localizedDescription}}
    }
    @MainActor private func perform(_ action:@escaping @MainActor () async throws->Void){guard !busy else{return};busy=true;error="";Task{defer{busy=false};do{try await action()}catch{self.error=error.localizedDescription}}}
    @MainActor private func save(_ r:LearningItem){perform{let _:LearningSaved=try await liveRequest(root+"/save",["id":r.id,"kind":r.kind,"title":r.title,"subject":r.subject,"notes":r.notes,"link":r.link,"dueDate":r.dueDate,"status":r.status],token:token);draft=nil;await load()}}
}

private func notificationSessionKey(_ token:String)->String{SHA256.hash(data:Data(token.utf8)).map{String(format:"%02x",$0)}.joined()}
private struct NotificationInbox:Decodable {
    struct Item:Decodable,Identifiable {let id:String;let kind:String;let created:Int64;let read:Bool;let title:String?;let logoKey:String?}
    struct Providers:Decodable {let ios:Bool}
    let items:[Item];let unread:Int;let devices:Int;let providers:Providers;let institutionBranding:Bool?;let showInstitution:Bool?
}
private struct NotificationEntryView:View {
    let token:String;let onOpen:()->Void
    @State private var unread=0
    var body:some View{
        Section{Button(action:onOpen){Label(unread>0 ? "Notifications ("+String(unread)+")":"Notifications & permissions",systemImage:"bell")}}
        .task(id:token){while !Task.isCancelled{if let data:NotificationInbox=try? await liveRequest("/v1/auth/notifications",token:token){unread=data.unread};do{try await Task.sleep(nanoseconds:30_000_000_000)}catch{return}}}
    }
}
private struct LiveNotificationsView:View {
    let token:String;let onBack:()->Void;let isCurrentSession:()->Bool
    @Environment(\.scenePhase) private var scenePhase
    @ObservedObject private var push=SchooldayPushState.shared
    @State private var permission:NotificationPermissionAccess = .checking
    @State private var cameraPermission = ChatCameraAccess.unavailable
    @State private var data:NotificationInbox?
    @State private var notice=""
    @State private var busy=false
    private let root="/v1/auth/notifications"
    var body:some View{
        Form{
            Section{Button("‹ Back",action:onBack);Text("Notifications").font(.title2.bold());Text("Group alerts show institution names by default on new registrations. Alerts never include sender names or message content.").font(.caption)}
            if !notice.isEmpty{Section{Text(notice)}}
            if !push.failure.isEmpty{Section{Text(push.failure).foregroundStyle(.red)}}
            Section("Device permissions"){
                Text(permission.label)
                if permission == .canAsk {
                    Button("Allow notifications"){perform{
                        guard await refreshPermission() == .canAsk, isCurrentSession() else{return}
                        _ = try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound,.badge])
                        guard isCurrentSession() else{return}
                        _ = await refreshPermission()
                    }}.disabled(busy)
                }
                Button("Open iOS app settings"){
                    if let url=URL(string:UIApplication.openSettingsURLString){UIApplication.shared.open(url)}
                }
                Text(cameraPermission.permissionLabel)
                Text("Photos, videos and documents: the system picker shares only selected items. No broad photo library access is requested.")
                Text("Nearby Wi-Fi: enable it in an accepted private chat with both devices on the same network. No Bluetooth or location permission is requested here.")
                Text("Microphone: native voice/video capture is not enabled in this build. Contact and location details can be entered manually.").font(.caption)
            }
            if let data {
                Section("Push notifications"){
                    Text(data.providers.ios ? (data.devices>0 ? "Registered for this session":"Not registered"):"APNs server not configured")
                    Button("Register / refresh push"){perform{
                        let access=await refreshPermission()
                        guard access.canRegister, isCurrentSession() else{return}
                        UserDefaults.standard.removeObject(forKey:"schoolday.push.disabled")
                        UserDefaults.standard.set(notificationSessionKey(token),forKey:"schoolday.push.session")
                        UIApplication.shared.registerForRemoteNotifications()
                        if !push.token.isEmpty {
                            let _:LiveOK=try await liveRequest(root+"/register",["platform":"ios","token":push.token,"institutionNamesDefault":true],token:token)
                            guard isCurrentSession() else{return}
                            let latest=await refreshPermission()
                            guard isCurrentSession() else{return}
                            if !latest.canRegister || UserDefaults.standard.string(forKey:"schoolday.push.disabled")==notificationSessionKey(token) {
                                let _:LiveOK=try await liveRequest(root+"/disable",[:],token:token)
                                return
                            }
                        }
                        if isCurrentSession(){notice="Registration requested. Refresh and send a test after registration."}
                    }}.disabled(busy || !data.providers.ios || !permission.canRegister)
                    if data.institutionBranding == true && data.devices>0 {
                        DisclosureGroup("Notification privacy"){
                            Text("Institution names may reveal membership on your lock screen. Existing privacy choices are retained. iOS retains the Schoolday app icon.").font(.caption)
                            Button(data.showInstitution == true ? "Use generic alerts" : "Use institution names"){perform{let _:LiveOK=try await liveRequest(root+"/branding",["showInstitution":data.showInstitution != true],token:token)}}.disabled(busy)
                        }
                    }
                    Button("Disable push"){perform{
                        guard isCurrentSession() else{return}
                        // Persist withdrawal and stop local registration before any awaited server request.
                        UserDefaults.standard.set(notificationSessionKey(token),forKey:"schoolday.push.disabled")
                        push.reset()
                        let _:LiveOK=try await liveRequest(root+"/disable",[:],token:token)
                        if isCurrentSession(){notice="Push disabled."}
                    }}.disabled(busy)
                    Button("Send test notification"){perform{let _:LiveOK=try await liveRequest(root+"/test",[:],token:token);notice="Test queued. Check device notifications."}}.disabled(busy || data.devices==0)
                }
                Section("Inbox · "+String(data.unread)+" unread"){
                    Button("Mark all read"){perform{let _:LiveOK=try await liveRequest(root+"/read",[:],token:token)}}.disabled(busy || data.unread==0)
                    if data.items.isEmpty{Text("No notifications yet.")}
                    ForEach(data.items){n in
                        HStack(spacing:12){
                            GroupAvatar(channel:n.logoKey ?? "schoolday",title:n.title ?? "Schoolday",size:40)
                            VStack(alignment:.leading,spacing:4){
                                Text(n.kind=="group" ? ((n.title != nil && n.title != "Schoolday") ? (n.title ?? "New group message") : "New group message") : n.kind=="private" ? "New private message":"Test notification").font(.headline)
                                Text((n.read ? "Read":"Unread")+" · "+Date(timeIntervalSince1970:Double(n.created)/1000).formatted()).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            Section{Button("Refresh"){Task{await load()}}.disabled(busy)}
        }
        .task(id:scenePhase){
            if scenePhase == .active {
                cameraPermission = ChatCameraAccess(available: UIImagePickerController.isSourceTypeAvailable(.camera),
                    authorization: AVCaptureDevice.authorizationStatus(for: .video))
                _ = await refreshPermission()
            }
        }
        .task(id:token){while !Task.isCancelled{await load();do{try await Task.sleep(nanoseconds:20_000_000_000)}catch{return}}}
    }
    @MainActor private func refreshPermission() async -> NotificationPermissionAccess {
        let settings=await UNUserNotificationCenter.current().notificationSettings()
        guard !Task.isCancelled, isCurrentSession() else{return .checking}
        let access=NotificationPermissionAccess(settings.authorizationStatus)
        permission=access
        return access
    }
    @MainActor private func load() async{guard isCurrentSession() else{return};do{let next:NotificationInbox=try await liveRequest(root,token:token);if !Task.isCancelled && isCurrentSession(){data=next}}catch{if !Task.isCancelled && isCurrentSession(){notice=error.localizedDescription}}}
    @MainActor private func perform(_ action:@escaping @MainActor () async throws->Void){guard !busy, isCurrentSession() else{return};busy=true;notice="";Task{defer{busy=false};do{guard isCurrentSession() else{return};try await action();if isCurrentSession(){await load()}}catch{if isCurrentSession(){notice=error.localizedDescription}}}}
}

private struct SandboxPaymentView:Decodable {
    struct Providers:Decodable{let stripe:Bool;let google:Bool;let apple:Bool}
    struct Package:Decodable,Identifiable{let id:String;let points:Int;let amountSen:Int}
    struct Order:Decodable,Identifiable{let id:String;let credits:Int;let amountSen:Int;let provider:String;let status:String;let created:Int64}
    struct PurchaseStatus:Decodable{let authorized:Bool;let apple:String}
    let mode:String;let balance:Int;let accountId:String;let providers:Providers;let packages:[Package];let orders:[Order];let purchaseStatus:PurchaseStatus?
}
private struct SandboxSettlement:Decodable{let settled:Bool;let finished:Bool}
private struct LivePaymentSections:View {
    let token:String
    @State private var wallet:SandboxPaymentView?
    @State private var products:[Product]=[]
    @State private var sandbox=false
    @State private var busy=false
    @State private var status=""
    @State private var selected:Product?
    @State private var showBuyPoints=false
    @State private var catalogLoading=false
    @State private var catalogError=""
    private let root="/v1/auth/payments"
    private var appleBlockerTitle:String{
        switch wallet?.purchaseStatus?.apple{
        case "authorization_required":return "Purchase eligibility unavailable"
        case "checkout_disabled":return "Purchases temporarily paused"
        case "configuration_required":return "App Store setup incomplete"
        default:return "Purchases unavailable"
        }
    }
    private var appleBlocker:String{
        switch wallet?.purchaseStatus?.apple{
        case "authorization_required":return "Purchases are available across age groups through the App Store, subject to Apple purchase approvals and account restrictions. Contact Schoolday support if your account is restricted."
        case "checkout_disabled":return "Schoolday has paused new Apple purchases. You can still use your existing points."
        case "configuration_required":return "Schoolday needs to complete its Apple payment configuration before you can buy points."
        default:return "Refresh your wallet to check whether Apple purchases are available."
        }
    }
    private var myrProducts:[Product]{products.filter{$0.priceFormatStyle.currencyCode=="MYR"}}
    private func purchaseNotice(_ title:String,_ message:String,icon:String)->some View{
        HStack(alignment:.top,spacing:12){
            Image(systemName:icon).font(.title3).foregroundStyle(Color.secondary).accessibilityHidden(true)
            VStack(alignment:.leading,spacing:5){
                Text(title).font(.subheadline.bold())
                Text(message).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
            }.frame(maxWidth:.infinity,alignment:.leading)
        }.padding(.vertical,8)
    }
    var body:some View{
        Section(wallet?.mode == "production" ? "Purchased points" : wallet == nil ? "Purchase wallet" : "Sandbox purchase wallet"){
            if wallet?.mode == "production"{
                VStack(alignment:.leading,spacing:8){
                    Label("Available balance",systemImage:"wallet.bifold").font(.subheadline).foregroundStyle(.secondary)
                    HStack(alignment:.firstTextBaseline,spacing:6){
                        Text(String(wallet?.balance ?? 0)).font(.system(size:38,weight:.bold,design:.rounded)).monospacedDigit()
                        Text("points").font(.headline).foregroundStyle(.secondary)
                    }.accessibilityElement(children:.combine)
                    Text("Separate from activity points. No transfers or cash-out.").font(.footnote).foregroundStyle(.secondary)
                }.padding(.vertical,8)
            }
            else if wallet != nil{Text("Test credits only. No real payments, spending, cash-out, transfers or ranking benefits.").font(.caption)}
            if !status.isEmpty{Text(status).font(.caption)}
            if let wallet {
                if wallet.mode == "production"{
                    if !wallet.providers.apple{
                        purchaseNotice(appleBlockerTitle,appleBlocker,icon:"lock.circle")

                    }else{
                        Button{withAnimation(.easeInOut(duration:0.2)){showBuyPoints.toggle()}}label:{
                            HStack{
                                Label("Buy points",systemImage:"plus.circle.fill").font(.headline)
                                Spacer()
                                Image(systemName:showBuyPoints ? "chevron.up":"chevron.down").font(.footnote.weight(.semibold))
                            }.foregroundStyle(Color.primary).padding(.vertical,5)
                        }.buttonStyle(.plain).accessibilityValue(showBuyPoints ? "Expanded":"Collapsed")
                        if showBuyPoints{
                            if catalogLoading{ProgressView("Loading App Store products…")}
                            else if !catalogError.isEmpty{purchaseNotice("Could not load packages",catalogError,icon:"exclamationmark.circle")}
                            else if myrProducts.isEmpty{purchaseNotice("No packages available","No MYR-priced point packages are currently available from the App Store.",icon:"bag")}
                            else{
                                LazyVGrid(columns:[GridItem(.adaptive(minimum:120),spacing:10)],spacing:10){
                                    ForEach(myrProducts,id:\.id){product in
                                        let points=wallet.packages.first(where:{$0.id==product.id})?.points ?? Int(product.id.replacingOccurrences(of:"points_",with:"")) ?? 0
                                        Button{selected=product}label:{
                                            VStack(alignment:.leading,spacing:7){
                                                Image(systemName:"plus.circle").font(.title3)
                                                Text(String(points)+" points").font(.headline)
                                                Text(product.displayPrice).font(.subheadline.weight(.semibold)).monospacedDigit()
                                            }.foregroundStyle(Color.primary).frame(maxWidth:.infinity,alignment:.leading).padding(12)
                                            .background(RoundedRectangle(cornerRadius:12).strokeBorder(Color.secondary.opacity(0.35),lineWidth:1))
                                            .contentShape(Rectangle())
                                        }.buttonStyle(.plain).disabled(busy || catalogLoading)
                                        .accessibilityLabel(String(points)+" points, "+product.displayPrice)
                                    }
                                }.padding(.vertical,5)
                                Text("Secure checkout through the App Store. Parent or guardian approval may be required by Apple.").font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                    Button{Task{await recover()}}label:{Label("Recover unfinished purchases",systemImage:"arrow.uturn.backward")}.disabled(busy)
                }else if sandbox && wallet.providers.apple {
                    Text(String(wallet.balance)+" test credits").font(.title2.bold())
                    Text("Approved parent testers only. Apple sandbox purchases.").font(.caption)
                    ForEach(products,id:\.id){product in Button(product.id.replacingOccurrences(of:"points_",with:"")+" credits · "+product.displayPrice){selected=product}.disabled(busy)}
                    Button("Recover unfinished purchases"){Task{await recover()}}.disabled(busy)
                }else{
                    Text(String(wallet.balance)+" test credits").font(.title2.bold())
                    Text(wallet.providers.apple ? "This signed release cannot initiate sandbox checkout. Use a sandbox-enabled debug build." : "Apple sandbox is unavailable for this account. Verify approved tester eligibility and server configuration.").font(.caption)
                    ForEach(wallet.packages){p in Text(String(p.points)+" credits · RM "+String(format:"%.2f",Double(p.amountSen)/100)+" test")}
                }
            }
            Button{Task{await load()}}label:{Label("Refresh purchases",systemImage:"arrow.clockwise")}.disabled(busy || catalogLoading)
        }
        .task(id:token){await load();if sandbox || wallet?.mode == "production"{await recover()}}
        .alert(wallet?.mode == "production" ? "Confirm Apple purchase" : "Apple sandbox purchase",isPresented:Binding(get:{selected != nil},set:{if !$0{selected=nil}}),presenting:selected){p in Button(wallet?.mode == "production" ? "Open checkout":"Open test checkout"){selected=nil;Task{await purchase(p)}};Button("Cancel",role:.cancel){selected=nil}} message:{_ in Text(wallet?.mode == "production" ? "This purchase charges real money at the displayed App Store price." : "Use an approved sandbox account. No real or usable credits are issued.")}
        if let wallet{
            Section("Purchase history"){
                if wallet.orders.isEmpty{Text("No purchases.")}
                ForEach(wallet.orders){o in VStack(alignment:.leading){Text(String(o.credits)+(wallet.mode == "production" ? " points · " : " credits · ")+o.provider+" · "+o.status);Text(Date(timeIntervalSince1970:Double(o.created)/1000).formatted()).font(.caption)}}
            }
        }
    }
    @MainActor private func load() async{
        do{
            let value:SandboxPaymentView=try await liveRequest(root,token:token)
            wallet=value
            if value.mode == "production"{
                sandbox=false;products=[];catalogError="";status=""
                if value.providers.apple{
                    catalogLoading=true;defer{catalogLoading=false}
                    do{products=try await Product.products(for:value.packages.map(\.id)).filter{$0.type == .consumable}.sorted{(Int($0.id.replacingOccurrences(of:"points_",with:"")) ?? 0)<(Int($1.id.replacingOccurrences(of:"points_",with:"")) ?? 0)}}
                    catch{if !Task.isCancelled{catalogError="App Store products could not be loaded. Refresh purchases to retry."}}
                }
                return
            }
            #if DEBUG
            if value.mode == "sandbox",value.providers.apple,case .verified(let app)=try await AppTransaction.shared,app.environment == .sandbox{
                sandbox=true
                products=try await Product.products(for:value.packages.map(\.id)).sorted{(Int($0.id.replacingOccurrences(of:"points_",with:"")) ?? 0)<(Int($1.id.replacingOccurrences(of:"points_",with:"")) ?? 0)}
            }else{sandbox=false;products=[]}
            #else
            sandbox=false
            #endif
        }catch{if !Task.isCancelled{status="Purchase wallet unavailable or sandbox not verified. Activity points are unaffected.";sandbox=false;wallet=nil;products=[];selected=nil}}
    }
    @MainActor private func settle(_ result:VerificationResult<StoreKit.Transaction>) async throws {
        guard case .verified(let t)=result,(wallet?.mode == "production" ? t.environment == .production : t.environment == .sandbox),let owner=wallet?.accountId,t.appAccountToken?.uuidString.lowercased()==owner.lowercased(),t.revocationDate==nil else{status="Purchase not verified for this sandbox account.";return}
        let r:SandboxSettlement=try await liveRequest(root+"/apple/verify",["productId":t.productID,"transactionId":String(t.id)],token:token)
        if r.settled && r.finished{await t.finish();status=wallet?.mode == "production" ? "Purchase verified." : "Sandbox purchase verified."}
    }
    @MainActor private func purchase(_ p:Product) async{
        guard (sandbox || wallet?.mode == "production"),wallet?.providers.apple == true,!busy,let owner=wallet?.accountId,let account=UUID(uuidString:owner) else{return}
        busy=true;defer{busy=false}
        do{
            switch try await p.purchase(options:[.appAccountToken(account)]){
            case .success(let result):try await settle(result);await load()
            case .pending:status="Purchase pending (including Ask to Buy approval). Points are granted only after verification."
            case .userCancelled:status="Purchase cancelled."
            @unknown default:status="Purchase unavailable."
            }
        }catch{status="Verification unavailable. Recover unfinished purchases to retry."}
    }
    @MainActor private func recover() async{
        guard (sandbox || wallet?.mode == "production"),!busy else{return};busy=true;defer{busy=false}
        do{for await result in StoreKit.Transaction.unfinished{try await settle(result)};await load()}
        catch{status="Unable to recover purchases. Retry later."}
    }
}

// UIKit's system camera is presented only after the user taps Camera.
private struct SchooldayChatCamera:UIViewControllerRepresentable {
    let completion:(UIImage?)->Void
    func makeCoordinator()->Coordinator{Coordinator(completion)}
    func makeUIViewController(context:Context)->UIImagePickerController{
        let controller=UIImagePickerController()
        controller.sourceType = .camera
        controller.delegate=context.coordinator
        return controller
    }
    func updateUIViewController(_ uiViewController:UIImagePickerController,context:Context){}
    final class Coordinator:NSObject,UIImagePickerControllerDelegate,UINavigationControllerDelegate{
        let completion:(UIImage?)->Void
        init(_ completion:@escaping(UIImage?)->Void){self.completion=completion}
        func imagePickerControllerDidCancel(_ picker:UIImagePickerController){completion(nil)}
        func imagePickerController(_ picker:UIImagePickerController,didFinishPickingMediaWithInfo info:[UIImagePickerController.InfoKey:Any]){completion(info[.originalImage] as? UIImage)}
    }
}

private struct NRICIdentityCandidate:Identifiable {
    let year:Int;let birthDate:String;let birthState:String;let recordedSex:String
    var id:Int{year}
}
private func nricIdentityCandidates(_ raw:String)->[NRICIdentityCandidate]{
    let n=raw.trimmingCharacters(in:.whitespacesAndNewlines)
    guard n.range(of:"^(?:[0-9]{12}|[0-9]{6}-[0-9]{2}-[0-9]{4})$",options:.regularExpression) != nil else{return []}
    let d=Array(n.filter{$0 != "-"})
    guard let yy=Int(String(d[0..<2])),let month=Int(String(d[2..<4])),let day=Int(String(d[4..<6])),let last=Int(String(d[11])) else{return []}
    let code=String(d[6..<8])
    let groups:[String:String]=["Johor":"01 21 22 23 24","Kedah":"02 25 26 27","Kelantan":"03 28 29","Melaka":"04 30","Negeri Sembilan":"05 31 59","Pahang":"06 32 33","Pulau Pinang":"07 34 35","Perak":"08 36 37 38 39","Perlis":"09 40","Selangor":"10 41 42 43 44","Terengganu":"11 45 46","Sabah":"12 47 48 49","Sarawak":"13 50 51 52 53","Kuala Lumpur":"14 54 55 56 57","Labuan":"15 58","Putrajaya":"16"]
    let state=groups.first{ $0.value.split(separator:" ").contains(Substring(code)) }?.key ?? "Unknown or outside Malaysia"
    let allowed="01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99"
    guard allowed.split(separator:" ").contains(Substring(code)) else{return []}
    var cal=Calendar(identifier:.gregorian);cal.timeZone=TimeZone(identifier:"Asia/Kuala_Lumpur") ?? .current
    let now=cal.startOfDay(for:Date())
    return [1900+yy,2000+yy].compactMap{year in
        guard let date=cal.date(from:DateComponents(year:year,month:month,day:day)),cal.component(.year,from:date)==year,cal.component(.month,from:date)==month,cal.component(.day,from:date)==day,date<=now,let age=cal.dateComponents([.year],from:date,to:now).year,age<=125 else{return nil}
        return NRICIdentityCandidate(year:year,birthDate:String(format:"%02d/%02d/%04d",day,month,year),birthState:state,recordedSex:last%2==1 ? "Male":"Female")
    }
}
private struct PrivateIdentityDetails:Decodable {let age:Int;let birthState:String;let recordedSex:String;let birthDate:String?}
private struct PrivateIdentityResponse:Decodable {let profile:PrivateIdentityDetails;let registrationMatched:Bool?}
private struct PublicNameVisibility:Decodable {let publicProfileEligible:Bool?;let publicProfileEnabled:Bool?}
private struct PrivateProfileControls:View {
 let token:String
 @State private var visible=false
 @State private var eligible=false
 @State private var enabled=false
 @State private var confirm=false
 @State private var nric=""
 @State private var selectedYear:Int?
 @State private var details:PrivateIdentityDetails?
 @State private var status=""
 @State private var busy=false
 private let root="/v1/auth/awards/leaderboard"
 private var candidates:[NRICIdentityCandidate]{nricIdentityCandidates(nric)}
 private var candidate:NRICIdentityCandidate?{candidates.count==1 ? candidates.first:candidates.first{$0.year==selectedYear}}
 var body:some View{
  Group{
   Text("Public profile").font(.headline)
   if eligible {
    Toggle("Show full name in rankings",isOn:Binding(get:{enabled},set:{value in if value{confirm=true}else{Task{await update(false)}}})).disabled(busy)
   }else{Text("Public names require independently verified adult eligibility.").font(.caption)}
   Button(visible ? "Hide private identity details":"Private identity details"){visible.toggle();nric="";selectedYear=nil;details=nil;status=""}
   if visible{
    Text("Enter your registration NRIC. Review the details before verifying. Only you can view them.").font(.caption)
    SecureField("Registration NRIC",text:$nric).keyboardType(.numberPad).disabled(busy)
        .onChange(of:nric){_,value in if !busy && !value.isEmpty{selectedYear=nil;details=nil;status=""}}
    if candidates.count>1{
        Picker("Confirm birth date",selection:$selectedYear){
            Text("Select your birth date").tag(nil as Int?)
            ForEach(candidates){item in Text(item.birthDate).tag(Optional(item.year))}
        }.disabled(busy)
    }
    if let item=candidate{
        LabeledContent("Birth date",value:item.birthDate)
        LabeledContent("Birth state",value:item.birthState)
        LabeledContent("Recorded sex",value:item.recordedSex)
    }else if nric.filter({$0 != "-"}).count>=12 && candidates.isEmpty{
        Text("Invalid NRIC birth date or birthplace code.").font(.caption).foregroundStyle(.secondary)
    }
    Button{Task{await preview()}}label:{
        if busy{ProgressView()}else{Label("Verify",systemImage:"checkmark.shield")}
    }.disabled(busy || candidate==nil)
    if let details{
        Label("NRIC matches your registration",systemImage:"checkmark.circle").foregroundStyle(.secondary)
        if let date=details.birthDate{LabeledContent("Birth date",value:date)}
        LabeledContent("Birth state",value:details.birthState)
        LabeledContent("Recorded sex",value:details.recordedSex)
        LabeledContent("Age",value:String(details.age))
    }
   }
   if !status.isEmpty{Text(status).font(.caption)}
  }.task(id:token){do{let result:PublicNameVisibility=try await liveRequest(root,token:token);eligible=result.publicProfileEligible==true;enabled=result.publicProfileEnabled==true}catch{}}
  .alert("Public profile",isPresented:$confirm){Button("Allow"){Task{await update(true)}};Button("Cancel",role:.cancel){}}message:{Text("Show your full name, ranking and selected primary institution to signed-in Schoolday members?")}
 }
 @MainActor private func update(_ value:Bool) async{
  busy=true;defer{busy=false}
  do{let _:PublicNameVisibility=try await liveRequest(root+"/visibility",["enabled":value,"confirmPublicName":value],token:token);enabled=value;status="Profile visibility updated."}catch{status="Unable to update profile visibility."}
 }
 @MainActor private func preview() async{
  guard !busy,let item=candidate else{return}
  busy=true;details=nil;status="";defer{nric="";selectedYear=nil;busy=false}
  do{
    let result:PrivateIdentityResponse=try await liveRequest("/v1/auth/me/identity-preview",["nric":nric,"birthYear":item.year],token:token)
    if visible && !Task.isCancelled{
        details=PrivateIdentityDetails(age:result.profile.age,birthState:result.profile.birthState,recordedSex:result.profile.recordedSex,birthDate:result.profile.birthDate ?? item.birthDate)
    }
  }catch{
    if visible && !Task.isCancelled{status="NRIC could not be matched to your registration. Check your details or contact Schoolday support."}
  }
 }
}

// AVPlayer reads a memory-backed asset. Decrypted video never needs a
// temporary file, even if the application is terminated during preview.
private final class QueuedVideoSource:NSObject,AVAssetResourceLoaderDelegate {
    let bytes:Data
    let type:String
    init(bytes:Data,type:String){self.bytes=bytes;self.type=type;super.init()}
    func resourceLoader(_ resourceLoader:AVAssetResourceLoader,shouldWaitForLoadingOfRequestedResource request:AVAssetResourceLoadingRequest)->Bool{
        if let info=request.contentInformationRequest{
            info.contentType=type=="video/quicktime" ? "com.apple.quicktime-movie":"public.mpeg-4"
            info.contentLength=Int64(bytes.count)
            info.isByteRangeAccessSupported=true
        }
        if let data=request.dataRequest{
            let offset=data.currentOffset
            guard offset>=0,offset<=Int64(bytes.count) else{request.finishLoading(with:CocoaError(.fileReadCorruptFile));return true}
            let start=Int(offset)
            let end=data.requestsAllDataToEndOfResource ? bytes.count : start+min(bytes.count-start,data.requestedLength)
            data.respond(with:bytes.subdata(in:start..<end))
        }
        request.finishLoading()
        return true
    }
}
private struct QueuedVideoPreview:View{
    let entry:LiveMediaOutbox.Entry
    let token:String
    let room:String
    @State private var source:QueuedVideoSource?
    @State private var player:AVPlayer?
    var body:some View{
        Group{if let player{VideoPlayer(player:player).frame(height:180)}else{Label("Video",systemImage:"video.fill")}}
        .task(id:entry.id){
            guard let bytes=try? LiveMediaOutbox.device.payload(entry,token,room),let url=URL(string:"schoolday-media://preview/"+entry.id) else{return}
            let loader=QueuedVideoSource(bytes:bytes,type:entry.type)
            let asset=AVURLAsset(url:url)
            asset.resourceLoader.setDelegate(loader,queue:.main)
            source=loader
            player=AVPlayer(playerItem:AVPlayerItem(asset:asset))
        }.onDisappear{player?.pause();player=nil;source=nil}
    }
}
private struct LocalOutboxVideo:View {
    let url:URL
    @State private var player:AVPlayer?
    var body:some View{
        Group{if let player{VideoPlayer(player:player).frame(height:180)}else{Label("Video",systemImage:"video.fill").frame(height:80)}}
            .task(id:url){player=AVPlayer(url:url)}
            .onDisappear{player?.pause();player=nil}
    }
}
private struct GroupPhotoPreview:View {
 @Environment(\.openURL) private var openURL
 let token:String;let path:String;var contentType:String="image/jpeg";var created:Int64?=nil
 @State private var videoURL:URL?
 @State private var image:UIImage?
 @State private var busy=false
 @State private var status=""
 @State private var retry=0
 @State private var expanded=false
 var body:some View{
  VStack(alignment:.leading,spacing:4){
   if let videoURL{LocalOutboxVideo(url:videoURL)}
   else if let image{
    Button{expanded=true}label:{
     Image(uiImage:image).resizable().scaledToFit().frame(maxWidth:280,maxHeight:340)
      .overlay(alignment:.bottomTrailing){
       if let created{Text(Date(timeIntervalSince1970:Double(created)/1000),style:.time).font(.caption2).foregroundStyle(.white).padding(.horizontal,6).padding(.vertical,4).background(Color.black.opacity(0.6),in:Capsule()).padding(6)}
      }
      .clipShape(RoundedRectangle(cornerRadius:12))
    }.buttonStyle(.plain).accessibilityLabel("Open photo full screen")
     .sheet(isPresented:$expanded){
      ZStack(alignment:.topTrailing){
       Color.black.ignoresSafeArea()
       Image(uiImage:image).resizable().scaledToFit().frame(maxWidth:.infinity,maxHeight:.infinity)
       Button{expanded=false}label:{Image(systemName:"xmark.circle.fill").font(.title).foregroundStyle(.white).padding()}.accessibilityLabel("Close photo")
      }
     }
   }
   else if contentType=="video/mp4" || contentType=="application/pdf"{Button(busy ? "Loading media…" : contentType=="application/pdf" ? "Open document":"Play video"){Task{await load()}}.disabled(busy)}
   else{
    VStack(spacing:8){
     if status.isEmpty{ProgressView().accessibilityLabel("Loading photo")}
     else{Image(systemName:"photo").font(.title2);Button("Retry photo"){retry+=1}.disabled(busy)}
     if let created{Text(Date(timeIntervalSince1970:Double(created)/1000),style:.time).font(.caption2)}
    }.foregroundStyle(.secondary).frame(width:200,height:140).background(Color(uiColor:.secondarySystemBackground),in:RoundedRectangle(cornerRadius:12))
   }
   if !status.isEmpty{Text(status).font(.caption)}
  }.task(id:retry){if contentType.hasPrefix("image/") && image==nil{await load()}}
   .onDisappear{image=nil;videoURL=nil}
 }
 @MainActor private func load() async{
  busy=true;status="";defer{busy=false}
  do{
   let result:GroupPhotoDownload=try await liveRequest(path,token:token)
   guard result.url.scheme=="https",let host=result.url.host,host.hasSuffix(".digitaloceanspaces.com"),result.url.user==nil,result.url.password==nil else{throw LiveError(text:"Invalid photo URL.")}
   if contentType=="video/mp4"{videoURL=result.url;return}
   if contentType=="application/pdf"{openURL(result.url);return}
   let (data,response)=try await liveNetwork.data(from:result.url)
   guard let http=response as? HTTPURLResponse,http.statusCode==200,data.count<=10*1024*1024,let source=CGImageSourceCreateWithData(data as CFData,nil),let thumbnail=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:1024,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary) else{throw LiveError(text:"Unable to display photo.")}
   guard !Task.isCancelled else{return}
   image=UIImage(cgImage:thumbnail)
  }catch{if !Task.isCancelled{status="Photo unavailable. Retry."}}
 }
}

private enum SchooldayActivityKind:String,Identifiable {case poll,event,quiz;var id:String{rawValue}}
private struct SchooldayAttachmentGrid:View {
    let choose:(String)->Void
    private let items:[(String,String,Color)]=[
        ("Photos","photo.on.rectangle",.blue),("Camera","camera.fill",.gray),("Location","mappin.circle.fill",.mint),("Contact","person.crop.circle.fill",.gray),
        ("Documents","doc.fill",.cyan),("Poll","chart.bar.xaxis",.orange),("Event","calendar",.red),("Quiz","questionmark.circle.fill",.purple),("Videos","video.fill",.blue)]
    var body:some View{
        VStack(spacing:10){
            Capsule().fill(Color.secondary.opacity(0.4)).frame(width:44,height:4)
            LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:4),count:4),spacing:12){
                ForEach(items.indices,id:\.self){n in
                    let item=items[n]
                    Button{choose(item.0)}label:{
                        VStack(spacing:4){
                            Image(systemName:item.1).font(.system(size:24,weight:.semibold)).foregroundStyle(item.2).frame(width:56,height:44).background(Color(uiColor:.systemBackground),in:Capsule())
                            Text(item.0=="Documents" ? "Document":item.0).font(.caption).foregroundStyle(.primary)
                            Text(["Photos","Camera","Videos"].contains(item.0) ? "Points":"Free").font(.caption2).foregroundStyle(.secondary)
                        }.frame(maxWidth:.infinity)
                    }.buttonStyle(.plain)
                }
            }
        }.padding(12).background(Color(uiColor:.secondarySystemBackground),in:RoundedRectangle(cornerRadius:24))
    }
}
private struct RoomPollVoter:Decodable,Identifiable{let id:String;let name:String}
private struct LiveRoomPoll:Decodable,Identifiable{
    let id:String;let question:String;let options:[String];let multiple:Bool;let ends:Int64?;let counts:[Int];let selected:[Int];let closed:Bool
    let kind:String?;let anonymous:Bool?;let totalVotes:Int?;let voters:[[RoomPollVoter]]?;let correctChoice:Int?;let explanation:String?
    var isQuiz:Bool{kind=="quiz"}
}
private struct LiveRoomPollList:Decodable{let polls:[LiveRoomPoll]}
private struct LiveRoomPollCard:View{
    let poll:LiveRoomPoll;let canVote:Bool;let token:String;let path:String;let onVote:([Int]) async throws->Void
    @State private var busy=false
    @State private var error=""
    var body:some View{
        VStack(alignment:.leading,spacing:6){
            Text(poll.isQuiz ? "Quiz · One answer" : poll.anonymous == false ? "Poll · Voters visible" : "Poll · Anonymous").font(.caption).foregroundStyle(.secondary)
            if !poll.isQuiz && poll.anonymous == false{Text("Your name and avatar are visible when you vote.").font(.caption2).foregroundStyle(.secondary)}
            Text(poll.question).font(.headline).foregroundStyle(.black)
            ForEach(poll.options.indices,id:\.self){i in
                Button{
                    var choices=Set(poll.selected)
                    if poll.isQuiz{choices=[i]}else if choices.contains(i){choices.remove(i)}else if poll.multiple{choices.insert(i)}else{choices=[i]}
                    busy=true;error=""
                    Task{defer{busy=false};do{try await onVote(choices.sorted())}catch{self.error="Vote not confirmed. Please retry."}}
                }label:{
                    HStack{
                        Image(systemName:poll.selected.contains(i) ? "checkmark.circle.fill":"circle");Text(poll.options[i]);Spacer()
                        if poll.isQuiz{if poll.correctChoice==i{Text("Correct").font(.caption).foregroundStyle(.green)}}
                        else{Text(String(poll.counts.indices.contains(i) ? poll.counts[i]:0))}
                    }
                }.buttonStyle(.borderless).disabled(busy || poll.closed || !canVote || (poll.isQuiz && !poll.selected.isEmpty))
                if !poll.isQuiz && poll.anonymous == false,let rows=poll.voters,rows.indices.contains(i){
                    HStack(spacing:3){ForEach(rows[i]){voter in RoomVoterAvatar(voter:voter,path:path+"/avatar/"+voter.id,token:token)}
                        let extra=(poll.counts.indices.contains(i) ? poll.counts[i]:0)-rows[i].count
                        if extra>0{Text("+"+String(extra)).font(.caption2)}
                    }
                }
            }
            Text(String(poll.totalVotes ?? 0)+(poll.isQuiz ? " participants":" total voters")).font(.caption)
            if poll.isQuiz,let answer=poll.selected.first,let correct=poll.correctChoice{
                Text(answer==correct ? "Correct!":"Incorrect.").font(.subheadline.bold())
                if let explanation=poll.explanation,!explanation.isEmpty{Text(explanation).font(.caption)}
            }
            if poll.closed{Text(poll.isQuiz ? "Quiz closed":"Poll closed").font(.caption)}
            if !error.isEmpty{Text(error).font(.caption).foregroundStyle(.red)}
        }
    }
}
private struct SchooldayActivityCreator:View{
    let kind:SchooldayActivityKind
    let onPoll:(String,[String],Bool,Int64?,String,Bool) async throws->Void
    let onDraft:(String)->Void
    @State private var pollID=UUID().uuidString.lowercased()
    @State private var sending=false
    @State private var sendError=""
    @Environment(\.dismiss) private var dismiss
    @State private var title=""
    @State private var options=["",""]
    @State private var multiple=true
    @State private var addOptions=false
    @State private var hideNames=false
    @State private var includeEnd=false
    @State private var start=Date().addingTimeInterval(3600)
    @State private var end=Date().addingTimeInterval(7200)
    @State private var description=""
    @State private var location=""
    @State private var reminder="1 day before"
    private let reminders=["None","At event time","15 minutes before","1 hour before","1 day before"]
    private var clean:[String]{options.map{$0.trimmingCharacters(in:.whitespacesAndNewlines)}.filter{!$0.isEmpty}}
    private var valid:Bool{
        guard !title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{return false}
        if kind == .poll{return clean.count>=2 && Set(clean.map{$0.lowercased()}).count==clean.count && (!includeEnd || end>Date())}
        return start>Date() && (!includeEnd || end>start)
    }
    private func stamp(_ date:Date)->String{date.formatted(date:.abbreviated,time:.shortened)+" ("+TimeZone.current.identifier+")"}
    private func addDraft(){
        guard valid else{return}
        if kind == .poll{
            guard !sending else{return};sending=true;sendError=""
            Task{defer{sending=false};do{try await onPoll(title.trimmingCharacters(in:.whitespacesAndNewlines),clean,multiple,includeEnd ? Int64(end.timeIntervalSince1970*1000):nil,pollID,hideNames);dismiss()}catch{sendError="Poll not confirmed. Retry or refresh the chat."}}
            return
        }
        let text=["Event: "+title.trimmingCharacters(in:.whitespacesAndNewlines),description.trimmingCharacters(in:.whitespacesAndNewlines),"Starts: "+stamp(start),includeEnd ? "Ends: "+stamp(end):"",location.isEmpty ? "":"Location: "+location,"Requested reminder (not scheduled): "+reminder].filter{!$0.isEmpty}.joined(separator:"\n")
        guard text.utf8.count<=4096 else{return}
        onDraft(text);dismiss()
    }
    var body:some View{
        NavigationStack{
            Form{
                Section{Text(kind == .poll ? "Free · Options are fixed after publishing." : "Free · Event text draft only. RSVP and reminders are not active.").font(.caption).foregroundStyle(.secondary);if !sendError.isEmpty{Text(sendError).foregroundStyle(.red)}}
                if kind == .poll{
                    Section("Question"){TextField("Ask question",text:$title,axis:.vertical).lineLimit(1...4).onChange(of:title){_,v in title=String(v.prefix(200))}}
                    Section("Options"){
                        ForEach(options.indices,id:\.self){n in
                            HStack{
                                TextField("Add",text:Binding(get:{n<options.count ? options[n]:""},set:{if n<options.count{options[n]=String($0.prefix(100))}}))
                                if options.count>2{Button{if n<options.count{options.remove(at:n)}}label:{Image(systemName:"minus.circle").foregroundStyle(.red)}.buttonStyle(.borderless)}
                            }
                        }
                        Button("Add option"){if options.count<12{options.append("")}}.disabled(options.count>=12)
                    }
                    Section{Toggle("Allow multiple answers",isOn:$multiple);Toggle("Anonymous voting",isOn:$hideNames);Text(hideNames ? "Voter names and avatars stay private.":"Voter names and avatars are visible to room members.").font(.caption)}
                    Section{Toggle("Set end time",isOn:$includeEnd);if includeEnd{DatePicker("Ends",selection:$end,in:Date()...,displayedComponents:[.date,.hourAndMinute])}}
                }else{
                    Section{ZStack{RoundedRectangle(cornerRadius:18).fill(Color.green.opacity(0.12));Image(systemName:"calendar.badge.checkmark").font(.system(size:64)).foregroundStyle(.green)}.frame(height:120).accessibilityHidden(true)}
                    Section{TextField("Event name",text:$title).font(.title3.bold()).onChange(of:title){_,v in title=String(v.prefix(160))};TextField("Add description (optional)",text:$description,axis:.vertical).lineLimit(2...5).onChange(of:description){_,v in description=String(v.prefix(800))}}
                    Section{DatePicker("Starts",selection:$start,in:Date()...,displayedComponents:[.date,.hourAndMinute]);Toggle("Include end time",isOn:$includeEnd);if includeEnd{DatePicker("Ends",selection:$end,in:start...,displayedComponents:[.date,.hourAndMinute])}}
                    Section{TextField("Add location (optional)",text:$location).onChange(of:location){_,v in location=String(v.prefix(200))};Toggle("Schoolday call link",isOn:.constant(false)).disabled(true);Text("Calls are not available yet.").font(.caption)}
                    Section{Picker("Reminder",selection:$reminder){ForEach(reminders,id:\.self){Text($0)}}}footer:{Text("Preference only; no reminder scheduled.")}
                    Section{HStack{Text("Host");Spacer();Text("You").foregroundStyle(.secondary)}}
                }
            }.navigationTitle(kind == .poll ? "Create poll":"Create event").navigationBarTitleDisplayMode(.inline)
            .toolbar{ToolbarItem(placement:.cancellationAction){Button{dismiss()}label:{Image(systemName:"xmark")}.accessibilityLabel("Close")};ToolbarItem(placement:.confirmationAction){Button(kind == .poll ? "Publish poll":"Add draft",action:addDraft).disabled(!valid || sending)}}
        }.tint(.green)
    }
}

private struct SubjectPracticePack:Codable {
    struct Level:Codable,Identifiable {let id:Int;let label:String;let typicalAge:Int}
    struct Question:Codable,Identifiable {let id:String;let subject:String;let prompt:String;let options:[StartupQuizOption];let correctAnswer:String;let explanation:String;let minLevel:Int;let maxLevel:Int}
    let levels:[Level];let questions:[Question]
}
private struct AssessmentDashboard:View {
    let token:String;let onBack:()->Void
    @State private var pack:SubjectPracticePack?
    @State private var level=1
    @State private var subject:String?
    @State private var general=false
    @State private var balance:Int?
    @State private var progress:LearningProgress?
    @State private var confirmLegacy=false
    @State private var archiveMessage=""
    @State private var scores:[String:Int]=[:]
    private func key(_ name:String)->String{String(level)+":"+name}
    private func percent(_ score:Int?)->String{score.map{String($0)+"%"} ?? "Not attempted"}
    var body:some View {
        Group{
            if general{
                VStack(spacing:0){HStack{Button("‹ Assessments"){general=false};Spacer();Text("General knowledge").font(.headline);Spacer()}.padding();StartupQuizSheet(token:token,showing:$general,balance:$balance)}
            }else if let subject,let pack{
                let questions=pack.questions.filter{$0.minLevel<=level && $0.maxLevel>=level && $0.subject==subject}
                SubjectAssessmentPage(title:subject,questions:questions,onBack:{self.subject=nil},onComplete:{score in
                    do{scores=try LiveRoomCache.saveScore(score,label:key(subject),token:token)}
                    catch{archiveMessage="Result not saved. Unlock this device and try again."}
                }).id(key(subject))
            }else{
                Form{
                    Section{Button("‹ Learn",action:onBack);Text("Assessments").font(.title2.bold())}
                    Section{
                        Button("Remove unassigned legacy results",role:.destructive){confirmLegacy=true}
                            .alert("Remove unassigned legacy results?",isPresented:$confirmLegacy){
                                Button("Cancel",role:.cancel){}
                                Button("Delete permanently",role:.destructive){
                                    do{try LiveRoomCache.removeUnassignedScores();archiveMessage="Unassigned results removed."}
                                    catch{archiveMessage="Could not remove all unassigned results. Try again."}
                                }
                            }message:{Text("Permanently delete all unassigned legacy assessment results on this device? This cannot be undone. Account results will be kept.")}
                        if !archiveMessage.isEmpty{Text(archiveMessage)}
                    }
                    OfflinePractice(token:"user:"+token).id(token)
                    Section{
                        Button{general=true}label:{HStack{Text("General knowledge quiz");Spacer();Text(progress.flatMap{$0.attempts>0 ? Int((100*Double($0.correct)/Double($0.attempts)).rounded()):nil}.map{String($0)+"%"} ?? "—").foregroundStyle(.secondary);Image(systemName:"chevron.right").font(.caption)}}
                    }
                    StudyFocusSection()
                    Section("School subject assessments"){
                        if let pack{
                            Picker("Year / Form",selection:$level){ForEach(pack.levels){l in Text(l.label+" (age "+String(l.typicalAge)+")").tag(l.id)}}
                            let subjects=Array(Set(pack.questions.filter{$0.minLevel<=level && $0.maxLevel>=level}.map{$0.subject})).sorted()
                            ForEach(subjects,id:\.self){name in Button{subject=name}label:{HStack{Text(name);Spacer();Text(percent(scores[key(name)])).foregroundStyle(.secondary);Image(systemName:"chevron.right").font(.caption)}}}
                        }else{Text("Assessments will appear after the first sync.").foregroundStyle(.secondary)}
                    }
                }
            }
        }.task(id:token){do{try LiveRoomCache.protectOldScores()}catch{archiveMessage="Could not secure some old results. Retry when device storage is available."};scores=LiveRoomCache.load([String:Int].self,token:token,key:"assessment-scores",maxAge:.infinity) ?? [:];pack=LiveRoomCache.load(SubjectPracticePack.self,token:token,key:"assessment-pack",maxAge:.infinity);progress=LiveRoomCache.load(LearningProgress.self,token:token,key:"assessment-progress");while !Task.isCancelled{if subject==nil{await reload()};do{try await Task.sleep(nanoseconds:30_000_000_000)}catch{return}}}
        .onChange(of:general){_,open in if !open{Task{await reload()}}}
    }
    @MainActor private func reload() async{
        if let fresh:SubjectPracticePack=try? await liveRequest("/v1/quiz/subject-practice"){pack=fresh;try? LiveRoomCache.save(fresh,token:token,key:"assessment-pack")}
        if let fresh:LearningProgress=try? await liveRequest("/v1/auth/learn/progress",token:token){progress=fresh;try? LiveRoomCache.save(fresh,token:token,key:"assessment-progress")}
    }
}
private struct SubjectAssessmentPage:View {
    let title:String;let questions:[SubjectPracticePack.Question];let onBack:()->Void;let onComplete:(Int)->Void
    @State private var index=0
    @State private var correct=0
    @State private var answer=""
    @State private var result:Int?
    @State private var activityOwner=UUID()
    @State private var deadline:Date?
    var body:some View{
        Form{
            Section{Button("‹ Assessments",action:onBack);Text(title).font(.title2.bold())}
            if let result{Section("Assessment result"){Text(String(result)+"%").font(.largeTitle.bold());Text(String(correct)+" / "+String(questions.count)+" correct");Button("Try again"){index=0;correct=0;answer="";deadline=nil;self.result=nil};Button("Done",action:onBack)}}
            else if questions.indices.contains(index){
                let q=questions[index]
                Section{
                    if let deadline {
                        Text(timerInterval: Date()...max(Date(),deadline), countsDown:true).monospacedDigit()
                        Button("Remove practice timer"){self.deadline=nil}
                    }else{
                        Button("Start 15-minute practice timer"){deadline=Date().addingTimeInterval(900)}
                    }
                    ProgressView(value:Double(index),total:Double(max(1,questions.count)))
                    Text(String(index+1)+"/"+String(questions.count)).font(.caption)
                    Text(q.prompt).font(.headline)
                    ForEach(q.options){o in Button(o.text){guard answer.isEmpty else{return};answer=o.id;if o.id==q.correctAnswer{correct+=1}}.disabled(!answer.isEmpty)}
                    if !answer.isEmpty{Text((answer==q.correctAnswer ? "Correct! ":"Not quite. ")+q.explanation);Button(index+1==questions.count ? "Finish assessment":"Next question"){if index+1==questions.count{let score=Int((100*Double(correct)/Double(questions.count)).rounded());result=score;onComplete(score)}else{index+=1;answer=""}}}
                }
            }else{Text("No questions available.")}
        }
        .onAppear { updateActivity() }
        .onChange(of: index) { _, _ in updateActivity() }
        .onChange(of: answer) { _, _ in updateActivity() }
        .onChange(of: result) { _, _ in updateActivity() }
        .onChange(of: deadline) { _, _ in updateActivity() }
        .onDisappear { SchooldayLiveActivities.shared.finish(.assessment, owner: activityOwner) }
    }
    @MainActor private func updateActivity() {
        let activities=SchooldayLiveActivities.shared
        if result != nil || questions.isEmpty {
            activities.finish(.assessment, owner: activityOwner)
        }else{
            activities.show(.assessment, owner: activityOwner, state:.init(completed:index+(answer.isEmpty ? 0:1),total:questions.count,deadline:deadline,status:"Practising"))
        }
    }
}

func subgroupLifetime(remaining:Int64,elapsed:Int64) throws -> UInt64 {
    guard elapsed >= 0, remaining > elapsed else { throw URLError(.userAuthenticationRequired) }
    return UInt64(min(75000,remaining-elapsed))
}

private struct LiveSubgroupsView:View{
    @Environment(\.scenePhase) private var phase
    @State private var connected=false
    @State private var monitor:NWPathMonitor?
    @State private var expiry:Task<Void,Never>?

    struct Item:Decodable,Identifiable{let id:String;let name:String;let kind:String;let joined:Bool;let `private`:Bool?;let session:String?;let closed:Bool?;let manage:Bool?;let invited:Bool?;let memberCount:Int?}
    struct Activity:Decodable,Identifiable{let name:String;let category:String;var id:String{name}}
    struct Change:Decodable{let revision:String;let group:Item}
    struct Manifest:Decodable{
        let schema:Int;let sessionRemainingMs:Int64;let order:[String];let upserts:[Change];let tombstones:[String]
        let canCreate:Bool;let canCreatePrivate:Bool?;let availableActivities:[Activity]?
    }
    @State private var catalogue:[String:Item]=[:]
    @State private var generation=0
    struct Result:Decodable{let groups:[Item];let canCreate:Bool;let canCreatePrivate:Bool?;let availableActivities:[Activity]?}
    let roomID:String;let token:String;let onBack:()->Void;let onAccessLost:()->Void
    @State private var search:String
    init(roomID:String,token:String,initialSearch:String="",
         onBack:@escaping ()->Void,onAccessLost:@escaping ()->Void={}){
        self.roomID=roomID
        self.token=token
        self.onBack=onBack
        self.onAccessLost=onAccessLost
        _search=State(initialValue:initialSearch)
    }
    @State private var result:Result?
    @State private var name=""
    @State private var kind="class"
    @State private var privateGroup=false
    @State private var academicSession=""
    @State private var activitySearch=""
    @State private var activityCategory="Sports & games"
    @State private var selectedActivity=""
    @State private var memberEmail=""
    @State private var selectedGroup:Item?
    @State private var confirmAction=""
    @State private var busy=false
    @State private var status=""
    private var path:String{"/v1/rooms/"+roomID+"/subgroups"}
    private var ranked:[Item]{
        (result?.groups ?? []).sorted{a,b in
            if (a.memberCount ?? 0) != (b.memberCount ?? 0){return (a.memberCount ?? 0) > (b.memberCount ?? 0)}
            if a.name != b.name{return a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending}
            return a.id < b.id
        }
    }
    private var matching:[Item]{let q=search.trimmingCharacters(in:.whitespacesAndNewlines);return q.isEmpty ? ranked.filter{canDiscoverGroup(joined:$0.joined, closed:$0.closed == true, restricted:$0.private == true, invited:$0.invited == true)} : ranked.filter{subgroupMatch($0.name,$0.kind,$0.session ?? "",q)}}
    @ViewBuilder private func groupRow(_ g:Item,rank:Int?=nil)->some View{
        VStack(alignment:.leading){
            HStack{
                if let rank{Text(String(rank)).font(.caption.bold()).frame(width:28,height:28).background(Color.secondary.opacity(0.12)).clipShape(Circle())}
                VStack(alignment:.leading){Text(g.name).font(.headline);Text((g.joined ? (g.memberCount.map{String($0)+" members · "} ?? "") : "")+g.kind+(g.session.map{$0.isEmpty ? "" : " · "+$0} ?? "")+(g.private==true ? " · Private":"")).font(.caption).foregroundStyle(.secondary)}
                Spacer()
                if g.closed==true{Text("Closed").font(.caption)}else if g.joined{Text("Joined").font(.caption).foregroundStyle(.secondary)}else{Button(g.invited==true ? "Accept invite":"Join"){act(subgroupJoin(g.id))}.disabled(busy).buttonStyle(.borderless)}
            }
            if g.manage==true && g.closed != true{Button("Manage session"){selectedGroup=g;memberEmail=""}.buttonStyle(.borderless)}
        }
    }
    var body:some View{
        VStack(spacing:0){
            HStack{Button{if selectedGroup != nil{selectedGroup=nil}else{onBack()}}label:{Image(systemName:"chevron.left").font(.title3).frame(width:44,height:44)}.accessibilityLabel("Back");Text(selectedGroup == nil ? "Groups":"Manage session").font(.headline);Spacer()}.padding(.horizontal,8).background(Color(uiColor:.systemBackground))
            Form{
                if let g=selectedGroup{
                    Section{Text(g.name).font(.headline)
                        if g.private==true{
                            TextField("Institution member email",text:$memberEmail).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                            Button("Invite"){act(["action":"invite","id":g.id,"email":memberEmail]);selectedGroup=nil}.disabled(busy||memberEmail.isEmpty)
                            Button("Remove access",role:.destructive){confirmAction="remove"}.disabled(busy||memberEmail.isEmpty)
                        }
                        Button("Close academic session",role:.destructive){confirmAction="close"}.disabled(busy)
                        Text("Closing makes the room read-only. New sessions do not inherit history or members.").font(.caption)
                    }
                }else{
                    Section{Text("Institution community groups and invitation-only groups. Membership does not verify enrollment.").font(.caption)}
                    Section{TextField("Search groups",text:$search)}
                    Section{ForEach(Array(ranked.filter{$0.joined}.prefix(5).enumerated()),id:\.element.id){entry in groupRow(entry.element,rank:entry.offset+1)}
                        if result == nil && status.isEmpty{ProgressView()}
                        if result?.groups.isEmpty == true{Text("No groups yet.")}
                    }header:{Text("Top groups")}footer:{Text("Your top 5 groups by members.")}
                    if result != nil{Section(search.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? "Groups to join" : "Search results"){ForEach(matching){g in groupRow(g)};if matching.isEmpty{Text("No matching groups.")}}}
                    if result?.canCreate == true{
                    Section("Add school activity"){
                        Picker("Category",selection:$activityCategory){ForEach(["Sports & games","Uniformed units","Clubs & societies"],id:\.self){Text($0)}}
                        .onChange(of:activityCategory){_,_ in selectedActivity=""}
                        TextField("Search activities",text:$activitySearch).onChange(of:activitySearch){_,_ in selectedActivity=""}
                        let options=(result?.availableActivities ?? []).filter{$0.category==activityCategory && (activitySearch.isEmpty || $0.name.localizedCaseInsensitiveContains(activitySearch))}
                        Picker("Activity",selection:$selectedActivity){Text("Select activity").tag("");ForEach(options){Text($0.name).tag($0.name)}}
                        Button("Add activity"){act(["action":"create","activity":selectedActivity])}.disabled(busy || selectedActivity.isEmpty || !options.contains{$0.name==selectedActivity})
                    }
                    Section("Create group"){
                        TextField("Name",text:$name).onChange(of:name){_,v in name=String(v.prefix(100))}
                        Picker("Category",selection:$kind){ForEach(["class","course","club","research","support","standard","form","subject","faculty","department","programme","teacher","parent","alumni"],id:\.self){Text($0)}}
                        TextField("Academic session (optional)",text:$academicSession).onChange(of:academicSession){_,v in academicSession=String(v.prefix(40))}
                        if result?.canCreatePrivate==true{Toggle("Private · invite only",isOn:$privateGroup)}
                        Button("Create group"){act(["action":"create","name":name,"kind":kind,"session":academicSession,"private":privateGroup])}.disabled(busy || name.trimmingCharacters(in:.whitespacesAndNewlines).count<2)
                    }}
                }
                if !status.isEmpty{Text(status)}
            }.refreshable{await load()}
        }
        .onAppear{
            let watcher=NWPathMonitor()
            monitor=watcher
            watcher.pathUpdateHandler={ [weak watcher] path in
                let available=path.status == .satisfied
                Task { @MainActor in
                    guard let watcher, monitor === watcher else{return}
                    connected=available
                    if !available{clearGroups()}
                }
            }
            watcher.start(queue:.main)
        }
        .onDisappear{monitor?.cancel();monitor=nil;connected=false;clearGroups()}
        .onChange(of:phase){_,value in if value != .active{clearGroups()}}
        .task(id:connected && phase == .active){
            guard connected,phase == .active else{return}
            await load()
            while !Task.isCancelled{
                do{try await Task.sleep(nanoseconds:60_000_000_000)}catch{return}
                if !busy{await load(background:true)}
            }
        }.confirmationDialog(confirmAction=="close" ? "Close this session permanently?" : "Remove this member’s access?",isPresented:Binding(get:{!confirmAction.isEmpty},set:{if !$0{confirmAction=""}})){
            Button("Confirm",role:.destructive){if let g=selectedGroup{let action=confirmAction;confirmAction="";var payload:[String:Any]=["action":action,"id":g.id];if action=="remove"{payload["email"]=memberEmail};act(payload);selectedGroup=nil}}
            Button("Cancel",role:.cancel){confirmAction=""}
        }
    }
    @MainActor private func clearGroups(){
        generation += 1
        expiry?.cancel();expiry=nil
        catalogue.removeAll();result=nil;selectedGroup=nil;confirmAction="";privateGroup=false
    }
    @MainActor private func load(background:Bool=false) async{
        guard connected,phase == .active else{clearGroups();return}
        let start=ProcessInfo.processInfo.systemUptime
        generation += 1
        let current=generation
        if !background{result=nil;selectedGroup=nil;confirmAction=""}
        do{
            let delta:Manifest=try await liveRequest(path,["action":"sync","known":Array(catalogue.keys)],token:token)
            guard current==generation else{return}
            guard delta.schema==1,delta.order.count<=200 else{throw URLError(.cannotParseResponse)}
            let next = try reconcileSubgroups(known:catalogue, order:delta.order,
                removed:delta.tombstones, changes:delta.upserts.map { ($0.revision,$0.group) })
            let groups = delta.order.compactMap { next[$0] }
            guard connected,phase == .active,!Task.isCancelled else{clearGroups();return}
            let ttl=try subgroupLifetime(remaining:delta.sessionRemainingMs,
                elapsed:Int64(ceil((ProcessInfo.processInfo.systemUptime-start)*1000)))
            expiry?.cancel()
            expiry=Task { @MainActor in
                do{try await Task.sleep(nanoseconds:ttl*1_000_000)}catch{return}
                guard !Task.isCancelled else{return}
                clearGroups();status="Groups unavailable."
            }
            if let selected=selectedGroup{
                selectedGroup=groups.first{$0.id==selected.id && $0.manage==true && $0.closed != true}
                confirmAction=""
            }
            if status=="Groups unavailable."{status=""}
            catalogue=next
            if delta.canCreatePrivate != true{privateGroup=false}
            result=Result(groups:groups,canCreate:delta.canCreate,canCreatePrivate:delta.canCreatePrivate,availableActivities:delta.availableActivities)
        }catch{if current==generation{clearGroups();status="Groups unavailable.";if let e=error as? LiveError,[401,403,404].contains(e.status ?? 0){onAccessLost()}}}
    }
    @MainActor private func act(_ payload:[String:Any]){guard !busy else{return};busy=true;Task{defer{busy=false};do{struct Saved:Decodable{let roomId:String};let _:Saved=try await liveRequest(path,payload,token:token);name="";selectedActivity="";status="Saved. Refresh Connect to open the group.";await load()}catch{clearGroups();status=error.localizedDescription}}}
}

private struct ProfileAvatarView:View{
    struct Avatar:Decodable{let state:String;let uploadEnabled:Bool;let image:String?}
    let token:String
    @State private var value:Avatar?
    @State private var item:PhotosPickerItem?
    @State private var busy=false
    @State private var status=""
    @State private var uploadObserver:MediaUploadObserver?
    @State private var uploadProgress:MediaUploadProgress?
    @State private var uploadOwner:UUID?
    private let path="/v1/auth/me/avatar"
    var body:some View{
        VStack(alignment:.center,spacing:6){
            PhotosPicker(selection:$item,matching:.images){
                if let encoded=value?.image,let data=Data(base64Encoded:encoded),data.count<=262144,let photo=UIImage(data:data){Image(uiImage:photo).resizable().scaledToFill().frame(width:108,height:108).clipShape(Circle())}else{Image(systemName:"person.crop.circle.fill").font(.system(size:108))}
            }.overlay{if busy || value?.state=="pending"{TimelineView(.animation){context in ZStack{Circle().stroke(Color.accentColor.opacity(0.2),lineWidth:3);Circle().trim(from:0,to:0.28).stroke(Color.accentColor,style:StrokeStyle(lineWidth:3,lineCap:.round)).rotationEffect(.degrees(context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy:1)*360))}.frame(width:118,height:118)}.accessibilityLabel("Profile photo processing")}}.buttonStyle(.borderless).disabled(busy || value?.uploadEnabled != true).accessibilityLabel("Change profile photo")
            if let progress=uploadProgress,busy {
                ProgressView(value:progress.fraction).accessibilityLabel(progress.label)
                Text(progress.label).font(.caption2)
            }
            PhotosPicker("Change photo",selection:$item,matching:.images).font(.caption).buttonStyle(.borderless).disabled(busy || value?.uploadEnabled != true)
            if let value,value.state != "none"{Button("Remove photo",role:.destructive){Task{await remove()}}.font(.caption).buttonStyle(.borderless).disabled(busy)}
            if value?.state=="pending"{Text("Awaiting security scan.").font(.caption2)}
            if value?.state=="rejected"{Text("Photo rejected. Choose another.").font(.caption2)}
            if !status.isEmpty{Text(status).font(.caption2)}
        }.onDisappear{retireUploadProgress()}.task(id:token){await load()}.task(id:item){if let item{await change(item)}}.task(id:value?.state){while value?.state=="pending"{do{try await Task.sleep(nanoseconds:4_000_000_000)}catch{return};if Task.isCancelled{return};await load()}}
    }
    @MainActor private func load() async{do{value=try await liveRequest(path,token:token);if value?.state=="ready"{status=""}}catch{if !Task.isCancelled{status="Avatar unavailable."}}}
    @MainActor private func retireUploadProgress(){
        uploadObserver?.finish();uploadObserver=nil;uploadProgress=nil;uploadOwner=nil;busy=false;item=nil
    }
    @MainActor private func change(_ selected:PhotosPickerItem) async{
        guard !busy,value?.uploadEnabled==true else{return}
        let owner=UUID();uploadOwner=owner;busy=true
        defer{if uploadOwner==owner{retireUploadProgress()}}
        func ensureCurrent() throws{try Task.checkCancellation();guard uploadOwner==owner else{throw CancellationError()}}
        do{
            guard let data=try await selected.loadTransferable(type:Data.self),data.count<=10485760,let source=CGImageSourceCreateWithData(data as CFData,nil),let thumb=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:768,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary)else{throw LiveError(text:"Select a supported photo up to 10 MB.")}
            let side=min(thumb.width,thumb.height)
            guard let square=thumb.cropping(to:CGRect(x:CGFloat(thumb.width-side)/2,y:CGFloat(thumb.height-side)/2,width:CGFloat(side),height:CGFloat(side)))else{throw LiveError(text:"Invalid photo")}
            let format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=true
            let image=UIGraphicsImageRenderer(size:CGSize(width:384,height:384),format:format).image{ctx in UIColor.white.setFill();ctx.fill(CGRect(x:0,y:0,width:384,height:384));UIImage(cgImage:square).draw(in:CGRect(x:0,y:0,width:384,height:384))}
            guard let bytes=image.jpegData(compressionQuality:0.82),!bytes.isEmpty,bytes.count<=262144,let base=liveURL,let url=URL(string:base.absoluteString.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+"/v1/storage/upload")else{throw LiveError(text:"Unable to prepare photo.")}
            var req=URLRequest(url:url);req.httpMethod="POST";req.timeoutInterval=45;req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization");req.setValue("image/jpeg",forHTTPHeaderField:"Content-Type");req.setValue("avatar.jpg",forHTTPHeaderField:"X-Schoolday-Filename")
            try ensureCurrent()
            let observer=MediaUploadObserver(total:bytes.count){progress in
                if uploadOwner==owner{uploadProgress=progress}
            }
            uploadObserver=observer
            let (response,meta)=try await liveNetwork.upload(for:req,from:bytes,delegate:observer)
            observer.finish();try ensureCurrent();uploadObserver=nil;uploadProgress=nil
            guard let http=meta as? HTTPURLResponse,(200..<300).contains(http.statusCode)else{throw LiveError(text:"Photo upload unavailable.")}
            let uploaded=try JSONDecoder().decode(GroupPhotoUpload.self,from:response);let _:LiveOK=try await liveRequest(path,["action":"set","fileId":uploaded.id],token:token);try ensureCurrent();await load();try ensureCurrent();status=value?.state=="ready" ? "":"Photo awaiting security scan."
        }catch{if !Task.isCancelled,uploadOwner==owner{status=error.localizedDescription}}
    }
    @MainActor private func remove() async{busy=true;defer{busy=false};do{let _:LiveOK=try await liveRequest(path,["action":"remove"],token:token);await load();status="Photo removed."}catch{status="Unable to remove photo."}}
}

private struct SingleEmailPicker: UIViewControllerRepresentable {
 let selected: (String?) -> Void
 func makeCoordinator() -> Coordinator { Coordinator(selected) }
 func makeUIViewController(context: Context) -> CNContactPickerViewController {
  let picker = CNContactPickerViewController()
  picker.delegate = context.coordinator
  picker.displayedPropertyKeys = [CNContactEmailAddressesKey]
  picker.predicateForEnablingContact = NSPredicate(format: "emailAddresses.@count > 0")
  picker.predicateForSelectionOfContact = NSPredicate(value: false)
  picker.predicateForSelectionOfProperty = NSPredicate(format: "key == %@", CNContactEmailAddressesKey)
  return picker
 }
 func updateUIViewController(_ controller: CNContactPickerViewController, context: Context) {}
 final class Coordinator: NSObject, CNContactPickerDelegate {
  let selected: (String?) -> Void
  init(_ selected: @escaping (String?) -> Void) { self.selected = selected }
  func contactPickerDidCancel(_ picker: CNContactPickerViewController) { selected(nil) }
  func contactPicker(_ picker: CNContactPickerViewController, didSelect property: CNContactProperty) {
   selected(property.key == CNContactEmailAddressesKey ? property.value as? String : nil)
  }
 }
}

private struct LiveConnectView:View{
 @State private var canInvite=false
 @State private var choosingEmail=false
 struct Contact:Decodable,Identifiable{let id:String;let outgoing:Bool;let status:String;let name:String}
 struct Contacts:Decodable{let contacts:[Contact];let discoverable:Bool;let canInvite:Bool?}
 struct Meeting:Decodable,Identifiable{let id:String;let title:String;let starts:Int64;let duration:Int;let status:String;let outgoing:Bool;let name:String;let url:URL?}
 struct Meetings:Decodable{let meetings:[Meeting]}
 let mode:String;let token:String;let onBack:()->Void;let onPrivate:()->Void
 @State private var contacts:[Contact]=[];@State private var meetings:[Meeting]=[];@State private var discover=false;@State private var ready=false;@State private var busy=false;@State private var status=""
 @State private var email="";@State private var search="";@State private var contact="";@State private var title="";@State private var start=Date().addingTimeInterval(3600);@State private var duration=60;@State private var link="";@State private var meetingID=UUID().uuidString.lowercased()
 private let root="/v1/auth/me/connect/"
 var body:some View{
  Form{
   Section{Button("‹ Connect",action:onBack);Text(mode=="Friends" ? "Contacts":"Meetings").font(.title2.bold());Text(mode=="Friends" ? "Mutual consent · no address-book upload.":"Schedule with accepted contacts. Calls open in Google Meet, Zoom or Teams.").font(.caption);if !status.isEmpty{Text(status).font(.caption)}}
   if mode=="Friends"{Section{Button("Private chat",systemImage:"lock.bubble",action:onPrivate)}}
   if ready{
    if mode=="Friends"{
     if canInvite {
     Section("Add contact"){
      Text("Review one email before sending. Send request submits that email for matching and shares your display name with the eligible recipient.")
      Button("Choose one email"){choosingEmail=true}.disabled(busy)
       .sheet(isPresented:$choosingEmail){
        SingleEmailPicker { address in
         choosingEmail=false
         guard canInvite, !busy, let address else{return}
         guard address.count<=254, address.contains("@") else{status="Enter one member email manually.";return}
         email=address
        }
       }
      Toggle("Allow invitations by email",isOn:Binding(get:{discover},set:{act("preferences",["discoverable":$0])})).disabled(busy)
      TextField("Member email",text:$email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
      Button("Send request"){act("invite",["email":email],after:{email=""})}.disabled(busy || !email.contains("@"))
     }
     }
     Section("Contacts"){
      TextField("Search contacts",text:$search)
      ForEach(contacts.filter{search.isEmpty || $0.name.localizedCaseInsensitiveContains(search)}){c in VStack(alignment:.leading){Text(c.name).font(.headline);Text(c.status=="accepted" ? "Connected":c.outgoing ? "Request sent":"Incoming request").font(.caption)
       if c.status=="pending" && !c.outgoing{Button("Accept"){act("contact",["id":c.id,"action":"accept"])}.buttonStyle(.borderless).disabled(busy);Button("Decline"){act("contact",["id":c.id,"action":"decline"])}.buttonStyle(.borderless).disabled(busy)}
       Button("Remove",role:.destructive){act("contact",["id":c.id,"action":"remove"])}.buttonStyle(.borderless).disabled(busy)
       Button("Block",role:.destructive){act("contact",["id":c.id,"action":"block"])}.buttonStyle(.borderless).disabled(busy)
      }}
     }
    }else{
     Section("Schedule meeting"){
      Picker("Contact",selection:$contact){Text("Choose contact").tag("");ForEach(contacts.filter{$0.status=="accepted"}){c in Text(c.name).tag(c.id)}}
      TextField("Title",text:$title);DatePicker("Start",selection:$start,in:Date()...);Stepper("Duration: "+String(duration)+" minutes",value:$duration,in:15...180,step:15)
      TextField("Meeting link",text:$link).keyboardType(.URL).textInputAutocapitalization(.never)
      Button("Send meeting invitation"){act("schedule",["id":meetingID,"contact":contact,"title":title,"starts":Int64(start.timeIntervalSince1970*1000),"duration":duration,"url":link],after:{meetingID=UUID().uuidString.lowercased();title="";link=""})}.disabled(busy || contact.isEmpty || title.isEmpty || link.isEmpty)
     }
     Section("Meetings"){
      ForEach(meetings){m in VStack(alignment:.leading){Text(m.title).font(.headline);Text(m.name+" · "+Date(timeIntervalSince1970:Double(m.starts)/1000).formatted()+" · "+m.status).font(.caption)
       if m.status=="pending" && !m.outgoing{Button("Accept"){act("meeting",["id":m.id,"action":"accept"])}.buttonStyle(.borderless).disabled(busy);Button("Decline"){act("meeting",["id":m.id,"action":"decline"])}.buttonStyle(.borderless).disabled(busy)}
       if m.status=="accepted",let url=m.url,Date().timeIntervalSince1970*1000<Double(m.starts)+Double(m.duration)*60000{Link("Join external meeting",destination:url)}
       if m.outgoing && (m.status=="pending" || m.status=="accepted"){Button("Cancel meeting",role:.destructive){act("meeting",["id":m.id,"action":"cancel"])}.buttonStyle(.borderless).disabled(busy)}
       if !m.outgoing && m.status=="accepted"{Button("Withdraw"){act("meeting",["id":m.id,"action":"decline"])}.buttonStyle(.borderless).disabled(busy)}
      }}
     }
    }
   }
   Button("Refresh"){Task{await load()}}.disabled(busy)
  }.task(id:token+mode){while !Task.isCancelled{if !busy{await load()};do{try await Task.sleep(nanoseconds:30_000_000_000)}catch{return}}}
 }
 @MainActor private func load() async{do{let a:Contacts=try await liveRequest(root+"contacts",token:token);let m:Meetings=mode=="Calls" ? try await liveRequest(root+"meetings",token:token):Meetings(meetings:[]);contacts=a.contacts;canInvite=a.canInvite==true;if !canInvite{email="";choosingEmail=false};discover=a.discoverable;meetings=m.meetings;ready=true}catch{if !Task.isCancelled{contacts=[];meetings=[];ready=false;status=error.localizedDescription}}}
 @MainActor private func act(_ op:String,_ b:[String:Any],after:@escaping ()->Void={}){guard !busy,ready else{return};busy=true;Task{defer{busy=false};do{let _:LiveOK=try await liveRequest(root+op,b,token:token);after();status=op=="invite" ? "Request submitted for eligible discoverable members.":"Saved.";await load()}catch{status=error.localizedDescription}}}
}

private func registrationNricError(_ raw:String,_ yearText:String)->String?{
    let n=raw.trimmingCharacters(in:.whitespacesAndNewlines)
    guard n.range(of:"^(?:[0-9]{12}|[0-9]{6}-[0-9]{2}-[0-9]{4})$",options:.regularExpression) != nil else{return "Enter a valid 12-digit NRIC."}
    let digits=Array(n.filter{$0 != "-"})
    guard let yy=Int(String(digits[0..<2])),let month=Int(String(digits[2..<4])),let day=Int(String(digits[4..<6])),(1...12).contains(month),day>=1,day<=[31,29,31,30,31,30,31,31,30,31,30,31][month-1] else{return "Invalid NRIC birth date."}
    guard "01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99".split(separator:" ").contains(Substring(String(digits[6..<8]))) else{return "NRIC birthplace code is not recognized."}
    guard yearText.count==4,let year=Int(yearText) else{return "Confirm your four-digit birth year."}
    guard year>=1900,year%100==yy else{return "NRIC birth date and year do not match."}
    var cal=Calendar(identifier:.gregorian);cal.timeZone=TimeZone(identifier:"Asia/Kuala_Lumpur") ?? .current
    let now=cal.startOfDay(for:Date())
    guard let date=cal.date(from:DateComponents(year:year,month:month,day:day)),cal.component(.year,from:date)==year,cal.component(.month,from:date)==month,cal.component(.day,from:date)==day,date<=now,let age=cal.dateComponents([.year],from:date,to:now).year else{return "NRIC birth date and year do not match."}
    if age>125{return "Enter a valid birth year."}
    return nil
}

private struct RoomVoterAvatar:View{
    struct Photo:Decodable{let image:String?}
    let voter:RoomPollVoter;let path:String;let token:String;var size:CGFloat=23
    @State private var image:UIImage?
    var body:some View{
        ZStack{
            Circle().fill(Color.purple.opacity(0.15))
            if let image{Image(uiImage:image).resizable().scaledToFill()}
            else{Text(voter.name.split(whereSeparator:{$0.isWhitespace}).prefix(2).compactMap{$0.first}.map{String($0)}.joined().uppercased()).font(.caption2.bold()).foregroundStyle(.purple)}
        }.frame(width:size,height:size).clipShape(Circle()).accessibilityLabel(voter.name)
        .task(id:path+"|"+token){image=nil;if let r:Photo=try? await liveRequest(path,token:token),let encoded=r.image,encoded.count<=350000,let data=Data(base64Encoded:encoded),!Task.isCancelled{image=UIImage(data:data)}}
    }
}
private struct RoomQuizCreator:View{
    struct Question:Decodable,Identifiable{let id:String;let subject:String;let question:String;let options:[String]}
    struct Bank:Decodable{let questions:[Question]}
    let token:String;let path:String;let onPublish:([String:Any]) async throws->Void
    @Environment(\.dismiss) private var dismiss
    @State private var id=UUID().uuidString.lowercased()
    @State private var custom=false
    @State private var bank:[Question]=[]
    @State private var search=""
    @State private var picked=""
    @State private var question=""
    @State private var options=["","","",""]
    @State private var correct = -1
    @State private var explanation=""
    @State private var loading=true
    @State private var busy=false
    @State private var error=""
    private var clean:[String]{
        options.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    }
    private var valid:Bool{
        if !custom{return bank.contains { $0.id == picked }}
        let trimmedQuestion=question.trimmingCharacters(in:.whitespacesAndNewlines)
        let answers=clean
        let unique=Set(answers.map { $0.lowercased() })
        return !trimmedQuestion.isEmpty && answers.allSatisfy { !$0.isEmpty } && unique.count==4 && (0..<4).contains(correct)
    }
    private var filteredBank:[Question]{
        let query=search.trimmingCharacters(in:.whitespacesAndNewlines)
        if query.isEmpty{return bank}
        return bank.filter { item in
            let text=item.subject+" "+item.question
            return text.localizedCaseInsensitiveContains(query)
        }
    }
    var body:some View{
        NavigationStack{
            Form{
                sourceSection
                if !error.isEmpty{Section{Text(error).foregroundStyle(.red)}}
                if custom{customSections}else{librarySections}
            }
            .navigationTitle("Create quiz")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar{
                ToolbarItem(placement:.cancellationAction){Button("Cancel"){dismiss()}}
                ToolbarItem(placement:.confirmationAction){Button("Publish"){publish()}.disabled(!valid || busy)}
            }
            .task{await loadBank()}
        }
    }
    private var sourceSection:some View{
        Section{
            Picker("Quiz source",selection:$custom){
                Text("Existing quiz").tag(false)
                Text("Create new").tag(true)
            }.pickerStyle(.segmented)
            Text("One answer per member. Results are private. Chat quizzes do not change wallet points.").font(.caption)
        }
    }
    @ViewBuilder private var customSections:some View{
        Section("Question"){
            TextField("Enter question",text:$question,axis:.vertical)
                .onChange(of:question){_,value in question=String(value.prefix(200))}
        }
        Section("Options · select correct answer"){
            ForEach(0..<4,id:\.self){ index in
                RoomQuizAnswerRow(number:index+1,answer:answerBinding(index),selected:correct==index,onSelect:{correct=index})
            }
        }
        Section("Explanation (optional)"){
            TextField("Explain the answer",text:$explanation,axis:.vertical)
                .onChange(of:explanation){_,value in explanation=String(value.prefix(1000))}
        }
    }
    private func answerBinding(_ index:Int)->Binding<String>{
        Binding<String>(get:{self.options[index]},set:{value in
            self.options[index]=String(value.prefix(100))
        })
    }
    @ViewBuilder private var librarySections:some View{
        Section{TextField("Search quizzes or subjects",text:$search)}
        Section("Quiz library"){
            if loading{ProgressView()}
            ForEach(filteredBank){item in
                Button{picked=item.id}label:{libraryRow(item)}
            }
        }
    }
    private func libraryRow(_ item:Question)->some View{
        HStack{
            Image(systemName:picked==item.id ? "checkmark.circle.fill":"circle")
            VStack(alignment:.leading){
                Text(item.question).foregroundStyle(.primary)
                Text(item.subject).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
    @MainActor private func loadBank() async{
        defer{loading=false}
        do{
            let result:Bank=try await liveRequest(path+"/bank",token:token)
            if !Task.isCancelled{bank=result.questions}
        }catch{if !Task.isCancelled{self.error="Quiz library unavailable. You can create a new quiz."}}
    }
    private func publish(){
        guard valid,!busy else{return};busy=true;error=""
        var payload:[String:Any]=["id":id,"kind":"quiz"]
        if custom{payload["question"]=question.trimmingCharacters(in:.whitespacesAndNewlines);payload["options"]=clean;payload["correctChoice"]=correct;payload["explanation"]=explanation.trimmingCharacters(in:.whitespacesAndNewlines)}
        else{payload["bankId"]=picked}
        Task{defer{busy=false};do{try await onPublish(payload);dismiss()}catch{self.error="Quiz not confirmed. Retry."}}
    }
}

private struct RoomQuizAnswerRow:View{
    let number:Int
    @Binding var answer:String
    let selected:Bool
    let onSelect:()->Void
    var body:some View{
        HStack{
            Button(action:onSelect){
                Image(systemName:selected ? "checkmark.circle.fill":"circle")
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Correct answer "+String(number))
            TextField("Answer "+String(number),text:$answer)
        }
    }
}

private struct PrimaryInstitutionSettingView:View{
 let token:String
 private struct Selection:Decodable{let primaryInstitution:School?;struct School:Decodable{let id:String;let name:String}}
 @State private var schools:[PublicInstitution]=[]
 @State private var saved:Selection.School?
 @State private var selected=""
 @State private var query=""
 @State private var ready=false
 @State private var busy=false
 @State private var loading=true
 @State private var reload=0
 @State private var status=""
 private let path="/v1/auth/awards/leaderboard/primary-institution"
 private var options:[PublicInstitution]{Array(schools.filter{$0.id==selected || query.isEmpty || $0.name.localizedCaseInsensitiveContains(query)}.sorted{a,b in if a.id==selected{return b.id != selected};if b.id==selected{return false};return a.name<b.name}.prefix(100))}
 var body:some View{
  Group{
  if let saved{Text(saved.name).font(.subheadline)}
  if loading{ProgressView("Loading institutions…")}
  if !loading && !ready{Button("Retry loading institutions"){reload+=1}}
  if ready{
   TextField("Search institutions",text:$query)
   Picker("Primary institution",selection:$selected){Text("Not selected").tag("");ForEach(options){Text($0.name).tag($0.id)}}
   Text("Shown in rankings according to your profile visibility settings. Self-declared affiliation.").font(.caption).foregroundStyle(.secondary)
   Button("Save institution"){Task{await save()}}.disabled(busy || selected==(saved?.id ?? ""))
  }
  if !status.isEmpty{Text(status).font(.caption)}
  }.task(id:token+":"+String(reload)){await load()}
 }
 @MainActor private func load() async{
  loading=true;ready=false;status="";defer{loading=false}
  do{
   let value:Selection=try await liveRequest(path,token:token)
   saved=value.primaryInstitution;selected=saved?.id ?? ""
   let cached=InstitutionDirectoryCache.read()
   let pack:PublicInstitutionPack
   do{pack=try await InstitutionDirectoryCache.refresh(cached).0}catch{guard !Task.isCancelled,let cached else{throw error};pack=cached.pack;status="Using cached institutions."}
   guard !Task.isCancelled else{return}
   schools=pack.institutions;ready=true
  }catch{if !Task.isCancelled{status="Primary institution unavailable. Retry to load the directory."}}
 }
 @MainActor private func save() async{busy=true;defer{busy=false};do{let v:Selection=try await liveRequest(path,["primaryInstitutionId":selected],token:token);saved=v.primaryInstitution;status="Primary institution saved."}catch{status="Unable to save institution."}}
}

private struct RoomSafetyView: View {
    let room: InstitutionRoomRecord
    let token: String
    let messages: [InstitutionRoomMessage]
    @Environment(\.dismiss) private var dismiss
    private struct Record: Decodable {
        let id: String?
        let reportId: String?
        let created: Int64
        let reason: String
        let reportReason, text, outcome, appealOutcome: String?
        let appealed: Bool?
        var key: String { id ?? reportId ?? "" }
    }
    private struct Response: Decodable {
        let reports, appeals: [Record]?
        let reported, appealed, recorded: Bool?
    }
    private struct Action: Identifiable {
        let id = UUID()
        let title, path, key, value: String
    }
    @State private var pending: Action?
    @State private var rows: [Record] = []
    @State private var queue = ""
    @State private var reason = "safety"
    @State private var appeal = "incorrect_disposition"
    @State private var notice = ""
    @State private var busy = false
    private var root: String { "/v1/rooms/"+room.id }

    @MainActor private func load(_ name: String) {
        guard !busy else { return }
        queue = name
        rows = []
        notice = ""
        guard !name.isEmpty else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let result: Response = try await liveRequest(root+"/moderation/"+name,token:token)
                guard let list = name == "appeals" ? result.appeals : result.reports else { throw URLError(.badServerResponse) }
                rows = list.filter { !$0.key.isEmpty }
                if rows.isEmpty { notice = "No records." }
            } catch { notice = "Queue unavailable. Check access and retry." }
        }
    }
    @MainActor private func submit(_ action: Action) {
        guard !busy else { return }
        busy = true
        rows = []
        Task {
            defer { busy = false }
            do {
                let result: Response = try await liveRequest(root+action.path,[action.key:action.value],token:token)
                let ack = action.key == "outcome" ? result.recorded : (action.path.hasSuffix("/appeal") ? result.appealed : result.reported)
                guard ack == true else { throw URLError(.badServerResponse) }
                notice = "Recorded. Open the queue to refresh."
            } catch { notice = "Could not confirm. Refresh before retrying." }
        }
    }

    @ViewBuilder private func record(_ row: Record) -> some View {
        let path = "/moderation/"+queue+"/"+row.key
        Section {
            Text(Date(timeIntervalSince1970:Double(row.created)/1000).formatted())
            Text([row.reportReason, row.reason, row.outcome ?? "pending"].compactMap{$0}.joined(separator:" · ").replacingOccurrences(of:"_",with:" "))
            if let text=row.text { Text(text) }
            if queue == "my-reports" {
                if row.appealed == true { Text("Appeal: "+(row.appealOutcome ?? "pending")) }
                else if row.outcome == "dismissed" {
                    Button("Appeal decision") { pending = Action(title:"Appeal this decision?",path:path+"/appeal",key:"reason",value:appeal) }
                }
            } else if row.outcome == nil {
                ForEach(["upheld","dismissed"],id:\.self) { value in
                    Button(value == "upheld" ? "Uphold" : "Dismiss") {
                        pending = Action(title:"Record "+value+"?",path:path+"/decision",key:"outcome",value:value)
                    }
                }
            }
        }
    }

    var body: some View {
        NavigationStack {
            List {
                Text("Reports are private. Decisions do not remove messages. To block a contact, open their profile.")
                Button("Report a message") { load("") }
                Button("My reports") { load("my-reports") }
                if room.role == "administrator" {
                    Button("Review reports") { load("reports") }
                    Button("Review appeals") { load("appeals") }
                }
                if busy { ProgressView() } else if !notice.isEmpty { Text(notice) }
                if queue.isEmpty {
                    Picker("Report reason",selection:$reason) {
                        ForEach(["safety","harassment","spam","other"],id:\.self) { Text($0) }
                    }
                    Section("Other members’ messages in the current view") {
                        ForEach(messages.filter{!$0.own}) { message in
                            VStack(alignment:.leading) {
                                Text(message.senderName+" · "+message.text)
                                Button("Report message") {
                                    pending = Action(title:"Report this message for "+reason+"?",path:"/messages/"+message.id+"/report",key:"reason",value:reason)
                                }.buttonStyle(.bordered)
                            }
                        }
                    }
                } else {
                    if queue == "my-reports" {
                        Picker("Appeal reason",selection:$appeal) {
                            Text("Incorrect decision").tag("incorrect_disposition")
                            Text("Safety context").tag("safety_context")
                            Text("Other").tag("other")
                        }
                    }
                    ForEach(rows,id:\.key) { row in record(row) }
                }
            }
            .disabled(busy)
            .navigationTitle("Room safety")
            .toolbar { ToolbarItem(placement:.cancellationAction) { Button("Close"){ dismiss() } } }
            .alert(item:$pending) { action in
                Alert(title:Text(action.title),message:Text("This action will be recorded."),
                      primaryButton:.default(Text("Confirm")){ submit(action) },secondaryButton:.cancel())
            }
        }
    }
}

private struct NativeLinkedDevice:Decodable,Identifiable {
    let id:String
    let expiresAt:Int64
    let state:String
}
private struct NativeDeviceList:Decodable {
    let devices:[NativeLinkedDevice]
    var valid:Bool { devices.count<=200 && Set(devices.map(\.id)).count==devices.count && devices.allSatisfy{NativeDeviceLinkCode.valid($0.id) && $0.expiresAt>0 && ["approved","linked"].contains($0.state)} }
}
private struct NativeDeviceApproval:Decodable { let approved:Bool }
private struct NativeDeviceRevocation:Decodable { let revoked:Bool }

private struct NativeDeviceLinks:View {
    let session:LiveSession
    @Environment(\.scenePhase) private var phase
    @State private var active=true
    @State private var available=true
    @State private var generation=UUID()
    @State private var challenge=""
    @State private var devices:[NativeLinkedDevice]=[]
    @State private var notice=""
    @State private var approving=false
    @State private var revokeId:String?
    @State private var confirmRevocation=false
    @State private var busy=false
    @State private var operation:Task<Void,Never>?
    private var ready:Bool{active && available && !busy && phase == .active}
    var body:some View {
        if available {
            VStack(alignment:.leading,spacing:10){
            Text("Device linking").font(.headline)
            Text("Use the code on your own signed-out browser. Approval grants access to your signed-in account.").font(.caption)
            NativeDeviceLinkScanButton(enabled:active && available && !busy,onStart:{challenge="";approving=false;notice=""}){code in
                guard ready else{return}
                challenge=code;approving=false;notice="Code scanned. Review and confirm your own device."
            }
            SecureField("One-time device-link code",text:$challenge)
                .textInputAutocapitalization(.never).autocorrectionDisabled().disabled(!ready)
                .onChange(of:challenge){_,value in if value.count>64{challenge=String(value.prefix(64))};approving=false}
            Button("Clear code"){challenge="";approving=false}.disabled(!ready || challenge.isEmpty)
            Button("Review device approval"){approving=true}.disabled(!ready || !NativeDeviceLinkCode.valid(challenge))
                .alert("Approve own browser?",isPresented:$approving){
                    Button("Approve my device"){request("approve")}
                    Button("Cancel",role:.cancel){challenge=""}
                }message:{Text("You are signed in as "+session.user.email+". Approve only a browser you control.")}
            Button("Refresh linked devices"){request("list")}.disabled(!ready)
            ForEach(devices){device in
                VStack(alignment:.leading){
                    Text(device.state=="linked" ? "Linked browser":"Pending approved browser")
                    Text(Date(timeIntervalSince1970:Double(device.expiresAt)/1000).formatted()).font(.caption)
                    Button("Revoke",role:.destructive){revokeId=device.id;confirmRevocation=true}.disabled(!ready)
                }
            }
            if busy {ProgressView().accessibilityLabel("Working")}
            if !notice.isEmpty {Text(notice).font(.caption)}
            // This view owns only its exact account + session; no challenge or device state is stored.
            }
                .alert("Revoke this browser?",isPresented:$confirmRevocation){
                    Button("Confirm revoke",role:.destructive){if let id=revokeId{request("revoke-device",id:id)}}
                    Button("Cancel",role:.cancel){revokeId=nil}
                }message:{Text("Only this pending approval or linked browser will be revoked.")}
                .onAppear{active=true}
                .onDisappear{active=false;invalidate()}
                .onChange(of:phase){_,next in if next == .background{invalidate()}}
        }
    }
    private func invalidate(){
        generation=UUID();operation?.cancel();operation=nil;busy=false;challenge="";approving=false;revokeId=nil;confirmRevocation=false;devices=[];notice=""
    }
    @MainActor private func request(_ action:String,id:String=""){
        guard ready else{return}
        let body:[String:Any]
        switch action {
        case "approve":
            guard NativeDeviceLinkCode.valid(challenge) else{return}
            body=["challenge":challenge,"confirm":true]
        case "revoke-device":
            guard NativeDeviceLinkCode.valid(id),devices.contains(where:{$0.id==id}) else{return}
            body=["id":id,"confirm":true]
        case "list":body=[:]
        default:return
        }
        approving=false;revokeId=nil;confirmRevocation=false;challenge="";busy=true;notice=""
        let ticket=generation
        operation=Task { @MainActor in
            func valid()->Bool{!Task.isCancelled && active && available && generation==ticket}
            defer{if generation==ticket{busy=false;operation=nil}}
            do{
                let service:LiveServiceStatus=try await liveRequest("/v1/auth/status")
                guard valid() else{return}
                guard service.capabilities.deviceLink==true else{available=false;devices=[];challenge="";return}
                if action=="approve"{
                    let result:NativeDeviceApproval=try await liveRequest("/v1/auth/device-link/approve",body,token:session.token,expectedAccount:session.user.id)
                    guard result.approved else{throw LiveError(text:"Approval unavailable.")}
                    guard valid() else{return}
                    notice="Approval recorded. Complete sign-in on your other browser."
                }else if action=="revoke-device"{
                    let result:NativeDeviceRevocation=try await liveRequest("/v1/auth/device-link/revoke-device",body,token:session.token,expectedAccount:session.user.id)
                    guard result.revoked else{throw LiveError(text:"Revocation unavailable.")}
                    guard valid() else{return}
                    notice="Linked browser or pending approval revoked."
                }
                let result:NativeDeviceList=try await liveRequest("/v1/auth/device-link/list",[:],token:session.token,expectedAccount:session.user.id)
                guard result.valid else{throw LiveError(text:"Device list unavailable.")}
                if valid(){devices=result.devices}
            }catch{if valid(){devices=[];notice=notice.isEmpty ? "Unable to complete device linking. Refresh and try again.":notice+" Unable to refresh list."}}
        }
    }
}

func worldRequest<T: Decodable>(_ body: [String: Any], token: String) async throws -> T {
    try await liveRequest("/v1/auth/institution-access/world", body, token: token)
}

import SwiftUI
import UIKit
import UserNotifications

@main
struct SchooldayApp: App {
    @UIApplicationDelegateAdaptor(SchooldayPushDelegate.self) private var pushDelegate
    var body: some Scene {
#if DEBUG && targetEnvironment(simulator)
        WindowGroup {
            if ProcessInfo.processInfo.arguments.contains("--schoolday-metadata-ui-fixture") {
                JoinedMetadataUiFixture()
            } else {
                LiveSchooldayView().modifier(StoreUpdateNotice())
            }
        }
#else
        WindowGroup { LiveSchooldayView().modifier(StoreUpdateNotice()) }
#endif
    }
}

private struct StoreUpdateNotice: ViewModifier {
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @State private var candidate: StoreRelease?
    @State private var dismissed = ""
    @State private var checkedAt = Date.distantPast
    private struct StoreRelease: Decodable {
        let bundleId: String
        let version: String
        let trackId: Int
    }
    private struct Lookup: Decodable { let results: [StoreRelease] }
    func body(content: Content) -> some View {
        content
            .task(id: scenePhase) {
                guard scenePhase == .active, Date().timeIntervalSince(checkedAt) >= 300 else { return }
                checkedAt = Date()
                await check()
            }
            .alert("Schoolday update available", isPresented: Binding(
                get: { candidate != nil },
                set: { if !$0 { candidate = nil } }
            ), presenting: candidate) { release in
                Button("Update now") {
                    dismissed = release.version
                    if let url = URL(string: "https://apps.apple.com/app/id\(release.trackId)") { openURL(url) }
                }
                Button("Later", role: .cancel) { dismissed = release.version }
            } message: { release in
                Text("Version \(release.version) is available on the App Store.")
            }
    }
    @MainActor private func check() async {
        guard let bundle = Bundle.main.bundleIdentifier,
              let installed = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String else { return }
        var url = URLComponents(string: "https://itunes.apple.com/lookup")
        url?.queryItems = [URLQueryItem(name: "bundleId", value: bundle),
                           URLQueryItem(name: "country", value: Locale.current.region?.identifier.lowercased() ?? "my"),
                           URLQueryItem(name: "entity", value: "software")]
        guard let endpoint = url?.url else { return }
        do {
            var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
            request.httpShouldHandleCookies = false
            let (data, response) = try await URLSession.shared.data(for: request)
            guard !Task.isCancelled, scenePhase == .active,
                  (response as? HTTPURLResponse)?.statusCode == 200,
                  let release = try JSONDecoder().decode(Lookup.self, from: data).results.first(where: { $0.bundleId == bundle }),
                  release.trackId > 0, release.version != dismissed,
                  release.version.range(of: #"^[0-9]+\.[0-9]+\.[0-9]+$"#, options: .regularExpression) != nil,
                  release.version.compare(installed, options: .numeric) == .orderedDescending else { return }
            candidate = release
        } catch { /* Offline or unpublished: never show an unverified update. */ }
    }
}

@MainActor final class SchooldayPushState:ObservableObject {
    static let shared=SchooldayPushState()
    @Published var token=""
    @Published var failure=""
    func reset(){token="";failure="";UserDefaults.standard.removeObject(forKey:"schoolday.push.session");UIApplication.shared.unregisterForRemoteNotifications();UNUserNotificationCenter.current().removeAllDeliveredNotifications()}
}
final class SchooldayPushDelegate:NSObject,UIApplicationDelegate,UNUserNotificationCenterDelegate {
    func application(_ application:UIApplication,didFinishLaunchingWithOptions launchOptions:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool {
        UNUserNotificationCenter.current().delegate=self
        return true
    }
    func application(_ application:UIApplication,didRegisterForRemoteNotificationsWithDeviceToken deviceToken:Data){
        let value=deviceToken.map{String(format:"%02x",$0)}.joined()
        Task{@MainActor in SchooldayPushState.shared.failure="";SchooldayPushState.shared.token=value}
    }
    func application(_ application:UIApplication,didFailToRegisterForRemoteNotificationsWithError error:Error){
        Task{@MainActor in SchooldayPushState.shared.failure="APNs registration failed. Check signing entitlement and network."}
    }
    func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification) async -> UNNotificationPresentationOptions {
        let preferences = UserDefaults.standard
        guard NotificationPermissionAccess.mayPresent(sessionKey: preferences.string(forKey: "schoolday.push.session"),
                                                      disabledKey: preferences.string(forKey: "schoolday.push.disabled")) else { return [] }
        return [.banner,.sound]
    }
}

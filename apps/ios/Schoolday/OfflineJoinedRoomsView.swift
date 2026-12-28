import SwiftUI

// Metadata-only navigation. No live Room, roles, preview, composer, join,
// discovery, request closures or actions can be supplied by this view.
struct OfflineJoinedRoomsView: View {
    let rows: [JoinedRoomMetadata]
    @State private var selection: String?
    @State private var search = ""
    private var current: JoinedRoomMetadata? { rows.first { $0.id == selection } }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Offline joined groups").font(.title2.bold()).accessibilityAddTraits(.isHeader)
            Text("Saved room information only. Reconnect to access messages and group actions.").foregroundStyle(.secondary)
            if let current {
                Button("Back to saved groups") { selection = nil }
                Text(current.name).font(.headline)
                Text(current.institutionName)
                Text(current.kind).foregroundStyle(.secondary)
                Spacer()
            } else {
                TextField("Search saved groups", text: $search).textFieldStyle(.roundedBorder)
                let matches = rows.filter { search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                    ($0.name + " " + $0.institutionName + " " + $0.kind).localizedCaseInsensitiveContains(search.trimmingCharacters(in: .whitespacesAndNewlines)) }
                if matches.isEmpty { Text("No currently authorized saved groups.").foregroundStyle(.secondary) }
                ScrollView {
                    LazyVStack(alignment: .leading) {
                        ForEach(matches) { row in
                            Button { selection = row.id } label: {
                                VStack(alignment: .leading) {
                                    Text(row.name).font(.headline)
                                    Text(row.institutionName).font(.caption)
                                }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
                            }
                            // One accessible button per saved room; its spoken
                            // label contains both visible values, not internal IDs.
                            .accessibilityLabel(Text(row.name + ", " + row.institutionName))
                            .accessibilityIdentifier("offline-joined-room-row")
                        }
                    }
                }
            }
        }.padding()
        .onChange(of: current?.id) { _, value in if value == nil { selection = nil } }
    }
}

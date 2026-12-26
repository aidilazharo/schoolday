enum LiveGameCutoverPolicy {
    static func allowsNewLegacyGame(cutover: Bool, capability: Bool?) -> Bool {
        !cutover && capability != false
    }
}

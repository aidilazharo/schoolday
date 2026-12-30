# SD-034: Exact TestFlight build receipts

A Schoolday iOS marketing version (for example `0.0.461`) is not its
App Store Connect build number (`1561.1`). The archive uses the release
workflow run and attempt to allocate a fresh build number. The old
automatic testing manager interpreted the marketing suffix as the Apple
build number, so it could fail to find an otherwise valid upload.

After a verified signed upload succeeds, the release workflow now records
the actual archive build output in a companion lightweight tag:

```
schoolday-ios-build/v0.0.461/build-1561.1/<source-sha>
schoolday-published/ios/v0.0.461/<source-sha>
```

The ordinary publication marker is recorded only after the companion
receipt succeeds. Existing version allocation, release checks, and readers
of the original publication marker remain unchanged. The companion
namespace is excluded from marketing-version allocation.

Automatic beta selection requires a versioned successful publication
marker in current main history and an exact companion receipt with the
same marketing version and source commit. An orphan receipt does not
authorize promotion. For repeated verified uploads of the same source,
the highest actual build/run-attempt tuple is selected; if that build
is still processing the manager defers rather than guessing or using
an older build. Conflicting or malformed receipts fail closed. Older
publications without exact receipts are not auto-promoted by inference;
the next normal verified iOS upload records one. Existing explicit
build-number mode remains available without changing approval settings.

Before any group attachment or retention action in auto mode, the manager
requires a unique valid, non-expired Apple build with the exact build
number and validates its iOS marketing version using Apple's
[read the prerelease version of a build](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds-_id_-prereleaseversion)
endpoint. Existing readiness, group, public-beta and cleanup gates remain;
no production promotion or expiry is authorized by a receipt alone.

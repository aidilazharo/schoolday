#!/usr/bin/env python3
"""Source-level release scope guard; supplements, not replaces, native UI tests."""
from pathlib import Path
import argparse
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
ANDROID_ROOT=ROOT/'apps/android/app/src/main'
ANDROID=ANDROID_ROOT/'java/com/schoolday/app'
IOS=ROOT/'apps/ios/Schoolday'
ANDROID_ATTRIBUTE='{http://schemas.android.com/apk/res/android}'

# These files contain the retained local demo's definitions and deliberate demo
# calls. A new native source file is included in the guard unless reviewed here.
ANDROID_DEMO={'GroupSettings.kt','WallView.kt','WallDatabase.kt','StudyToPlay.kt'}
IOS_DEMO={'ChatsView.swift','GroupSettings.swift','WallView.swift','WallDatabase.swift','StudyToPlayView.swift'}
LEGACY_ANDROID_BOUNDARY=re.compile(r'@Composable\s+private\s+fun\s+Schoolday\(')
DEFERRED=re.compile(
    r'\b(?:GroupSettings|ChatsView|WallView|StudyToPlayView|voteGroupBan|supportAccept|suspendPackages)\b'
    r'|\bVote to ban\b|\b(?:Schoolday|Workspace)\s*\('
)

def deferred_controls(source):
    # This intentionally does not ban ordinary room polls or administrator
    # resignation/removal votes, which are separate authorized features.
    return [match.group(0) for match in DEFERRED.finditer(source)]

def native_sources():
    for path in sorted(ANDROID.rglob('*.kt')):
        if path.name in ANDROID_DEMO:
            continue
        content=path.read_text()
        if path.name=='MainActivity.kt':
            # The live Activity and the retained private demo share this file.
            # Check the launch/activity portion without flagging demo-to-demo calls.
            content=LEGACY_ANDROID_BOUNDARY.split(content,maxsplit=1)[0]
        yield path,content
    for path in sorted(IOS.rglob('*.swift')):
        if path.name not in IOS_DEMO:
            yield path,path.read_text()

def android_manifest_violations(manifest):
    problems=[]
    package=manifest.get('package') or 'com.schoolday.app'
    # The source namespace differs from the packaged application ID.
    expected='com.schoolday.app.MainActivity'
    applications=manifest.findall('./application')
    if len(applications)!=1:
        return ['Expected exactly one Android application']
    app=applications[0]
    exposed=[]
    launches=[]
    for kind in ('activity','activity-alias'):
        for activity in app.findall(kind):
            name=activity.get(ANDROID_ATTRIBUTE+'name','')
            if name.startswith('.'):
                name=package+name
            elif name and '.' not in name:
                name=package+'.'+name
            filters=activity.findall('intent-filter')
            exported=activity.get(ANDROID_ATTRIBUTE+'exported')
            if exported=='true' or (exported is None and filters):
                exposed.append((kind,name))
            for intent in filters:
                actions={item.get(ANDROID_ATTRIBUTE+'name') for item in intent.findall('action')}
                categories={item.get(ANDROID_ATTRIBUTE+'name') for item in intent.findall('category')}
                if 'android.intent.action.MAIN' in actions and categories.intersection({
                    'android.intent.category.LAUNCHER','android.intent.category.LEANBACK_LAUNCHER'
                }):
                    launches.append((kind,name))
    if exposed!=[('activity',expected)]:
        problems.append('Only MainActivity may be exported: '+repr(exposed))
    if launches!=[('activity',expected)]:
        problems.append('Only MainActivity may be a launcher: '+repr(launches))

    permissions={'android.permission.BIND_DEVICE_ADMIN','android.permission.BIND_ACCESSIBILITY_SERVICE',
                 'android.permission.MANAGE_PROFILE_AND_DEVICE_OWNERS','android.permission.SUSPEND_APPS',
                 'android.permission.PACKAGE_USAGE_STATS'}
    for item in manifest.iter():
        name=item.get(ANDROID_ATTRIBUTE+'name','')
        permission=item.get(ANDROID_ATTRIBUTE+'permission','')
        if item.tag.startswith('uses-permission') and (
            name in permissions or name.startswith('android.permission.MANAGE_DEVICE_POLICY_')
        ):
            problems.append('Deferred device-control permission: '+name)
        if permission in permissions:
            problems.append('Deferred device-control component permission: '+permission)
        if ((item.tag=='meta-data' and name in {'android.app.device_admin','android.accessibilityservice'})
            or (item.tag=='action' and name in {'android.app.action.DEVICE_ADMIN_ENABLED',
                                                 'android.accessibilityservice.AccessibilityService'})
            or (item.tag=='uses-feature' and name=='android.software.device_admin')):
            problems.append('Deferred device-control declaration: '+name)
    return problems

def android_scoped_media_violations(manifest):
    # System photo/file pickers grant access to selected items, not a gallery
    # or filesystem. Check both old and granular Android declarations.
    broad={'READ_EXTERNAL_STORAGE','WRITE_EXTERNAL_STORAGE','MANAGE_EXTERNAL_STORAGE',
           'READ_MEDIA_IMAGES','READ_MEDIA_VIDEO','READ_MEDIA_AUDIO'}
    permissions={'android.permission.'+name for name in broad}
    problems=[]
    for item in manifest:
        if item.tag in {'uses-permission','uses-permission-sdk-23','uses-permission-sdk-m'}:
            name=item.get(ANDROID_ATTRIBUTE+'name','')
            if name in permissions:
                problems.append('Broad Android media or storage permission: '+name)
        if item.tag=='application' and item.get(ANDROID_ATTRIBUTE+'requestLegacyExternalStorage')=='true':
            problems.append('Broad Android storage mode: requestLegacyExternalStorage')
    return problems

def android_world_preview_violations(manifest, variant, expected_cutover=None):
    # Match fully qualified and manifest-relative component names. An
    # alias may expose the preview even if the activity itself is private.
    def world_preview(component, attribute='name'):
        return component.get(ANDROID_ATTRIBUTE+attribute,'').rsplit('.',1)[-1]=='WorldLabActivity'

    def metadata_fixture(component, attribute='name'):
        return component.get(ANDROID_ATTRIBUTE+attribute,'').rsplit('.',1)[-1]=='JoinedMetadataUiFixtureActivity'

    problems=[]
    cutover_activities=[]
    for app in manifest.findall('./application'):
        for activity in app.findall('./activity'):
            if metadata_fixture(activity):
                if variant=='release':
                    problems.append('Debug-only joined metadata fixture in release manifest')
                elif activity.get(ANDROID_ATTRIBUTE+'exported')!='false' or activity.findall('./intent-filter'):
                    problems.append('Joined metadata fixture must be private and have no intent filters')
                continue
            if activity.get(ANDROID_ATTRIBUTE+'name','').rsplit('.',1)[-1]=='OfflineWorldActivity':
                cutover_activities.append(activity)
                if activity.get(ANDROID_ATTRIBUTE+'exported')!='false' or activity.findall('./intent-filter'):
                    problems.append('Offline World activity must be private with no intent filters')
                if activity.get(ANDROID_ATTRIBUTE+'enabled') not in ('true','false'):
                    problems.append('Offline World activity needs explicit resolved activation')
                continue
            if not world_preview(activity):
                continue
            if variant=='release':
                problems.append('Debug-only World preview activity is present in the release manifest')
            elif activity.get(ANDROID_ATTRIBUTE+'exported')!='false' or activity.findall('./intent-filter'):
                problems.append('Debug World preview must be private and have no intent filters')
        for alias in app.findall('./activity-alias'):
            if metadata_fixture(alias) or metadata_fixture(alias,'targetActivity'):
                problems.append('Joined metadata fixture must not have an activity alias')
                continue
            if any(alias.get(ANDROID_ATTRIBUTE+attribute,'').rsplit('.',1)[-1]=='OfflineWorldActivity' for attribute in ('name','targetActivity')):
                problems.append('Offline World activity must not have an alias')
                continue
            if not (world_preview(alias) or world_preview(alias,'targetActivity')):
                continue
            if variant=='release':
                problems.append('Debug-only World preview activity alias is present in the release manifest')
            else:
                problems.append('Debug World preview must not have an activity alias')
    if expected_cutover is not None:
        if len(cutover_activities)!=1 or cutover_activities[0].get(ANDROID_ATTRIBUTE+'enabled')!=expected_cutover:
            problems.append('Offline World activity activation disagrees with the requested build mode')
    return problems

def ios_entitlement_violations(entitlements):
    if not isinstance(entitlements, dict):
        return ['Expected an iOS entitlement dictionary']
    deferred = 'com.apple.developer.family-controls'
    return [
        'Deferred iOS device-control entitlement: ' + key
        for key in sorted(entitlements)
        if key == deferred or key.startswith(deferred + '.')
    ]

class NativePilotScope(unittest.TestCase):
    def test_release_entrypoints_use_authenticated_live_workspace(self):
        android=(ANDROID/'MainActivity.kt').read_text()
        ios=(IOS/'SchooldayApp.swift').read_text()
        self.assertRegex(android,r'setContent\s*\{[^\n]*\bLiveSchoolday\(\)')
        self.assertRegex(ios,r'WindowGroup\s*\{\s*LiveSchooldayView\(\)')
        self.assertRegex(android,LEGACY_ANDROID_BOUNDARY)

    def test_android_world_preview_stays_in_debug(self):
        debug=ANDROID_ROOT.parent/'debug'
        debug_manifest=ET.parse(debug/'AndroidManifest.xml').getroot()
        activity=debug_manifest.find('./application/activity')
        self.assertEqual(activity.get(ANDROID_ATTRIBUTE+'name'),'.WorldLabActivity')
        self.assertEqual(activity.get(ANDROID_ATTRIBUTE+'exported'),'false')
        self.assertEqual(activity.findall('intent-filter'),[])
        main_manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        self.assertFalse(any('WorldLab' in repr(element.attrib) for element in main_manifest.iter()))
        config=(ANDROID_ROOT.parent.parent/'build.gradle.kts').read_text()
        self.assertIn('sourceSets.getByName("debug").assets.srcDir(it)',config)
        self.assertEqual(config.count('assets.srcDir(it)'),2)
        self.assertIn('if (worldCutover) worldLabAssets?.let { sourceSets.getByName("main").assets.srcDir(it) }',config)
        self.assertIn('require(!worldCutover || worldLabAssets != null)',config)
        activity=next(x for x in main_manifest.findall('./application/activity') if x.get(ANDROID_ATTRIBUTE+'name')=='.OfflineWorldActivity')
        self.assertEqual(activity.get(ANDROID_ATTRIBUTE+'exported'),'false')
        self.assertEqual(activity.get(ANDROID_ATTRIBUTE+'enabled'),'${schooldayWorldCutover}')
        self.assertEqual(activity.findall('intent-filter'),[])
        self.assertFalse(any(ANDROID.rglob('WorldLab*')))

    def test_joined_metadata_fixture_is_debug_only_and_private(self):
        debug_manifest=ET.parse(ANDROID_ROOT.parent/'debug'/'AndroidManifest.xml').getroot()
        activity=next(x for x in debug_manifest.findall('./application/activity')
                      if x.get(ANDROID_ATTRIBUTE+'name')=='.JoinedMetadataUiFixtureActivity')
        self.assertEqual(activity.get(ANDROID_ATTRIBUTE+'exported'),'false')
        self.assertEqual(activity.findall('intent-filter'),[])
        self.assertEqual(android_world_preview_violations(debug_manifest,'debug'),[])
        self.assertTrue(android_world_preview_violations(debug_manifest,'release'))
        main_manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        self.assertFalse(any('JoinedMetadataUiFixtureActivity' in repr(x.attrib) for x in main_manifest.iter()))
        self.assertFalse(any(ANDROID.rglob('JoinedMetadataUiFixture*')))
        activity.set(ANDROID_ATTRIBUTE+'exported','true')
        self.assertTrue(android_world_preview_violations(debug_manifest,'debug'))
        activity.set(ANDROID_ATTRIBUTE+'exported','false')
        ET.SubElement(debug_manifest.find('application'),'activity-alias',
                      {ANDROID_ATTRIBUTE+'targetActivity':'.JoinedMetadataUiFixtureActivity'})
        self.assertTrue(android_world_preview_violations(debug_manifest,'debug'))

    def test_offline_world_cutover_keeps_packaged_activity_private(self):
        manifest=ET.fromstring('<manifest><application/></manifest>')
        app=manifest.find('application')
        activity=ET.SubElement(app,'activity',{
            ANDROID_ATTRIBUTE+'name':'.OfflineWorldActivity',
            ANDROID_ATTRIBUTE+'exported':'false',
            ANDROID_ATTRIBUTE+'enabled':'true'
        })
        self.assertEqual(android_world_preview_violations(manifest,'release','true'),[])
        self.assertTrue(android_world_preview_violations(manifest,'release','false'))
        activity.set(ANDROID_ATTRIBUTE+'enabled','false')
        self.assertEqual(android_world_preview_violations(manifest,'release'),[])
        activity.set(ANDROID_ATTRIBUTE+'exported','true')
        self.assertTrue(android_world_preview_violations(manifest,'release'))
        activity.set(ANDROID_ATTRIBUTE+'exported','false')
        activity.attrib.pop(ANDROID_ATTRIBUTE+'enabled')
        self.assertTrue(android_world_preview_violations(manifest,'release'))
        activity.set(ANDROID_ATTRIBUTE+'enabled','true')
        ET.SubElement(app,'activity-alias',{ANDROID_ATTRIBUTE+'targetActivity':'.OfflineWorldActivity'})
        self.assertTrue(android_world_preview_violations(manifest,'release'))

    def test_offline_world_host_preserves_network_and_bridge_isolation(self):
        android=(ANDROID/'OfflineWorldActivity.java').read_text()
        for marker in ('setAllowFileAccess(false)','setAllowContentAccess(false)',
                       'setBlockNetworkLoads(true)','MIXED_CONTENT_NEVER_ALLOW',
                       'setJavaScriptCanOpenWindowsAutomatically(false)',
                       'OfflineWorldRoutes.asset(request.getMethod()', '"404"' ):
            if marker=='"404"':
                self.assertIn('404, "Not Found"',android)
            else:
                self.assertIn(marker,android)
        self.assertNotIn('addJavascriptInterface',android)
        self.assertIn('BuildConfig.SCHOOLDAY_WORLD_CUTOVER && BuildConfig.OFFLINE_WORLD_STAGED',android)
        ios=(IOS/'OfflineWorldView.swift').read_text()
        self.assertIn('SchooldayWorldCutover',ios)
        self.assertIn('action.request.url == document',ios)
        self.assertIn('loadFileURL(document, allowingReadAccessTo: document)',ios)
        self.assertNotIn('addScriptMessageHandler',ios)

    def test_android_exposes_only_live_activity_to_launch(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        self.assertEqual(android_manifest_violations(manifest),[])

    def test_packaged_manifest_accepts_qualified_live_launcher_only(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        manifest.set('package','com.schoolday.aidilazhar')
        app=manifest.find('application')
        activity=app.find('activity')
        activity.set(ANDROID_ATTRIBUTE+'name','com.schoolday.app.MainActivity')
        self.assertEqual(android_manifest_violations(manifest),[])
        alias=ET.fromstring(
            '<activity-alias xmlns:android="http://schemas.android.com/apk/res/android" '
            'android:name=".Experimental" android:targetActivity=".MainActivity">'
            '<intent-filter><action android:name="android.intent.action.MAIN"/>'
            '<category android:name="android.intent.category.LEANBACK_LAUNCHER"/></intent-filter>'
            '</activity-alias>'
        )
        app.append(alias)
        self.assertEqual(len(android_manifest_violations(manifest)),2)

    def test_android_variant_cli_keeps_world_preview_private_and_debug_only(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml')
        next(x for x in manifest.getroot().findall('./application/activity') if x.get(ANDROID_ATTRIBUTE+'name')=='.OfflineWorldActivity').set(ANDROID_ATTRIBUTE+'enabled','false')
        app=manifest.getroot().find('application')
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'merged.xml'
            def run(variant):
                manifest.write(path,encoding='utf-8')
                return subprocess.run(
                    [sys.executable,__file__,'--android-manifest',str(path),'--android-variant',variant],
                    capture_output=True,text=True,check=False
                )
            self.assertEqual(run('release').returncode,0)
            preview=ET.SubElement(app,'activity',{
                ANDROID_ATTRIBUTE+'name':'com.schoolday.app.WorldLabActivity',
                ANDROID_ATTRIBUTE+'exported':'false',
            })
            self.assertEqual(run('debug').returncode,0)
            release=run('release')
            self.assertEqual(release.returncode,1)
            self.assertIn('Debug-only World preview',release.stderr)
            ET.SubElement(preview,'intent-filter')
            self.assertIn('must be private and have no intent filters',run('debug').stderr)
            app.remove(preview)
            ET.SubElement(app,'activity-alias',{
                ANDROID_ATTRIBUTE+'name':'.PreviewShortcut',
                ANDROID_ATTRIBUTE+'targetActivity':'.WorldLabActivity',
                ANDROID_ATTRIBUTE+'exported':'false',
            })
            self.assertIn('Debug-only World preview',run('release').stderr)
            self.assertIn('must not have an activity alias',run('debug').stderr)

    def test_apk_wrapper_applies_the_selected_variant_guard(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml')
        next(x for x in manifest.getroot().findall('./application/activity') if x.get(ANDROID_ATTRIBUTE+'name')=='.OfflineWorldActivity').set(ANDROID_ATTRIBUTE+'enabled','false')
        with tempfile.TemporaryDirectory() as directory:
            fixture=Path(directory)
            scripts=fixture/'scripts'
            scripts.mkdir()
            for script in ('check-android-pilot-apks.sh', 'test-native-pilot-scope.py'):
                (scripts/script).write_bytes((ROOT/'scripts'/script).read_bytes())
            sdk=fixture/'sdk'
            analyzer=sdk/'cmdline-tools/latest/bin/apkanalyzer'
            analyzer.parent.mkdir(parents=True)
            # Feed synthetic XML to the wrapper without building or opening an APK.
            analyzer.write_text('#!/bin/sh\nset -eu\ntest "$1" = manifest; test "$2" = print\ncat "$3"\n')
            analyzer.chmod(0o700)

            def run(variant):
                apk=fixture/'apps/android/app/build/outputs/apk'/variant/'synthetic.apk'
                apk.parent.mkdir(parents=True,exist_ok=True)
                manifest.write(apk,encoding='utf-8')
                return subprocess.run(
                    ['bash',str(scripts/'check-android-pilot-apks.sh'),variant],
                    env={**os.environ,'ANDROID_HOME':str(sdk),'SCHOOLDAY_WORLD_CUTOVER':'false'},
                    capture_output=True,text=True,check=False
                )

            self.assertEqual(run('release').returncode,0)
            preview=ET.SubElement(manifest.getroot().find('application'),'activity',{
                ANDROID_ATTRIBUTE+'name':'.WorldLabActivity',
                ANDROID_ATTRIBUTE+'exported':'false',
            })
            self.assertEqual(run('debug').returncode,0)
            release=run('release')
            self.assertEqual(release.returncode,1)
            self.assertIn('Debug-only World preview',release.stderr)
            ET.SubElement(preview,'intent-filter')
            debug=run('debug')
            self.assertEqual(debug.returncode,1)
            self.assertIn('must be private and have no intent filters',debug.stderr)

    def test_rejects_merged_device_admin_and_accessibility_declarations(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        permission=ET.SubElement(manifest,'uses-permission-sdk-23')
        permission.set(ANDROID_ATTRIBUTE+'name','android.permission.PACKAGE_USAGE_STATS')
        receiver=ET.SubElement(manifest.find('application'),'receiver')
        receiver.set(ANDROID_ATTRIBUTE+'permission','android.permission.BIND_DEVICE_ADMIN')
        service=ET.SubElement(manifest.find('application'),'service')
        meta=ET.SubElement(service,'meta-data')
        meta.set(ANDROID_ATTRIBUTE+'name','android.accessibilityservice')
        self.assertEqual(len(android_manifest_violations(manifest)),3)

    def test_android_scoped_media_cli_rejects_broad_permissions_and_legacy_storage(self):
        source=ANDROID_ROOT/'AndroidManifest.xml'
        manifest=ET.parse(source)
        app=manifest.getroot().find('application')
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'merged.xml'
            def run():
                manifest.write(path,encoding='utf-8')
                return subprocess.run(
                    [sys.executable,__file__,'--android-manifest',str(path),'--android-scoped-media'],
                    capture_output=True,text=True,check=False,
                )
            self.assertEqual(run().returncode,0)
            for tag,permission in [
                ('uses-permission','READ_MEDIA_IMAGES'),
                ('uses-permission','READ_MEDIA_VIDEO'),
                ('uses-permission','READ_MEDIA_AUDIO'),
                ('uses-permission-sdk-23','READ_EXTERNAL_STORAGE'),
                ('uses-permission-sdk-m','WRITE_EXTERNAL_STORAGE'),
                ('uses-permission','MANAGE_EXTERNAL_STORAGE'),
            ]:
                name='android.permission.'+permission
                requested=ET.SubElement(manifest.getroot(),tag,{ANDROID_ATTRIBUTE+'name':name})
                with self.subTest(permission=name):
                    result=run()
                    self.assertEqual(result.returncode,1)
                    self.assertIn(name,result.stderr)
                manifest.getroot().remove(requested)
            ET.SubElement(manifest.getroot(),'uses-permission',{
                ANDROID_ATTRIBUTE+'name':'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
            })
            self.assertEqual(run().returncode,0)
            app.set(ANDROID_ATTRIBUTE+'requestLegacyExternalStorage','true')
            self.assertIn('requestLegacyExternalStorage',run().stderr)

    def test_ios_joined_metadata_fixture_is_simulator_debug_only(self):
        fixture=(IOS/'JoinedMetadataUiFixture.swift').read_text()
        app=(IOS/'SchooldayApp.swift').read_text()
        self.assertTrue(fixture.startswith("#if DEBUG && targetEnvironment(simulator)\n"))
        self.assertTrue(fixture.rstrip().endswith("#endif"))
        self.assertIn("DeviceJoinedMetadataStorage(fixtureNamespace: UUID())",fixture)
        self.assertIn("OfflineJoinedRoomsView(rows: rows)",fixture)
        self.assertNotIn("URLSession",fixture)
        self.assertNotIn("LiveSchooldayView",fixture)
        self.assertRegex(app,r'#if DEBUG && targetEnvironment\(simulator\)\s+WindowGroup\s*\{\s*if ProcessInfo.processInfo.arguments.contains\("--schoolday-metadata-ui-fixture"\)')
        project=(IOS.parent/'project.yml').read_text()
        self.assertIn("SchooldayMetadataUITests:\n    type: bundle.ui-testing",project)
        self.assertIn("targets: [SchooldayTests, SchooldayMetadataUITests]",project)
        self.assertIn("targets: [SchooldayStoreUITests]",project)
        tests=(IOS.parent/'SchooldayMetadataUITests/JoinedMetadataNavigationTests.swift').read_text()
        self.assertIn('XCUIDevice.shared.press(.home)',tests)
        self.assertIn('XCUIApplication(bundleIdentifier: "com.apple.Preferences")',tests)
        self.assertIn('settings.wait(for: .runningForeground',tests)
        self.assertIn('if next == .background, erased { backgroundRetirements += 1 }',fixture)
        self.assertIn('XCTAssertGreaterThan(try XCTUnwrap(Int(after[1])), count',tests)
        self.assertIn('XCTAssertEqual(String(after[0]), instance',tests)
        self.assertIn('app.activate()',tests)
        self.assertIn('app.launchArguments',tests)
        self.assertIn('app.textFields',tests)

    def test_ios_release_entitlements_exclude_deferred_device_controls(self):
        directory=IOS.parent
        entitlements=sorted(directory.rglob('*.entitlements'))
        self.assertTrue((directory/'Schoolday-Push.entitlements').is_file())
        self.assertTrue((directory/'Schoolday-Communication.entitlements').is_file())
        for path in entitlements:
            with self.subTest(source=path.relative_to(ROOT)):
                self.assertEqual(ios_entitlement_violations(plistlib.loads(path.read_bytes())),[])

    def test_ios_entitlement_guard_allows_push_but_flags_family_controls(self):
        approved={
            'aps-environment':'production',
            'com.apple.developer.usernotifications.communication':True,
        }
        self.assertEqual(ios_entitlement_violations(approved),[])
        deferred='com.apple.developer.family-controls'
        self.assertEqual(ios_entitlement_violations({**approved,deferred:True}),[
            'Deferred iOS device-control entitlement: '+deferred
        ])
        self.assertEqual(ios_entitlement_violations({deferred+'.app-and-website-usage':False}),[
            'Deferred iOS device-control entitlement: '+deferred+'.app-and-website-usage'
        ])
        self.assertEqual(ios_entitlement_violations([]),['Expected an iOS entitlement dictionary'])

    def test_ios_extracted_entitlement_cli_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            plist=Path(directory)/'extracted.plist'
            def run():
                return subprocess.run(
                    [sys.executable,__file__,'--ios-entitlements',str(plist)],
                    capture_output=True,text=True,check=False
                )
            plist.write_bytes(plistlib.dumps({'aps-environment':'development'},fmt=plistlib.FMT_BINARY))
            self.assertEqual(run().returncode,0)
            plist.write_bytes(plistlib.dumps({'com.apple.developer.family-controls':True}))
            result=run()
            self.assertEqual(result.returncode,1)
            self.assertIn('Deferred iOS device-control entitlement',result.stderr)
            plist.write_bytes(b'not a plist')
            result=run()
            self.assertEqual(result.returncode,1)
            self.assertIn('Cannot read iOS entitlements',result.stderr)

    def test_native_pilot_submenus_match_web_and_guard_navigation(self):
        web=(ROOT/'apps/app/src/LiveApp.tsx').read_text()
        modules=(ROOT/'apps/app/src/liveModuleIds.ts').read_text()
        ready=re.search(r"const ready=\[([^\]]+)\]\.includes\(m\.id\)",web)
        self.assertIsNotNone(ready)
        expected=set(re.findall(r"'([^']+)'",ready.group(1)))|{'Rankings'}
        for name in ('awardModules','meModules','learnModules'):
            match=re.search(r"export const "+name+r"=\[([^\]]+)\] as const",modules)
            self.assertIsNotNone(match)
            expected.update(re.findall(r"'([^']+)'",match.group(1)))
        android=(ANDROID/'LivePilotNavigation.kt').read_text()
        ios=(IOS/'LivePilotNavigation.swift').read_text()
        for policy,pattern in ((android,r'destinations = setOf\(([^)]+)\)'),(ios,r'destinations: Set<String> = \[([^\]]+)\]')):
            route_set=re.search(pattern,policy)
            self.assertIsNotNone(route_set)
            self.assertEqual(set(re.findall(r'"([^"]+)"',route_set.group(1))),expected)
        self.assertIn('destination in destinations',android)
        self.assertIn('destinations.contains(destination)',ios)
        android_ui=(ANDROID/'LiveSchoolday.kt').read_text()
        ios_ui=(IOS/'LiveSchooldayView.swift').read_text()
        self.assertIn('fun choose(destination:String){if(!LivePilotNavigation.allows(destination))return;',android_ui)
        self.assertRegex(android_ui,r'(?m)^\s*val available=LivePilotNavigation\.allows\(m\.id\)\s*$')
        self.assertIn('private func selectSubmenu(_ destination:String){guard LivePilotNavigation.allows(destination) else{return};',ios_ui)
        self.assertRegex(ios_ui,r'(?m)^\s*let available=LivePilotNavigation\.allows\(m\.id\)\s*$')
        self.assertIn('TextButton(onClick={choose(m.id)},enabled=available,',android_ui)
        self.assertRegex(ios_ui,r'(?m)^\s*let choose = \{ selectSubmenu\(m\.id\) \}\s+Button\(action: choose\) .*\.disabled\(!available\)\s*$')

    def test_device_enforcement_remains_disabled(self):
        self.assertRegex((ANDROID/'StudyDeviceControlReadiness.kt').read_text(),r'const val enforcementEnabled\s*=\s*false\b')
        self.assertRegex((IOS/'StudyDeviceControlReadiness.swift').read_text(),r'static let enforcementEnabled\s*=\s*false\b')

    def test_legacy_peer_penalties_and_escrow_not_wired_into_native_sources(self):
        for path,content in native_sources():
            with self.subTest(source=path.relative_to(ROOT)):
                self.assertEqual(deferred_controls(content),[])

    def test_scope_guard_detects_wiring_without_prohibiting_authorized_polls(self):
        for source in ('return ChatsView()', 'val route = ::GroupSettings',
                       'RoomMenu { Wallet().supportAccept(id) }', 'StudyToPlayView.init',
                       'Button("Vote to ban") {}', 'manager.suspendPackages(ids)'):
            with self.subTest(source=source):
                self.assertTrue(deferred_controls(source))
        self.assertEqual(deferred_controls('Button("Vote in poll") {}; removeAdministratorVote()'),[])

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    artifact=parser.add_mutually_exclusive_group()
    artifact.add_argument('--android-manifest',type=Path,help='Merged manifest XML extracted from an APK')
    artifact.add_argument('--ios-entitlements',type=Path,help='Extracted iOS entitlement plist (XML or binary)')
    parser.add_argument('--android-variant',choices=['debug','release'],
                        help='Also validate the debug-only World preview boundary in this extracted manifest')
    parser.add_argument('--android-world-cutover',choices=['true','false'],help='Require exact activation of the private packaged offline World activity')
    parser.add_argument('--android-scoped-media',action='store_true',
                        help='Check an extracted manifest for broad gallery or storage permissions')
    args,rest=parser.parse_known_args()
    if args.android_variant and not args.android_manifest:
        parser.error('--android-variant requires --android-manifest')
    if args.android_world_cutover and not args.android_variant:
        parser.error('--android-world-cutover requires --android-variant')
    if args.android_scoped_media and not args.android_manifest:
        parser.error('--android-scoped-media requires --android-manifest')
    if args.android_manifest:
        try:
            manifest=ET.parse(args.android_manifest).getroot()
        except (OSError,ET.ParseError):
            parser.exit(1,'Cannot read Android manifest as XML.\n')
        problems=android_manifest_violations(manifest)
        if args.android_variant:
            problems+=android_world_preview_violations(manifest,args.android_variant,args.android_world_cutover)
        if args.android_scoped_media:
            problems+=android_scoped_media_violations(manifest)
        if problems:
            parser.exit(1,'\n'.join(problems)+'\n')
        print('Packaged Android launcher and deferred device controls validated.')
    elif args.ios_entitlements:
        try:
            problems=ios_entitlement_violations(plistlib.loads(args.ios_entitlements.read_bytes()))
        except (OSError,ValueError,plistlib.InvalidFileException,ET.ParseError):
            parser.exit(1,'Cannot read iOS entitlements as a plist.\n')
        if problems:
            parser.exit(1,'\n'.join(problems)+'\n')
        print('Extracted iOS entitlements contain no deferred device controls.')
    else:
        unittest.main(argv=[__file__,*rest])

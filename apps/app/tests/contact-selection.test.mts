import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(file:string)=>readFileSync(new URL('../../'+file,import.meta.url),'utf8');
test('Android email selection uses a scoped picker and never submits in the result callback',()=>{
 const source=read('android/app/src/main/java/com/schoolday/app/LiveConnect.kt');
 assert.doesNotMatch(read('android/app/src/main/AndroidManifest.xml'),/READ_CONTACTS|WRITE_CONTACTS/);
 assert.match(source,/Intent.ACTION_PICK.*Email.CONTENT_TYPE/);
 const callback=source.slice(source.indexOf('val picker='),source.indexOf('val fmt='));
 assert.match(callback,/arrayOf\(ContactsContract.CommonDataKinds.Email.ADDRESS\)/);
 assert.match(callback,/cursor.count==1/);
 assert.doesNotMatch(callback,/LiveTransport|act\(|invite"/);
 assert.match(source,/if\(canInvite\)[\s\S]+Choose one email[\s\S]+act\("invite",JSONObject\(\).put\("email",email\)/);
});
test('iOS picker only accepts an email property and keeps the request separate',()=>{
 const source=read('ios/Schoolday/LiveSchooldayView.swift');
 const picker=source.slice(source.indexOf('private struct SingleEmailPicker'),source.indexOf('private struct LiveConnectView'));
 assert.match(picker,/displayedPropertyKeys = \[CNContactEmailAddressesKey\]/);
 assert.match(picker,/property.key == CNContactEmailAddressesKey/);
 assert.doesNotMatch(picker,/CNContactStore|liveRequest|didSelect contacts:/);
 assert.match(source,/if canInvite \{[\s\S]+Choose one email[\s\S]+email=address[\s\S]+Button\("Send request"\)\{act\("invite",\["email":email\]/);
});

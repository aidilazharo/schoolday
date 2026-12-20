import assert from 'node:assert/strict';
import {test} from 'node:test';
import {eventCalendar} from '../src/eventCalendar.ts';

const draft={
 title:'Kelas projek',description:'Bring notes',location:'School lab',
 start:new Date('2026-12-21T10:00:00+08:00'),end:new Date('2026-12-21T11:00:00+08:00'),
 createdAt:new Date('2026-12-19T13:00:00Z'),uid:'3b7ec573-b764-4d43-8596-a01722418c11',
};

test('emits a standalone calendar object with precise UTC times and no scheduling properties',()=>{
 const calendar=eventCalendar(draft);
 assert.deepEqual(calendar.split('\r\n'),[
  'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Schoolday//Local Event Draft//EN',
  'BEGIN:VEVENT','UID:3b7ec573-b764-4d43-8596-a01722418c11@schoolday.invalid',
  'DTSTAMP:20261219T130000Z','DTSTART:20261221T020000Z','DTEND:20261221T030000Z',
  'SUMMARY:Kelas projek','DESCRIPTION:Bring notes','LOCATION:School lab',
  'END:VEVENT','END:VCALENDAR','',
 ]);
 assert.doesNotMatch(eventCalendar({...draft,end:null,description:' ',location:''}),/DTEND|DESCRIPTION|LOCATION|METHOD|ATTENDEE|VALARM/);
});

test('escapes reserved text and folds Unicode content by UTF-8 byte length',()=>{
 const details='学习🙂'.repeat(80)+', class; notes \\ read\r\nsecond\rthird\nfourth';
 const calendar=eventCalendar({...draft,description:details});
 assert.ok(!calendar.replace(/\r\n/g,'').includes('\n'));
 for(const line of calendar.split('\r\n'))assert.ok(Buffer.byteLength(line,'utf8')<=75);
 const unfolded=calendar.replace(/\r\n /g,'');
 assert.match(unfolded,/(?:^|\r\n)DESCRIPTION:.*second\\nthird\\nfourth\r\n/u);
 assert.ok(unfolded.includes('学习🙂'.repeat(80)+'\\, class\\; notes \\\\ read\\nsecond'));
 assert.ok(!calendar.includes('\uFFFD'));
 assert.match(eventCalendar({...draft,description:'an isolated surrogate \ud800'}),/\uFFFD/);
});

test('rejects missing titles, invalid times, control text, and invalid local IDs',()=>{
 for(const update of [
  {title:' '},{title:'x'.repeat(161)},{description:'bad\u0000control'},{location:'x'.repeat(201)},
  {start:new Date(NaN)},{start:new Date('2026-12-19T13:00:00Z')},{end:draft.start},
  {uid:'invalid'},{createdAt:new Date(NaN)},
 ])assert.throws(()=>eventCalendar({...draft,...update}),/Invalid/);
});

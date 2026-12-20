// Minimal local VEVENT export; RFC 5545 §§3.1, 3.3.5, 3.3.11, 3.6.1.
// This serializer intentionally has no scheduling METHOD, attendees or alarms.
type EventCalendarInput={
 title:string;description?:string;location?:string;
 start:Date;end?:Date|null;createdAt:Date;uid:string;
};

const encode=new TextEncoder();

function fold(line:string):string{
 let result='',bytes=0;
 for(const character of line){
  const size=encode.encode(character).length;
  if(bytes+size>75){result+='\r\n ';bytes=1}
  result+=character;
  bytes+=size;
 }
 return result;
}

function field(value:string,max:number):string{
 const clean=value.trim();
 // Preserve valid Unicode pairs, replacing isolated UTF-16 surrogates
 // so the emitted line length matches the final UTF-8 bytes.
 if(clean.length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(clean))throw Error('Invalid event text');
 return clean.replace(/[\uD800-\uDFFF]/gu,'\uFFFD')
  .replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[;,]/g,'\\$&');
}

function utc(date:Date):string{
 if(!Number.isFinite(date.getTime())||date.getUTCFullYear()<1||date.getUTCFullYear()>9999)throw Error('Invalid calendar date');
 return date.toISOString().slice(0,19).replace(/[-:]/g,'')+'Z';
}

export function eventCalendar({title,description='',location='',start,end,createdAt,uid}:EventCalendarInput):string{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid))throw Error('Invalid event identifier');
 const summary=field(title,160),details=field(description,800),venue=field(location,200);
 const starts=utc(start),created=utc(createdAt),ends=end?utc(end):null;
 if(!summary||starts<=created||(ends&&ends<=starts))throw Error('Invalid calendar event');
 return [
  'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Schoolday//Local Event Draft//EN',
  'BEGIN:VEVENT','UID:'+uid.toLowerCase()+'@schoolday.invalid','DTSTAMP:'+created,'DTSTART:'+starts,
  ...(ends?['DTEND:'+ends]:[]),'SUMMARY:'+summary,
  ...(details?['DESCRIPTION:'+details]:[]),...(venue?['LOCATION:'+venue]:[]),
  'END:VEVENT','END:VCALENDAR','',
 ].map(fold).join('\r\n');
}

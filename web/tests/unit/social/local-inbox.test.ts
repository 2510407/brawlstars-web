import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalInboxStore, LOCAL_MESSAGES } from '../../../src/platform/social/local-inbox';
function storage(){const values=new Map<string,string>();return {getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};}
test('inbox contains the project welcome message and persists read/archive state across reload',()=>{
  const disk=storage(),first=new LocalInboxStore(disk);
  assert.equal(first.messages(0).length,1);assert.equal(first.messages(1).length,0);
  assert.equal(new Set(LOCAL_MESSAGES.map(message=>message.id)).size,LOCAL_MESSAGES.length);
  const message=first.messages(0)[0],unread=first.unread(0);
  assert.equal(first.open(message.id)?.id,message.id);
  const second=new LocalInboxStore(disk);
  assert.equal(second.isRead(message.id),true);assert.equal(second.unread(0),unread-1);
  second.archive(message.id);
  assert.equal(new LocalInboxStore(disk).messages(0).some(row=>row.id===message.id),false);
  assert.equal(second.open('unknown'),null);
});
test('invalid persisted mailbox is repaired without treating unknown IDs as messages',()=>{
  const disk=storage();disk.setItem('brawlstars.dev.local-inbox.v1','{broken');
  assert.equal(new LocalInboxStore(disk).messages(0).length,1);
  disk.setItem('brawlstars.dev.local-inbox.v1',JSON.stringify({read:['welcome','welcome','foreign',null],archived:[55,'foreign']}));
  const mailbox=new LocalInboxStore(disk);assert.equal(mailbox.unread(0),0);assert.equal(mailbox.messages(0).length,1);
});
test('a failed storage write leaves the visible mailbox state unchanged',()=>{
  const mailbox=new LocalInboxStore({getItem:()=>null,setItem:()=>{throw Error('quota');}});
  assert.throws(()=>mailbox.open('welcome'),/quota/);assert.equal(mailbox.isRead('welcome'),false);
});

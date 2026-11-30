export interface LocalMessage { readonly id:string; readonly tab:0|1; readonly sender:string; readonly title:string; readonly preview:string; readonly body:readonly string[]; readonly age:string }
export const LOCAL_MESSAGES: readonly LocalMessage[] = [
  { id: 'welcome', tab: 0, sender: 'Brawl Stars Web', title: 'Welcome to Brawl Stars Web',
    preview: 'Local bot matches and all skins.', age: '',
    body: ['Matches run locally against bots. Online accounts and multiplayer are not connected.'] },
];
const KEY='brawlstars.dev.local-inbox.v1';
interface InboxMemory {read:string[];archived:string[]}
export class LocalInboxStore {
  private memory:InboxMemory={read:[],archived:[]};
  constructor(private readonly storage:Pick<Storage,'getItem'|'setItem'>) {
    try {
      const value=JSON.parse(storage.getItem(KEY)??'null');
      const ids=new Set(LOCAL_MESSAGES.map(message=>message.id));
      for(const key of ['read','archived'] as const) if(Array.isArray(value?.[key]))
        this.memory[key]=[...new Set(value[key].filter((id:unknown):id is string=>typeof id==='string'&&ids.has(id)))];
    } catch {  }
  }
  messages(tab:0|1) {return LOCAL_MESSAGES.filter(message=>message.tab===tab&&!this.memory.archived.includes(message.id));}
  isRead(id:string) {return this.memory.read.includes(id);}
  unread(tab:0|1) {return this.messages(tab).filter(message=>!this.isRead(message.id)).length;}
  open(id:string) {
    const message=LOCAL_MESSAGES.find(message=>message.id===id&&!this.memory.archived.includes(id));
    if(!message)return null;
    if(!this.isRead(id))this.commit({...this.memory,read:[...this.memory.read,id]});
    return message;
  }
  archive(id:string) {
    if(!LOCAL_MESSAGES.some(message=>message.id===id)||this.memory.archived.includes(id))return;
    this.commit({...this.memory,archived:[...this.memory.archived,id]});
  }
  private commit(next:InboxMemory) {this.storage.setItem(KEY,JSON.stringify(next));this.memory=next;}
}

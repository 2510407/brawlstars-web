import type { NativeUI } from '../core/native';
import { viewport } from '../shell/native-assets';
import { INBOX_SCENE, inboxUnavailableState } from './inbox-render';
import { LocalInboxStore, type LocalMessage } from '../../platform/social/local-inbox';
import { escape } from '../core/icons';

interface InboxOptions {native:NativeUI;texts:Readonly<Record<string,string>>;backdrop:()=>string;header:()=>string;close:()=>void;home:()=>void}

export class NativeInboxView {
  private disposed=false;
  private tab:0|1=0;
  private selected:LocalMessage|null=null;
  private error='';
  private readonly mailbox=new LocalInboxStore(localStorage);
  private readonly click=(event:Event)=>{
    if(!(event.target instanceof Element))return;
    const action=event.target.closest('[data-action]')?.getAttribute('data-action');
    if(!action||!(['close','lobby'].includes(action)||action.startsWith('inbox:')))return;
    event.preventDefault();event.stopPropagation();
    if(action==='lobby'){this.options.home();return;}
    if(action==='close'){if(this.selected){this.selected=null;this.render();}else this.options.close();return;}
    this.error='';
    try {
    if(action.startsWith('inbox:tab:')){this.tab=action.endsWith(':1')?1:0;this.selected=null;}
    else if(action.startsWith('inbox:open:'))this.selected=this.mailbox.open(action.slice('inbox:open:'.length));
    else if(action==='inbox:list')this.selected=null;
    else if(action==='inbox:archive'&&this.selected){this.mailbox.archive(this.selected.id);this.selected=null;}
    } catch {this.error='Could not save this change. Please try again.';}
    this.render();
  };
  private readonly key=(event:KeyboardEvent)=>{
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(this.selected){this.selected=null;this.render();}else this.options.close();
    }else if((event.key==='Enter'||event.key===' ')&&event.target instanceof Element&&event.target.closest('[data-action]')){
      if(event.target.closest('button'))return;
      event.preventDefault();event.stopPropagation();event.target.closest('[data-action]')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    }
  };
  constructor(private readonly host:HTMLElement,private readonly options:InboxOptions){
    host.addEventListener('click',this.click);host.addEventListener('keydown',this.key);
    try{this.render();}catch(error){this.dispose();throw error;}
  }
  focus(){this.host.querySelector<HTMLElement>('[data-action="close"]')?.focus({preventScroll:true});}
  resize(){this.render();}
  dispose(){if(this.disposed)return;this.disposed=true;this.host.removeEventListener('click',this.click);this.host.removeEventListener('keydown',this.key);}
  private card(message:LocalMessage, expanded = false){
    const p=expanded ? 'inbox_entry_tall' : 'inbox_entry',read=this.mailbox.isRead(message.id);
    const state={text:new Map([[`${p}/body_txt`,expanded ? [message.title, ...message.body].join('\n\n') : message.preview],[`${p}/sender_txt`,message.sender],[`${p}/time_txt`,message.age],[`${p}/new_element/txt`,'NEW'],[`${p}/action_button/txt`,read?'READ':'OPEN']]),
      hidden:new Set([`${p}/body_txt_wide`,`${p}/spacer`,...(read?[`${p}/new_element`]:[])]),
      actions:new Map<string,string>()};
    const bounds=this.options.native.sourceBounds(this.options.native.data.exports[p]);
    const width=bounds[2]-bounds[0],height=bounds[3]-bounds[1];
    return `<section style="aspect-ratio:${width}/${height}" class="inbox-message" data-message="${message.id}" data-read="${read}"><button class="inbox-message-hit" data-action="inbox:open:${message.id}" aria-label="${escape(message.title)}"></button>${this.options.native.render(width,height,[{name:p,x:-bounds[0],y:-bounds[1]}],state)}</section>`;
  }
  private render(){
    if(this.disposed)return;
    const focused=this.host.contains(document.activeElement)?(document.activeElement as Element).closest('[data-action]')?.getAttribute('data-action'):null;
    const scroll=this.host.querySelector('.inbox-list')?.scrollTop??0;
    const {width,height,scale}=viewport(),state=inboxUnavailableState(this.options.native,this.options.texts);
    const native=this.options.native,clip=native.data.clips[native.data.exports[INBOX_SCENE.root]];
    const slot=clip.names.indexOf('scroll_area'),placement=clip.frames[0].find(item=>item[0]===slot)!;
    const matrix=native.data.matrices[placement[1]],field=native.data.texts[clip.children[slot]];
    const listLeft=matrix[4]+field.left,listTop=matrix[5]+field.top,listWidth=field.right-field.left;
    state.frames=new Map();
    INBOX_SCENE.tabs.forEach((tab,index)=>{
      state.actions!.set(tab,`inbox:tab:${index}`);
      state.frames!.set(`${tab}/bg`,index===this.tab?1:0);
      if(this.mailbox.unread(index as 0|1)>0){state.hidden!.delete(`${tab}/ticker`);state.text!.set(`${tab}/ticker/txt`,String(this.mailbox.unread(index as 0|1)));}
    });
    const messages=this.mailbox.messages(this.tab);
    if (!this.selected && messages.length === 0) {
      state.hidden!.delete(INBOX_SCENE.empty);
      (state.text ??= new Map()).set(INBOX_SCENE.empty, this.options.texts.TID_INBOX_NO_ENTRIES);
    }
    const artwork=this.options.native.renderViewport(width,height,[{name:INBOX_SCENE.root,x:width/2,y:0}],state);
    const content=this.selected?this.card(this.selected,true):messages.map(message=>this.card(message)).join('');

    this.host.style.setProperty('--ui-scale',String(scale));
    this.host.innerHTML=`<style>
      .inbox-art,.inbox-header{position:absolute;inset:0;pointer-events:none}.inbox-art [data-action],.inbox-header [data-action]{pointer-events:auto;cursor:pointer}
      .inbox-list{position:absolute;top:calc(${listTop}px * var(--ui-scale));bottom:calc(18px * var(--ui-scale));left:calc(50% + ${listLeft}px * var(--ui-scale));width:calc(${listWidth}px * var(--ui-scale));overflow-y:auto;overflow-x:hidden;scrollbar-width:none;overscroll-behavior:contain}
      .inbox-list::-webkit-scrollbar{display:none}.inbox-message{position:relative;width:100%;aspect-ratio:720/138}.inbox-message>svg{display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
      .inbox-message-hit{position:absolute;inset:0;z-index:1;background:transparent;border:0;cursor:pointer}.inbox-message-hit:focus-visible{outline:3px solid white;outline-offset:-6px}

    </style>${this.options.backdrop()}<div class="inbox-art">${artwork}</div><div class="inbox-list" aria-label="${this.tab===0?'Messages':'Social messages'}">${this.error?`<p role="alert">${escape(this.error)}</p>`:''}${content}</div>${this.options.header()}`;
    if(!this.selected)this.host.querySelector('.inbox-list')!.scrollTop=scroll;
    if(focused){const target=[...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node=>node.dataset.action===focused);if(target)target.focus({preventScroll:true});else this.focus();}
  }
}

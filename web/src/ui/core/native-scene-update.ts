const key=(node:Element)=>node.getAttribute('data-native-path')??node.getAttribute('id')??node.getAttribute('data-intro-surface')??node.getAttribute('data-live-surface')??node.firstElementChild?.getAttribute('data-native-path');

function update(target:Element,source:Element){
  for(const attr of [...target.attributes])if(!source.hasAttribute(attr.name))target.removeAttribute(attr.name);
  for(const attr of [...source.attributes])if(target.getAttribute(attr.name)!==attr.value)target.setAttributeNS(attr.namespaceURI,attr.name,attr.value);
  if(target.hasAttribute('data-intro-surface')||target.hasAttribute('data-live-surface'))return;
  const children=[...source.childNodes];
  // Each existing sibling can be claimed at most once. Masked and repeated
  // timeline nodes can legitimately share a native path in one frame.
  const available=new Set([...target.children]);
  let cursor=target.firstChild;
  for(const next of children){
    if(next.nodeType!==Node.ELEMENT_NODE){
      if(cursor?.nodeType===next.nodeType){if(cursor.textContent!==next.textContent)cursor.textContent=next.textContent;cursor=cursor.nextSibling;}
      else{target.insertBefore(next,cursor);}
      continue;
    }
    const element=next as Element,nextKey=key(element);
    let current:Element|null=null;
    if(nextKey)current=[...available].find(c=>key(c)===nextKey&&c.tagName===element.tagName)??null;
    else if(cursor?.nodeType===Node.ELEMENT_NODE&&available.has(cursor as Element)&&(cursor as Element).tagName===element.tagName&&!key(cursor as Element))current=cursor as Element;
    if(!current){target.insertBefore(element,cursor);continue;}
    available.delete(current);
    if(current!==cursor)target.insertBefore(current,cursor);
    update(current,element);cursor=current.nextSibling;
  }
  while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
}

export function updateNativeScene(host:HTMLElement,markup:string){
  const template=document.createElement('template');template.innerHTML=markup;
  const next=template.content.firstElementChild;
  if(!next||next.tagName.toLowerCase()!=='svg')throw new Error('Invalid native scene update');
  const current=host.firstElementChild;
  if(!current||current.tagName!==next.tagName)host.replaceChildren(next);
  else update(current,next);
}

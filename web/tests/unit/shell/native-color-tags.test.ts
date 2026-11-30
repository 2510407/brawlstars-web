import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeColorTagSyntax, layoutNativeText, NativeUI, type NativeData } from '../../../src/ui/core/native';

test('source malformed closing delimiter consumes one character, preserving the remaining text',()=>{
  assert.equal(nativeColorTagSyntax('<cFFF11Ev>LEGENDARY</c>'),'<cFFF11E>>LEGENDARY</c>');
  assert.equal(nativeColorTagSyntax('<cFFF11Evv>LEGENDARY</c>'),'<cFFF11E>v>LEGENDARY</c>');
  assert.equal(nativeColorTagSyntax('<cFE5E72>MYTHIC</c>'),'<cFE5E72>MYTHIC</c>');
  assert.equal(nativeColorTagSyntax('<cFFFFFFFF>WHITE</c>'),'<cFFFFFFFF>WHITE</c>');
  assert.deepEqual(layoutNativeText({left:0,right:200,top:0,bottom:30,font_size:20},'<cFFF11Ev>LEGENDARY</c>').lines,['>LEGENDARY']);
});

test('eight-digit color tags retain native ARGB alpha in SVG text',()=>{
  const data={source:{sourceSha256:'fixture',version:1,unresolved:[]},exports:{root:1},
    clips:{1:{children:[2],names:['label'],blending:[0],frames:[[[0,0,0]]],labels:{},fps:60,scalingGrid:null}},
    texts:{2:{id:2,font_name:'Lilita One',text:'',left:0,right:200,top:0,bottom:30,font_color:0xffffffff,outline_color:0,font_size:20,align:0,styles:0}},
    shapes:{},modifiers:{},matrices:[[1,0,0,1,0,0]],colors:[[1,1,1,1,0,0,0]],textures:{}} as unknown as NativeData;
  const ui=new NativeUI(data);
  const svg=ui.render(200,30,[{name:'root',x:0,y:0}],{text:new Map([['root/label','<c80FF0000>RED</c>']])});
  assert.ok(svg.includes('RED'));assert.ok(svg.includes('fill="rgba(255,0,0,0.5019607843137255)"'));
  assert.ok(!svg.includes('&lt;c80FF0000'));
});

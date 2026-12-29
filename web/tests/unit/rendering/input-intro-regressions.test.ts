import assert from 'node:assert/strict';
import test from 'node:test';
import { fullSpeedStick } from '../../../src/platform/input/stick-vector.ts';
import { introNestedFrame, introStage, introCountdown } from '../../../src/ui/combat/intro-timeline-frame.ts';

test('touch movement stays stopped inside the deadzone and jumps to full speed just outside it', () => {
  assert.deepEqual(fullSpeedStick({x:7,y:0},64,7),{x:0,y:0});
  assert.deepEqual(fullSpeedStick({x:8,y:0},64,7),{x:1,y:0});
  assert.deepEqual(fullSpeedStick({x:64,y:0},64,7),{x:1,y:0});
  assert.deepEqual(fullSpeedStick({x:0,y:-8},64,7),{x:0,y:-1});
  for(const delta of [{x:8,y:8},{x:100,y:100},{x:-8,y:8}]) {
    const v=fullSpeedStick(delta,64,7);
    assert.ok(Math.abs(Math.hypot(v.x,v.y)-1)<1e-12);
    assert.equal(Math.sign(v.x),Math.sign(delta.x));
    assert.equal(Math.sign(v.y),Math.sign(delta.y));
  }
});
test('profile timelines hold their terminal frame instead of repeatedly returning to their opening flash', () => {
  assert.equal(introNestedFrame(0,60,3,true),0);
  assert.equal(introNestedFrame(1/60,60,3,true),1);
  assert.equal(introNestedFrame(1,60,3,true),2);
  assert.equal(introNestedFrame(10,60,3,true),2);
  assert.equal(introNestedFrame(1,60,3,false),0);
});

test('stable intro uses a single roster stage and monotonic countdown', () => {
  assert.equal(introStage(0,159,487),'overview');
  assert.equal(introStage(158,159,487),'overview');
  for (let frame=159;frame<487;frame++) assert.equal(introStage(frame,159,487),'roster');
  assert.equal(introStage(487,159,487),'start');
  assert.equal(introStage(552,159,487),'start');
  assert.deepEqual([6.5,5.8,4.2,3.2,2.2,1.1,0].map(introCountdown),[5,5,4,3,2,1,1]);
});

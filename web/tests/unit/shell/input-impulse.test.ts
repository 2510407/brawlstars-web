import assert from 'node:assert/strict';
import test from 'node:test';
import { InputController } from '../../../src/platform/input/input';

test('auto-aim taps between frames survive once, held keys repeat, and reset clears pending input', () => {
  const names = ['window', 'document', 'innerWidth', 'innerHeight'] as const;
  const saved = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  class Host extends EventTarget {
    matches() { return false; }
    querySelector() { return null; }
  }
  const host = new Host(), document = new Host(), canvas = new Host();
  for (const [name, value] of Object.entries({ window: host, document, innerWidth: 1280, innerHeight: 720 })) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const key = (type: string) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, { code: { value: 'Space' }, repeat: { value: false } });
    host.dispatchEvent(event);
  };
  const input = new InputController(canvas as unknown as HTMLCanvasElement, () => null, () => null);
  try {
    input.active = true;
    key('keydown'); key('keyup');
    const tap = input.read();
    assert.equal(tap.auto, true, 'A tap released before the simulation read must still fire');
    input.consume(tap);
    assert.equal(tap.auto, false, 'An impulse must not repeat during catch-up simulation ticks');
    assert.equal(input.read().auto, false);
    key('keydown');
    const held = input.read(); input.consume(held);
    assert.equal(held.auto, true, 'A physically held key retains repeat behavior');
    key('keyup');
    key('keydown'); key('keyup'); input.reset();
    assert.equal(input.read().auto, false, 'Pause/reset must discard stale actions');
    input.active = false; key('keydown'); key('keyup'); input.active = true;
    assert.equal(input.read().auto, false, 'A menu key tap must not become a combat action');
  } finally {
    input.dispose();
    for (const name of names) {
      const descriptor = saved.get(name);
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

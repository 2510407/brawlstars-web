import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { springBoardPose } from '../../../src/render/terrain/spring-board-pose';
import { decodeTileByte } from '../../../src/game/arena/tile-decoder';

test('decoded source bytes retain the captured SpringBoard rotation and literal choice', () => {
  const cases = [
    ['K', 0, false], ['U', 0, true], ['H', -90, false], ['P', -90, true],
    ['L', -180, false], ['O', -180, true], ['G', -270, false], ['Z', -270, true],
  ] as const;
  for (const [byte, angleDegrees, diagonalNameRequested] of cases) {
    const decoded = decodeTileByte(byte.charCodeAt(0));
    assert.equal(decoded.status, 'resolved');
    if (decoded.status !== 'resolved' || decoded.identity !== 'SpringBoard') throw new Error(byte);
    const pose = springBoardPose(decoded.orientationIndex);
    assert.deepEqual(pose, { angleInt32: angleDegrees, angleDegrees, diagonalNameRequested, anchorOffset: 1, nativeZ: -30 });
  }
});

test('signed input and W-register multiplication do not introduce compass semantics', () => {
  assert.equal(springBoardPose(-1).angleDegrees, 0);
  assert.equal(springBoardPose(-3).angleDegrees, 90);
  assert.equal(springBoardPose(-3).diagonalNameRequested, false);
  assert.equal(springBoardPose(0x7fffffff).angleInt32, -2147483558);
  assert.equal(springBoardPose(-0x80000000).angleInt32, -2147483648);
  for (const value of [NaN, Infinity, 0.5, 0x80000000, -0x80000001]) {
    assert.throws(() => springBoardPose(value), RangeError);
  }
});

interface OracleBody {
  rva: string;
  end: string;
  size: number;
  sha256: string;
  fileOffset: string;
  executed: boolean;
}

interface OracleCase {
  case: string;
  cell96: number;
  coordX: number;
  coordY: number;
  springIdentityMatches: boolean;
  enteredFormula: boolean;
  diagonalLiteralPath: boolean;
  angleInt32: number | null;
  angleHex: string | null;
  v80Bits: string;
  v76: number;
  referenceAngle: number | null;
  referenceDiagonal: boolean | null;
  nativeInstructionsChecked: number;
  stop: string;
  literalPointers: string[];
  syntheticCalls: Array<{ name: string }>;
}

interface OracleFixture {
  status: string;
  source: { path: string; sha256: string };
  execution: {
    functionRva: string;
    functionSha256: string;
    windowEntry: string;
    windowExit: string;
    instructionBudget: number;
    instructionsChecked: number;
    segment: { virtualAddress: string; fileSize: string; flags: string };
  };
  static: {
    bodies: OracleBody[];
    strings: Array<{ rva: string; text: string }>;
    parent: { rva: string; end: string; sha256: string };
    imagePointer144E678: { fileOffset: string; qword: number };
    jumpTable: { br: string; entries: number; targets: string[] };
    returns: string[];
  };
  window: Array<{ rva: string; word: string; text: string }>;
  syntheticFixtures: {
    angleSentinel: string;
    v80InitialBits: string;
    v80Slot: string;
    v76Slot: string;
  };
  cases: OracleCase[];
}

const fixture = JSON.parse(readFileSync(new URL(
  '../../../../research/native/mapmaker-native-placement/spring-visual/oracle/native-results.json',
  import.meta.url,
), 'utf8')) as OracleFixture;

const elf = readFileSync(new URL('../../../../research/apk/libg.so', import.meta.url));
const captures = JSON.parse(readFileSync(new URL(
  '../../../../research/native/mapmaker-native-placement/spring-visual/grok-captures.json',
  import.meta.url,
), 'utf8')) as { elfSha256: string; functions: Array<{ rva: string; sha256: string; bytes: string; size: number }> };
const parentCapture = JSON.parse(readFileSync(new URL(
  '../../../../research/native/mapmaker-native-placement/spring-visual/parent-cell-render.json',
  import.meta.url,
), 'utf8')) as { elfSha256: string; rva: string; end: string; sha256: string; bytes: string };

const GATE_LO = 0x83d3fc;
const GATE_HI = 0x83d41c;
const FORMULA_LO = 0x83d4dc;
const FORMULA_HI = 0x83d580;
const STUBS = new Map<number, string>([
  [0xf3fb88, 'F3FB88'],
  [0xf3fb94, 'F3FB94'],
  [0xeb0488, 'EB0488'],
  [0x6af294, '6AF294'],
  [0x6b0e98, '6B0E98'],
  [0x6aeeb4, '6AEEB4'],
  [0x6af174, '6AF174'],
]);

interface LoadSegment {
  flags: number;
  offset: number;
  virtualAddress: number;
  fileSize: number;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function programLoads(image: Buffer): LoadSegment[] {
  assert.deepEqual([...image.subarray(0, 6)], [0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  assert.equal(image.readUInt16LE(18), 183);
  const phoff = Number(image.readBigUInt64LE(32));
  const phentsize = image.readUInt16LE(54);
  const phnum = image.readUInt16LE(56);
  const loads: LoadSegment[] = [];
  for (let index = 0; index < phnum; index += 1) {
    const at = phoff + index * phentsize;
    if (image.readUInt32LE(at) !== 1) continue;
    loads.push({
      flags: image.readUInt32LE(at + 4),
      offset: Number(image.readBigUInt64LE(at + 8)),
      virtualAddress: Number(image.readBigUInt64LE(at + 16)),
      fileSize: Number(image.readBigUInt64LE(at + 32)),
    });
  }
  return loads;
}

function sliceRva(image: Buffer, loads: LoadSegment[], rva: number, size: number): { bytes: Buffer; flags: number; fileOffset: number } {
  const hits = loads.filter((segment) => segment.virtualAddress <= rva && rva + size <= segment.virtualAddress + segment.fileSize);
  assert.equal(hits.length, 1, `RVA ${rva.toString(16)} is not one PT_LOAD`);
  const segment = hits[0];
  assert.ok(segment);
  const fileOffset = segment.offset + rva - segment.virtualAddress;
  return { bytes: image.subarray(fileOffset, fileOffset + size), flags: segment.flags, fileOffset };
}

function blTarget(pc: number, word: number): number | null {
  if ((word >>> 26) !== 0b100101) return null;
  let immediate = word & 0x03ffffff;
  if (immediate & 0x02000000) immediate -= 0x04000000;
  return pc + immediate * 4;
}

function inExecutedWindow(address: number): boolean {
  return (address >= GATE_LO && address < GATE_HI) || (address >= FORMULA_LO && address < FORMULA_HI);
}

test('oracle fixture hashes, window and stubs match the pinned ELF', () => {
  const loads = programLoads(elf);
  assert.equal(fixture.status, 'passed');
  assert.equal(sha256(elf), fixture.source.sha256);
  assert.equal(captures.elfSha256, fixture.source.sha256);
  assert.equal(parentCapture.elfSha256, fixture.source.sha256);
  const executable = loads.find((segment) => segment.virtualAddress === Number(fixture.execution.segment.virtualAddress)
    && segment.flags === Number(fixture.execution.segment.flags));
  if (!executable) throw new Error('RX segment missing');
  assert.equal(executable.fileSize, Number(fixture.execution.segment.fileSize));
  assert.equal(executable.flags & 1, 1);

  for (const body of fixture.static.bodies) {
    const start = Number(body.rva);
    const sliced = sliceRva(elf, loads, start, Number(body.end) - start);
    assert.equal(sliced.bytes.length, body.size, body.rva);
    assert.equal(sha256(sliced.bytes), body.sha256, body.rva);
    assert.equal(sliced.fileOffset, Number(body.fileOffset), body.rva);
    assert.equal(sliced.flags & 1, 1, body.rva);
    const captured = captures.functions.find((item) => item.rva === body.rva);
    if (!captured) throw new Error(body.rva);
    assert.equal(captured.sha256, body.sha256, body.rva);
    assert.equal(captured.bytes, sliced.bytes.toString('hex'), body.rva);
    assert.equal(captured.size, body.size, body.rva);
  }
  const functionBody = fixture.static.bodies.find((body) => body.rva === fixture.execution.functionRva);
  if (!functionBody) throw new Error(fixture.execution.functionRva);
  assert.equal(functionBody.executed, true);
  assert.equal(functionBody.sha256, fixture.execution.functionSha256);
  for (const body of fixture.static.bodies) {
    if (body.rva !== fixture.execution.functionRva) assert.equal(body.executed, false, body.rva);
  }

  const parent = sliceRva(elf, loads, Number(fixture.static.parent.rva), Number(fixture.static.parent.end) - Number(fixture.static.parent.rva));
  assert.equal(sha256(parent.bytes), fixture.static.parent.sha256);
  assert.equal(parentCapture.sha256, fixture.static.parent.sha256);
  assert.equal(parentCapture.bytes, parent.bytes.toString('hex'));
  assert.equal(parentCapture.rva, fixture.static.parent.rva);

  for (const row of fixture.static.strings) {
    const sliced = sliceRva(elf, loads, Number(row.rva), row.text.length + 1);
    assert.equal(sliced.bytes.subarray(0, -1).toString('ascii'), row.text);
    assert.equal(sliced.bytes[sliced.bytes.length - 1], 0);
    assert.equal(sliced.flags & 1, 1);
  }

  const pointer = sliceRva(elf, loads, 0x144e678, 8);
  assert.equal(pointer.bytes.readBigUInt64LE(0), BigInt(fixture.static.imagePointer144E678.qword));
  assert.equal(pointer.fileOffset, Number(fixture.static.imagePointer144E678.fileOffset));
  assert.equal(pointer.flags & 1, 0);

  const table = sliceRva(elf, loads, 0x23b0a0, fixture.static.jumpTable.entries * 2);
  const slots: number[] = [];
  for (let index = 0; index < fixture.static.jumpTable.entries; index += 1) slots.push(table.bytes.readUInt16LE(index * 2));
  const targets = [...new Set(slots.map((entry) => 0x83c09c + (entry << 2)))].sort((left, right) => left - right);
  assert.deepEqual(targets.map((target) => `0x${target.toString(16)}`), fixture.static.jumpTable.targets);
  assert.equal(fixture.static.jumpTable.br, '0x83c098');
  assert.deepEqual(fixture.static.returns, ['0x83b860']);
  assert.equal(fixture.window.some((row) => Number(row.rva) === 0x83c098 || Number(row.rva) === 0x83b860), false);

  assert.equal(fixture.window.length, 49);
  assert.equal(fixture.window[0]?.rva, fixture.execution.windowEntry);
  assert.equal(fixture.execution.windowEntry, '0x83d3fc');
  assert.equal(fixture.execution.windowExit, '0x83d6e4');
  const listed = new Set<number>();
  const stubSites: Array<{ site: string; target: string; name: string }> = [];
  for (const row of fixture.window) {
    const address = Number(row.rva);
    assert.equal(inExecutedWindow(address), true, row.rva);
    listed.add(address);
    const sliced = sliceRva(elf, loads, address, 4);
    assert.equal(sliced.flags & 1, 1, row.rva);
    assert.equal(sliced.bytes.readUInt32LE(0), Number.parseInt(row.word, 16), row.rva);
    const target = blTarget(address, sliced.bytes.readUInt32LE(0));
    if (target === null) {
      assert.equal(row.text.startsWith('bl '), false, row.rva);
      continue;
    }
    const name = STUBS.get(target);
    if (!name) throw new Error(row.rva);
    assert.equal(row.text, `bl #0x${target.toString(16)}`);
    assert.equal(inExecutedWindow(target), false, name);
    stubSites.push({ site: row.rva, target: `0x${target.toString(16)}`, name });
  }
  assert.equal(listed.size, 49);
  assert.deepEqual([...STUBS.values()].sort(), [...new Set(stubSites.map((site) => site.name))].sort());
  assert.equal(fixture.window.some((row) => /scvtf|fcvt|ucvtf/i.test(row.text)), false);
  assert.equal(fixture.window.find((row) => row.rva === '0x83d50c')?.text, 'str w9, [x8]');
  assert.equal(fixture.window.find((row) => row.rva === '0x83d570')?.text, 'mov w9, #0x3f800000');
  assert.equal(fixture.window.find((row) => row.rva === '0x83d574')?.text, 'strb w8, [x22]');
  assert.equal(fixture.window.find((row) => row.rva === '0x83d578')?.text, 'str w9, [x20]');
  assert.deepEqual(stubSites, [
    { site: '0x83d404', target: '0xf3fb88', name: 'F3FB88' },
    { site: '0x83d410', target: '0xf3fb94', name: 'F3FB94' },
    { site: '0x83d4e4', target: '0xeb0488', name: 'EB0488' },
    { site: '0x83d520', target: '0x6af294', name: '6AF294' },
    { site: '0x83d530', target: '0x6af294', name: '6AF294' },
    { site: '0x83d544', target: '0x6b0e98', name: '6B0E98' },
    { site: '0x83d550', target: '0x6aeeb4', name: '6AEEB4' },
    { site: '0x83d558', target: '0x6af174', name: '6AF174' },
    { site: '0x83d560', target: '0x6af174', name: '6AF174' },
    { site: '0x83d568', target: '0x6af174', name: '6AF174' },
  ]);
});

test('port matches every measured SpringBoard formula output', () => {
  assert.equal(fixture.cases.length, 22);
  const entered = fixture.cases.filter((row) => row.enteredFormula);
  const held = fixture.cases.filter((row) => !row.enteredFormula);
  assert.equal(entered.length, 21);
  assert.equal(held.length, 1);
  assert.equal(fixture.execution.instructionsChecked, fixture.cases.reduce((sum, row) => sum + row.nativeInstructionsChecked, 0));
  assert.equal(springBoardPose.length, 1);

  const hostRoundingDiffers: string[] = [];
  for (const row of entered) {
    assert.equal(row.springIdentityMatches, true, row.case);
    assert.equal(row.angleInt32, row.referenceAngle, row.case);
    assert.equal(row.diagonalLiteralPath, row.referenceDiagonal, row.case);
    assert.equal(row.v80Bits, '0x3f800000', row.case);
    assert.equal(row.v76, 1, row.case);
    assert.equal(row.stop, 'left-window:0x83d6e4', row.case);
    assert.equal(row.nativeInstructionsChecked, row.diagonalLiteralPath ? 49 : 27, row.case);
    assert.deepEqual(row.literalPointers, row.diagonalLiteralPath ? ['0x22d9e7', '0x1ed344'] : [], row.case);
    for (const call of row.syntheticCalls) assert.ok([...STUBS.values()].includes(call.name), `${row.case} ${call.name}`);

    const measuredAngle = row.angleInt32;
    if (typeof measuredAngle !== 'number') throw new Error(row.case);
    const pose = springBoardPose(row.cell96);
    assert.equal(pose.angleInt32, measuredAngle, row.case);
    assert.equal(pose.diagonalNameRequested, row.diagonalLiteralPath, row.case);
    assert.equal(pose.angleDegrees, Math.fround(measuredAngle), `${row.case} host f32`);
    if (pose.angleDegrees !== measuredAngle) hostRoundingDiffers.push(row.case);
    assert.equal('v80' in pose || 'v76' in pose || 'scale' in pose, false, row.case);
    assert.equal(row.angleHex, `0x${(measuredAngle >>> 0).toString(16)}`, row.case);
  }

  assert.deepEqual(hostRoundingDiffers, [
    'cell96_-2147483647',
    'cell96_2147483646',
    'cell96_2147483647',
  ]);
  assert.equal(Math.fround(2147483558), 2147483520);
  assert.equal(Math.fround(-2147483558), -2147483520);
  assert.equal(new Set(entered.map((row) => row.v80Bits)).size, 1);
  assert.equal(new Set(entered.map((row) => row.v76)).size, 1);

  const straight = entered.find((row) => row.case === 'cell96_5');
  const moved = entered.find((row) => row.case === 'coordinates_negative_cell96_5');
  if (!straight || !moved) throw new Error('coordinate pair missing');
  assert.equal(moved.cell96, straight.cell96);
  assert.notEqual(moved.coordX, straight.coordX);
  assert.equal(moved.angleInt32, straight.angleInt32);
  assert.equal(moved.diagonalLiteralPath, straight.diagonalLiteralPath);
  assert.equal(moved.v80Bits, straight.v80Bits);
  assert.equal(moved.v76, straight.v76);
  assert.deepEqual(springBoardPose(moved.cell96), springBoardPose(straight.cell96));

  const mismatch = held[0];
  if (!mismatch) throw new Error('identity mismatch missing');
  assert.equal(mismatch.case, 'identity_mismatch_cell96_1');
  assert.equal(mismatch.cell96, 1);
  assert.equal(mismatch.springIdentityMatches, false);
  assert.equal(mismatch.angleInt32, null);
  assert.equal(mismatch.diagonalLiteralPath, false);
  assert.equal(mismatch.v80Bits, fixture.syntheticFixtures.v80InitialBits);
  assert.equal(fixture.syntheticFixtures.v80InitialBits, '0x3f000000');
  assert.equal(fixture.syntheticFixtures.angleSentinel, '0xa5a5a5a5');
  assert.equal(mismatch.v76, 0);
  assert.equal(mismatch.nativeInstructionsChecked, 8);
  assert.equal(mismatch.stop, 'left-window:0x83d41c');
  assert.deepEqual(mismatch.literalPointers, []);
  assert.deepEqual(mismatch.syntheticCalls.map((call) => call.name), ['F3FB88', 'F3FB94']);
  const matched = entered.find((row) => row.case === 'cell96_1');
  if (!matched) throw new Error('cell96_1 missing');
  assert.equal(springBoardPose(mismatch.cell96).angleInt32, matched.angleInt32);
  assert.equal(springBoardPose(mismatch.cell96).diagonalNameRequested, matched.diagonalLiteralPath);
});

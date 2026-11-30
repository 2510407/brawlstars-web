export interface ModifierToggleInput {
  index: number;
  uiByte: number;
  contextPresent: boolean;
  selection: readonly number[];
}

export interface ModifierToggleResult {
  selection: number[];
  uiByte: number;
  frame: number | null;
  refreshEditor: boolean;
  callback: '0xb2a450' | '0xb2a524' | null;
}

function int32(value: number) {
  return Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;
}

export function nativeModifierToggle(input: ModifierToggleInput): ModifierToggleResult {
  if (!int32(input.index) || !Number.isInteger(input.uiByte) || input.uiByte < 0 || input.uiByte > 255
    || !input.selection.every(int32)) throw new Error('Invalid native modifier row input');
  const selection = [...input.selection];
  let uiByte = input.uiByte;
  if (input.index < 0) {
    if (input.index !== -2 && input.index !== -3)
      return { selection, uiByte, frame: null, refreshEditor: false, callback: null };
    uiByte ^= 1;
    return { selection, uiByte, frame: input.uiByte, refreshEditor: false,
      callback: input.index === -2 ? '0xb2a450' : '0xb2a524' };
  }
  if (!input.contextPresent) {
    uiByte ^= 1;
    return { selection, uiByte, frame: uiByte ^ 1, refreshEditor: false, callback: null };
  }
  const position = selection.indexOf(input.index);
  uiByte = position < 0 ? 1 : 0;
  if (position < 0) selection.push(input.index);
  else selection.splice(position, 1);
  selection.sort((a, b) => a - b);
  return { selection, uiByte, frame: uiByte ^ 1, refreshEditor: true, callback: null };
}

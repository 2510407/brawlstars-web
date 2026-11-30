
export type TileDecodeResult =
  | {
      status: "resolved";
      inputByte: number;
      identity: "SpringBoard";
      orientationIndex: number;
    }
  | {
      status: "resolved";
      inputByte: number;
      identity: "Teleport";
      variant: 1 | 2 | 3 | 4;
    }
  | {
      status: "resolved";
      inputByte: number;
      identity: "SiegeBolt" | "Healing";
    }
  | {
      status: "unresolved";
      reason: "requires-catalogue";
      inputByte: number;
    };

const ORIENTATION_LOOKUP = [
  6, 2, -1, -1, 0, 4, -1, -1, 5, 3,
  -1, -1, -1, -1, 1, -1, -1, -1, -1, 7,
] as const;

const SPRING_BOARD_BYTES = new Set(["G", "H", "K", "L", "O", "P", "U", "Z"]);

function assertByte(inputByte: number): void {
  if (!Number.isInteger(inputByte) || inputByte < 0 || inputByte > 0xff) {
    throw new RangeError("inputByte must be an integer byte (0..255)");
  }
}

export function lookupOrientation(inputByte: number): number {
  assertByte(inputByte);
  const index = inputByte - "G".charCodeAt(0);
  if (index < 0 || index >= ORIENTATION_LOOKUP.length) return -1;
  return ORIENTATION_LOOKUP[index];
}

export function decodeTileByte(inputByte: number): TileDecodeResult {
  assertByte(inputByte);
  const character = String.fromCharCode(inputByte);

  if (SPRING_BOARD_BYTES.has(character)) {
    return {
      status: "resolved",
      inputByte,
      identity: "SpringBoard",
      orientationIndex: lookupOrientation(inputByte),
    };
  }

  if (character >= "c" && character <= "f") {
    return {
      status: "resolved",
      inputByte,
      identity: "Teleport",
      variant: (inputByte - "c".charCodeAt(0) + 1) as 1 | 2 | 3 | 4,
    };
  }

  if (character === "g") return { status: "resolved", inputByte, identity: "SiegeBolt" };
  if (character === "y") return { status: "resolved", inputByte, identity: "Healing" };

  return { status: "unresolved", reason: "requires-catalogue", inputByte };
}

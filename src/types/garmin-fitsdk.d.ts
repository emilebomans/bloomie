// Minimal types for the parts of Garmin's FIT SDK that Bloomie uses.
declare module "@garmin/fitsdk" {
  export class Stream {
    static fromByteArray(bytes: number[]): Stream;
  }
  export class Decoder {
    constructor(stream: Stream);
    isFIT(): boolean;
    read(options?: Record<string, unknown>): {
      messages: Record<string, Record<string, unknown>[]>;
      errors: unknown[];
    };
  }
}

// Minimal types for the parts of Garmin's FIT SDK that Bloomie uses.
declare module "@garmin/fitsdk" {
  export class Stream {
    static fromByteArray(bytes: number[] | Uint8Array): Stream;
  }
  export class Decoder {
    constructor(stream: Stream);
    isFIT(): boolean;
    checkIntegrity(): boolean;
    read(options?: Record<string, unknown>): {
      messages: Record<string, Record<string, unknown>[]>;
      errors: unknown[];
    };
  }
  /** Writes FIT messages; field names as in the FIT profile, in camelCase. */
  export class Encoder {
    constructor(options?: Record<string, unknown>);
    onMesg(mesgNum: number, mesg: Record<string, unknown>): Encoder;
    close(): Uint8Array;
  }
  export const Profile: {
    MesgNum: Record<string, number>;
  };
}
